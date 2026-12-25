// Pièces jointes : règles de dépôt (POST /api/uploads), stockage disque et rattachement à la
// soumission. Sans accès à la base : les requêtes vivent dans attachments.ts.
//
// - Le type est détecté sur les premiers octets du fichier ; l'extension et le type annoncés par
//   le navigateur ne font jamais foi.
// - Le fichier est écrit dans UPLOAD_DIR sous une clé aléatoire de 192 bits (aucun nom fourni
//   par l'internaute sur le disque).
// - L'URL transmise à n8n suit celle de Jotform (`…/uploads/<compte>/<formID>/<submissionID>/<nom>`) :
//   `<FORMS_PUBLIC_URL>/uploads/<formID>/<submissionID>/<clé>/<nom>`, nom d'origine en dernier segment.

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FormioComponent, FormioSchema } from "./jotform/import";
import type { Mode } from "./mode";
import type { TenantContext } from "./tenant/types";
import type { ValidationError } from "./validate";

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
// Une pièce déposée mais jamais rattachée à une soumission est refusée puis purgée après ce délai.
export const PENDING_TTL_MS = 24 * 3_600_000;

// Plafond global (octets), réglable par UPLOAD_MAX_BYTES ; le réglage du champ ne peut que l'abaisser.
export function maxUploadBytes(): number {
  const value = Number(process.env.UPLOAD_MAX_BYTES);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_MAX_UPLOAD_BYTES;
}

// ---------------------------------------------------------------------------------------------
// Détection du type sur le contenu

export type FileKind = { mime: string; extensions: string[] };

const KINDS = {
  pdf: { mime: "application/pdf", extensions: ["pdf"] },
  jpeg: { mime: "image/jpeg", extensions: ["jpg", "jpeg", "jfif"] },
  png: { mime: "image/png", extensions: ["png"] },
  gif: { mime: "image/gif", extensions: ["gif"] },
  webp: { mime: "image/webp", extensions: ["webp"] },
  heic: { mime: "image/heic", extensions: ["heic", "heif"] },
  doc: { mime: "application/msword", extensions: ["doc"] },
  xls: { mime: "application/vnd.ms-excel", extensions: ["xls"] },
  ppt: { mime: "application/vnd.ms-powerpoint", extensions: ["ppt"] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: ["docx"] },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extensions: ["xlsx"] },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extensions: ["pptx"] },
  odt: { mime: "application/vnd.oasis.opendocument.text", extensions: ["odt"] },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", extensions: ["ods"] },
  odp: { mime: "application/vnd.oasis.opendocument.presentation", extensions: ["odp"] },
  rtf: { mime: "application/rtf", extensions: ["rtf"] },
} satisfies Record<string, FileKind>;

// Libellé lisible de la liste blanche, pour les messages d'erreur.
export const ACCEPTED_TYPES_LABEL = "PDF, JPG, PNG, GIF, WebP, HEIC, Word, Excel, PowerPoint, OpenDocument, RTF";

const HEIF_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"]);

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return Buffer.from(bytes.subarray(start, end)).toString("latin1");
}

function contains(bytes: Uint8Array, text: string, encoding: "latin1" | "utf16le" = "latin1"): boolean {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(Buffer.from(text, encoding));
}

// Conteneur ZIP : seuls les formats bureautiques sont admis, une archive quelconque est refusée.
// Les noms d'entrée figurent en clair dans l'archive (en-têtes locaux et répertoire central).
function zipKind(bytes: Uint8Array): FileKind | null {
  if (ascii(bytes, 30, 38) === "mimetype") {
    const mimetype = ascii(bytes, 38, 38 + 60);
    if (mimetype.startsWith(KINDS.odt.mime)) return KINDS.odt;
    if (mimetype.startsWith(KINDS.ods.mime)) return KINDS.ods;
    if (mimetype.startsWith(KINDS.odp.mime)) return KINDS.odp;
    return null;
  }
  if (!contains(bytes, "[Content_Types].xml")) return null;
  if (contains(bytes, "word/document.xml")) return KINDS.docx;
  if (contains(bytes, "xl/workbook.xml")) return KINDS.xlsx;
  if (contains(bytes, "ppt/presentation.xml")) return KINDS.pptx;
  return null;
}

