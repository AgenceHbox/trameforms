// Widget « Signature » (hbox.signature) : logique sans DOM, partagée par le composant Formio
// (navigateur, src/app/f/[slug]/signature-component.ts) et les tests. Contrat : ADR 0002,
// manifeste widgets/hbox.signature/1.0.0/widget.json.
//
// Ne pas confondre avec src/lib/signature.ts (HMAC des webhooks sortants).
//
// Reproduit le widget Jotform « Signature » : une signature au doigt ou à la souris sur une zone
// de dessin. La valeur soumise est une image PNG en data URL (« data:image/png;base64,… »), vide
// si rien n'est signé — jamais un autre format. Aucun stockage ni requête tierce : l'image reste
// dans la soumission, jointe à la réponse.

// Type Formio distinct de « signature » (le type natif Formio reste réservé au contrat Exemple :
// control_signature, voir src/lib/jotform/import.ts) : ce widget est un composant à part.
export const SIGNATURE_TYPE = "signatureDessin";

// Préfixe de la valeur soumise : seul le PNG est accepté (le value.schema du manifeste fait foi).
export const SIGNATURE_PREFIX = "data:image/png;base64,";

// Longueur maximale de la valeur soumise (miroir du maxLength du manifeste).
export const SIGNATURE_MAX_LENGTH = 300000;

// Relit une valeur soumise : la data URL PNG si elle est valide, null sinon (vide, non signée ou
// d'un autre format). Longueur bornée comme le value.schema.
export function parseSignatureValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value === "") return null;
  if (!value.startsWith(SIGNATURE_PREFIX)) return null;
  if ([...value].length > SIGNATURE_MAX_LENGTH) return null;
  return value;
}

export const SIGNATURE_EFFACER = "Effacer";
export const SIGNATURE_INFORMATION =
  "Votre signature est jointe à votre réponse sous forme d'image (PNG).";
export const SIGNATURE_ZONE_LABEL = "Zone de signature : dessinez avec le doigt ou la souris.";
