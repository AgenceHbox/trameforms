// Conversion aller/retour entre l'URL webhook historique d'un formulaire (`Form.webhookUrl`) et un
// point de terminaison d'espace (`WebhookEndpoint`) — ADR 0001 §4, §9.
//
// Ce module ne touche pas à la base : il décide (`planConversion`, pur) puis applique via un
// magasin injecté (`applyConversion`), en UNE transaction. Le script `scripts/convert-webhook-url.ts`
// fournit le magasin Prisma réel ; les tests unitaires fournissent une base SIMULÉE en mémoire.

import { randomBytes } from "node:crypto";

import type { Mode } from "../mode";
import { DEFAULT_WORKSPACE_ID } from "../tenant/types";
import { encryptSecret } from "./crypto";

export type ConvertDirection = "forward" | "reverse";

// Formulaire tel que lu par le script (avec son point de terminaison éventuel).
export interface ConvertForm {
  id: string;
  slug: string;
  workspaceId: string;
  webhookUrl: string | null;
  webhookEndpointId: string | null;
  webhookEndpoint: { id: string; url: string } | null;
}

export type ConversionPlan =
  | { ok: true; direction: "forward"; url: string }
  | { ok: true; direction: "reverse"; url: string; endpointId: string }
  | { ok: false; error: string };

// Décide si la conversion est permise. Refus secs, dans l'ordre des contraintes de l'ADR §4.
export function planConversion(input: { form: ConvertForm; direction: ConvertDirection; mode: Mode }): ConversionPlan {
  const { form, direction, mode } = input;

  // CHECK Form_single_destination : jamais les deux destinations à la fois.
  if (form.webhookUrl && form.webhookEndpointId) {
    return { ok: false, error: "le formulaire a déjà les deux destinations (webhookUrl ET webhookEndpointId)" };
  }

  // webhookUrl n'est autorisé que dans l'espace default (self-hosted, et CHECK M3 en saas).
  if (form.workspaceId !== DEFAULT_WORKSPACE_ID) {
    if (direction === "reverse") {
      return { ok: false, error: `retour refusé : webhookUrl n'est autorisé que pour l'espace default (mode ${mode})` };
    }
    if (mode === "self-hosted") {
      return { ok: false, error: "en self-hosted, seul l'espace default peut convertir un webhookUrl historique" };
    }
  }

  if (direction === "forward") {
    if (!form.webhookUrl) return { ok: false, error: "le formulaire n'a pas d'URL webhook historique à convertir" };
    return { ok: true, direction, url: form.webhookUrl };
  }

  if (!form.webhookEndpointId) return { ok: false, error: "le formulaire n'a pas de point de terminaison à reconvertir" };
  if (!form.webhookEndpoint) return { ok: false, error: "le point de terminaison référencé n'existe pas" };
  return { ok: true, direction, url: form.webhookEndpoint.url, endpointId: form.webhookEndpoint.id };
}

// Opérations disponibles DANS la transaction.
export interface ConvertTx {
  findEndpointByUrl(workspaceId: string, url: string): Promise<{ id: string } | null>;
  createEndpoint(data: { workspaceId: string; url: string; secretCiphertext: string }): Promise<{ id: string }>;
  countFormsOnEndpoint(workspaceId: string, endpointId: string): Promise<number>;
  updateForm(formId: string, data: { webhookUrl: string | null; webhookEndpointId: string | null }): Promise<void>;
}

export interface ConvertStore {
  transaction<T>(fn: (tx: ConvertTx) => Promise<T>): Promise<T>;
}

export interface ConversionResult {
  endpointId: string;
  createdEndpoint: boolean;
}

// Applique un plan accepté en une seule transaction (tout ou rien). Le secret généré n'est jamais
// renvoyé ni journalisé : il n'existe qu'à l'état chiffré en base.
export async function applyConversion(
  store: ConvertStore,
  form: ConvertForm,
  plan: Extract<ConversionPlan, { ok: true }>,
  encryptionKey: string,
): Promise<ConversionResult> {
  return store.transaction(async (tx) => {
    if (plan.direction === "forward") {
      const existing = await tx.findEndpointByUrl(form.workspaceId, plan.url);
      let endpointId = existing?.id;
      if (!endpointId) {
        const secret = randomBytes(32).toString("base64url");
        const created = await tx.createEndpoint({
          workspaceId: form.workspaceId,
          url: plan.url,
          secretCiphertext: encryptSecret(secret, encryptionKey),
        });
        endpointId = created.id;
      }
      await tx.updateForm(form.id, { webhookUrl: null, webhookEndpointId: endpointId });
      return { endpointId, createdEndpoint: !existing };
    }

    // Retour : refus si le point de terminaison sert d'autres formulaires (il ne doit pas casser leur livraison).
    const count = await tx.countFormsOnEndpoint(form.workspaceId, plan.endpointId);
    if (count > 1) throw new Error("le point de terminaison est référencé par d'autres formulaires");
    await tx.updateForm(form.id, { webhookUrl: plan.url, webhookEndpointId: null });
    return { endpointId: plan.endpointId, createdEndpoint: false };
  });
}
