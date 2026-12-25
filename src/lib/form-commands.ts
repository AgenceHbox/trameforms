// Écritures sur les formulaires, communes à l'administration (actions serveur) et à l'API v1 : mêmes
// validations, mêmes gardes, mêmes messages. L'appelant a déjà vérifié qui agit (rôle ou portée de la
// clé) et fournit le client de `tenantDb` : chaque commande s'exécute dans SA transaction, une erreur
// levée annule tout. Aucune commande ne connaît la session, la requête ni la réponse.

import { Prisma } from "@/generated/prisma/client";
import { assertFormioSchema, EMPTY_SCHEMA, ensureDraft, publishDraft, saveDraftSchema } from "./drafts";
import { slugTakenMessage } from "./form-duplicate";
import { availableFormSlug, FORM_SLUG_PATTERN } from "./form-slug";
import type { Mode } from "./mode";
import { planFor } from "./plans/demo-plans";
import { isNoticeComplete } from "./privacy-notice";
import { assertCountableWithAlerts } from "./quota-alerts";
import { assertSaasCodeFree, newSchemaCode, SaasSchemaCodeError, SchemaTooDeepError } from "./schema-code";
import { normalizeSubmitLabels } from "./submit-label";
import type { TenantTx } from "./tenant/db";
import { humanizeMappingErrors, MAX_MAPPING_BYTES, parseMapping, tMappingFr, type Mapping } from "./twenty-mapping";

// Espace visé et mode d'exécution : un `TenantContext` convient.
export type CommandScope = { workspaceId: string; mode: Mode };

export type FormCommandCode =
  | "invalid_title"
  | "invalid_slug"
  | "invalid_mapping"
  | "invalid_schema"
  | "code_not_allowed"
  | "slug_taken"
  | "quota_exceeded"
  | "not_found"
  | "draft_id_required"
  | "notice_incomplete"
  | "not_published";

