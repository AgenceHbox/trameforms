"use server";

// Actions serveur de l'administration. Chaque action revérifie la session ET le rôle : l'interface
// n'est jamais la garde, le serveur l'est (requireAction pour les actions qui redirigent, getSession +
// can() pour les actions appelées depuis le builder, qui doivent rendre une erreur plutôt qu'une
// redirection). La session est par appartenance (ADR 0001 §9) ; l'autorisation passe par can().
// Toute requête de base passe par tenantDb (espace de l'appartenance) — jamais la db globale.

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, destroySession, getSession, requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { SESSION_COOKIE, SESSION_MAX_AGE_MS, verifyPassword } from "@/lib/auth/session";
import { EmptyDraftError, InvalidSchemaError, NoDraftError, saveDraftSchema, StaleDraftError } from "@/lib/drafts";
import {
  archiveForm,
  createFormWithDraft,
  FormCommandError,
  openFormDraft,
  publishFormDraft,
  reactivateForm,
  renameForm as renameFormCommand,
  retryFailedDelivery,
  saveFormMapping,
} from "@/lib/form-commands";
import { hashIp } from "@/lib/ip";
import { getMode } from "@/lib/mode";
import { availableFormSlug, FORM_SLUG_PATTERN } from "@/lib/form-slug";
import { buildDuplicateData, buildDuplicateVersion, slugTakenError, validateDuplicateInput } from "@/lib/form-duplicate";
import { assertSaasCodeFree, SaasSchemaCodeError, SchemaTooDeepError } from "@/lib/schema-code";
import { createRateLimiter } from "@/lib/rate-limit";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { defaultContext, DEFAULT_WORKSPACE_ID } from "@/lib/tenant/types";
import { checkWebhookUrl } from "@/lib/webhook-url";
import { submissionPdfUrl } from "@/lib/mail/request";
import { emailFieldsFromSchema, parseEmailSettings } from "@/lib/mail/settings";
import { describeTwentyCatalog, type TwentyCatalogResult } from "@/lib/connectors/diagnostics";
import { Prisma } from "@/generated/prisma/client";
import { LibraryWidgetPinError, UnreviewedWidgetError } from "@/lib/widgets/pinning";

// --- Connexion / déconnexion --------------------------------------------------------------------

// 5 essais par 10 minutes et par empreinte d'IP, en plus de la limitation Traefik.
const loginLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });

export type LoginState = { error: string } | undefined;

export async function login(_state: LoginState, formData: FormData): Promise<LoginState> {
  const key = hashIp(await headers()) ?? "inconnue";
  if (!loginLimiter(key)) return { error: "Trop d'essais. Réessayez dans quelques minutes." };

  // E-mail normalisé en minuscules (convention du modèle User), mot de passe vérifié côté serveur
  // uniquement (argon2id, ou empreinte scrypt héritée pendant la migration douce).
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const user = await tenantDb(defaultContext(), (db) => db.user.findUnique({ where: { email } }));
  if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    return { error: "Identifiants incorrects. Vérifiez votre adresse e-mail et votre mot de passe, puis réessayez." };
  }

  // En self-hosted, l'accès exige une appartenance dans l'espace `default`. En saas, l'espace est choisi
  // ensuite (sélecteur) et l'appartenance vérifiée à chaque page. Un compte sans espace doit pouvoir se
  // connecter : après la suppression de son espace, c'est le seul moyen d'exporter ou de supprimer son
  // compte (« Mon compte »). Il n'accède à rien d'autre.
  if (getMode() === "self-hosted") {
    const membership = await tenantDb(defaultContext(), (db) =>
      db.membership.findFirst({ where: { workspaceId: DEFAULT_WORKSPACE_ID, userId: user.id }, select: { workspaceId: true } }),
    );
    if (!membership) {
      return { error: "Ce compte n'est rattaché à aucun espace : contactez l'opérateur." };
    }
  }

  const store = await cookies();
  store.set(SESSION_COOKIE, await createSession(user.id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS / 1000,
  });
  redirect("/admin");
}

