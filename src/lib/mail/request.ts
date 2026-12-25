// E-mails de confirmation (au répondant) et de notification (à l'administrateur), envoyés via
// l'outbox : à chaque soumission, une livraison `Delivery` de kind EMAIL_CONFIRMATION /
// EMAIL_ADMIN est créée dans la même transaction, puis envoyée par l'outbox (premier essai en
// arrière-plan, reprises par le cron `POST /api/outbox/run`). La requête POST /submissions n'attend
// JAMAIS un envoi d'e-mail : un relais indisponible ne bloque ni n'échoue la réponse.
//
// Relais : l'API transactionnelle de Brevo, même relais et même clé que le connecteur de contacts —
// POST https://api.brevo.com/v3/smtp/email avec BREVO_API_KEY en en-tête, l'expéditeur étant
// BREVO_SENDER_EMAIL (+ BREVO_SENDER_NAME facultatif). `api.brevo.com` doit figurer dans
// WEBHOOK_ALLOWED_HOSTS (la garde de destination est revérifiée à chaque envoi, comme les webhooks).
//
// RGPD : le contenu d'un e-mail ne contient que les champs du formulaire désignés par l'admin via les
// variables {{…}} (plus {{formulaire}}, {{date}}, {{reponses}}), et le récapitulatif PDF si l'admin
// choisit de le joindre à la notification — jamais l'IP ni le user-agent.
//
// En mode saas, les e-mails sont fermés (même raison que le connecteur Brevo : un relais commun à
// plusieurs espaces) : la livraison échoue avec un message explicite et reste rejouable, la
// soumission n'est pas perdue.

import { adminPath } from "../admin-path";
import type { ConnectorRequest } from "../connectors/types";
import { getMode } from "../mode";
import { buildSubmissionPdf, pdfFileName, submissionPdfInput, type SubmissionPdfAttachment, type SubmissionPdfSource } from "../submission-pdf";
import { checkWebhookUrl } from "../webhook-url";
import { escapeHtml, renderHtmlBody, renderSubject, renderTemplate, templateValues } from "./render";
import { isValidEmail, parseEmailSettings, type EmailAdminSettings, type EmailConfirmationSettings } from "./settings";

export const MAIL_CONFIRMATION_TARGET = "mail:confirmation";
export const MAIL_ADMIN_TARGET = "mail:admin";
export const BREVO_SEND_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";
export const DEFAULT_SENDER_NAME = "Trameforms";

export class MailUnavailableError extends Error {
  constructor() {
    super("E-mails indisponibles en mode saas");
    this.name = "MailUnavailableError";
  }
}

type Env = Record<string, string | undefined>;

export type MailRelayConfig = {
  apiKey: string | null;
  senderEmail: string | null;
  senderName: string;
};

export function mailRelayConfig(env: Env = process.env): MailRelayConfig {
  const senderEmail = env.BREVO_SENDER_EMAIL?.trim() || null;
  return {
    apiKey: env.BREVO_API_KEY?.trim() || null,
    senderEmail: senderEmail && isValidEmail(senderEmail) ? senderEmail : null,
    senderName: env.BREVO_SENDER_NAME?.trim() || DEFAULT_SENDER_NAME,
  };
}

// Ce qui empêche l'envoi des e-mails sur cette instance, ou null si le relais est prêt : affiché dans
// les réglages, pour ne pas découvrir le problème sur une réponse en échec. Mêmes contrôles qu'à
// l'envoi (mode, clé, expéditeur, hôte autorisé), sans aucun appel réseau ni valeur de configuration.
export function mailRelayProblem(env: Env = process.env): string | null {
  if (getMode() === "saas") return "Les e-mails ne sont pas disponibles dans ce mode.";
  const config = mailRelayConfig(env);
  if (!config.apiKey) return "La clé du relais (BREVO_API_KEY) n'est pas renseignée sur l'instance.";
  if (!config.senderEmail) return "L'adresse d'expéditeur (BREVO_SENDER_EMAIL) est absente ou invalide sur l'instance.";
  if (!checkWebhookUrl(BREVO_SEND_EMAIL_URL, env).ok) {
    return "L'hôte api.brevo.com n'est pas autorisé sur l'instance (WEBHOOK_ALLOWED_HOSTS).";
  }
  return null;
}

export type MailRequestInput = {
  kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN";
  deliveryId: string;
  idempotencyKey: string;
  form: { id: string; slug: string; title: string; emailSettings: unknown; workspace: SubmissionPdfSource["form"]["workspace"] };
  submission: {
    id: string;
    externalId: string | null;
    createdAt: Date;
    data: Record<string, unknown>;
    attachments: SubmissionPdfAttachment[];
  };
  formVersion: { version: number; schema: unknown };
};

// Adresse du PDF d'une réponse dans l'administration, ou null si FORMS_PUBLIC_URL est absente ou
// invalide (l'outbox n'a pas d'origine de requête sur laquelle se rabattre). Le lien ne porte aucun
// jeton : la route exige une session et le droit de lire les réponses. Pas de segment d'espace, les
// e-mails étant fermés en mode saas.
export function submissionPdfUrl(formId: string, submissionId: string, env: Env = process.env): string | null {
  const base = (env.FORMS_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  const url = URL.canParse(base) ? new URL(base) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  return `${base}${adminPath(undefined, `/forms/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(submissionId)}/pdf`)}`;
}

