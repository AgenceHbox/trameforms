// Lecture publique des formulaires. Le client est injecté (un `TenantTx` scopé de `tenantDb`) :
// la clause `workspaceId` est posée par la couche applicative, la RLS par `app.workspace_id` — le
// module ne connaît pas l'espace, il ne peut pas fuir.

import type { Prisma } from "@/generated/prisma/client";

export type FormReader = Pick<Prisma.TransactionClient, "form">;

// Dernière version publiée d'un formulaire actif de l'espace du client, ou null. Le slug n'est plus
// unique globalement (ADR 0001 §4) : l'espace vient du scope du client injecté. Le comptage des
// soumissions (`_count.submissions`) sert à déterminer la fermeture par quota de réponses.
export async function getPublishedForm(db: FormReader, slug: string) {
  const form = await db.form.findFirst({
    where: { slug },
    include: {
      versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1 },
      _count: { select: { submissions: true } },
    },
  });
  if (!form || form.status !== "PUBLISHED" || form.versions.length === 0) return null;
  return { form, version: form.versions[0] };
}

// --- Fermeture et limite de réponses (réglages, pas une FormVersion) ----------------------------
// Ces réglages vivent sur `Form` (comme `thankYouUrl`) : les modifier ne crée jamais de FormVersion.

export type FormCloseReason = "date" | "limit";

// Message affiché par défaut quand un formulaire est fermé sans message personnalisé.
export const CLOSED_DEFAULT_MESSAGE = "Ce formulaire est fermé.";

// Formulaire fermé (date passée ou quota de réponses atteint) : levée DANS la transaction de création
// d'une soumission, pour que la transaction soit annulée (rien n'est créé) et mappée en 410.
export class FormClosedError extends Error {
  constructor() {
    super("Formulaire fermé.");
    this.name = "FormClosedError";
  }
}

// État de fermeture d'un formulaire. `submissionCount` = réponses déjà enregistrées (réglages sans
// limite ou sans date → `closed: false`, le rendu reste identique à aujourd'hui).
export function formClosure(
  form: { closeAt: Date | null; maxSubmissions: number | null },
  submissionCount: number,
  now = new Date(),
): { closed: boolean; reason: FormCloseReason | null } {
  if (form.closeAt !== null && form.closeAt.getTime() <= now.getTime()) return { closed: true, reason: "date" };
  if (form.maxSubmissions !== null && submissionCount >= form.maxSubmissions) return { closed: true, reason: "limit" };
  return { closed: false, reason: null };
}

// Message affiché à la place du formulaire : le texte du réglage (jamais interprété comme HTML —
// il est rendu comme nœud de texte), sinon le message neutre par défaut.
export function closedMessage(form: { closedMessage: string | null }): string {
  const message = form.closedMessage?.trim();
  return message ? message : CLOSED_DEFAULT_MESSAGE;
}

// Client SQL minimal (mêmes méthodes que celles utilisées par la couche de quotas).
export type SqlClient = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
};

// Garde atomique de la limite de réponses : verrou consultatif transactionnel puis comptage, DANS la
// transaction qui crée la soumission (même principe que les quotas dénombrables de
// src/lib/tenant/quotas-sql.ts). Deux soumissions concurrentes ne dépassent jamais `maxSubmissions` :
// la limite atteinte lève `FormClosedError`, la transaction est annulée, aucune ligne n'est créée.
export async function assertWithinSubmissionLimit(
  tx: SqlClient,
  args: { workspaceId: string; formId: string; maxSubmissions: number },
): Promise<void> {
  const { workspaceId, formId, maxSubmissions } = args;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`form:${formId}:submissions`}))`;
  const rows = (await tx.$queryRaw`SELECT count(*)::int AS n FROM "Submission" WHERE "workspaceId" = ${workspaceId} AND "formId" = ${formId}`) as { n: number }[];
  if ((rows[0]?.n ?? 0) >= maxSubmissions) throw new FormClosedError();
}