export class FormCommandError extends Error {
  constructor(readonly code: FormCommandCode, message: string) {
    super(message);
    this.name = "FormCommandError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

// Convertit les refus de schéma (code saas, imbrication démesurée) en erreur de commande, que l'API
// mappe en 422 et que l'admin rend à l'écran ; laisse passer les autres erreurs telles quelles.
function asFormCommandError(error: unknown): unknown {
  if (error instanceof SaasSchemaCodeError) return new FormCommandError("code_not_allowed", error.message);
  if (error instanceof SchemaTooDeepError) return new FormCommandError("invalid_schema", error.message);
  return error;
}

// En saas, aucun code exécutable n'est accepté dans un schéma, d'où qu'il vienne — même repris de la
// version remplacée (assertSaasCodeFree ne fait rien en self-hosted, comportement inchangé).
function assertSaasSchemaCode(schema: unknown, scope: CommandScope): void {
  try {
    assertSaasCodeFree(schema, scope.mode);
  } catch (error) {
    throw asFormCommandError(error);
  }
}

export function checkTitle(raw: string): string {
  const title = raw.trim();
  if (title.length < 2 || title.length > 120) {
    throw new FormCommandError("invalid_title", "Le titre doit faire entre 2 et 120 caractères.");
  }
  return title;
}

// Quota dénombrable « forms » (ADR 0001 §8.2) : verrou, comptage des formulaires non archivés et
// alertes de seuils, dans la transaction de l'écriture qui en ajoute un.
async function assertFormQuota(db: TenantTx, scope: CommandScope) {
  const { planCode } = await db.workspace.findUniqueOrThrow({ where: { id: scope.workspaceId }, select: { planCode: true } });
  const check = await assertCountableWithAlerts(db, {
    workspaceId: scope.workspaceId,
    metric: "forms",
    plan: planFor(planCode),
    blocking: scope.mode === "saas",
  });
  if (!check.ok) throw new FormCommandError("quota_exceeded", `Limite de formulaires atteinte (${check.limit}).`);
}

// En saas, rien n'est mis en ligne tant que l'information des répondants est incomplète (ADR 0001 §13.1).
async function assertNotice(db: TenantTx, scope: CommandScope) {
  if (scope.mode !== "saas") return;
  const workspace = await db.workspace.findUniqueOrThrow({
    where: { id: scope.workspaceId },
    select: { controllerName: true, privacyNotice: true, privacyPolicyUrl: true },
  });
  if (!isNoticeComplete(workspace)) {
    throw new FormCommandError("notice_incomplete", "Information des répondants incomplète : complétez-la avant de publier.");
  }
}

async function requireForm(db: TenantTx, formId: string) {
  const form = await db.form.findUnique({ where: { id: formId }, select: { id: true, status: true } });
  if (!form) throw new FormCommandError("not_found", "Formulaire introuvable.");
  return form;
}

// Crée un formulaire (toujours en brouillon) et sa version 1. Lien absent : proposé d'après le titre.
// Lien demandé et déjà pris : refus, jamais de réutilisation du formulaire existant.
export async function createFormWithDraft(
  db: TenantTx,
  scope: CommandScope,
  input: { title: string; slug?: string; schema?: unknown },
) {
  const title = checkTitle(input.title);
  const taken = async (slug: string) => Boolean(await db.form.findFirst({ where: { slug }, select: { id: true } }));
  const slug = input.slug?.trim() || (await availableFormSlug(title, taken));
  if (!FORM_SLUG_PATTERN.test(slug) || slug.length > 80) {
    throw new FormCommandError("invalid_slug", "Le lien doit contenir seulement des lettres minuscules, des chiffres et des tirets.");
  }
  const schema = input.schema ?? EMPTY_SCHEMA;
  assertFormioSchema(schema);
  assertSaasSchemaCode(schema, scope);
  await assertFormQuota(db, scope);
  if (await taken(slug)) throw new FormCommandError("slug_taken", slugTakenMessage(slug));
  let form;
  try {
    form = await db.form.create({ data: { slug, title, workspaceId: scope.workspaceId } });
  } catch (error) {
    // Création concurrente du même lien : l'unicité (workspaceId, slug) a tranché.
    if (isUniqueViolation(error)) throw new FormCommandError("slug_taken", slugTakenMessage(slug));
    throw error;
  }
  // Version créée par un appel séparé : la couche à tenant refuse les écritures imbriquées.
  const draft = await db.formVersion.create({
    data: {
      formId: form.id,
      version: 1,
      schema: normalizeSubmitLabels(schema) as Prisma.InputJsonValue,
      workspaceId: scope.workspaceId,
    },
  });
  return { form, draft };
}

// Le lien public ne change jamais : il fait partie des adresses déjà diffusées.
export async function renameForm(db: TenantTx, formId: string, rawTitle: string) {
  const title = checkTitle(rawTitle);
  await requireForm(db, formId);
  return db.form.update({ where: { id: formId }, data: { title } });
}

// Verrou de ligne jusqu'à la fin de la transaction : à prendre AVANT de regarder si un brouillon
// existe, sinon deux ouvertures simultanées décident sur le même état et la seconde écrase la première.
// NO KEY UPDATE laisse passer les soumissions, qui ne font que citer le formulaire.
async function lockForm(db: TenantTx, scope: CommandScope, formId: string) {
  await db.$queryRaw`SELECT "id" FROM "Form" WHERE "workspaceId" = ${scope.workspaceId} AND "id" = ${formId} FOR NO KEY UPDATE`;
  return requireForm(db, formId);
}

// Ouvre le brouillon (copie de la dernière version s'il n'existe pas).
export async function openFormDraft(db: TenantTx, scope: CommandScope, formId: string) {
  await lockForm(db, scope, formId);
  return ensureDraft(db, formId, scope.workspaceId);
}

// Refuse tout code absent du schéma remplacé (voir schema-code.ts). Réservé aux schémas de l'API.
export function assertNoNewCode(schema: unknown, replaced?: unknown) {
  let keys: string[];
  try {
    keys = newSchemaCode(schema, replaced);
  } catch (error) {
    if (error instanceof SchemaTooDeepError) throw new FormCommandError("invalid_schema", error.message);
    throw error;
  }
  if (keys.length > 0) {
    throw new FormCommandError(
      "code_not_allowed",
      `Le schéma ajoute du code exécutable (${keys.map((key) => key || "texte").join(", ")}) : cela n'est possible que depuis l'éditeur.`,
    );
  }
}

// Enregistre un schéma reçu par l'API. Sans `draftId`, un brouillon est ouvert ; s'il en existe déjà
// un, son identifiant est exigé : l'appelant doit avoir lu ce qu'il remplace (peut-être un travail en
// cours dans l'éditeur). Une version publiée n'est jamais réécrite (saveDraftSchema).
export async function saveFormDraft(
  db: TenantTx,
  scope: CommandScope,
  formId: string,
  input: { schema: unknown; draftId?: string },
) {
  await lockForm(db, scope, formId);
  let draftId = input.draftId;
  if (!draftId) {
    if (await db.formVersion.findFirst({ where: { formId, publishedAt: null }, select: { id: true } })) {
      throw new FormCommandError("draft_id_required", "Un brouillon existe déjà : lisez-le, puis indiquez son draftId pour le remplacer.");
    }
    draftId = (await ensureDraft(db, formId, scope.workspaceId)).id;
  }
  const replaced = await db.formVersion.findFirst({ where: { id: draftId, formId }, select: { schema: true } });
  // En saas, TOUT code est refusé, même repris du schéma remplacé ; en self-hosted, seul le code
  // nouveau l'est (assertNoNewCode) — le code posé depuis l'éditeur y reste possible.
  if (scope.mode === "saas") assertSaasSchemaCode(input.schema, scope);
  else assertNoNewCode(input.schema, replaced?.schema);
  await saveDraftSchema(db, formId, draftId, input.schema, scope.mode);
  return db.formVersion.findUniqueOrThrow({ where: { id: draftId } });
}

// Publie le brouillon désigné : la version est figée. Un formulaire archivé redevient actif, il
// compte donc à nouveau dans le quota. En saas, un brouillon qui porte du code (version déjà en
// base) n'est jamais publié : le refus de publishDraft est converti en erreur de commande.
export async function publishFormDraft(db: TenantTx, scope: CommandScope, formId: string, draftId: string) {
  const form = await requireForm(db, formId);
  await assertNotice(db, scope);
  if (form.status === "ARCHIVED") await assertFormQuota(db, scope);
  try {
    return await publishDraft(db, formId, draftId, undefined, undefined, scope.mode);
  } catch (error) {
    throw asFormCommandError(error);
  }
}

// Archive : la page publique répond 404, versions et réponses sont conservées.
export async function archiveForm(db: TenantTx, formId: string) {
  await requireForm(db, formId);
  await db.form.update({ where: { id: formId }, data: { status: "ARCHIVED" } });
}

// Réactive un formulaire archivé : en ligne s'il a une version publiée, sinon en brouillon. Sans effet
// sur un formulaire actif. Mêmes gardes que la publication. En saas, la version publiée remise en
// ligne (restauration) ne doit pas porter de code : c'est elle qui serait servie telle quelle.
export async function reactivateForm(db: TenantTx, scope: CommandScope, formId: string): Promise<"PUBLISHED" | "DRAFT"> {
  const form = await requireForm(db, formId);
  if (form.status !== "ARCHIVED") return form.status;
  const published = await db.formVersion.findFirst({
    where: { formId, publishedAt: { not: null } },
    orderBy: { version: "desc" },
    select: { id: true, schema: true },
  });
  if (published) {
    await assertNotice(db, scope);
    assertSaasSchemaCode(published.schema, scope);
  }
  await assertFormQuota(db, scope);
  const status = published ? "PUBLISHED" : "DRAFT";
  await db.form.update({ where: { id: formId }, data: { status } });
  return status;
}

// Correspondances vers Twenty (plan d'interface D1 / M2). Réglage du formulaire, pas une version : il
// change sans republier. La validation est celle de l'app Twenty (`parseMapping`). Mapping vide : la
// colonne est remise à NULL et l'app Twenty retombe sur son mapping de secours.
export async function saveFormMapping(db: TenantTx, formId: string, raw: string): Promise<{ mapping: Mapping | null; revision: number }> {
  if (new TextEncoder().encode(raw).length > MAX_MAPPING_BYTES) {
    throw new FormCommandError("invalid_mapping", "Les correspondances dépassent la taille maximale (50 Ko).");
  }
  const parsed = parseMapping(raw);
  if (parsed.errors.length) throw new FormCommandError("invalid_mapping", humanizeMappingErrors(tMappingFr, parsed.errors).join(" "));
  await requireForm(db, formId);
  const form = await db.form.update({
    where: { id: formId },
    data: { crmMapping: parsed.mapping ?? Prisma.DbNull, crmMappingRevision: { increment: 1 } },
  });
  return { mapping: parsed.mapping, revision: form.crmMappingRevision };
}

// Remet une livraison échouée dans la file : le prochain passage du cron la rejoue avec la même clé
// d'idempotence. Faux si elle n'est pas (ou plus) en échec : deux demandes ne la rejouent qu'une fois.
export async function retryFailedDelivery(db: TenantTx, where: Prisma.DeliveryWhereInput): Promise<boolean> {
  const { count } = await db.delivery.updateMany({
    where: { ...where, status: "FAILED" },
    data: { status: "PENDING", nextAttemptAt: new Date(), replaysAt: { push: new Date() }, lastError: null },
  });
  return count > 0;
}