// Mention du PDF ajoutée sous le message (mode « lien »), en texte et en HTML. Sans adresse publique,
// la notification part quand même et dit où trouver le PDF.
function pdfLinkFooter(input: MailRequestInput, env: Env): { text: string; html: string } {
  const url = submissionPdfUrl(input.form.id, input.submission.id, env);
  const style = "margin:24px 0 0;";
  if (!url) {
    const text = `PDF de la réponse : à télécharger dans l'administration (référence ${input.submission.externalId ?? input.submission.id}).`;
    return { text, html: `<p style="${style}">${escapeHtml(text)}</p>` };
  }
  return {
    text: `PDF de la réponse (connexion à l'administration requise) : ${url}`,
    html: `<p style="${style}"><a href="${escapeHtml(url)}">Télécharger le PDF de la réponse</a> (connexion à l&#39;administration requise)</p>`,
  };
}

// Pièce jointe de la notification (mode « fichier joint ») : même récapitulatif que le téléchargement,
// champs sensibles exclus. Toujours le générateur interne : aucun appel à Gotenberg depuis l'outbox.
function pdfAttachment(input: MailRequestInput): { name: string; content: string } {
  const pdf = submissionPdfInput({ ...input.submission, form: input.form, formVersion: input.formVersion });
  return { name: pdfFileName(pdf.formSlug, pdf.reference), content: Buffer.from(buildSubmissionPdf(pdf)).toString("base64") };
}

// Livraisons e-mail à créer pour une soumission (appelé dans la transaction de création, après
// validation) : une par canal activé. Confirmation : seulement si le champ désigné contient une
// adresse valide — un destinataire vide ne produit aucun e-mail (et ne bloque rien). Notification
// admin : l'adresse a été validée à la saisie, elle est revérifiée ici.
export function mailDeliveriesFor(
  form: { emailSettings: unknown },
  data: Record<string, unknown>,
): { kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN"; targetUrl: string }[] {
  const parsed = parseEmailSettings(form.emailSettings);
  if (!parsed.ok) return [];
  const targets: { kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN"; targetUrl: string }[] = [];
  const { confirmation, adminNotification } = parsed.settings;
  if (confirmation && isValidEmail(data[confirmation.fieldKey])) {
    targets.push({ kind: "EMAIL_CONFIRMATION", targetUrl: MAIL_CONFIRMATION_TARGET });
  }
  if (adminNotification && isValidEmail(adminNotification.address)) {
    targets.push({ kind: "EMAIL_ADMIN", targetUrl: MAIL_ADMIN_TARGET });
  }
  return targets;
}

// Requête prête à envoyer vers le relais Brevo, ou null quand le canal n'est plus réglé (réglage
// retiré entre-temps : aucun envoi, la livraison reste PENDING comme un point de terminaison
// désactivé). Lève une erreur explicite (sans aucun secret) si la configuration du relais est
// incomplète ou si le destinataire de la confirmation est vide/invalide : la livraison est alors
// enregistrée en échec avec ce message et rejouée, jamais silencieuse.
export function buildMailRequest(input: MailRequestInput, env: Env = process.env): ConnectorRequest | null {
  if (getMode() === "saas") throw new MailUnavailableError();
  const config = mailRelayConfig(env);
  if (!config.apiKey) throw new Error("E-mails : BREVO_API_KEY absente (relai Brevo non configuré)");
  if (!config.senderEmail) throw new Error("E-mails : BREVO_SENDER_EMAIL absente ou invalide (expéditeur requis)");

  const parsed = parseEmailSettings(input.form.emailSettings);
  if (!parsed.ok) return null;
  const channel = input.kind === "EMAIL_CONFIRMATION" ? parsed.settings.confirmation : parsed.settings.adminNotification;
  if (!channel) return null;

  let to: string;
  if (input.kind === "EMAIL_CONFIRMATION") {
    const confirmation = channel as EmailConfirmationSettings;
    const recipient = input.submission.data[confirmation.fieldKey];
    if (!isValidEmail(recipient)) {
      throw new Error(`E-mail de confirmation : le champ « ${confirmation.fieldKey} » ne contient aucune adresse valide`);
    }
    to = (recipient as string).trim();
  } else {
    to = (channel as EmailAdminSettings).address.trim();
  }

  const values = templateValues({
    data: input.submission.data,
    formTitle: input.form.title,
    submittedAt: input.submission.createdAt,
    schema: input.formVersion.schema,
  });
  const subject = renderSubject(channel.subject, values);
  // Le PDF ne concerne que la notification : le répondant n'a pas accès à l'administration.
  const pdfMode = input.kind === "EMAIL_ADMIN" ? (channel as EmailAdminSettings).pdf : "none";
  const footer = pdfMode === "link" ? pdfLinkFooter(input, env) : null;
  const text = renderTemplate(channel.body, values);
  const textContent = footer ? `${text}\n\n${footer.text}` : text;
  const htmlContent = renderHtmlBody(channel.body, values, subject, footer?.html);

  const body = JSON.stringify({
    sender: { name: config.senderName, email: config.senderEmail },
    to: [{ email: to }],
    subject,
    textContent,
    htmlContent,
    ...(pdfMode === "attachment" ? { attachment: [pdfAttachment(input)] } : {}),
  });
  return {
    url: BREVO_SEND_EMAIL_URL,
    body,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "api-key": config.apiKey,
      "Idempotency-Key": input.idempotencyKey,
    },
  };
}
