// Mention RGPD au point de collecte de l'inscription publique `/admin/signup` (ADR 0001 §13) : la
// page affiche une mention des données collectées et un lien vers la politique de confidentialité
// de l'opérateur, et l'action serveur exige une case cochée. L'URL vient de
// `TRAMEFORMS_PRIVACY_POLICY_URL` : https uniquement, sans identifiants, 2 048 caractères max —
// sinon l'inscription est indisponible (échec fermé : jamais de collecte sans le lien).

export const MAX_PRIVACY_POLICY_URL_LENGTH = 2048;

// Valide l'URL de la politique de confidentialité (variable d'env) : `null` si absente ou invalide.
export function parsePrivacyPolicyUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || value.length > MAX_PRIVACY_POLICY_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.toString();
}

// Le formulaire d'inscription n'est ouvert qu'en saas, non désactivé, AVEC une URL de politique de
// confidentialité valide.
export function signupFormAvailable(mode: string, signupDisabled: boolean, policyUrl: string | null): boolean {
  return mode === "saas" && !signupDisabled && policyUrl !== null;
}

// Case à cocher obligatoire : « J'ai lu et j'accepte la politique de confidentialité ».
export function validateSignupConsent(value: unknown): { ok: true } | { ok: false; error: string } {
  if (value !== "on") {
    return { ok: false, error: "Vous devez accepter la politique de confidentialité pour créer un espace." };
  }
  return { ok: true };
}

// Mention affichée au point de collecte (le lien vers la politique est rendu à côté, par la page).
// La durée de conservation des comptes est documentée dans docs/rgpd/export-suppression.md §6.
export const SIGNUP_PRIVACY_MENTION =
  "En créant votre espace, votre adresse e-mail, votre mot de passe (conservé uniquement sous forme d'empreinte) et le nom de votre espace sont collectés pour créer votre compte. Votre compte peut être exporté ou supprimé à tout moment depuis « Mon compte ».";