// Ancien format Office (conteneur OLE) : le nom du flux principal est écrit en UTF-16.
function oleKind(bytes: Uint8Array): FileKind | null {
  if (contains(bytes, "WordDocument", "utf16le")) return KINDS.doc;
  if (contains(bytes, "Workbook", "utf16le") || contains(bytes, "Book", "utf16le")) return KINDS.xls;
  if (contains(bytes, "PowerPoint Document", "utf16le")) return KINDS.ppt;
  return null;
}

export function detectFileType(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return KINDS.pdf; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return KINDS.jpeg;
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return KINDS.png;
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return KINDS.gif;
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return KINDS.webp;
  if (ascii(bytes, 4, 8) === "ftyp" && HEIF_BRANDS.has(ascii(bytes, 8, 12))) return KINDS.heic;
  if (ascii(bytes, 0, 5) === "{\\rtf") return KINDS.rtf;
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return zipKind(bytes);
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return oleKind(bytes);
  return null;
}

// ---------------------------------------------------------------------------------------------
// Lecture bornée du corps

// Lit un corps de requête en refusant d'en tamponner plus de `maxBytes` : la lecture s'arrête (et le
// flux est annulé) dès le dépassement, que `Content-Length` soit absent, faux ou en chunked.
// `null` : corps trop gros.
export async function readBodyCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// ---------------------------------------------------------------------------------------------
// Noms, tailles, réglages du champ

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

// Nom d'origine réduit à un segment d'URL sûr : sans chemin, caractères de contrôle ni séparateurs.
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f"<>|:*?#%]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  if (!clean) return "fichier";
  if (clean.length <= 120) return clean;
  const ext = extensionOf(clean);
  return ext ? `${clean.slice(0, 115 - ext.length)}.${ext}` : clean.slice(0, 120);
}

// « 10MB », « 500KB », « 1.5 MB », « 2048 » (octets) → octets. Unités binaires, comme Formio.
export function parseSize(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(b|kb|mb|gb)?\s*$/i.exec(String(value));
  if (!match) return null;
  const units: Record<string, number> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
  return Math.floor(Number(match[1].replace(",", ".")) * units[(match[2] ?? "b").toLowerCase()]);
}

export function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 2) return `${Math.round((bytes / 1024 ** 2) * 10) / 10} Mo`;
  return `${Math.ceil(bytes / 1024)} Ko`;
}

// Composants « file » dont la valeur est à la racine des données (les pages, panneaux et colonnes
// n'imbriquent pas les données ; les grilles et conteneurs, si : non pris en charge).
const DATA_NESTING = new Set(["container", "datagrid", "editgrid", "datamap", "tree", "form", "dynamicWizard"]);

export function fileComponents(schema: FormioSchema): FormioComponent[] {
  const found: FormioComponent[] = [];
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const component of list as FormioComponent[]) {
      if (!component || typeof component !== "object") continue;
      if (component.type === "file") {
        found.push(component);
        continue;
      }
      if (component.tree === true || DATA_NESTING.has(component.type)) continue;
      walk(component.components);
      // `rows` est un nombre de lignes sur un « Texte long ».
      for (const column of Array.isArray(component.columns) ? component.columns : []) walk(column?.components);
      for (const row of Array.isArray(component.rows) ? component.rows : []) {
        for (const cell of Array.isArray(row) ? row : []) walk(cell?.components);
      }
    }
  };
  walk(schema.components);
  return found;
}

// Plafond effectif d'un champ : son réglage Formio (`fileMaxSize`), borné par le plafond global.
export function fieldMaxBytes(component: FormioComponent, globalMax = maxUploadBytes()): number {
  const own = parseSize(component.fileMaxSize);
  return own && own > 0 ? Math.min(own, globalMax) : globalMax;
}

// Réglage `filePattern` du champ (« .pdf,.jpg », « image/* », « application/pdf », « * »),
// appliqué au nom et au type détecté. Vide : tout type de la liste blanche.
export function acceptsFile(component: FormioComponent, fileName: string, mime: string): boolean {
  const pattern = typeof component.filePattern === "string" ? component.filePattern.trim() : "";
  if (!pattern || pattern === "*") return true;
  const ext = extensionOf(fileName);
  return pattern
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .some((part) => {
      if (part === "*") return true;
      if (part.startsWith(".")) return part.slice(1) === ext;
      if (part.endsWith("/*")) return mime.startsWith(part.slice(0, -1));
      return part === mime;
    });
}