export async function logout() {
  await destroySession();
  redirect("/admin/login");
}

// --- Création et réglages -----------------------------------------------------------------------

export type FormState = { error?: string; message?: string; field?: "title" | "slug" } | undefined;

// Correspondances vers Twenty : validation et écriture dans `saveFormMapping` ; l'éditeur rejoue la
// validation côté navigateur, sans jamais la remplacer.
export async function saveCrmMapping(workspaceSlug: string | undefined, formId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAction("forms:write", workspaceSlug);
  const raw = String(formData.get("mapping") ?? "").trim();
  try {
    const { mapping } = await tenantDb(adminTenantContext(session), (db) => saveFormMapping(db, formId, raw));
    revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
    return { message: mapping ? "Correspondances enregistrées. Elles s'appliquent aux prochaines réponses." : "Correspondances retirées." };
  } catch (error) {
    if (error instanceof FormCommandError) return { error: error.message };
    throw error;
  }
}

// Liste des champs Twenty autorisés, chargée depuis l'app via la requête signée `crm.describe`
// (lot M5). Appelée par l'éditeur de mapping au chargement : la liste proposée reflète ce que l'app
// autorise réellement, jamais un catalogue codé en dur côté admin.
export async function loadTwentyCatalog(workspaceSlug: string | undefined): Promise<TwentyCatalogResult> {
  await requireAction("forms:write", workspaceSlug);
  return describeTwentyCatalog();
}

function optionalUrl(value: FormDataEntryValue | null): { ok: true; url: string | null } | { ok: false } {
  const raw = String(value ?? "").trim();
  if (raw === "") return { ok: true, url: null };
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false };
    return { ok: true, url: raw };
  } catch {
    return { ok: false };
  }
}

export async function createForm(workspaceSlug: string | undefined, _state: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  const title = String(formData.get("title") ?? "");
  const slug = String(formData.get("slug") ?? "");
  // La présentation n'est plus demandée à la création (G9) : elle se choisit dans le builder. Un
  // appel qui l'envoie encore (« wizard ») reste honoré.
  const display = formData.get("display") === "wizard" ? "wizard" : "form";
  let formId: string;
  try {
    formId = (await tenantDb(ctx, (db) => createFormWithDraft(db, ctx, { title, slug, schema: { display, components: [] } }))).form.id;
  } catch (error) {
    if (!(error instanceof FormCommandError)) throw error;
    const onSlug = error.code === "slug_taken" || error.code === "invalid_slug";
    return { error: error.message, ...(onSlug ? { field: "slug" as const } : {}) };
  }
  redirect(adminPath(workspaceSlug, `/forms/${formId}`));
}

export type SlugAvailability = { ok: true; slug: string; message: string } | { ok: false; slug: string; error: string };

export async function checkFormSlug(workspaceSlug: string | undefined, title: string, requested = ""): Promise<SlugAvailability> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  const slug = requested.trim() || await availableFormSlug(title, async (candidate) =>
    tenantDb(ctx, async (db) => Boolean(await db.form.findFirst({ where: { slug: candidate }, select: { id: true } }))),
  );
  if (!FORM_SLUG_PATTERN.test(slug) || slug.length > 80) {
    return { ok: false, slug, error: "Utilisez seulement des lettres minuscules, des chiffres et des tirets." };
  }
  const exists = await tenantDb(ctx, (db) => db.form.findFirst({ where: { slug }, select: { id: true } }));
  return exists
    ? { ok: false, slug, error: `Le lien « ${slug} » est déjà utilisé.` }
    : { ok: true, slug, message: `Le lien « ${slug} » est disponible.` };
}

