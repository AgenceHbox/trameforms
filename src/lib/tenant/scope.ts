// Logique pure d'isolation par espace : ajout de la clause `workspaceId` aux lectures/écritures et
// refus des écritures croisées. Ces fonctions sont le cœur testable de `src/lib/tenant/db.ts` ; elles
// ne dépendent ni de Prisma ni de la base, et sont unitairement vérifiées.

import type { TenantContext } from "./types";

// Modèles porteurs d'un espace (ADR 0001 §6.1). Leur accès passe par la couche à tenant ; le client
// brut `db` leur est interdit hors de `src/lib/tenant/`, des migrations et du cron (règle ESLint).
export const TENANT_MODELS = new Set([
  "Form",
  "FormVersion",
  "Submission",
  "Attachment",
  "Delivery",
  "FormVisit",
  "ApiKey",
  "WebhookEndpoint",
  "UsageCounter",
  "AuditLog",
  "Invitation",
  "WorkspaceDomain",
  "Widget",
  "WidgetVersion",
]);

// Relations enfants qui sont elles-mêmes des modèles à tenant (relations « create nested » du schéma).
// Une écriture imbriquée (ex. `Form.create({ data: { versions: { create: […] } } })`) contournerait le
// scoping : l'enfant n'hériterait pas de `workspaceId`. En M1, la couche refuse ces écritures — l'enfant
// doit être créé par un appel séparé, scopé. Le scoping récursif (ou les contraintes composites de M2)
// les rendra possibles plus tard.
export const TENANT_CHILDREN: Readonly<Record<string, readonly string[]>> = {
  Form: ["versions", "submissions", "attachments", "visits"],
  FormVersion: ["submissions"],
  Submission: ["attachments", "deliveries"],
  Widget: ["versions"],
};

// Relations parentes (belongs-to) des modèles à tenant : tant que les clés étrangères composites ne
// sont pas posées (M2), un rattachement imbriqué (`connect`, `connectOrCreate` ou `create`) relierait
// la ligne à un parent d'un AUTRE espace sans que la base le refuse (la FK simple `formId` ne vérifie
// pas l'espace). La couche refuse donc ces clés : le code doit passer par l'identifiant scalaire
// (`formId`, `formVersionId`, `submissionId`), que la clé composite `(workspaceId, id)` de M2 vérifiera.
export const TENANT_PARENT_RELATIONS: Readonly<Record<string, readonly string[]>> = {
  FormVersion: ["form"],
  Submission: ["form", "formVersion"],
  Attachment: ["form", "submission"],
  Delivery: ["submission"],
  FormVisit: ["form"],
  WidgetVersion: ["widget"],
};

// Une écriture qui désigne un autre espace que celui de la requête est un accès croisé : la
// contrainte composite en base (M2) le refuserait ; la couche applicative le refuse d'abord.
export class CrossTenantWriteError extends Error {
  constructor(readonly model: string, readonly expected: string, readonly got: string) {
    super(`Écriture refusée sur ${model} : workspaceId = ${got} (espace de la requête : ${expected})`);
    this.name = "CrossTenantWriteError";
  }
}

// Écriture imbriquée vers un modèle à tenant, non scopable en M1.
export class NestedTenantWriteError extends Error {
  constructor(readonly model: string, readonly relation: string) {
    super(`Écriture imbriquée refusée : ${model}.${relation} doit être créé par un appel séparé (scoping d'espace)`);
    this.name = "NestedTenantWriteError";
  }
}

// Rattachement imbriqué à un parent (ou à l'espace) d'un modèle à tenant : refusé tant que les FK
// composites ne sont pas posées. La FK simple ne garantissant pas l'espace, seule la clé composite
// `(workspaceId, id)` (M2) rendra ce rattachement vérifiable ; en attendant, on exige l'identifiant
// scalaire, vérifié à terme par la base.
export class CrossTenantRelationError extends Error {
  constructor(readonly model: string, readonly relation: string) {
    super(
      `Rattachement imbriqué refusé : ${model}.${relation} doit être fourni par l'identifiant scalaire (les FK composites n'existent pas encore)`,
    );
    this.name = "CrossTenantRelationError";
  }
}

