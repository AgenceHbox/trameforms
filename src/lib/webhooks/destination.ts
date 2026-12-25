// Règle unique de destination des livraisons d'un formulaire (ADR 0001 §4) : au plus UNE des deux
// destinations, jamais une recherche par URL.
//
//   - `webhookEndpointId` renseigné et point activé → une `Delivery` `webhookEndpointId` = celui-ci,
//     `targetUrl` = l'URL du point (instantané pour le journal) ;
//   - `webhookEndpointId` renseigné mais point désactivé → aucune livraison ;
//   - sinon `webhookUrl` (URL historique, espace default / self-hosted) → livraison historique ;
//   - sinon → aucune livraison.

export type DeliveryDestination =
  | { kind: "endpoint"; endpointId: string; url: string }
  | { kind: "legacy"; url: string }
  | { kind: "none" };

export function deliveryDestination(form: {
  webhookEndpointId: string | null;
  webhookUrl: string | null;
  endpoint: { id: string; url: string; enabled: boolean } | null;
}): DeliveryDestination {
  if (form.webhookEndpointId) {
    if (!form.endpoint || form.endpoint.id !== form.webhookEndpointId || !form.endpoint.enabled) {
      // Point désactivé ou introuvable : aucune livraison (le formulaire reste en place).
      return { kind: "none" };
    }
    return { kind: "endpoint", endpointId: form.webhookEndpointId, url: form.endpoint.url };
  }
  if (form.webhookUrl) return { kind: "legacy", url: form.webhookUrl };
  return { kind: "none" };
}