export async function duplicateForm(workspaceSlug: string | undefined, formId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  // Validation d'abord, avant toute écriture : le titre et le nouveau lien sont exigés (la copie ne
  // reprend jamais le lien de la source, qui est pris). L'erreur est rendue au composant client
  // (useActionState) et annoncée aux lecteurs d'écran, au lieu d'une redirection sans message.
  const check = validateDuplicateInput({
    title: String(formData.get("title") ?? ""),
    slug: String(formData.get("slug") ?? ""),
  });
  if (!check.ok) return { error: check.error, field: check.field };

  const result = await tenantDb(ctx, (db) => db.$transaction(async (tx) => {
    if (await tx.form.findFirst({ where: { slug: check.slug }, select: { id: true } })) {
      return { outcome: "slug-taken" as const };
    }
    const source = await tx.form.findUnique({
      where: { id: formId },
      include: { versions: { orderBy: { version: "desc" } } },
    });
    if (!source) return { outcome: "source-missing" as const };
    const sourceVersion = source.versions.find((version) => version.publishedAt === null) ??
      source.versions.find((version) => version.publishedAt !== null);
    if (!sourceVersion) return { outcome: "source-missing" as const };
    // En saas, copier un schéma qui porte du code en répandrait une copie exécutable : refusé (il
    // faut nettoyer la source dans l'éditeur d'abord).
    if (ctx.mode === "saas") {
      try {
        assertSaasCodeFree(sourceVersion.schema, ctx.mode);
      } catch (error) {
        if (error instanceof SaasSchemaCodeError || error instanceof SchemaTooDeepError) {
          return { outcome: "code-not-allowed" as const, message: error.message };
        }
        throw error;
      }
    }
    const copy = await tx.form.create({ data: buildDuplicateData(source, ctx.workspaceId, check) });
    await tx.formVersion.create({
      data: buildDuplicateVersion(ctx.workspaceId, copy.id, sourceVersion.schema as Prisma.InputJsonValue),
    });
    return { outcome: "created" as const, formId: copy.id };
  }));

  if (result.outcome === "slug-taken") return slugTakenError(check.slug);
  if (result.outcome === "code-not-allowed") return { error: result.message };
  if (result.outcome !== "created") {
    return { error: "Le formulaire à copier est introuvable ou n'a aucune version." };
  }
  redirect(adminPath(workspaceSlug, `/forms/${result.formId}`));
}