// Refuse les écritures imbriquées sur un modèle à tenant :
// - vers un enfant à tenant (elles ne porteraient pas l'espace de la requête) ;
// - vers une relation parente (elle relierait à un parent d'un autre espace, non vérifiable en M1) ;
// - vers la relation `workspace` (elle rattacherait la ligne à un espace différent de celui de la
//   requête ; le scoping impose `workspaceId`, jamais la relation).
// Ne regarde que les clés de relation connues (jamais les champs `Json`, qui peuvent contenir
// n'importe quelle valeur fournie par le client).
export function assertNoNestedTenantWrites(model: string, data: unknown): void {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return;
  const d = data as Record<string, unknown>;
  for (const key of TENANT_CHILDREN[model] ?? []) {
    if (d[key] !== undefined) throw new NestedTenantWriteError(model, key);
  }
  for (const key of TENANT_PARENT_RELATIONS[model] ?? []) {
    if (d[key] !== undefined) throw new CrossTenantRelationError(model, key);
  }
  // Relation `workspace` refusée sur tout modèle à tenant, qu'il la porte déjà (modèles nouveaux) ou
  // qu'il l'acquière en M2/M3 (Form, FormVersion, Submission, Attachment, Delivery) : l'espace ne
  // s'impose jamais par la relation, seulement par `workspaceId`.
  if (d.workspace !== undefined) throw new CrossTenantRelationError(model, "workspace");
}

// Ajoute la clause d'espace à un `where` (lecture, mise à jour, suppression, comptage). Un
// `findUnique({ where: { id } })` devient ainsi `{ id, workspaceId }` : un identifiant d'un autre
// espace répond « introuvable » au lieu de fuir.
export function scopedWhere(ctx: TenantContext, where: unknown): Record<string, unknown> {
  const w = (where ?? {}) as Record<string, unknown>;
  return { ...w, workspaceId: ctx.workspaceId };
}

// Données de création : l'espace est imposé ; une valeur différente est refusée. `null` est remplacé
// par l'espace de la requête (une création ne peut pas naître hors de son espace). Accepte aussi un
// tableau (cas `createMany`).
export function scopedCreate(ctx: TenantContext, data: unknown): Record<string, unknown> {
  if (Array.isArray(data)) {
    return data.map((item) => scopedCreate(ctx, item)) as unknown as Record<string, unknown>;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.workspaceId !== undefined && d.workspaceId !== null && d.workspaceId !== ctx.workspaceId) {
    throw new CrossTenantWriteError("create", ctx.workspaceId, String(d.workspaceId));
  }
  return { ...d, workspaceId: ctx.workspaceId };
}

// Données de mise à jour : interdire de déplacer une ligne vers un autre espace, y compris de la
// détacher (`workspaceId: null` est refusé). `workspaceId` absent n'est pas injecté (immutabilité gérée
// en base, M2) ; la clé d'espace d'une ligne existante ne change jamais par une mise à jour.
export function scopedUpdateData(ctx: TenantContext, data: unknown): Record<string, unknown> {
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.workspaceId !== undefined && d.workspaceId !== ctx.workspaceId) {
    throw new CrossTenantWriteError("update", ctx.workspaceId, String(d.workspaceId));
  }
  return d;
}

const READ_PREFIX = /^(find|count|aggregate|groupBy)/;

// Routage pur d'une opération Prisma sur un modèle à tenant : applique le scoping selon l'opération.
// Extraite de `db.ts` pour être testable sans client Prisma. `upsert` est traité séparément : ses
// champs `create` et `update` sont scopés, pas un `data` (qui n'existe pas pour `upsert`).
export function scopedArgs(model: string, operation: string, args: Record<string, unknown>, ctx: TenantContext): void {
  if (!TENANT_MODELS.has(model)) return;

  if (operation === "upsert") {
    assertNoNestedTenantWrites(model, args.create);
    assertNoNestedTenantWrites(model, args.update);
    if (args.where !== undefined) args.where = scopedWhere(ctx, args.where);
    if (args.create !== undefined) args.create = scopedCreate(ctx, args.create);
    if (args.update !== undefined) args.update = scopedUpdateData(ctx, args.update);
    return;
  }

  if (operation.startsWith("create")) {
    if (args.data !== undefined) {
      assertNoNestedTenantWrites(model, args.data);
      args.data = scopedCreate(ctx, args.data);
    }
    return;
  }

  if (READ_PREFIX.test(operation)) {
    if (args.where !== undefined) args.where = scopedWhere(ctx, args.where);
    return;
  }

  // update / updateMany / delete / deleteMany : filtre scopé + interdiction de déplacer/détacher.
  if (args.where !== undefined) args.where = scopedWhere(ctx, args.where);
  if (args.data !== undefined) {
    assertNoNestedTenantWrites(model, args.data);
    args.data = scopedUpdateData(ctx, args.data);
  }
}
