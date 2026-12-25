// Réglages e-mail d'un formulaire (colonne JSONB `Form.emailSettings`) : e-mail de confirmation au
// répondant (vers le champ e-mail désigné du formulaire) et notification à l'administrateur.
// Réglage posé sur Form comme `thankYouUrl` : le modifier ne crée aucune FormVersion.
//
// Sécurité : le sujet et le modèle sont du TEXTE BRUT saisi par l'admin. Aucun HTML saisi n'est
// jamais interprété (le corps HTML n'est produit qu'à l'envoi, par échappement — voir render.ts) et
// aucun caractère de contrôle ne peut passer dans un sujet (injection d'en-tête). Les valeurs des
// répondants sont échappées à l'envoi. La validation est stricte : un réglage invalide n'est jamais
// écrit en base (action `updateSettings` de l'admin).

import { forEachComponent } from "../widgets/pinning";

export const EMAIL_SUBJECT_MAX = 200;
export const EMAIL_BODY_MAX = 5000;
export const EMAIL_FIELD_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/;

// Caractères de contrôle interdits partout (CRLF compris : un sujet est un champ d'en-tête).
// Flag `g` pour les replace ; le test ponctuel passe par HAS_CONTROL_CHARS_RE (un regex global
// rend .test() stateful, piège évité ici).
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g;
const HAS_CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;
// Corps : mêmes contrôles, mais \n (et \t) autorisés (texte multiligne).
const BODY_CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

// Adresse e-mail valide (et sûre comme destinataire) : un seul « @ », domaine pointé, aucun espace ni
// caractère de contrôle, 254 caractères au plus (RFC 5321).
export function isValidEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v.length === 0 || v.length > 254 || HAS_CONTROL_CHARS_RE.test(v)) return false;
  return EMAIL_RE.test(v);
}

// Sujet rendu nettoyé : aucun caractère de contrôle (CRLF compris) ne passe jamais.
export function sanitizeSubject(raw: string): string {
  return raw.replace(CONTROL_CHARS_RE, "").trim();
}

export type EmailConfirmationSettings = {
  // Clé du composant « email » du schéma qui porte l'adresse du répondant.
  fieldKey: string;
  subject: string; // texte brut, variables {{…}}
  body: string; // texte brut multiligne, variables {{…}} — jamais interprété comme HTML
};

// PDF de la réponse dans la notification : aucun, lien vers l'administration (connexion exigée) ou
// fichier joint (le récapitulatif quitte alors l'instance avec l'e-mail).
export const EMAIL_PDF_MODES = ["none", "link", "attachment"] as const;
export type EmailPdfMode = (typeof EMAIL_PDF_MODES)[number];

export type EmailAdminSettings = {
  address: string; // adresse de l'administrateur, validée à la saisie
  subject: string;
  body: string;
  pdf: EmailPdfMode;
};

export type EmailSettings = {
  confirmation: EmailConfirmationSettings | null;
  adminNotification: EmailAdminSettings | null;
};

export const NO_EMAIL_SETTINGS: EmailSettings = { confirmation: null, adminNotification: null };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseTextChannel(raw: Record<string, unknown>, label: string): { ok: true; subject: string; body: string } | { ok: false; error: string } {
  const subjectRaw = raw.subject;
  const bodyRaw = raw.body;
  if (typeof subjectRaw !== "string" || typeof bodyRaw !== "string") {
    return { ok: false, error: `${label} : le sujet et le modèle sont obligatoires.` };
  }
  const subject = sanitizeSubject(subjectRaw);
  if (subject.length === 0) return { ok: false, error: `${label} : le sujet ne peut pas être vide.` };
  if (subject.length > EMAIL_SUBJECT_MAX) {
    return { ok: false, error: `${label} : le sujet ne peut pas dépasser ${EMAIL_SUBJECT_MAX} caractères.` };
  }
  if (HAS_CONTROL_CHARS_RE.test(subjectRaw)) {
    return { ok: false, error: `${label} : le sujet contient des caractères interdits.` };
  }
  const body = bodyRaw.replace(BODY_CONTROL_CHARS_RE, "");
  if (body.trim().length === 0) return { ok: false, error: `${label} : le modèle ne peut pas être vide.` };
  if (body.length > EMAIL_BODY_MAX) {
    return { ok: false, error: `${label} : le modèle ne peut pas dépasser ${EMAIL_BODY_MAX} caractères.` };
  }
  return { ok: true, subject, body };
}

