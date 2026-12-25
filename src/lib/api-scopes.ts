// Portées des clés API (docs/api-v1.md). Chaque droit d'écriture est une portée distincte, à cocher
// explicitement : une clé créée avant leur ajout garde exactement ses portées de lecture.
// `submissions:write` (dépôt de réponses de serveur à serveur) reste hors périmètre (ADR 0001 §15).
//
// Module pur, partagé par l'action serveur (filtrage des cases cochées) et le panneau client (liste
// des cases) : un module « use server » ne peut exporter que des fonctions asynchrones ; une
// constante exportée de là arrive côté client comme référence serveur, pas comme tableau.
export const API_SCOPES = ["forms:read", "submissions:read", "forms:write", "forms:publish", "deliveries:retry"] as const;

export type ApiScope = (typeof API_SCOPES)[number];

export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  "forms:read": "lire les formulaires publiés",
  "submissions:read": "lire les réponses",
  "forms:write": "créer des formulaires, lire et modifier les brouillons et les correspondances CRM",
  "forms:publish": "mettre en ligne et retirer des formulaires",
  "deliveries:retry": "voir les transmissions et relancer celles en échec",
};