// ---------------------------------------------------------------------------------------------
// Stockage disque

export const STORAGE_KEY_PATTERN = /^[A-Za-z0-9_-]{32}$/;
// Identifiant d'espace : un UUID (jamais un chemin, jamais un nom fourni par le client).
const WORKSPACE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Disposition disque d'une pièce (ADR 0001 §6.2.1) : le chemin dépend de la colonne
// `Attachment.storageLayout`, jamais du mode seul.
export type StorageLayout = "FLAT" | "WORKSPACE";

export function newStorageKey(): string {
  return randomBytes(24).toString("base64url");
}

export function uploadDir(): string {
  // Chemin lu à l'exécution : rien à embarquer dans la compilation.
  return path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || "./data/uploads");
}

// Chemin d'une pièce en disposition WORKSPACE : UPLOAD_DIR/<workspaceId>/<storageKey>. `workspaceId`
// doit être un UUID (jamais un segment de chemin) et le chemin résolu doit rester sous le dossier de
// l'espace (refus de traversée, défense en profondeur).
export function workspaceStoragePath(workspaceId: string, storageKey: string): string {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) throw new Error("Clé de stockage invalide");
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) throw new Error("Identifiant d'espace invalide");
  const dir = path.join(uploadDir(), workspaceId);
  const resolved = path.resolve(dir, storageKey);
  if (resolved !== path.join(dir, storageKey)) throw new Error("Chemin hors du dossier de l'espace");
  return resolved;
}

function flatStoragePath(storageKey: string): string {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) throw new Error("Clé de stockage invalide");
  return path.join(uploadDir(), storageKey);
}

// Chemin d'une pièce selon SA disposition (le `TenantContext` fournit l'espace en WORKSPACE).
export function storagePathFor(ctx: TenantContext, storageKey: string, layout: StorageLayout): string {
  return layout === "WORKSPACE" ? workspaceStoragePath(ctx.workspaceId, storageKey) : flatStoragePath(storageKey);
}

// Disposition des nouvelles pièces : self-hosted reste FLAT (comportement Exemple inchangé), saas
// toujours WORKSPACE (ADR 0001 §6.2.1).
export function storageLayoutForMode(mode: Mode): StorageLayout {
  return mode === "saas" ? "WORKSPACE" : "FLAT";
}

export async function saveFile(ctx: TenantContext, storageKey: string, layout: StorageLayout, bytes: Uint8Array): Promise<void> {
  const target = storagePathFor(ctx, storageKey, layout);
  await mkdir(path.dirname(target), { recursive: true });
  // « wx » : jamais d'écrasement d'un fichier existant.
  await writeFile(target, bytes, { flag: "wx", mode: 0o600 });
}

export function readStoredFile(ctx: TenantContext, storageKey: string, layout: StorageLayout): Promise<Buffer> {
  return readFile(storagePathFor(ctx, storageKey, layout));
}

