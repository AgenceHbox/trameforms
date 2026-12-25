// Format du fichier d'échange d'un widget de bibliothèque (docs/widgets/fichier-de-widget.md).
//
// Un seul fichier JSON : la fiche (description longue, catégorie, icône, liens, capture), le manifeste, la
// source et une empreinte. Il est lu comme des données : rien de ce qu'il contient n'est exécuté, chargé ni affiché en
// HTML. L'empreinte détecte un fichier abîmé ou retouché ; elle ne prouve pas qui l'a écrit.

import { createHash } from "node:crypto";
import type { WidgetSource } from "./library";
import { canonicalJson } from "./library-store";
import { contractAccepted, WIDGET_CONTRACT_VERSION, type WidgetManifest } from "./manifest";
import { MAX_WIDGET_FILE_BYTES, WIDGET_FILE_MESSAGES, type WidgetFileErrorCode } from "./widget-file-messages";

export const WIDGET_FILE_FORMAT = "trameforms-widget";
export const WIDGET_FILE_VERSION = 1;
// Un manifeste réel dépasse rarement dix niveaux ; la borne protège les parcours récursifs.
const MAX_DEPTH = 40;

// Ce que le manifeste ne porte pas. Un lien ou une capture absents valent null ; la capture est une adresse
// « data: ».
export type WidgetFileCard = {
  description: string;
  category: string;
  icon: string;
  demoUrl: string | null;
  videoUrl: string | null;
  screenshot: string | null;
  accessible: boolean;
};
export type WidgetFileContent = { card: WidgetFileCard; manifest: WidgetManifest; source: WidgetSource };
// Contenu lu, à l'empreinte vérifiée. Manifeste et source restent à contrôler (library-exchange.ts).
export type ReadWidgetFile = { card: WidgetFileCard; manifest: Record<string, unknown>; source: Record<string, unknown>; checksum: string };

export class WidgetFileError extends Error {
  constructor(readonly code: WidgetFileErrorCode, readonly details: string[] = []) {
    super([WIDGET_FILE_MESSAGES[code], ...details].join(" "));
    this.name = "WidgetFileError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const isText = (value: unknown) => typeof value === "string";
const isTextOrNull = (value: unknown) => value === null || isText(value);
const CARD_FIELDS: Record<keyof WidgetFileCard, (value: unknown) => boolean> = {
  description: isText,
  category: isText,
  icon: isText,
  demoUrl: isTextOrNull,
  videoUrl: isTextOrNull,
  screenshot: isTextOrNull,
  accessible: (value) => typeof value === "boolean",
};
// Types seulement : adresses, image, catégorie et longueurs sont contrôlées par checkCard.
const isCard = (value: unknown): value is WidgetFileCard =>
  isRecord(value) && hasExactKeys(value, Object.keys(CARD_FIELDS)) && Object.entries(CARD_FIELDS).every(([key, accepts]) => accepts(value[key]));

const tooDeep =(value: unknown, left = MAX_DEPTH): boolean =>
  typeof value === "object" && value !== null && (left === 0 || Object.values(value).some((item) => tooDeep(item, left - 1)));

const fileChecksum = (content: { card: unknown; manifest: unknown; source: unknown }) =>
  createHash("sha256").update(canonicalJson(content)).digest("hex");

export function writeWidgetFile({ card, manifest, source }: WidgetFileContent): string {
  const content = { card, manifest, source };
  const text = `${JSON.stringify({ format: WIDGET_FILE_FORMAT, formatVersion: WIDGET_FILE_VERSION, ...content, checksum: fileChecksum(content) }, null, 2)}\n`;
  if (Buffer.byteLength(text, "utf8") > MAX_WIDGET_FILE_BYTES || tooDeep(content)) throw new WidgetFileError("not_exportable");
  return text;
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new WidgetFileError("unreadable");
  }
}

// Une plage plus récente (« ^1.2 », « ^2.0 ») se dit ; une plage mal formée relève du manifeste.
function isNewerContract(range: unknown): boolean {
  if (typeof range !== "string" || contractAccepted(range)) return false;
  const [major, minor] = (/^\^(\d{1,6})\.(\d{1,6})$/.exec(range) ?? []).slice(1).map(Number);
  const [ownMajor, ownMinor] = WIDGET_CONTRACT_VERSION.split(".").map(Number);
  return major > ownMajor || (major === ownMajor && minor > ownMinor);
}

export function readWidgetFile(bytes: Uint8Array): ReadWidgetFile {
  if (bytes.byteLength === 0) throw new WidgetFileError("empty");
  if (bytes.byteLength > MAX_WIDGET_FILE_BYTES) throw new WidgetFileError("too_large");
  const raw = parseJson(bytes);
  if (!isRecord(raw) || raw.format !== WIDGET_FILE_FORMAT) throw new WidgetFileError("not_a_widget");
  if (typeof raw.formatVersion === "number" && raw.formatVersion > WIDGET_FILE_VERSION) throw new WidgetFileError("newer_format");
  const { card, manifest, source, checksum } = raw;
  if (
    raw.formatVersion !== WIDGET_FILE_VERSION ||
    !hasExactKeys(raw, ["format", "formatVersion", "card", "manifest", "source", "checksum"]) ||
    !isCard(card) ||
    !isRecord(manifest) ||
    !isRecord(source) ||
    tooDeep(raw)
  ) {
    throw new WidgetFileError("invalid_shape");
  }
  if (checksum !== fileChecksum({ card, manifest, source })) throw new WidgetFileError("bad_checksum");
  if (isNewerContract(manifest.contractVersion)) throw new WidgetFileError("newer_contract");
  return { card, manifest, source, checksum };
}
