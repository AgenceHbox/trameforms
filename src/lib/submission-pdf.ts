// PDF récapitulatif d'une soumission (volet 2.3) : téléchargeable depuis la page admin de la réponse.
//
// Deux moteurs, aucun paquet ajouté (`npm run licenses` inchangé) :
// - par défaut, un générateur interne minimal : polices standard PDF (Helvetica / WinAnsiEncoding,
//   encodage CP1252 suffisant pour le français), mise en page A4 simple, multi-pages ;
// - si `GOTENBERG_URL` est présent ET validé, le HTML self-contained est envoyé au connecteur Gotenberg
//   (`POST /forms/chromium/convert/html`) ; en cas d'indisponibilité ou d'URL rejetée, repli sur le
//   générateur interne. Le connecteur reçoit des données personnelles : `GOTENBERG_URL` passe par
//   checkWebhookUrl (mêmes règles que l'outbox : HTTPS en production, hôte dans WEBHOOK_ALLOWED_HOSTS,
//   aucun identifiant dans l'URL).
//
// La charte vient du thème de l'espace (Aurore/Exemple en self-hosted via FORMS_THEME) et les libellés de
// questions sont résolus depuis la FormVersion FIGÉE de la soumission (jamais du brouillon courant).

import { frenchDateFormat } from "./date-format";
import { cellValue, displayData, displayRules, excludedKeys, firstQuestions, humanizeKey, visibleAttachments } from "./submissions-view";
import { workspaceTheme, type Theme } from "./theme";
import { checkWebhookUrl } from "./webhook-url";

export type SubmissionPdfRow = { label: string; value: string };

export type SubmissionPdfAttachment = {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fieldKey: string;
};

export type SubmissionPdfInput = {
  theme: Theme;
  formTitle: string;
  formSlug: string;
  version: number;
  reference: string;
  createdAt: Date;
  rows: SubmissionPdfRow[];
  attachments: SubmissionPdfAttachment[];
};

// Lignes du récapitulatif : les questions de la FormVersion figée (ordre de lecture, libellés résolus),
// puis les clés de données hors schéma (libellé humanisé). Valeurs affichées via `cellValue` (même
// règle que l'écran des réponses : jamais de `data:…`). Les champs exclus de l'affichage (mot de passe,
// signature, champ masqué/protégé) ne sont jamais listés, même s'ils figurent dans les données — y
// compris imbriqués dans un datagrid, dont la valeur agrégée est masquée avant rendu.
export function submissionPdfRows(data: Record<string, unknown>, schema: unknown): SubmissionPdfRow[] {
  const questions = firstQuestions((schema ?? {}) as object, Infinity);
  const rules = displayRules(schema);
  const safe = displayData(data, rules);
  const rows: SubmissionPdfRow[] = questions.map((q) => ({ label: q.label, value: cellValue(safe, q.key) }));
  const covered = new Set(questions.map((q) => q.key));
  for (const key of Object.keys(safe)) {
    if (covered.has(key) || rules.excluded.has(key)) continue;
    rows.push({ label: humanizeKey(key), value: cellValue(safe, key) });
  }
  return rows;
}

// Réponse telle que chargée en base, avec ce qu'il faut pour son récapitulatif.
export type SubmissionPdfSource = {
  id: string;
  externalId: string | null;
  createdAt: Date;
  data: unknown;
  form: { title: string; slug: string; workspace: { id: string; name?: string | null; theme: unknown } };
  formVersion: { version: number; schema: unknown };
  attachments: SubmissionPdfAttachment[];
};

// Contenu du récapitulatif, commun au téléchargement et à la pièce jointe de la notification. Un
// fichier déposé dans un champ exclu n'est pas nommé non plus (`visibleAttachments`).
export function submissionPdfInput(submission: SubmissionPdfSource): SubmissionPdfInput {
  const { form, formVersion } = submission;
  return {
    theme: workspaceTheme(form.workspace.theme, form.workspace),
    formTitle: form.title,
    formSlug: form.slug,
    version: formVersion.version,
    reference: submission.externalId ?? submission.id,
    createdAt: submission.createdAt,
    rows: submissionPdfRows((submission.data ?? {}) as Record<string, unknown>, formVersion.schema),
    attachments: visibleAttachments(submission.attachments, excludedKeys((formVersion.schema ?? {}) as object))
      .map(({ fileName, mimeType, sizeBytes, fieldKey }) => ({ fileName, mimeType, sizeBytes, fieldKey })),
  };
}