export async function removeFile(ctx: TenantContext, storageKey: string, layout: StorageLayout): Promise<void> {
  await unlink(storagePathFor(ctx, storageKey, layout)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

// Suppression d'un espace : retire tout son dossier, y compris un fichier que plus aucune ligne ne
// cite. Un dossier absent n'est pas une erreur (purge reprise) ; tout autre échec est propagé.
export async function removeWorkspaceDirectory(workspaceId: string): Promise<void> {
  // L'UUID est exigé : une valeur vide ou « .. » viserait UPLOAD_DIR entier.
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) throw new Error("Identifiant d'espace invalide");
  await rm(path.join(uploadDir(), workspaceId), { recursive: true, force: true });
}

// ---------------------------------------------------------------------------------------------
// URLs

// Base absolue des liens transmis à n8n : FORMS_PUBLIC_URL derrière un proxy, sinon l'origine de la requête.
export function publicBaseUrl(requestOrigin: string): string {
  return (process.env.FORMS_PUBLIC_URL || requestOrigin).replace(/\/+$/, "");
}

// Identifiants qui figurent dans l'URL, comme chez Jotform : formID et submissionID Jotform en
// mode compatible, sinon slug et identifiant H-Box Forms.
export function formRef(form: { slug: string; legacyFormId: string | null }): string {
  return form.legacyFormId || form.slug;
}

export function submissionRef(submission: { id: string; externalId: string | null }): string {
  return submission.externalId || submission.id;
}

export function attachmentUrl(base: string, refs: { form: string; submission: string; storageKey: string; fileName: string }): string {
  return [base, "uploads", refs.form, refs.submission, refs.storageKey, refs.fileName].map((part, i) => (i === 0 ? part : encodeURIComponent(part))).join("/");
}

// URL rendue au navigateur juste après le dépôt : la soumission n'existe pas encore, ce lien ne
// sert rien tant que la pièce n'est pas rattachée.
export function pendingUrl(base: string, storageKey: string, fileName: string): string {
  return `${base}/uploads/${storageKey}/${encodeURIComponent(fileName)}`;
}

// ---------------------------------------------------------------------------------------------
// Rattachement à la soumission

export type StoredAttachment = {
  id: string;
  formId: string;
  submissionId: string | null;
  fieldKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  storageLayout: StorageLayout;
  createdAt: Date;
};

// Clé de stockage citée par une entrée de fichier Formio : rendue par /api/uploads (`data.storageKey`),
// ou lue dans l'URL de dépôt.
export function storageKeyOf(entry: unknown): string | null {
  if (!entry || typeof entry !== "object") return null;
  const { data, url } = entry as { data?: { storageKey?: unknown }; url?: unknown };
  if (typeof data?.storageKey === "string" && STORAGE_KEY_PATTERN.test(data.storageKey)) return data.storageKey;
  if (typeof url === "string") {
    const segments = url.split("?")[0].split("/");
    const key = segments.find((segment) => STORAGE_KEY_PATTERN.test(segment));
    if (key) return key;
  }
  return null;
}

export function referencedStorageKeys(components: FormioComponent[], data: Record<string, unknown>): string[] {
  const keys = new Set<string>();
  for (const component of components) {
    const value = data[component.key];
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      const key = storageKeyOf(entry);
      if (key) keys.add(key);
    }
  }
  return [...keys];
}

export type FileEntry = { storage: "url"; name: string; originalName: string; url: string; size: number; type: string };

// Remplace chaque valeur de champ fichier par les métadonnées enregistrées au dépôt (jamais celles
// du navigateur) et l'URL définitive. Toute pièce inconnue, d'un autre formulaire ou d'un autre
// champ, déjà rattachée ou expirée est refusée.
export function resolveFileValues(params: {
  components: FormioComponent[];
  data: Record<string, unknown>;
  formId: string;
  attachments: StoredAttachment[];
  urlFor: (attachment: StoredAttachment) => string;
  now?: Date;
}): { data: Record<string, unknown>; attachmentIds: string[]; errors: ValidationError[] } {
  const { components, formId, urlFor } = params;
  const now = params.now ?? new Date();
  const byKey = new Map(params.attachments.map((attachment) => [attachment.storageKey, attachment]));
  const data = { ...params.data };
  const attachmentIds: string[] = [];
  const errors: ValidationError[] = [];
  const seen = new Set<string>();

  for (const component of components) {
    const value = data[component.key];
    if (value === undefined || value === null || value === "") continue;
    const label = String(component.label ?? component.key);
    const fail = (message: string) => errors.push({ path: component.key, message: `${label} : ${message}` });

    if (!Array.isArray(value)) {
      fail("pièce jointe invalide");
      continue;
    }
    if (value.length > 1 && component.multiple !== true) {
      fail("un seul fichier accepté");
      continue;
    }
    const entries: FileEntry[] = [];
    for (const entry of value) {
      const key = storageKeyOf(entry);
      const attachment = key ? byKey.get(key) : undefined;
      const usable =
        attachment &&
        !seen.has(attachment.storageKey) &&
        attachment.formId === formId &&
        attachment.fieldKey === component.key &&
        attachment.submissionId === null &&
        now.getTime() - attachment.createdAt.getTime() < PENDING_TTL_MS;
      if (!usable) {
        fail("pièce jointe introuvable ou expirée, déposez le fichier à nouveau");
        entries.length = 0;
        break;
      }
      seen.add(attachment.storageKey);
      attachmentIds.push(attachment.id);
      entries.push({
        storage: "url",
        name: attachment.fileName,
        originalName: attachment.fileName,
        url: urlFor(attachment),
        size: attachment.sizeBytes,
        type: attachment.mimeType,
      });
    }
    data[component.key] = entries;
  }
  return { data, attachmentIds, errors };
}
