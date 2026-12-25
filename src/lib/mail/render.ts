// Rendu des modèles d'e-mail (sujet et corps) : du texte brut avec des variables « {{cle}} ».
//
// Sécurité : AUCUN texte saisi (admin ou répondant) n'est jamais interprété comme du HTML. Le corps
// HTML envoyé au relais n'est produit que par escapeHtml + passage à la ligne (<br>) ; le sujet est
// nettoyé de tout caractère de contrôle. Une valeur de répondant contenant « <script> » part donc
// échappée dans le HTML et en clair dans la version texte — jamais exécutée.
//
// Variables : {{cle}} pour chaque champ de la réponse, plus les réservées {{formulaire}} (titre),
// {{date}} (date d'envoi, format FR, UTC) et {{reponses}} (liste « libellé : valeur » de tous les
// champs). Une variable inconnue est remplacée par une chaîne vide. Les clés de la réponse priment
// sur les réservées.

import { cellValue, displayData, displayRules, responseQuestions } from "../submissions-view";
import { sanitizeSubject, EMAIL_FIELD_KEY_PATTERN, EMAIL_SUBJECT_MAX } from "./settings";

const VARIABLE_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Valeur d'un champ rendue en texte, avec la règle de l'écran des réponses et du PDF (`cellValue`) :
// objets et grilles résumés (jamais de JSON), « data:… » (signature) jamais repris, vide → chaîne
// vide. `key` peut viser un champ de conteneur (« conteneur.champ »).
function fieldText(data: Record<string, unknown>, key: string): string {
  const text = cellValue(data, key);
  return text === "—" ? "" : text;
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" });

// Variables proposées à l'admin dans les réglages : les réservées, puis une par question du schéma.
export function templateVariables(schema: unknown): { key: string; label: string }[] {
  return [
    { key: "formulaire", label: "Titre du formulaire" },
    { key: "date", label: "Date de la réponse (UTC)" },
    { key: "reponses", label: "Toutes les réponses, sauf les grilles (à insérer par leur clé)" },
    ...responseQuestions([{ schema }]).filter(({ key }) => EMAIL_FIELD_KEY_PATTERN.test(key)),
  ];
}

export function templateValues(args: {
  data: Record<string, unknown>;
  formTitle: string;
  submittedAt: Date;
  schema: unknown;
}): Record<string, string> {
  const { data, formTitle, submittedAt, schema } = args;
  // Mot de passe, signature, champ masqué ou protégé : retirés à tous les niveaux, avant de résumer la
  // valeur qui les contient. Aucune variable ne lit `data` directement.
  const safe = displayData(data, displayRules(schema));
  const answered = responseQuestions([{ schema }])
    .map((q) => ({ ...q, value: fieldText(safe, q.key) }))
    .filter((q) => q.value !== "");
  const reponses = answered.map((q) => `- ${q.label} : ${q.value}`).join("\n");
  return {
    formulaire: formTitle,
    date: `${dateFormat.format(submittedAt)} UTC`,
    reponses,
    ...Object.fromEntries(answered.map((q) => [q.key, q.value] as const)),
    // Clés de premier niveau, grilles et clés hors schéma comprises ; un champ exclu donne une chaîne vide.
    ...Object.fromEntries(Object.keys(safe).map((key) => [key, fieldText(safe, key)] as const)),
  };
}

export function renderTemplate(template: string, values: Record<string, string>): string {
  return template.replace(VARIABLE_RE, (_match, key: string) => values[key] ?? "");
}

// Sujet rendu : variables remplacées, caractères de contrôle retirés (jamais de CRLF), tronqué au
// plafond des réglages.
export function renderSubject(template: string, values: Record<string, string>): string {
  return sanitizeSubject(renderTemplate(template, values)).slice(0, EMAIL_SUBJECT_MAX);
}

// Corps texte : le modèle rendu tel quel (le relais reçoit textContent et htmlContent séparés).
export function renderTextBody(template: string, values: Record<string, string>): string {
  return renderTemplate(template, values);
}

// Corps HTML : échappement intégral du texte rendu, puis sauts de ligne en <br>, dans une enveloppe
// minimale autonome (les relais e-mail ignorent les CSS externes). `footerHtml` est du HTML déjà
// échappé par l'appelant (lien vers le PDF), jamais une valeur saisie.
export function renderHtmlBody(template: string, values: Record<string, string>, subject: string, footerHtml = ""): string {
  const text = renderTemplate(template, values);
  const body = escapeHtml(text).replace(/\r?\n/g, "<br>\n");
  return [
    "<!DOCTYPE html>",
    '<html lang="fr">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(subject)}</title>`,
    "</head>",
    '<body style="margin:0;padding:0;background-color:#f6f5f2;">',
    '<div style="max-width:640px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,&quot;Segoe UI&quot;,sans-serif;font-size:16px;line-height:1.5;color:#1f2937;">',
    body,
    ...(footerHtml ? [footerHtml] : []),
    "</div>",
    "</body>",
    "</html>",
  ].join("\n");
}
