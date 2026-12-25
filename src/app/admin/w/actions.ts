"use server";

// Actions serveur des écrans « espace » (ADR 0001 §12) : membres/invitations, clés API, webhooks,
// domaines, plan (facturation simulée) et information des répondants. Chaque action revérifie la
// session ET le rôle via la matrice `can()` (fermé par défaut) : l'interface n'est jamais la garde.
// L'espace vient du segment d'URL (`workspaceSlug`), l'appartenance est re-vérifiée par la session.
// Toute écriture passe par `tenantDb` dans le contexte de l'appartenance, et les quotas dénombrables
// sont vérifiés sous verrou consultatif DANS la transaction de création.

import { randomBytes, createHash } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { revalidatePath } from "next/cache";
import { requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { tenantBillingTx } from "@/lib/billing/tenant";
import { SimulatedBillingProvider } from "@/lib/billing/simulated";
import { generateApiKey } from "@/lib/api-keys";
import { API_SCOPES } from "@/lib/api-scopes";
import { getMode } from "@/lib/mode";
import { planFor } from "@/lib/plans/demo-plans";
import { Prisma } from "@/generated/prisma/client";
import { privacyNoticeHash, validatePrivacyNotice } from "@/lib/privacy-notice";
import { parseTheme, themeFromFormData, workspaceTheme, type Theme } from "@/lib/theme";
import { assertCountableWithAlerts } from "@/lib/quota-alerts";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { encryptSecret } from "@/lib/webhooks/crypto";
import { checkSsrfUrl } from "@/lib/webhooks/ssrf";

export type WorkspaceState = { error?: string; message?: string; secret?: string; link?: string } | undefined;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Portées d'API : src/lib/api-scopes.ts (un module « use server » n'exporte que des fonctions).

// --- Membres et invitations (§12) -----------------------------------------------------------------

export async function inviteMember(workspaceSlug: string | undefined, _state: WorkspaceState, formData: FormData): Promise<WorkspaceState> {
  const session = await requireAction("invitations:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "") as "ADMIN" | "EDITOR" | "VIEWER";
  if (!EMAIL_PATTERN.test(email)) return { error: "Adresse e-mail invalide." };
  if (!["ADMIN", "EDITOR", "VIEWER"].includes(role)) return { error: "Rôle invalide (jamais OWNER par invitation)." };

  return tenantDb(ctx, async (db) => {
    const plan = planFor((await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true } })).planCode);
    const check = await assertCountableWithAlerts(db, { workspaceId: ctx.workspaceId, metric: "members", plan, blocking: getMode() === "saas" });
    if (!check.ok) return { error: `Limite de membres atteinte (${check.limit}).` };
    if (await db.invitation.findFirst({ where: { workspaceId: ctx.workspaceId, email, acceptedAt: null } })) {
      return { error: "Une invitation est déjà en attente pour cette adresse." };
    }
    const token = randomBytes(32).toString("base64url");
    await db.invitation.create({
      data: {
        workspaceId: ctx.workspaceId,
        email,
        role,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 7 * 24 * 3600_000),
      },
    });
    return { message: `Invitation créée pour ${email}.`, link: `/admin/invite?token=${token}` };
  });
}

export async function removeMember(workspaceSlug: string | undefined, userId: string) {
  const session = await requireAction("members:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  if (userId === session.userId) return { error: "Vous ne pouvez pas vous retirer vous-même." };
  await tenantDb(ctx, async (db) => {
    // Verrou consultatif sur les appartenances de l'espace : le comptage des OWNER et la mutation qui
    // suit sont sérialisés avec les autres retraits/rétrogradations/transferts, sinon deux requêtes
    // concurrentes pourraient toutes deux voir deux OWNER et laisser l'espace sans propriétaire.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.workspaceId} || ':membership'))`;
    // Le dernier OWNER ne peut pas être retiré (ADR 0001 §11 test 5).
    const target = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } } });
    if (!target) return;
    if (target.role === "OWNER") {
      const owners = await db.membership.count({ where: { workspaceId: ctx.workspaceId, role: "OWNER" } });
      if (owners <= 1) throw new Error("Impossible de retirer le dernier OWNER.");
    }
    await db.membership.delete({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } } });
  });
  revalidatePath(adminPath(workspaceSlug, "/members"));
}

