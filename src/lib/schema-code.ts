// Code exécutable contenu dans un schéma Formio, et garde des schémas reçus par l'API.
//
// La validation serveur d'une réponse (src/lib/validate.ts) passe par @formio/core, qui exécute avec
// `new Function` le JavaScript porté par le schéma : validation personnalisée, valeur calculée,
// condition, logique avancée, date « moment(…) ». Ce code voit l'environnement du serveur. Une clé
// API ne doit donc jamais pouvoir en introduire : un schéma reçu par l'API ne contient que le code
// déjà présent dans la version qu'il remplace (posé depuis l'éditeur par un membre de l'espace).
//
// La garde se fait sur le NOM des propriétés, à n'importe quelle profondeur, et penche vers le refus.
// JSONLogic (un objet ou une liste à la place du texte) est du code comme un autre : @formio/core lui
// ajoute les opérateurs Lodash, dont `_invoke`, qui mène au constructeur `Function`. `noeval` n'y
// change rien. Seules les conditions simples (`conditional.show/when/eq`, `conditions`) restent permises.

import { getMode, type Mode } from "./mode";

// Propriétés dont la valeur est exécutée par Formio (serveur ou navigateur), texte ou JSONLogic.
const CODE_KEYS = new Set([
  "calculateValue", "check", "conditionalAddButton", "controller", "custom", "customAction",
  "customBlacklistedWords", "customConditional", "customDefaultValue", "disableFunction", "function",
  "isValidCheck", "javascript", "json", "mapFunction", "module", "nextPage", "onChange", "onClick",
  "onSetItems", "row", "schemaDefinition",
]);
// Propriétés prises en bloc : la logique avancée peut poser n'importe quelle propriété à l'exécution
// (donc du code sous un nom anodin) et `fetch` porte des requêtes et leur code.
const CODE_BLOCKS = new Set(["logic", "fetch"]);
// Dates évaluées comme du code dès qu'elles ne sont pas une date littérale.
const DATE_KEYS = new Set(["minDate", "maxDate", "defaultDate", "disabledDates"]);
const LITERAL_DATE = /^[0-9TZ:.,+\-/ ]*$/;
// Gabarits : `{{ item.label }}` lit une valeur ; toute autre expression, et `{% … %}`, est du code.
const TEMPLATE = /\{\{([\s\S]*?)\}\}/g;
const TEMPLATE_PATH = /^\{?\s*[\w$]+(?:\.[\w$]+)*\s*$/;

// Un schéma réel dépasse rarement une vingtaine de niveaux ; la borne évite l'épuisement de pile des
// parcours récursifs (comptage des questions, copie, rendu).
export const MAX_SCHEMA_DEPTH = 200;

export class SchemaTooDeepError extends Error {
  constructor() {
    super(`Schéma trop imbriqué (${MAX_SCHEMA_DEPTH} niveaux maximum).`);
    this.name = "SchemaTooDeepError";
  }
}

export type SchemaCode = { key: string; code: string };

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === "" || value === false) return true;
  return typeof value === "object" && Object.keys(value).length === 0;
}

function hasTemplateCode(text: string): boolean {
  if (text.includes("{%")) return true;
  // Rien ne se referme après le dernier `}}` : s'y arrêter garde la recherche linéaire.
  const closed = text.slice(0, text.lastIndexOf("}}") + 2);
  return [...closed.matchAll(TEMPLATE)].some((match) => !TEMPLATE_PATH.test(match[1]));
}

// Une liste à la place d'un texte est convertie en texte avant d'être interprétée : un gabarit coupé
// entre deux éléments redevient entier.
function joinedText(list: unknown[]): string {
  return list.flat(MAX_SCHEMA_DEPTH).map((item) => (typeof item === "string" ? item : "")).join(",");
}

// `data.json` d'une liste déroulante : ses choix, lus et jamais évalués. Seule une liste est exemptée.
function isChoiceList(parentKey: string, key: string, value: unknown): boolean {
  return parentKey === "data" && key === "json" && Array.isArray(value);
}

