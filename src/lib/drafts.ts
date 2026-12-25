// Cycle brouillon/publication des formulaires.
//
// Règles :
// - au plus UN brouillon (FormVersion.publishedAt nul) par formulaire — index unique partiel
//   « FormVersion_single_draft » posé par la migration 20261203000000_admin_drafts ;
// - une version publiée est FIGÉE : aucune écriture de schéma ne vise une ligne publiée (tous les
//   updateMany filtrent `publishedAt: null`, l'immutabilité tient même en cas d'appel concurrent) ;
// - chaque publication crée une nouvelle FormVersion, jamais de réécriture ;
// - aucun écrasement implicite : une mise à jour de réglages ne touche que les champs fournis ;
// - toute publication (admin ou script) épingle les widgets sur la version courante du registre
//   (ADR 0002) : c'est le seul endroit où le schéma d'une version reçoit sa référence de widget.
//
// Les DEUX chemins de publication passent par ici : publishDraft (admin) et publishSchema
// (scripts/publish-form.ts, import). Tous deux épinglent avec pinSchemaWidgets.

import type { Prisma } from "@/generated/prisma/client";
import type { FormioSchema } from "./jotform/import";
import { getMode, type Mode } from "./mode";
import { assertSaasCodeFree } from "./schema-code";
import { DEFAULT_WORKSPACE_ID } from "./tenant/types";
import { isStaticLibraryComponent } from "./widgets/library";
import { activeLibraryWidgets } from "./widgets/library-store";
import { pinSchemaWidgets } from "./widgets/pinning";
import type { RegisteredWidget } from "./widgets/registry";
import { normalizeSubmitLabels } from "./submit-label";
import { presentationError } from "./presentation";

export const EMPTY_SCHEMA = { display: "form", components: [] } as const;

export class NoDraftError extends Error {
  constructor() {
    super("Aucun brouillon : publiez d'abord une nouvelle version ou créez un brouillon.");
    this.name = "NoDraftError";
  }
}

// Le brouillon visé (celui affiché dans l'onglet) n'est plus le brouillon courant : il a été
// publié ou n'existe plus. On refuse plutôt que d'écrire ou publier son successeur.
export class StaleDraftError extends Error {
  constructor() {
    super("Ce brouillon a déjà été publié ou remplacé depuis l'ouverture de la page : rechargez-la avant de continuer.");
    this.name = "StaleDraftError";
  }
}

export class InvalidSchemaError extends Error {
  constructor(detail: string) {
    super(`Schéma Formio invalide : ${detail}`);
    this.name = "InvalidSchemaError";
  }
}

export class EmptyDraftError extends Error {
  constructor() {
    super("Ajoutez au moins une question avant de publier.");
    this.name = "EmptyDraftError";
  }
}

// Composants Form.io qui ne posent pas de question (mise en page, contenu, actions).
const NON_QUESTION_TYPES = new Set([
  "button", "hidden", "htmlelement", "content", "panel", "columns", "table", "tabs", "tab",
  "well", "fieldset", "container", "datagrid", "editgrid", "form", "wizard", "day-layout",
]);

// Parcours générique : descend dans tout tableau/objet imbriqué (components, columns[].components,
// rows[][].components…). Une question = un composant avec `input: true`, ou un composant typé
// avec une clé qui n'est pas de la mise en page (widgets personnalisés non marqués input).
export function countQuestions(schema: unknown): number {
  if (!schema || typeof schema !== "object") return 0;
  if (Array.isArray(schema)) return schema.reduce<number>((total, item) => total + countQuestions(item), 0);
  const item = schema as { input?: unknown; type?: unknown; key?: unknown };
  const type = typeof item.type === "string" ? item.type : "";
  const isQuestion =
    type !== "button" &&
    type !== "hidden" &&
    !isStaticLibraryComponent(item) &&
    (item.input === true || (type !== "" && typeof item.key === "string" && !NON_QUESTION_TYPES.has(type)));
  const nested = Object.values(schema).reduce<number>(
    (total, value) => total + (value && typeof value === "object" ? countQuestions(value) : 0),
    0,
  );
  return (isQuestion ? 1 : 0) + nested;
}