export async function changeMemberRole(workspaceSlug: string | undefined, userId: string, role: "ADMIN" | "EDITOR" | "VIEWER") {
  const session = await requireAction("members:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  if (!["ADMIN", "EDITOR", "VIEWER"].includes(role)) throw new Error("Rôle invalide");
  await tenantDb(ctx, async (db) => {
    // Même verrou que removeMember : le comptage des OWNER et la rétrogradation sont sérialisés.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.workspaceId} || ':membership'))`;
    const target = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } } });
    if (!target) return;
    // Rétrograder un OWNER (vers un rôle non OWNER) exige qu'il n'en soit pas le dernier.
    if (target.role === "OWNER") {
      const owners = await db.membership.count({ where: { workspaceId: ctx.workspaceId, role: "OWNER" } });
      if (owners <= 1) throw new Error("Impossible de rétrograder le dernier OWNER.");
    }
    await db.membership.update({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } }, data: { role } });
  });
  revalidatePath(adminPath(workspaceSlug, "/members"));
}

// Transfère la propriété à un autre membre (OWNER). Le nouveau OWNER reçoit le rôle OWNER ; l'ancien
// devient ADMIN (il ne peut plus supprimer l'espace, mais reste membre).
export async function transferOwnership(workspaceSlug: string | undefined, userId: string) {
  const session = await requireAction("workspace:transfer", workspaceSlug);
  const ctx = adminTenantContext(session);
  if (userId === session.userId) return { error: "Vous êtes déjà propriétaire." };
  await tenantDb(ctx, async (db) => {
    // Même verrou que removeMember/changeMemberRole : le transfert est sérialisé avec eux.
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.workspaceId} || ':membership'))`;
    const target = await db.membership.findUnique({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } } });
    if (!target) throw new Error("Membre introuvable.");
    await db.membership.update({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } }, data: { role: "OWNER" } });
    await db.membership.update({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: session.userId } }, data: { role: "ADMIN" } });
  });
  revalidatePath(adminPath(workspaceSlug, "/members"));
}

// --- Clés API (§12) --------------------------------------------------------------------------------

export async function createApiKey(workspaceSlug: string | undefined, _state: WorkspaceState, formData: FormData): Promise<WorkspaceState> {
  const session = await requireAction("api_keys:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const name = String(formData.get("name") ?? "").trim();
  const scopes = API_SCOPES.filter((scope) => formData.get(`scope:${scope}`) === "on");
  const expiresInDays = Number(String(formData.get("expiresInDays") ?? "0"));
  if (name.length < 2 || name.length > 80) return { error: "Le nom doit faire entre 2 et 80 caractères." };
  if (scopes.length === 0) return { error: "Choisissez au moins une portée." };

  const result = await tenantDb(ctx, async (db) => {
    const plan = planFor((await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true } })).planCode);
    const check = await assertCountableWithAlerts(db, { workspaceId: ctx.workspaceId, metric: "apiKeys", plan, blocking: getMode() === "saas" });
    if (!check.ok) return { error: `Limite de clés API atteinte (${check.limit}).` };
    const generated = generateApiKey();
    await db.apiKey.create({
      data: {
        workspaceId: ctx.workspaceId,
        name,
        prefix: generated.prefix,
        hash: generated.hash,
        scopes,
        createdById: session.userId,
        expiresAt: expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 24 * 3600_000) : null,
      },
    });
    // Trace (ADR 0001 §7) : la cible est le préfixe, qui signe ensuite les écritures faites par l'API.
    await db.auditLog.create({
      data: { workspaceId: ctx.workspaceId, actorType: "user", actorId: session.userId, action: "api_key.create", targetId: generated.prefix },
    });
    return { message: `Clé « ${name} » créée.`, secret: generated.secret };
  });
  if (!result.error) revalidateApiKeys(workspaceSlug);
  return result;
}

// Les clés d'un espace s'affichent sur son écran « Clés API » et dans « Mon compte ».
function revalidateApiKeys(workspaceSlug: string | undefined) {
  revalidatePath(adminPath(workspaceSlug, "/api-keys"));
  revalidatePath("/admin/account");
}

export async function revokeApiKey(workspaceSlug: string | undefined, keyId: string) {
  const session = await requireAction("api_keys:manage", workspaceSlug);
  await tenantDb(adminTenantContext(session), async (db) => {
    const key = await db.apiKey.update({ where: { id: keyId }, data: { revokedAt: new Date() }, select: { prefix: true } });
    await db.auditLog.create({
      data: { workspaceId: session.workspaceId, actorType: "user", actorId: session.userId, action: "api_key.revoke", targetId: key.prefix },
    });
  });
  revalidateApiKeys(workspaceSlug);
}

// --- Webhooks (§12) --------------------------------------------------------------------------------

export async function createWebhookEndpoint(workspaceSlug: string | undefined, _state: WorkspaceState, formData: FormData): Promise<WorkspaceState> {
  const session = await requireAction("webhooks:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const url = String(formData.get("url") ?? "").trim();
  const secret = String(formData.get("secret") ?? "").trim();
  const encryptionKey = process.env.TRAMEFORMS_ENCRYPTION_KEY;
  if (!encryptionKey) return { error: "TRAMEFORMS_ENCRYPTION_KEY manquant : impossible de chiffrer le secret du point de terminaison." };
  if (!secret || secret.length < 16) return { error: "Le secret doit faire au moins 16 caractères." };

  // Garde SSRF : en saas, une URL vers le réseau privé / la boucle locale / les métadonnées cloud est
  // refusée ; en self-hosted, le réseau interne (n8n) est autorisé.
  const ssrf = await checkSsrfUrl(url, { allowPrivate: getMode() !== "saas" });
  if (!ssrf.ok) return { error: ssrf.error };

  return tenantDb(ctx, async (db) => {
    const plan = planFor((await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true } })).planCode);
    const check = await assertCountableWithAlerts(db, { workspaceId: ctx.workspaceId, metric: "webhookEndpoints", plan, blocking: getMode() === "saas" });
    if (!check.ok) return { error: `Limite de points de terminaison atteinte (${check.limit}).` };
    await db.webhookEndpoint.create({
      data: { workspaceId: ctx.workspaceId, url, secretCiphertext: encryptSecret(secret, encryptionKey), enabled: true },
    });
    return { message: "Point de terminaison créé." };
  });
}

export async function setWebhookEnabled(workspaceSlug: string | undefined, endpointId: string, enabled: boolean) {
  const session = await requireAction("webhooks:manage", workspaceSlug);
  await tenantDb(adminTenantContext(session), (db) => db.webhookEndpoint.update({ where: { id: endpointId }, data: { enabled } }));
  revalidatePath(adminPath(workspaceSlug, "/webhooks"));
}

// Rotation du secret : le nouveau secret chiffré remplace l'ancien, conservé `previousCiphertext`
// jusqu'à `previousExpiresAt` pour que les livraisons en vol puissent encore être vérifiées.
export async function rotateWebhookSecret(workspaceSlug: string | undefined, endpointId: string, newSecret: string) {
  const session = await requireAction("webhooks:manage", workspaceSlug);
  const encryptionKey = process.env.TRAMEFORMS_ENCRYPTION_KEY;
  if (!encryptionKey) return { error: "TRAMEFORMS_ENCRYPTION_KEY manquant." };
  if (!newSecret || newSecret.length < 16) return { error: "Le secret doit faire au moins 16 caractères." };
  await tenantDb(adminTenantContext(session), async (db) => {
    const endpoint = await db.webhookEndpoint.findUniqueOrThrow({ where: { id: endpointId } });
    await db.webhookEndpoint.update({
      where: { id: endpointId },
      data: {
        secretCiphertext: encryptSecret(newSecret, encryptionKey),
        previousCiphertext: endpoint.secretCiphertext,
        previousExpiresAt: new Date(Date.now() + 24 * 3600_000),
      },
    });
  });
  revalidatePath(adminPath(workspaceSlug, "/webhooks"));
}

export async function deleteWebhookEndpoint(workspaceSlug: string | undefined, endpointId: string) {
  const session = await requireAction("webhooks:manage", workspaceSlug);
  try {
    await tenantDb(adminTenantContext(session), (db) => db.webhookEndpoint.delete({ where: { id: endpointId } }));
  } catch {
    // La FK `onDelete: Restrict` refuse la suppression d'un point encore désigné par des livraisons.
    return { error: "Impossible de supprimer un point de terminaison qui a des livraisons : désactivez-le." };
  }
  revalidatePath(adminPath(workspaceSlug, "/webhooks"));
}

// --- Domaines (§12, OWNER) -------------------------------------------------------------------------

export async function addDomain(workspaceSlug: string | undefined, _state: WorkspaceState, formData: FormData): Promise<WorkspaceState> {
  const session = await requireAction("domains:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const hostname = String(formData.get("hostname") ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(hostname)) {
    return { error: "Nom de domaine invalide (ex. formulaires.exemple.fr)." };
  }
  const verifyToken = `trameforms-verify=${randomBytes(24).toString("base64url")}`;
  try {
    await tenantDb(ctx, (db) =>
      db.workspaceDomain.create({ data: { workspaceId: ctx.workspaceId, hostname, verifyToken } }),
    );
  } catch {
    return { error: "Ce domaine est déjà enregistré (peut-être par un autre espace)." };
  }
  return { message: "Domaine ajouté.", secret: `_trameforms.${hostname}  TXT  ${verifyToken}` };
}

// Vérification du domaine par enregistrement TXT `_trameforms.<hôte>` : la valeur attendue est celle
// générée à l'ajout. La résolution DNS est réelle ; si l'opérateur n'a pas posé l'enregistrement,
// le domaine reste non vérifié (et ne résout jamais d'espace — ADR 0001 §5).
export async function verifyDomain(workspaceSlug: string | undefined, domainId: string) {
  const session = await requireAction("domains:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const domain = await tenantDb(ctx, (db) => db.workspaceDomain.findUnique({ where: { id: domainId } }));
  if (!domain) return { error: "Domaine introuvable." };
  try {
    const records = await resolveTxt(`_trameforms.${domain.hostname}`);
    const found = records.some((chunks) => chunks.join("") === domain.verifyToken);
    if (!found) return { error: "Enregistrement TXT absent ou différent. Vérifiez la valeur posée." };
    await tenantDb(ctx, (db) => db.workspaceDomain.update({ where: { id: domainId }, data: { verifiedAt: new Date() } }));
  } catch {
    return { error: "Enregistrement TXT introuvable (la propagation DNS peut prendre quelques minutes)." };
  }
  revalidatePath(adminPath(workspaceSlug, "/domains"));
}

export async function removeDomain(workspaceSlug: string | undefined, domainId: string) {
  const session = await requireAction("domains:manage", workspaceSlug);
  await tenantDb(adminTenantContext(session), (db) => db.workspaceDomain.delete({ where: { id: domainId } }));
  revalidatePath(adminPath(workspaceSlug, "/domains"));
}

// --- Plan et usage (§12) ---------------------------------------------------------------------------

export async function changePlan(workspaceSlug: string | undefined, planCode: string) {
  const session = await requireAction("plan:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  try {
    await tenantDb(ctx, (db) => new SimulatedBillingProvider(tenantBillingTx(db, ctx.workspaceId)).changePlan(ctx.workspaceId, planCode));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Plan non souscriptible." };
  }
  revalidatePath(adminPath(workspaceSlug, "/plan"));
}

export async function cancelSubscription(workspaceSlug: string | undefined) {
  const session = await requireAction("plan:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  await tenantDb(ctx, (db) => new SimulatedBillingProvider(tenantBillingTx(db, ctx.workspaceId)).cancel(ctx.workspaceId));
  revalidatePath(adminPath(workspaceSlug, "/plan"));
}

// --- Information des répondants (§12, §13.1) -------------------------------------------------------

export async function updatePrivacyNotice(workspaceSlug: string | undefined, _state: WorkspaceState, formData: FormData): Promise<WorkspaceState> {
  const session = await requireAction("privacy:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const controllerName = String(formData.get("controllerName") ?? "").trim() || null;
  const privacyNotice = String(formData.get("privacyNotice") ?? "").trim() || null;
  const privacyPolicyUrl = String(formData.get("privacyPolicyUrl") ?? "").trim() || null;
  const notice = { controllerName, privacyNotice, privacyPolicyUrl };
  const validation = validatePrivacyNotice(notice);
  if (!validation.ok) return { error: validation.errors[0] };
  await tenantDb(ctx, async (db) => {
    await db.workspace.update({
      where: { id: ctx.workspaceId },
      data: { controllerName, privacyNotice, privacyPolicyUrl },
    });
    // Preuve de la version de la notice (ADR 0001 §13.1) : l'entrée `workspace.notice` conserve
    // l'empreinte SHA-256 du triplet, que les soumissions citent dans `privacyNoticeHash`.
    await db.auditLog.create({
      data: {
        workspaceId: ctx.workspaceId,
        actorType: "user",
        actorId: session.userId,
        action: "workspace.notice",
        targetId: privacyNoticeHash(notice),
      },
    });
  });
  revalidatePath(adminPath(workspaceSlug, "/privacy"));
  return { message: "Information des répondants enregistrée." };
}

// --- Thème des formulaires (B4, Trameforms 2027 I2) -------------------------------------------------

// Thème de l'espace, appliqué à toutes ses pages publiques. La garde de contraste (parseTheme) est
// rejouée ici : l'aperçu du navigateur n'est qu'une aide. « reset » efface le thème enregistré, ce
// qui rend le défaut (Trameforms, ou la charte de l'instance pour l'espace historique).
export type ThemeState = { error?: string; message?: string; theme?: Theme } | undefined;

export async function updateWorkspaceTheme(
  workspaceSlug: string | undefined,
  formId: string,
  _state: ThemeState,
  formData: FormData,
): Promise<ThemeState> {
  const session = await requireAction("theme:manage", workspaceSlug);
  const ctx = adminTenantContext(session);
  const reset = formData.get("intent") === "reset";
  let saved: Theme | null = null;
  if (!reset) {
    const result = parseTheme(themeFromFormData(formData));
    if (!result.ok) return { error: result.error };
    saved = result.theme;
  }
  const workspace = await tenantDb(ctx, async (db) => {
    const updated = await db.workspace.update({
      where: { id: ctx.workspaceId },
      data: { theme: saved ?? Prisma.DbNull },
      select: { id: true, name: true, theme: true },
    });
    await db.auditLog.create({
      data: { workspaceId: ctx.workspaceId, actorType: "user", actorId: session.userId, action: "workspace.theme" },
    });
    return updated;
  });
  revalidatePath(adminPath(workspaceSlug, `/forms/${formId}`));
  return {
    theme: workspaceTheme(workspace.theme, workspace),
    message: reset
      ? "Thème par défaut rétabli pour toutes les pages publiques de l’espace."
      : "Thème enregistré pour toutes les pages publiques de l’espace.",
  };
}
