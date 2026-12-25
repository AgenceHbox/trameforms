"use server";

// Server Actions pour le test d'envoi de webhooks (ADR 0001 §12 « Webhooks »).
//
// Ces actions sont appelées depuis WebhooksPanel.tsx et nécessitent le rôle OWNER ou ADMIN
// (via can() : webhooks:manage). Chaque action revérifie la session et le rôle.
//
// Le test d'envoi envoie un événement factice de type `trameforms.test.v1` au point de terminaison,
// signé avec son secret, et renvoie le résultat (code HTTP, latence) à l'interface.
//
// Règles :
//   - Aucune donnée de soumission n'est incluse dans le corps de test ;
//   - SSRF appliqué comme pour une livraison réelle (URL privée refusée en saas) ;
//   - Tracé dans AuditLog avec action `webhook.test` ;
//   - Aucun secret n'apparaît dans la réponse ni dans les journaux.

import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";

import { sendTestEvent, type TestSendReason } from "@/lib/webhooks/test-send";

// Résultat du test d'envoi pour l'interface. `reason` appartient à un ensemble fermé côté serveur :
// aucun message réseau brut (qui peut contenir une adresse IP interne) n'est transmis.
export interface TestSendState {
  ok?: boolean;
  status?: number;
  latencyMs?: number;
  reason?: TestSendReason;
  error?: string;
}

// Teste l'envoi d'un événement factice à un point de terminaison.
//
// Paramètres :
//   - workspaceSlug : slug de l'espace (segment d'URL)
//   - endpointId : identifiant du point de terminaison
//
// Retourne le résultat du test (ok, status, latencyMs, error).
// Jette si le point de terminaison n'existe pas ou est désactivé.
export async function testWebhookSend(
  workspaceSlug: string | undefined,
  endpointId: string,
): Promise<TestSendState> {
  const session = await requireAction("webhooks:manage", workspaceSlug);
  const ctx = adminTenantContext(session);

  try {
    const result = await sendTestEvent(ctx, endpointId);
    return {
      ok: result.ok,
      status: result.status ?? undefined,
      latencyMs: result.latencyMs ?? undefined,
      reason: result.reason,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    // Seule la cause de configuration est actionnable ; tout le reste reste générique.
    return { error: errorMessage.includes("manquant") ? errorMessage : "Erreur lors du test d'envoi" };
  }
}