// Réglages d'un formulaire existant : le formulaire HTML soumet tous les champs, la mise à jour
// est donc explicite champ par champ (jamais d'effacement implicite). Le slug n'est pas modifiable :
// il fait partie des URL publiques.
export async function updateSettings(workspaceSlug: string | undefined, formId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  const title = String(formData.get("title") ?? "").trim();
  if (title.length < 2 || title.length > 120) return { error: "Le titre doit faire entre 2 et 120 caractères." };
  // Destination des livraisons (ADR 0001 §4) : au plus UNE des deux. Un point de terminaison de
  // l'espace est choisi par identifiant (jamais par URL, qui peut être partagée par plusieurs points) ;
  // sinon l'URL historique (self-hosted / espace default). La garde SSRF est appliquée à la saisie du
  // point (w/actions.ts) et revérifiée à chaque envoi (outbox).
  const endpointId = String(formData.get("webhookEndpointId") ?? "").trim() || null;
  let webhookEndpointId: string | null = null;
  let webhookUrl: string | null = null;
  if (endpointId) {
    // Le point doit appartenir à l'espace (la couche scope le findUnique) ; un point désactivé reste
    // sélectionnable : il ne produit alors aucune livraison (ADR 0001 §4), jamais une erreur.
    const endpoint = await tenantDb(ctx, (db) =>
      db.webhookEndpoint.findUnique({ where: { id: endpointId }, select: { id: true } }),
    );
    if (!endpoint) return { error: "Point de terminaison introuvable dans cet espace." };
    webhookEndpointId = endpointId;
  } else {
    // Le webhook reçoit le corps des soumissions : HTTPS et destination approuvée exigés hors
    // développement (voir src/lib/webhook-url.ts ; la même règle est revérifiée à chaque envoi).
    const rawWebhook = String(formData.get("webhookUrl") ?? "").trim();
    if (rawWebhook !== "") {
      const check = checkWebhookUrl(rawWebhook);
      if (!check.ok) return { error: check.error };
      webhookUrl = rawWebhook;
    }
  }
  const thankYou = optionalUrl(formData.get("thankYouUrl"));
  if (!thankYou.ok) return { error: "L'URL de remerciement doit être une adresse http(s) valide." };
  const thankYouMessageRaw = String(formData.get("thankYouMessage") ?? "").trim();
  if (thankYouMessageRaw.length > 500) return { error: "Le message de remerciement ne peut pas dépasser 500 caractères." };
  const thankYouMessage = thankYouMessageRaw === "" ? null : thankYouMessageRaw;
  const thankYouDelayRaw = String(formData.get("thankYouDelay") ?? "").trim();
  if (thankYouDelayRaw.length > 200) return { error: "Le délai de réponse ne peut pas dépasser 200 caractères." };
  const thankYouDelay = thankYouDelayRaw === "" ? null : thankYouDelayRaw;
  const payloadFormat = formData.get("payloadFormat") === "JOTFORM_COMPAT" ? "JOTFORM_COMPAT" : "NATIVE";
  const legacyFormId = String(formData.get("legacyFormId") ?? "").trim() || null;
  if (payloadFormat === "JOTFORM_COMPAT" && !legacyFormId) {
    return { error: "Le mode compatible Jotform exige l'identifiant Jotform d'origine (formID)." };
  }
  // Fermeture : « YYYY-MM-DDTHH:MM » en heure UTC (fuseau explicité dans l'interface), vide = aucune.
  const closeAtRaw = String(formData.get("closeAt") ?? "").trim();
  let closeAt: Date | null = null;
  if (closeAtRaw !== "") {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(closeAtRaw);
    if (!m) return { error: "La date de fermeture est invalide (format attendu : AAAA-MM-JJTHH:MM, heure UTC)." };
    closeAt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])));
    if (Number.isNaN(closeAt.getTime())) return { error: "La date de fermeture est invalide." };
  }
  // Limite de réponses : vide = illimité, sinon entier >= 1.
  const maxSubmissionsRaw = String(formData.get("maxSubmissions") ?? "").trim();
  let maxSubmissions: number | null = null;
  if (maxSubmissionsRaw !== "") {
    const n = Number(maxSubmissionsRaw);
    if (!Number.isInteger(n) || n < 1) return { error: "Le nombre maximal de réponses doit être un entier supérieur ou égal à 1." };
    maxSubmissions = n;
  }
  // Message de fermeture : texte brut, 500 caractères au plus (jamais interprété comme HTML).
  const closedMessageRaw = String(formData.get("closedMessage") ?? "").trim();
  if (closedMessageRaw.length > 500) return { error: "Le message de fermeture ne peut pas dépasser 500 caractères." };
  const closedMessage = closedMessageRaw === "" ? null : closedMessageRaw;
  const closedContactRaw = String(formData.get("closedContact") ?? "").trim();
  if (closedContactRaw.length > 200) return { error: "Le contact de fermeture ne peut pas dépasser 200 caractères." };
  const closedContact = closedContactRaw === "" ? null : closedContactRaw;
  // Réglages e-mail (confirmation au répondant / notification admin), envoyés via l'outbox :
  // validation stricte — le champ désigné doit être un champ « email » de la dernière version du
  // formulaire (brouillon courant, sinon dernière publiée). Un réglage invalide n'est jamais écrit.
  const latestVersion = await tenantDb(ctx, (db) =>
    db.formVersion.findFirst({ where: { formId }, orderBy: { version: "desc" }, select: { schema: true } }),
  );
  const emailFieldKeys = new Set(emailFieldsFromSchema(latestVersion?.schema).map((f) => f.key));
  const emailRaw = {
    confirmation:
      formData.get("emailConfirmEnabled") === "on"
        ? {
            fieldKey: String(formData.get("emailConfirmFieldKey") ?? "").trim(),
            subject: String(formData.get("emailConfirmSubject") ?? ""),
            body: String(formData.get("emailConfirmBody") ?? ""),
          }
        : null,
    adminNotification:
      formData.get("emailAdminEnabled") === "on"
        ? {
            address: String(formData.get("emailAdminAddress") ?? "").trim(),
            subject: String(formData.get("emailAdminSubject") ?? ""),
            body: String(formData.get("emailAdminBody") ?? ""),
            pdf: String(formData.get("emailAdminPdf") ?? "none"),
          }
        : null,
  };
  const emailParsed = parseEmailSettings(emailRaw, { emailFieldKeys });
  if (!emailParsed.ok) return { error: emailParsed.error };
  if (emailParsed.settings.adminNotification?.pdf === "link" && !submissionPdfUrl(formId, "")) {
    return { error: "Le lien vers le PDF exige l'adresse publique de l'instance (FORMS_PUBLIC_URL). Choisissez le fichier joint ou aucun PDF." };
  }
  const emailSettings =
    emailParsed.settings.confirmation !== null || emailParsed.settings.adminNotification !== null
      ? emailParsed.settings
      : Prisma.DbNull;
  await tenantDb(ctx, (db) =>
    db.form.update({
      where: { id: formId },
      data: { title, webhookUrl, webhookEndpointId, thankYouUrl: thankYou.url, thankYouMessage, thankYouDelay, payloadFormat, legacyFormId, closeAt, maxSubmissions, closedMessage, closedContact, emailSettings },
    }),
  );
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
  return { message: "Réglages enregistrés." };
}