// Parcours itératif : la profondeur est contrôlée ici, avant tout parcours récursif.
export function schemaCode(schema: unknown): SchemaCode[] {
  const found: SchemaCode[] = [];
  const stack: { key: string; value: unknown; depth: number }[] = [{ key: "", value: schema, depth: 0 }];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const { key, value, depth } = item;
    if (depth > MAX_SCHEMA_DEPTH) throw new SchemaTooDeepError();
    if (typeof value === "string") {
      const code =
        (CODE_KEYS.has(key) && value.trim() !== "") ||
        (DATE_KEYS.has(key) && !LITERAL_DATE.test(value)) ||
        hasTemplateCode(value);
      if (code) found.push({ key, code: value });
      continue;
    }
    if (value === null || typeof value !== "object") continue;
    if (Array.isArray(value)) {
      const text = joinedText(value);
      if (hasTemplateCode(text)) found.push({ key, code: text });
    }
    // Le contenu d'un bloc est quand même parcouru, pour en contrôler la profondeur.
    for (const [childKey, child] of Object.entries(value)) {
      const inherited = Array.isArray(value) ? key : childKey;
      stack.push({ key: isChoiceList(key, childKey, child) ? "" : inherited, value: child, depth: depth + 1 });
    }
  }
  return [...found, ...codeBlocks(schema)];
}

// Code qui n'est pas un texte : logique avancée, `fetch`, et toute valeur structurée d'une propriété
// exécutable. Appelée après le contrôle de profondeur : la sérialisation d'un bloc est bornée.
function codeBlocks(schema: unknown): SchemaCode[] {
  const found: SchemaCode[] = [];
  const stack: { key: string; value: unknown }[] = [{ key: "", value: schema }];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const { key: parentKey, value } = item;
    if (value === null || typeof value !== "object") continue;
    for (const [key, child] of Object.entries(value)) {
      const block =
        CODE_BLOCKS.has(key) ||
        (CODE_KEYS.has(key) && typeof child !== "string" && !isChoiceList(parentKey, key, child));
      if (block && !isEmpty(child)) found.push({ key, code: canonicalJson(child) });
      else stack.push({ key, value: child });
    }
  }
  return found;
}

// PostgreSQL (jsonb) ne garde pas l'ordre des clés : un bloc relu puis renvoyé doit rester égal.
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

// Noms des propriétés qui portent un code absent du schéma remplacé. Vide : rien de nouveau.
export function newSchemaCode(schema: unknown, replaced?: unknown): string[] {
  const id = ({ key, code }: SchemaCode) => `${key}\n${code}`;
  const known = new Set(replaced === undefined ? [] : schemaCode(replaced).map(id));
  return [...new Set(schemaCode(schema).filter((item) => !known.has(id(item))).map((item) => item.key))].sort();
}

// Refus saas : un schéma qui porte du code exécutable, d'où qu'il vienne (éditeur, API, import,
// copie, version déjà en base). `keys` : les propriétés fautives, triées, « texte » pour du code
// porté par un gabarit.
export class SaasSchemaCodeError extends Error {
  constructor(readonly keys: string[]) {
    super(`Code exécutable refusé en mode saas (${keys.join(", ")}) : retirez-le du schéma.`);
    this.name = "SaasSchemaCodeError";
  }
}

// En mode saas, AUCUN code exécutable n'est accepté dans un schéma — pas seulement le code nouveau :
// le serveur est partagé entre espaces, et le code d'un schéma voit les secrets et les autres espaces.
// La garde vaut à l'enregistrement (éditeur compris), à la publication, à la copie, à la remise en
// ligne et à la validation d'une réponse (une version déjà en base n'est jamais évaluée). En
// self-hosted, aucun changement : l'instance est à un seul client, qui répond de son propre code.
// Lève SchemaTooDeepError si l'imbrication est démesurée. `mode` : celui de l'instance par défaut.
export function assertSaasCodeFree(schema: unknown, mode: Mode = getMode()): void {
  if (mode !== "saas") return;
  const found = schemaCode(schema);
  if (found.length === 0) return;
  throw new SaasSchemaCodeError([...new Set(found.map((item) => item.key || "texte"))].sort());
}