// Garde-fou minimal avant d'écrire un schéma venu du navigateur ou d'un fichier.
export function assertFormioSchema(schema: unknown): asserts schema is { display: string; components: unknown[] } {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    throw new InvalidSchemaError("objet attendu");
  }
  const { display, components } = schema as Record<string, unknown>;
  if (display !== "form" && display !== "wizard") {
    throw new InvalidSchemaError('« display » doit valoir "form" ou "wizard"');
  }
  if (!Array.isArray(components)) {
    throw new InvalidSchemaError("« components » doit être un tableau");
  }
  // Mode de présentation (I5) : il fait partie du schéma, donc de la version figée.
  const presentation = presentationError(schema);
  if (presentation) throw new InvalidSchemaError(presentation);
}

// Brouillon du formulaire ; s'il n'existe pas, il est créé en copiant la dernière version
// (publiée ou non) — une copie, jamais un lien : la version d'origine reste figée.
export async function ensureDraft(db: Prisma.TransactionClient, formId: string, workspaceId: string = DEFAULT_WORKSPACE_ID) {
  const existing = await db.formVersion.findFirst({ where: { formId, publishedAt: null } });
  if (existing) return existing;
  const last = await db.formVersion.findFirst({ where: { formId }, orderBy: { version: "desc" } });
  try {
    // La copie est normalisée dès l'ouverture : un brouillon repris d'une ancienne version encore
    // stockée avec « Submit » s'affiche en « Envoyer » sans attendre un réenregistrement (B2).
    return await db.formVersion.create({
      data: {
        formId,
        workspaceId,
        version: (last?.version ?? 0) + 1,
        schema: normalizeSubmitLabels(last?.schema ?? EMPTY_SCHEMA) as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    // Course entre deux ouvertures : l'index unique partiel a tranché, on relit le brouillon.
    if ((error as { code?: string }).code === "P2002") {
      const draft = await db.formVersion.findFirst({ where: { formId, publishedAt: null } });
      if (draft) return draft;
    }
    throw error;
  }
}

// Brouillon introuvable sous cet identifiant : NoDraftError s'il n'y a aucun brouillon ouvert,
// StaleDraftError si un autre brouillon (son successeur) l'a remplacé ou s'il a été publié.
async function missingDraftError(db: Pick<Prisma.TransactionClient, "formVersion">, formId: string, draftId: string) {
  const target = await db.formVersion.findFirst({ where: { id: draftId, formId } });
  if (target) return new StaleDraftError();
  const current = await db.formVersion.findFirst({ where: { formId, publishedAt: null } });
  return current ? new StaleDraftError() : new NoDraftError();
}

// Enregistre le schéma du brouillon AFFICHÉ (draftId), jamais « le brouillon courant » : un onglet
// resté ouvert sur un brouillon depuis publié ne peut pas écraser son successeur. Le filtre
// `id + formId + publishedAt: null` fait partie de l'écriture elle-même. En saas, tout code
// exécutable est refusé (assertSaasCodeFree) — l'éditeur comme l'API.
export async function saveDraftSchema(db: Prisma.TransactionClient, formId: string, draftId: string, schema: unknown, mode: Mode = getMode()) {
  assertFormioSchema(schema);
  assertSaasCodeFree(schema, mode);
  const normalized = normalizeSubmitLabels(schema);
  const { count } = await db.formVersion.updateMany({
    where: { id: draftId, formId, publishedAt: null },
    data: { schema: normalized as Prisma.InputJsonValue },
  });
  if (count === 0) throw await missingDraftError(db, formId, draftId);
}

// Publie le brouillon affiché (draftId) : la version est figée (publishedAt posé de façon
// atomique — un second appel concurrent ou répété trouve count = 0 et échoue) et le formulaire
// devient visible. Les écritures sont dans UNE transaction : si la mise à jour du statut échoue,
// la version n'est pas figée et la publication peut être relancée.
//
// Épinglage des widgets (ADR 0002) : publier, c'est adopter la version courante du registre. Le
// schéma est réécrit une dernière fois — uniquement tant que la version n'est pas publiée
// (le filtre `publishedAt: null` fait partie de l'écriture) —, en même temps que publishedAt est
// posé, dans la même transaction. Un registre invalide refuse la publication sans rien écrire.
// `registry` : registre des widgets (injecté par les tests) ; par défaut celui de l'instance.
// `mode` : celui de l'instance par défaut ; en saas, un brouillon qui porte du code (version déjà
// en base, posé avant la garde) n'est jamais publié.
export async function publishDraft(
  db: Prisma.TransactionClient,
  formId: string,
  draftId: string,
  now = new Date(),
  registry?: RegisteredWidget[],
  mode: Mode = getMode(),
) {
  return db.$transaction(async (tx) => {
    const draft = await tx.formVersion.findFirst({ where: { id: draftId, formId, publishedAt: null } });
    if (!draft) throw await missingDraftError(tx, formId, draftId);
    assertSaasCodeFree(draft.schema, mode);
    if (countQuestions(draft.schema) === 0) throw new EmptyDraftError();
    // La page publique sert la version publiée de plus haut numéro. Si une version a été publiée
    // depuis l'ouverture du brouillon (script publish-form.ts), le brouillon prend le numéro
    // suivant, sinon sa publication resterait invisible. Renuméroter n'est permis que tant que la
    // version n'est pas publiée ; l'unicité (formId, version) tranche une éventuelle course.
    const last = await tx.formVersion.findFirst({ where: { formId }, orderBy: { version: "desc" } });
    const version = last && last.version > draft.version ? last.version + 1 : draft.version;
    // Normalisé avant la fige : un brouillon hérité jamais réenregistré ne publie pas « Submit ».
    const library = await activeLibraryWidgets(tx, draft.workspaceId, draft.schema as FormioSchema);
    const schema = pinSchemaWidgets(normalizeSubmitLabels(draft.schema as FormioSchema), registry, library);
    const { count } = await tx.formVersion.updateMany({
      where: { id: draft.id, formId, publishedAt: null },
      data: { publishedAt: now, version, schema: schema as Prisma.InputJsonValue },
    });
    if (count === 0) throw new StaleDraftError();
    await tx.form.update({ where: { id: formId }, data: { status: "PUBLISHED" } });
    return { ...draft, schema, version, publishedAt: now };
  });
}

// Réglages posés à la publication par script/import. `undefined` = champ non fourni : la valeur
// existante est conservée (c'est ce qui interdisait avant tout écrasement implicite par upsert).
export type PublishSettings = {
  slug: string;
  title: string;
  webhookUrl?: string;
  thankYouUrl?: string;
  legacyFormId?: string;
  // Fermeture / limite de réponses (réglages, pas une FormVersion) : `undefined` = conservé.
  closeAt?: Date;
  maxSubmissions?: number;
  closedMessage?: string;
  workspaceId?: string; // espace de rattachement (défaut : espace `default`)
  // Crée le formulaire en BROUILLON : statut DRAFT (jamais servi publiquement) et schéma écrit
  // dans un brouillon (FormVersion.publishedAt nul), pas dans une version figée. Sur un formulaire
  // existant, remplace le brouillon courant ou en ouvre un nouveau si aucune version n'est publiée.
  draft?: boolean;
};

// Publie un schéma importé comme NOUVELLE version figée (ou le dépose en brouillon avec
// `draft: true`, sans publication publique). Le formulaire est créé s'il n'existe pas ; sinon
// seuls les champs explicitement fournis sont mis à jour. Comme depuis l'admin (publishDraft),
// chaque widget est épinglé sur la version courante du registre (ADR 0002) — sauf en brouillon,
// où l'épinglage attend la publication : une référence copiée d'un ancien schéma est remplacée.
// `registry` : registre injecté par les tests ; par défaut celui de l'instance, et un registre
// invalide refuse avant toute écriture. `mode` : celui de l'instance par défaut ; en saas, un
// schéma importé qui porte du code est refusé (assertSaasCodeFree).
export async function publishSchema(
  db: Prisma.TransactionClient,
  settings: PublishSettings,
  schema: unknown,
  now = new Date(),
  registry?: RegisteredWidget[],
  forceExisting = false,
  mode: Mode = getMode(),
) {
  assertFormioSchema(schema);
  assertSaasCodeFree(schema, mode);
  const { slug, title, webhookUrl, thankYouUrl, legacyFormId, closeAt, maxSubmissions, closedMessage, workspaceId = DEFAULT_WORKSPACE_ID, draft = false } = settings;
  // Le brouillon importe le schéma normalisé (libellé d'envoi en français) ; l'épinglage des
  // widgets est posé au moment de la publication (publishDraft), comme depuis l'admin.
  const normalized = normalizeSubmitLabels(schema as FormioSchema);
  const publie = draft ? normalized : pinSchemaWidgets(normalized, registry, await activeLibraryWidgets(db, workspaceId, normalized));
  const status = draft ? "DRAFT" : "PUBLISHED";

  const existing = await db.form.findFirst({ where: { workspaceId, slug } });
  if (existing && !forceExisting && !draft) {
    throw new Error(`Le lien « ${slug} » existe déjà. Utilisez --force pour publier une nouvelle version.`);
  }
  const explicit: Prisma.FormUncheckedUpdateInput = { title, status };
  if (webhookUrl !== undefined) explicit.webhookUrl = webhookUrl;
  if (thankYouUrl !== undefined) explicit.thankYouUrl = thankYouUrl;
  if (legacyFormId !== undefined) {
    explicit.legacyFormId = legacyFormId;
    explicit.payloadFormat = "JOTFORM_COMPAT";
  }
  if (closeAt !== undefined) explicit.closeAt = closeAt;
  if (maxSubmissions !== undefined) explicit.maxSubmissions = maxSubmissions;
  if (closedMessage !== undefined) explicit.closedMessage = closedMessage;
  const form = existing
    ? await db.form.update({ where: { id: existing.id }, data: explicit })
    : await db.form.create({
        data: {
          slug,
          title,
          workspaceId,
          status,
          webhookUrl: webhookUrl ?? null,
          thankYouUrl: thankYouUrl ?? null,
          legacyFormId: legacyFormId ?? null,
          payloadFormat: legacyFormId ? "JOTFORM_COMPAT" : "NATIVE",
          closeAt: closeAt ?? null,
          maxSubmissions: maxSubmissions ?? null,
          closedMessage: closedMessage ?? null,
        },
      });

  if (draft) {
    const current = await db.formVersion.findFirst({
      where: { formId: form.id, publishedAt: null },
      orderBy: { version: "desc" },
    });
    if (current) {
      await db.formVersion.updateMany({
        where: { id: current.id, formId: form.id, publishedAt: null },
        data: { schema: publie as Prisma.InputJsonValue },
      });
      const version = await db.formVersion.findFirst({ where: { id: current.id } });
      return { form, version: version!, created: !existing };
    }
  }

  const last = await db.formVersion.findFirst({ where: { formId: form.id }, orderBy: { version: "desc" } });
  const version = await db.formVersion.create({
    data: {
      formId: form.id,
      workspaceId,
      version: (last?.version ?? 0) + 1,
      schema: publie as Prisma.InputJsonValue,
      publishedAt: draft ? null : now,
    },
  });
  return { form, version, created: !existing };
}