// Archivage / réactivation. La réactivation rend le formulaire public seulement s'il a déjà une
// version publiée ; sinon il repasse en brouillon. En saas, elle peut être refusée (quota de
// formulaires, information des répondants incomplète) : l'erreur est rendue à l'écran.
export async function setArchived(workspaceSlug: string | undefined, formId: string, archived: boolean): Promise<FormState> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  try {
    await tenantDb<unknown>(ctx, (db) => (archived ? archiveForm(db, formId) : reactivateForm(db, ctx, formId)));
  } catch (error) {
    if (error instanceof FormCommandError) return { error: error.message };
    throw error;
  }
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
  revalidatePath(adminPath(workspaceSlug, ""));
}

// --- Cycle brouillon / publication ----------------------------------------------------------------

export type DraftResult = { ok: true; message: string } | { ok: false; error: string };

// Ouvre le brouillon du formulaire (copie de la dernière version s'il n'existe pas).
export async function openDraft(workspaceSlug: string | undefined, formId: string): Promise<DraftResult> {
  const session = await requireAction("forms:write", workspaceSlug);
  const ctx = adminTenantContext(session);
  const draft = await tenantDb(ctx, (db) => openFormDraft(db, ctx, formId));
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
  return { ok: true, message: `Brouillon v${draft.version} prêt.` };
}

