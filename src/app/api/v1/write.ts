// Enveloppe commune des routes de gestion de `/api/v1` : clé et portée, débit par clé, lecture bornée
// et stricte du corps, traduction des refus métier en codes HTTP, trace d'audit. La logique elle-même
// est celle de l'administration (src/lib/form-commands.ts).

import { EmptyDraftError, InvalidSchemaError, NoDraftError, StaleDraftError } from "@/lib/drafts";
import type { ApiScope } from "@/lib/api-scopes";
import { FormCommandError, type FormCommandCode } from "@/lib/form-commands";
import { createRateLimiter } from "@/lib/rate-limit";
import { SaasSchemaCodeError, SchemaTooDeepError } from "@/lib/schema-code";
import { authenticateApiKey, type ApiAuthSuccess } from "@/lib/tenant/api-auth";
import { tenantDb, type TenantTx } from "@/lib/tenant/db";
import { readBodyCapped } from "@/lib/uploads";
import { LibraryWidgetPinError, UnreviewedWidgetError } from "@/lib/widgets/pinning";
import { apiJson } from "./lib";

// Même plafond que l'enregistrement depuis l'éditeur (1 Mo de schéma), plus l'enveloppe JSON.
export const MAX_WRITE_BODY_BYTES = 1_010_000;

// Écritures par clé, en mémoire du processus comme les autres limites (Traefik reste la première
// barrière) : large pour un outil, assez bas pour qu'une boucle folle ne remplisse pas la base.
export const WRITE_LIMIT_PER_MINUTE = 60;
const writeLimiter = createRateLimiter({ limit: WRITE_LIMIT_PER_MINUTE, windowMs: 60_000 });

const COMMAND_STATUS: Record<FormCommandCode, number> = {
  invalid_title: 422,
  invalid_slug: 422,
  invalid_mapping: 422,
  invalid_schema: 422,
  code_not_allowed: 422,
  slug_taken: 409,
  quota_exceeded: 403,
  not_found: 404,
  draft_id_required: 409,
  notice_incomplete: 409,
  not_published: 409,
};

export function apiError(code: string, error: string, status: number): Response {
  return apiJson({ error, code }, status);
}

// Refus métier attendu → réponse ; `null` : erreur imprévue, à laisser remonter (500 sans détail).
function refusal(error: unknown): Response | null {
  if (error instanceof FormCommandError) return apiError(error.code, error.message, COMMAND_STATUS[error.code]);
  if (error instanceof StaleDraftError) {
    return apiError("stale_draft", "Ce brouillon a été publié ou remplacé : relisez le brouillon avant de continuer.", 409);
  }
  if (error instanceof NoDraftError) return apiError("no_draft", "Ce formulaire n'a aucun brouillon ouvert.", 409);
  if (error instanceof InvalidSchemaError) return apiError("invalid_schema", error.message, 422);
  // Filet de sécurité : un refus de code saas ou d'imbrication qui remonterait brut d'une commande.
  if (error instanceof SaasSchemaCodeError) return apiError("code_not_allowed", error.message, 422);
  if (error instanceof SchemaTooDeepError) return apiError("invalid_schema", error.message, 422);
  if (error instanceof EmptyDraftError) return apiError("empty_form", error.message, 422);
  if (error instanceof UnreviewedWidgetError) return apiError("widget_not_reviewed", error.message, 422);
  if (error instanceof LibraryWidgetPinError) return apiError("widget_not_available", error.message, 422);
  return null;
}

type Body = Record<string, unknown>;

// Corps JSON objet, sans propriété inconnue : une faute de frappe ou un réglage non pris en charge est
// signalé, jamais ignoré en silence. Corps vide = objet vide.
async function readBody(req: Request, allowed: readonly string[]): Promise<{ ok: true; body: Body } | { ok: false; response: Response }> {
  const bytes = await readBodyCapped(req.body, MAX_WRITE_BODY_BYTES);
  if (!bytes) return { ok: false, response: apiError("body_too_large", "Corps trop volumineux (1 Mo maximum).", 413) };
  const text = new TextDecoder().decode(bytes).trim();
  let body: unknown;
  try {
    body = text === "" ? {} : JSON.parse(text);
  } catch {
    return { ok: false, response: apiError("invalid_json", "Corps JSON invalide.", 400) };
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, response: apiError("invalid_json", "Le corps doit être un objet JSON.", 400) };
  }
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    return { ok: false, response: apiError("unknown_field", `Propriété inconnue : ${unknown.slice(0, 5).join(", ")}.`, 400) };
  }
  return { ok: true, body: body as Body };
}

export class BadFieldError extends Error {}

// Champ texte du corps : absent ou vide → undefined, autre type → 400.
export function textField(body: Body, key: string): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new BadFieldError(`« ${key} » doit être un texte.`);
  return value.trim() === "" ? undefined : value;
}

export function requiredText(body: Body, key: string): string {
  const value = textField(body, key);
  if (value === undefined) throw new BadFieldError(`« ${key} » est requis.`);
  return value;
}

export type WriteCall = {
  auth: ApiAuthSuccess;
  db: TenantTx;
  body: Body;
  // Trace de l'écriture, dans la même transaction : ni écriture sans trace, ni trace sans écriture.
  // L'acteur est la clé, désignée par son préfixe (jamais le secret), comme pour les refus.
  audit(action: string, targetId: string): Promise<void>;
};

// Lecture réservée à une portée de gestion.
export async function apiManageRead(req: Request, scope: ApiScope, run: (db: TenantTx) => Promise<Response>): Promise<Response> {
  const auth = await authenticateApiKey(req.headers, { requiredScope: scope });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);
  try {
    return await tenantDb(auth.ctx, run);
  } catch (error) {
    const response = refusal(error);
    if (response) return response;
    throw error;
  }
}

// Écriture : tout ce que fait `run` tient dans une transaction de l'espace de la clé. Un refus la
// annule en entier.
export async function apiWrite(
  req: Request,
  options: { scope: ApiScope; fields: readonly string[] },
  run: (call: WriteCall) => Promise<Response>,
): Promise<Response> {
  const auth = await authenticateApiKey(req.headers, { requiredScope: options.scope });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);
  if (!writeLimiter(auth.keyId)) {
    const response = apiError("rate_limited", `Trop d'écritures : ${WRITE_LIMIT_PER_MINUTE} par minute et par clé.`, 429);
    response.headers.set("Retry-After", "60");
    return response;
  }
  const parsed = await readBody(req, options.fields);
  if (!parsed.ok) return parsed.response;
  try {
    return await tenantDb(auth.ctx, (db) =>
      run({
        auth,
        db,
        body: parsed.body,
        audit: async (action, targetId) => {
          await db.auditLog.create({
            data: { workspaceId: auth.ctx.workspaceId, actorType: "api_key", actorId: auth.prefix, action, targetId },
          });
        },
      }),
    );
  } catch (error) {
    if (error instanceof BadFieldError) return apiError("invalid_field", error.message, 400);
    const response = refusal(error);
    if (response) return response;
    throw error;
  }
}

// Formulaire désigné par son lien, dans l'espace de la clé, quel que soit son état.
export async function requireFormBySlug(db: TenantTx, slug: string) {
  const form = await db.form.findFirst({ where: { slug } });
  if (!form) throw new FormCommandError("not_found", "Formulaire introuvable.");
  return form;
}