// Nom de fichier de téléchargement : ASCII sûr pour un en-tête Content-Disposition (les slugs viennent
// aussi du script publish-form, non filtrés) — jamais de guillemet, d'antislash ni de caractère de
// contrôle, longueur bornée.
export function pdfFileName(slug: string, reference: string): string {
  const clean = (value: string): string => {
    const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80);
    return cleaned || "x";
  };
  return `reponse-${clean(slug)}-${clean(reference)}.pdf`;
}

// ---------------------------------------------------------------------------------------------------
// Encodage CP1252 (WinAnsiEncoding) : couvre le français (« é è ê à ç ù ô … » « guillemets » — €).
// Tout caractère hors CP1252 devient « ? » (aucune erreur, aucun glyphe manquant à l'ouverture).
// ---------------------------------------------------------------------------------------------------

const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e,
  0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

export function encodePdfText(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) out[i] = code;
    else if (CP1252_HIGH[code] !== undefined) out[i] = CP1252_HIGH[code];
    else out[i] = 0x3f; // '?'
  }
  return out;
}

// Chaîne binaire (1 caractère = 1 octet) pour un littéral de chaîne PDF : ( ) \ sont échappés.
export function escapePdfString(text: string): string {
  let out = "";
  for (const byte of encodePdfText(text)) {
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += "\\";
    out += String.fromCharCode(byte);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Largeurs Helvetica (1/1000 em), tables AFM : assez pour un retour à la ligne propre sans embarquer
// de police. Le gras est estimé à 8 % de plus (suffisant pour ne jamais dépasser la marge).
// ---------------------------------------------------------------------------------------------------

// Codes 32 (espace) à 126 (~), largeurs Helvetica regular.
const HELVETICA_ASCII = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

// Octets CP1252 0x80–0x9F (hors ASCII/Latin-1 direct).
const CP1252_HIGH_WIDTH: Record<number, number> = {
  0x80: 556, 0x82: 278, 0x83: 500, 0x84: 333, 0x85: 1000, 0x86: 556, 0x87: 556, 0x88: 333,
  0x89: 889, 0x8a: 667, 0x8b: 333, 0x8c: 1000, 0x8e: 611, 0x91: 191, 0x92: 191, 0x93: 355,
  0x94: 355, 0x95: 350, 0x96: 556, 0x97: 1000, 0x98: 333, 0x99: 1000, 0x9a: 500, 0x9b: 333,
  0x9c: 1000, 0x9e: 500, 0x9f: 667,
};

// Octets 0xA0–0xBF (signes et symboles Latin-1).
const LATIN1_WIDTH: Record<number, number> = {
  0xa0: 278, 0xa1: 333, 0xa2: 556, 0xa3: 556, 0xa4: 556, 0xa5: 556, 0xa6: 260, 0xa7: 556,
  0xa8: 333, 0xa9: 737, 0xaa: 370, 0xab: 556, 0xac: 584, 0xad: 333, 0xae: 737, 0xaf: 333,
  0xb0: 400, 0xb1: 584, 0xb2: 333, 0xb3: 333, 0xb4: 333, 0xb5: 556, 0xb6: 537, 0xb7: 278,
  0xb8: 333, 0xb9: 333, 0xba: 365, 0xbb: 556, 0xbc: 834, 0xbd: 834, 0xbe: 834, 0xbf: 611,
};

function buildWidthTable(): Uint16Array {
  const table = new Uint16Array(256).fill(556);
  for (let i = 0; i < HELVETICA_ASCII.length; i++) table[32 + i] = HELVETICA_ASCII[i];
  for (const [byte, width] of Object.entries(CP1252_HIGH_WIDTH)) table[Number(byte)] = width;
  for (const [byte, width] of Object.entries(LATIN1_WIDTH)) table[Number(byte)] = width;
  // 0xC0–0xFF : lettres accentuées, largeur de la lettre de base.
  for (let byte = 0xc0; byte <= 0xff; byte++) {
    const base = String.fromCharCode(byte).normalize("NFD").charCodeAt(0);
    table[byte] = base >= 32 && base <= 126 && HELVETICA_ASCII[base - 32] !== undefined ? HELVETICA_ASCII[base - 32] : 556;
  }
  return table;
}

const WIDTHS = buildWidthTable();
const BOLD_FACTOR = 1.08;

export function textWidth(text: string, size: number, bold = false): number {
  const bytes = encodePdfText(text);
  let units = 0;
  for (const byte of bytes) units += WIDTHS[byte];
  if (bold) units = Math.round(units * BOLD_FACTOR);
  return (units * size) / 1000;
}

// Retour à la ligne glouton ; un mot plus large que la colonne est coupé caractère par caractère
// (aucune ligne ne dépasse `maxWidth`).
export function wrapText(text: string, maxWidth: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const words = rawLine.split(/ +/).filter((w) => w.length > 0);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || textWidth(candidate, size, bold) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
      while (current.length > 1 && textWidth(current, size, bold) > maxWidth) {
        let cut = current.length;
        while (cut > 1 && textWidth(current.slice(0, cut), size, bold) > maxWidth) cut--;
        lines.push(current.slice(0, cut));
        current = current.slice(cut);
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

// ---------------------------------------------------------------------------------------------------
// Générateur interne : PDF 1.4, A4, polices standard, contenu en CP1252.
// ---------------------------------------------------------------------------------------------------

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 50;
const BOTTOM = 56;

type Rgb = [number, number, number];

// Couleur hexadécimale sûre : toute valeur hors « #RRGGBB » retombe sur un gris neutre (le thème passe
// normalement par parseTheme, mais le PDF ne doit jamais émettre un opérateur « NaN rg » invalide).
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export function safeHexColor(hex: string, fallback = "#808080"): string {
  return HEX_COLOR.test(hex) ? hex : fallback;
}

function hexToRgb(hex: string): Rgb {
  const value = safeHexColor(hex);
  return [1, 3, 5].map((start) => Number.parseInt(value.slice(start, start + 2), 16) / 255) as Rgb;
}

const num = (v: number): string => String(Number(v.toFixed(2)));
const rgbOps = (color: Rgb): string => color.map((v) => Number(v.toFixed(3))).join(" ");

function rectOp(x: number, y: number, w: number, h: number, color: Rgb): string {
  return `${rgbOps(color)} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`;
}

function textOp(x: number, y: number, text: string, size: number, bold: boolean, color: Rgb): string {
  return `BT ${bold ? "/F2" : "/F1"} ${num(size)} Tf ${rgbOps(color)} rg ${num(x)} ${num(y)} Td (${escapePdfString(text)}) Tj ET`;
}

class ByteWriter {
  private chunks: Uint8Array[] = [];
  length = 0;
  write(data: Uint8Array | string): void {
    const bytes = typeof data === "string" ? Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff) : data;
    this.chunks.push(bytes);
    this.length += bytes.length;
  }
  toBytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

// Mise en page : renvoie le flux de contenu (chaîne binaire) de chaque page.
function layoutPages(input: SubmissionPdfInput): string[] {
  const pages: string[][] = [[]];
  let y = PAGE_H - MARGIN;
  const cur = () => pages[pages.length - 1];
  const newPage = () => {
    pages.push([]);
    y = PAGE_H - MARGIN;
  };
  const ensure = (height: number) => {
    if (y - height < BOTTOM) newPage();
  };

  const c = input.theme.colors;
  const accent = hexToRgb(c.accent);
  const accentText = hexToRgb(c.accentText);
  const action = hexToRgb(c.action);
  const text = hexToRgb(c.text);
  const muted = hexToRgb(c.textMuted);
  const border = hexToRgb(c.border);

  // En-tête (première page) : filet de marque, nom de la charte de l'espace, titre du formulaire.
  cur().push(rectOp(0, PAGE_H - 6, PAGE_W, 6, accent));
  cur().push(textOp(MARGIN, PAGE_H - 28, input.theme.name, 9, true, accentText));
  const titleLines = wrapText(input.formTitle, PAGE_W - 2 * MARGIN, 17, true);
  titleLines.forEach((line, i) => cur().push(textOp(MARGIN, PAGE_H - 52 - i * 20, line, 17, true, text)));
  y = PAGE_H - 52 - titleLines.length * 20 - 6;
  const meta = `Réponse du ${dateFormat.format(input.createdAt)} — formulaire « ${input.formSlug} » v${input.version} — référence ${input.reference}`;
  wrapText(meta, PAGE_W - 2 * MARGIN, 9.5).forEach((line, i) => cur().push(textOp(MARGIN, y - 12 - i * 12, line, 9.5, false, muted)));
  y -= 12 + wrapText(meta, PAGE_W - 2 * MARGIN, 9.5).length * 12 + 10;
  cur().push(rectOp(MARGIN, y, PAGE_W - 2 * MARGIN, 0.8, border));
  y -= 20;

  const sectionTitle = (label: string) => {
    ensure(34);
    cur().push(rectOp(MARGIN, y - 12, 5, 5, accent));
    cur().push(textOp(MARGIN + 12, y - 12, label, 12, true, action));
    y -= 28;
  };

  // Section « Réponses » : libellé en gras à gauche, valeur à droite (retour à la ligne contrôlé).
  sectionTitle("Réponses");
  if (input.rows.length === 0) {
    ensure(20);
    cur().push(textOp(MARGIN, y - 12, "Aucune donnée.", 9.5, false, muted));
    y -= 20;
  }
  const labelX = MARGIN;
  const valueX = MARGIN + 175;
  const valueW = PAGE_W - MARGIN - valueX;
  for (const row of input.rows) {
    const labelLines = wrapText(row.label, valueX - labelX - 12, 9.5, true);
    const valueLines = wrapText(row.value, valueW, 9.5);
    const height = Math.max(labelLines.length, valueLines.length) * 12.5 + 6;
    ensure(height);
    const top = y;
    labelLines.forEach((line, i) => cur().push(textOp(labelX, top - 11 - i * 12.5, line, 9.5, true, text)));
    valueLines.forEach((line, i) => cur().push(textOp(valueX, top - 11 - i * 12.5, line, 9.5, false, text)));
    y = top - height;
    cur().push(rectOp(MARGIN, y, PAGE_W - 2 * MARGIN, 0.5, border));
    y -= 4;
  }
  y -= 12;

  // Section « Pièces jointes » : chaque fichier listé par son nom, avec type, taille et champ.
  if (input.attachments.length > 0) {
    sectionTitle(`Pièces jointes (${input.attachments.length})`);
    for (const attachment of input.attachments) {
      const nameLines = wrapText(attachment.fileName, PAGE_W - 2 * MARGIN - 16, 9.5, true);
      const meta = `${attachment.mimeType} — ${Math.ceil(attachment.sizeBytes / 1024)} Ko — champ ${attachment.fieldKey}`;
      const height = nameLines.length * 12.5 + 12 + 4;
      ensure(height);
      cur().push(rectOp(MARGIN + 1, y - 10, 4, 4, accent));
      nameLines.forEach((line, i) => cur().push(textOp(MARGIN + 12, y - 11 - i * 12.5, line, 9.5, true, text)));
      cur().push(textOp(MARGIN + 12, y - 11 - nameLines.length * 12.5 - 1, meta, 8.5, false, muted));
      y -= height;
    }
  }

  // Pied de page : numérotation sur chaque page.
  pages.forEach((ops, i) => {
    const footer = `Trameforms — ${input.theme.name} — page ${i + 1}/${pages.length}`;
    ops.push(textOp(PAGE_W / 2 - textWidth(footer, 8) / 2, 30, footer, 8, false, muted));
  });

  return pages.map((ops) => ops.join("\n"));
}

// Assemble le document PDF (objets, xref, trailer) à partir des flux de contenu des pages.
function assemblePdf(pageStreams: string[]): Uint8Array {
  const writer = new ByteWriter();
  writer.write("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const offsets: number[] = new Array(pageStreams.length * 2 + 5).fill(0);
  const obj = (n: number, body: string) => {
    offsets[n] = writer.length;
    writer.write(`${n} 0 obj\n${body}\nendobj\n`);
  };

  const pageCount = pageStreams.length;
  const firstPageObj = 5; // 1 catalogue, 2 pages, 3/4 polices
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pageStreams.map((_, i) => `${firstPageObj + 2 * i} 0 R`).join(" ")}] /Count ${pageCount} >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  pageStreams.forEach((stream, i) => {
    const pageObj = firstPageObj + 2 * i;
    const contentObj = pageObj + 1;
    obj(
      pageObj,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_W)} ${num(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    obj(contentObj, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  // Objets 1..4 (catalogue, pages, 2 polices) puis 2 objets par page : le plus grand numéro est
  // 4 + 2*pageCount — la xref couvre exactement 0..size (sinon la dernière entrée serait illisible).
  const size = firstPageObj - 1 + 2 * pageCount;
  const xrefStart = writer.length;
  writer.write(`xref\n0 ${size + 1}\n`);
  writer.write("0000000000 65535 f \n");
  for (let n = 1; n <= size; n++) {
    writer.write(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  }
  writer.write(`trailer\n<< /Size ${size + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return writer.toBytes();
}

// PDF récapitulatif complet (générateur interne).
export function buildSubmissionPdf(input: SubmissionPdfInput): Uint8Array {
  return assemblePdf(layoutPages(input));
}

// ---------------------------------------------------------------------------------------------------
// Connecteur Gotenberg (optionnel) : HTML self-contained rendu en PDF par Chromium.
// ---------------------------------------------------------------------------------------------------

// URL de Gotenberg retenue, ou null = connecteur désactivé (générateur interne, aucun appel réseau).
// Le connecteur reçoit le récapitulatif complet d'une réponse (données personnelles) : `GOTENBERG_URL`
// est soumise à checkWebhookUrl, exactement comme l'outbox des webhooks — HTTPS exigée en production,
// hôte approuvé par WEBHOOK_ALLOWED_HOSTS, aucun identifiant dans l'URL. Une URL rejetée ne transmet
// rien à un tiers mal configuré.
export function gotenbergUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw = (env.GOTENBERG_URL ?? "").trim();
  if (!raw) return null;
  const check = checkWebhookUrl(raw, env);
  if (!check.ok) {
    console.error(`[pdf] GOTENBERG_URL rejetée (${check.error}) : générateur interne utilisé, aucun appel réseau.`);
    return null;
  }
  return check.url.toString().replace(/\/+$/, "");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// HTML self-contained (styles inline, couleurs de la charte de l'espace) pour Gotenberg.
// Les couleurs sont re-validées en #RRGGBB : aucune valeur exotique ne peut sortir du bloc <style>.
export function submissionPdfHtml(input: SubmissionPdfInput): string {
  const raw = input.theme.colors;
  const c = {
    accent: safeHexColor(raw.accent),
    accentText: safeHexColor(raw.accentText),
    action: safeHexColor(raw.action),
    text: safeHexColor(raw.text),
    textMuted: safeHexColor(raw.textMuted),
    border: safeHexColor(raw.border),
  };
  const rows = input.rows.length
    ? input.rows
        .map((row) => `      <tr><th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`)
        .join("\n")
    : `      <tr><td colspan="2" class="muted">Aucune donnée.</td></tr>`;
  const attachments = input.attachments.length
    ? `    <ul class="attachments">\n${input.attachments
        .map(
          (a) =>
            `      <li><strong>${escapeHtml(a.fileName)}</strong> <span class="muted">${escapeHtml(a.mimeType)} — ${Math.ceil(a.sizeBytes / 1024)} Ko — champ ${escapeHtml(a.fieldKey)}</span></li>`,
        )
        .join("\n")}\n    </ul>`
    : "";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Réponse — ${escapeHtml(input.formTitle)}</title>
<style>
  body { font-family: Helvetica, Arial, sans-serif; color: ${c.text}; margin: 2.2em 2.4em; font-size: 11pt; }
  .bar { border-top: 6px solid ${c.accent}; padding-top: 0.6em; }
  .theme { color: ${c.accentText}; font-weight: bold; font-size: 9pt; margin: 0; }
  h1 { color: ${c.text}; font-size: 17pt; margin: 0.35em 0 0.2em; }
  .meta { color: ${c.textMuted}; font-size: 9.5pt; margin: 0 0 1.2em; }
  h2 { color: ${c.action}; font-size: 12pt; border-bottom: 1px solid ${c.border}; padding-bottom: 0.3em; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; vertical-align: top; padding: 0.35em 0.6em 0.35em 0; border-bottom: 1px solid ${c.border}; font-size: 10pt; }
  th { width: 32%; font-weight: bold; }
  ul.attachments { padding-left: 1.1em; }
  .muted { color: ${c.textMuted}; }
  .footer { color: ${c.textMuted}; font-size: 8pt; margin-top: 2em; }
</style>
</head>
<body>
  <div class="bar">
    <p class="theme">${escapeHtml(input.theme.name)}</p>
    <h1>${escapeHtml(input.formTitle)}</h1>
    <p class="meta">Réponse du ${escapeHtml(dateFormat.format(input.createdAt))} — formulaire « ${escapeHtml(input.formSlug)} » v${input.version} — référence ${escapeHtml(input.reference)}</p>
  </div>
  <h2>Réponses</h2>
  <table>
${rows}
  </table>
  ${attachments ? `<h2>Pièces jointes (${input.attachments.length})</h2>\n${attachments}` : ""}
  <p class="footer">Trameforms — ${escapeHtml(input.theme.name)}</p>
</body>
</html>
`;
}

const GOTENBERG_BOUNDARY = "----TrameformsPdfBoundary7d4c1f9a2b";
const GOTENBERG_TIMEOUT_MS = 20_000;

// Appel Gotenberg : POST multipart du HTML (`files` = index.html) sur /forms/chromium/convert/html.
export async function gotenbergConvertHtml(
  html: string,
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${GOTENBERG_BOUNDARY}\r\nContent-Disposition: form-data; name="files"; filename="index.html"\r\nContent-Type: text/html; charset=utf-8\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${GOTENBERG_BOUNDARY}--\r\n`);
  const htmlBytes = encoder.encode(html);
  const body = new Uint8Array(head.length + htmlBytes.length + tail.length);
  body.set(head, 0);
  body.set(htmlBytes, head.length);
  body.set(tail, head.length + htmlBytes.length);

  const response = await fetchFn(`${baseUrl}/forms/chromium/convert/html`, {
    method: "POST",
    headers: { "Content-Type": `multipart/form-data; boundary=${GOTENBERG_BOUNDARY}` },
    body,
    // Jamais de redirection suivie : le corps contient des données personnelles.
    redirect: "manual",
    signal: AbortSignal.timeout(GOTENBERG_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gotenberg a répondu HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

// Moteur retenu : Gotenberg si `GOTENBERG_URL` est défini (avec repli interne en cas d'échec),
// sinon le générateur interne. `env` et `fetchFn` sont injectables pour les tests.
export async function renderSubmissionPdf(
  input: SubmissionPdfInput,
  env: Record<string, string | undefined> = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<Uint8Array> {
  const baseUrl = gotenbergUrl(env);
  if (baseUrl) {
    try {
      return await gotenbergConvertHtml(submissionPdfHtml(input), baseUrl, fetchFn);
    } catch (error) {
      console.error(
        `[pdf] Gotenberg (${baseUrl}) indisponible, repli sur le générateur interne :`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return buildSubmissionPdf(input);
}