// Enregistre le schéma du brouillon. Appelée depuis le builder (client) : rend une erreur au lieu
// de rediriger. Seule une version non publiée peut être écrite (voir src/lib/drafts.ts). En saas,
// tout code exécutable est refusé (assertSaasCodeFree dans saveDraftSchema).
// draftId = la version affichée dans l'onglet : jamais « le brouillon courant » du formulaire.
export async function saveDraft(workspaceSlug: string | undefined, formId: string, draftId: string, schemaJson: string): Promise<DraftResult> {
  const session = await getSession(workspaceSlug);
  if (!session) return { ok: false, error: "Session expirée : reconnectez-vous dans un autre onglet." };
  if (!can(session.role, "forms:write")) return { ok: false, error: "Action non autorisée pour ce rôle." };
  if (schemaJson.length > 1_000_000) return { ok: false, error: "Schéma trop volumineux (1 Mo maximum)." };
  let schema: unknown;
  try {
    schema = JSON.parse(schemaJson);
  } catch {
    return { ok: false, error: "Schéma illisible (JSON invalide)." };
  }
  const ctx = adminTenantContext(session);
  try {
    await tenantDb(ctx, (db) => saveDraftSchema(db, formId, draftId, schema, ctx.mode));
  } catch (error) {
    if (error instanceof SaasSchemaCodeError || error instanceof SchemaTooDeepError) return { ok: false, error: error.message };
    if (error instanceof StaleDraftError) return { ok: false, error: error.message };
    if (error instanceof NoDraftError) return { ok: false, error: "Aucun brouillon ouvert : rechargez la page." };
    if (error instanceof InvalidSchemaError) return { ok: false, error: error.message };
    throw error;
  }
  return { ok: true, message: "Brouillon enregistré." };
}

// Renomme le formulaire depuis la barre de l'éditeur (nom éditable, lot 4). Même garde et même
// règle de validation que updateSettings (2 à 120 caractères) ; l'adresse /f/… ne change pas.
// Appelée depuis le client : rend une erreur au lieu de rediriger, comme saveDraft.
export async function renameForm(workspaceSlug: string | undefined, formId: string, title: string): Promise<DraftResult> {
  const session = await getSession(workspaceSlug);
  if (!session) return { ok: false, error: "Session expirée : reconnectez-vous dans un autre onglet." };
  if (!can(session.role, "forms:write")) return { ok: false, error: "Action non autorisée pour ce rôle." };
  try {
    await tenantDb(adminTenantContext(session), (db) => renameFormCommand(db, formId, title));
  } catch (error) {
    if (!(error instanceof FormCommandError)) throw error;
    // Formulaire inexistant (ou hors de l'espace) : erreur propre au lieu d'une exception serveur.
    return { ok: false, error: error.code === "not_found" ? "Formulaire introuvable : rechargez la page." : error.message };
  }
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
  return { ok: true, message: "Nom enregistré." };
}

// Publie le brouillon : la version est figée ; la prochaine modification passera par un nouveau
// brouillon et une nouvelle FormVersion.
export async function publish(workspaceSlug: string | undefined, formId: string, draftId: string): Promise<DraftResult> {
  const session = await requireAction("forms:publish", workspaceSlug);
  const ctx = adminTenantContext(session);
  try {
    const version = await tenantDb(ctx, (db) => publishFormDraft(db, ctx, formId, draftId));
    revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
    revalidatePath(adminPath(workspaceSlug, ""));
    return { ok: true, message: `Version ${version.version} publiée et figée.` };
  } catch (error) {
    if (error instanceof FormCommandError || error instanceof EmptyDraftError || error instanceof NoDraftError || error instanceof StaleDraftError || error instanceof UnreviewedWidgetError || error instanceof LibraryWidgetPinError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}

// --- Livraisons -----------------------------------------------------------------------------------

// Remet une livraison échouée dans la file : le prochain passage du cron la rejoue (même clé
// d'idempotence, jamais de doublon côté n8n).
export async function retryDelivery(workspaceSlug: string | undefined, deliveryId: string, formId: string, submissionId: string): Promise<DraftResult> {
  const session = await requireAction("deliveries:retry", workspaceSlug);
  const retried = await tenantDb(adminTenantContext(session), (db) =>
    retryFailedDelivery(db, { id: deliveryId, submissionId, submission: { formId } }),
  );
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}/submissions/${submissionId}`));
  return retried
    ? { ok: true, message: "Transmission remise en attente." }
    : { ok: false, error: "Cette transmission a déjà été rejouée ou ne nécessite pas de nouvel essai." };
}