// Validation stricte d'un objet de réglages (tel que soumis par l'admin ou lu en base).
// `emailFieldKeys` : clés des composants « email » du brouillon courant — la confirmation doit
// désigner l'un d'eux (contrôle croisé à la saisie ; à l'envoi, un champ absent = échec explicite).
export function parseEmailSettings(
  raw: unknown,
  opts: { emailFieldKeys?: ReadonlySet<string> } = {},
): { ok: true; settings: EmailSettings } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, settings: NO_EMAIL_SETTINGS };
  if (!isRecord(raw)) return { ok: false, error: "Réglages e-mail invalides." };

  let confirmation: EmailConfirmationSettings | null = null;
  const rawConfirmation = raw.confirmation;
  if (rawConfirmation !== null && rawConfirmation !== undefined) {
    if (!isRecord(rawConfirmation)) return { ok: false, error: "Confirmation e-mail : réglage invalide." };
    const fieldKey = rawConfirmation.fieldKey;
    if (typeof fieldKey !== "string" || !EMAIL_FIELD_KEY_PATTERN.test(fieldKey)) {
      return { ok: false, error: "Confirmation e-mail : choisissez le champ e-mail du formulaire." };
    }
    if (opts.emailFieldKeys && !opts.emailFieldKeys.has(fieldKey)) {
      return { ok: false, error: `Le champ « ${fieldKey} » n'est pas un champ e-mail de ce formulaire.` };
    }
    const text = parseTextChannel(rawConfirmation, "Confirmation e-mail");
    if (!text.ok) return text;
    confirmation = { fieldKey, subject: text.subject, body: text.body };
  }

  let adminNotification: EmailAdminSettings | null = null;
  const rawAdmin = raw.adminNotification;
  if (rawAdmin !== null && rawAdmin !== undefined) {
    if (!isRecord(rawAdmin)) return { ok: false, error: "Notification administrateur : réglage invalide." };
    const address = rawAdmin.address;
    if (!isValidEmail(address)) {
      return { ok: false, error: "Notification administrateur : l'adresse e-mail est invalide." };
    }
    const text = parseTextChannel(rawAdmin, "Notification administrateur");
    if (!text.ok) return text;
    // Absent des réglages enregistrés avant cette option : aucun PDF.
    const pdf = EMAIL_PDF_MODES.find((mode) => mode === (rawAdmin.pdf ?? "none"));
    if (!pdf) return { ok: false, error: "Notification administrateur : le choix du PDF est invalide." };
    adminNotification = { address: (address as string).trim(), subject: text.subject, body: text.body, pdf };
  }

  return { ok: true, settings: { confirmation, adminNotification } };
}

// Champs de type « email » du schéma (composants de premier niveau : un e-mail imbriqué dans un
// tableau reste exclu — sa valeur n'est pas une adresse simple). Utilisé par l'interface des
// réglages pour désigner le champ de confirmation.
export function emailFieldsFromSchema(schema: unknown): { key: string; label: string }[] {
  const fields = new Map<string, string>();
  const components = isRecord(schema) && Array.isArray(schema.components) ? schema.components : [];
  forEachComponent(components, (component, nested) => {
    if (nested || component.type !== "email") return;
    if (typeof component.key !== "string" || component.key === "") return;
    const label = typeof component.label === "string" && component.label.trim() !== "" ? component.label : component.key;
    if (!fields.has(component.key)) fields.set(component.key, label);
  });
  return [...fields.entries()].map(([key, label]) => ({ key, label }));
}
