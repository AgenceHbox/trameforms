// Règles des identifiants d'un compte (e-mail, mot de passe), communes à l'inscription, à l'invitation
// et à « Mon compte ». Module pur, sans dépendance serveur : les formulaires y lisent les mêmes bornes
// que les actions, qui restent la seule garde.

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 12;
// Borne haute : le hachage argon2id ne doit pas recevoir un corps de requête entier.
export const MAX_PASSWORD_LENGTH = 256;

// E-mail normalisé en minuscules (convention du modèle User).
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Erreur à afficher pour un changement de mot de passe, ou null si la saisie est acceptable. Le mot de
// passe actuel n'est que comparé ici : sa vérification contre l'empreinte est faite par l'action.
export function passwordChangeError(input: { current: string; next: string; confirmation: string }): string | null {
  if (!input.current) return "Saisissez votre mot de passe actuel.";
  if (input.next.length < MIN_PASSWORD_LENGTH) {
    return `Le nouveau mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  }
  if (input.next.length > MAX_PASSWORD_LENGTH) {
    return `Le nouveau mot de passe doit faire au plus ${MAX_PASSWORD_LENGTH} caractères.`;
  }
  if (input.next !== input.confirmation) return "La confirmation ne correspond pas au nouveau mot de passe.";
  if (input.next === input.current) return "Le nouveau mot de passe doit être différent de l'actuel.";
  return null;
}
