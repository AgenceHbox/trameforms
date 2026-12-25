// Préremplissage d'un formulaire public depuis les paramètres d'URL (`?cle=valeur`) et filtrage des
// données d'un brouillon répondant (« Reprendre plus tard »).
//
// Règles de sécurité (V2.2, TO DO #63) :
// - seules les clés des composants « question » du schéma publié sont retenues : `input: true`, en
//   surface (jamais imbriquées dans un conteneur de données type datagrid), avec une clé non vide ;
// - jamais de champ sensible ou non saisissable : `file`, `hidden`, `password`, `signature`,
//   `button` (la mise en page n'a pas `input: true`) ;
// - une clé inconnue du schéma est ignorée, une valeur vide ignorée, le nombre de paramètres et la
//   longueur de chaque valeur sont bornés ;
// - les valeurs d'URL sont des chaînes, transmises telles quelles comme données Formio : jamais
//   interprétées comme du HTML (Formio les pose en valeur de champ, jamais en HTML) — aucun XSS.
//
// Module pur (aucun import node) : utilisable côté navigateur (FormRenderer) et serveur (routes).

import type { FormioComponent, FormioSchema } from "./jotform/import";
import { isBoundedValue } from "./widgets/frame-protocol";
import { isLibraryComponent, WIDGET_FRAME_KEY } from "./widgets/library";
import { forEachComponent } from "./widgets/pinning";

// Champs exclus du préremplissage et des brouillons : fichiers (les pièces jointes passent par
// /api/uploads), champs cachés (état interne), mots de passe et signatures (jamais préremplis), boutons.
const SENSITIVE_TYPES = new Set(["file", "hidden", "password", "signature", "button"]);

// Conteneurs qui imbriquent les données (même liste que widgets/pinning) : leur propre clé n'est pas
// préremplissable — leur valeur est un tableau/objet de lignes, pas une valeur de champ.
const DATA_NESTING_TYPES = new Set(["container", "datagrid", "editgrid", "datamap", "tree", "form", "dynamicWizard"]);

export const PREFILL_MAX_PARAMS = 100;
export const PREFILL_MAX_VALUE_CHARS = 4_096;
// Brouillon : mêmes bornes, plus une profondeur et un nombre d'éléments bornés par valeur.
export const DRAFT_MAX_KEYS = 100;
export const DRAFT_MAX_DEPTH = 6;
export const DRAFT_MAX_ITEMS = 50;

// Clés autorisées du schéma publié : composants question en surface, hors champs sensibles.
export function prefillableKeys(schema: FormioSchema): Set<string> {
  const keys = new Set<string>();
  forEachComponent(schema.components, (component, nested) => {
    if (nested) return;
    if (DATA_NESTING_TYPES.has(component.type) || component.tree === true) return;
    if (component.input !== true) return;
    if (typeof component.key !== "string" || component.key === "") return;
    if (SENSITIVE_TYPES.has(component.type)) return;
    // Une adresse ne porte que du texte : un widget qui attend autre chose n'est pas prérempli.
    const frame = component[WIDGET_FRAME_KEY] as { valueSchema?: { type?: unknown } | null } | undefined;
    if (isLibraryComponent(component) && frame?.valueSchema?.type !== "string") return;
    keys.add(component.key);
  });
  return keys;
}

// Formulaire repris de Jotform : les liens déjà diffusés (n8n, mails types) préremplissent par NOM
// de question (« ?dossier=123 »), alors que la clé Trameforms est `q<qid>_<nom>`. Nom → composant,
// parmi les seules clés autorisées ; un nom porté par deux questions est ambigu, donc ignoré.
function jotformNames(schema: FormioSchema, allowed: Set<string>): Map<string, FormioComponent> {
  const names = new Map<string, FormioComponent>();
  const ambiguous = new Set<string>();
  forEachComponent(schema.components, (component, nested) => {
    if (nested || !allowed.has(component.key)) return;
    if (!(component.properties as { jotformType?: string } | undefined)?.jotformType) return;
    const name = /^q\d+_(.+)$/.exec(component.key)?.[1];
    if (!name) return;
    if (names.has(name)) ambiguous.add(name);
    names.set(name, component);
  });
  for (const name of ambiguous) names.delete(name);
  return names;
}

// Valeur d'un lien Jotform → valeur Formio. Comme Jotform, une option inconnue ou une date illisible
// est ignorée (undefined) : le champ reste vide au lieu de porter une valeur invisible et fausse.
function jotformPrefillValue(component: FormioComponent, value: string): unknown {
  if (component.type === "day") {
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (iso) return component.dayFirst === false ? `${iso[2]}/${iso[3]}/${iso[1]}` : `${iso[3]}/${iso[2]}/${iso[1]}`;
    return /^\d{2}\/\d{2}\/\d{4}$/.test(value) ? value : undefined;
  }
  const options = (component.values ?? (component.data as { values?: unknown } | undefined)?.values) as { value: string }[] | undefined;
  if (component.type === "select" || component.type === "radio") {
    return !options || options.some((option) => option.value === value) ? value : undefined;
  }
  if (component.type === "selectboxes") {
    const wanted = [value, ...value.split(";").map((part) => part.trim())];
    const checked = (options ?? []).filter((option) => wanted.includes(option.value));
    return checked.length > 0 ? Object.fromEntries(checked.map((option) => [option.value, true])) : undefined;
  }
  return component.type === "checkbox" ? undefined : value;
}

// `params` : URLSearchParams ou chaîne de requête brute (« ?a=1&b=2 »). Dernière valeur l'emporte ;
// une clé Trameforms exacte l'emporte toujours sur un nom Jotform.
export function prefillFromSearchParams(schema: FormioSchema, params: URLSearchParams | string): Record<string, unknown> {
  const search = typeof params === "string" ? new URLSearchParams(params) : params;
  const allowed = prefillableKeys(schema);
  const names = jotformNames(schema, allowed);
  const byName: Record<string, unknown> = {};
  const prefill: Record<string, unknown> = {};
  let count = 0;
  for (const [key, value] of search.entries()) {
    const named = allowed.has(key) ? undefined : names.get(key);
    if (!allowed.has(key) && !named) continue;
    if (value === "") continue;
    if (++count > PREFILL_MAX_PARAMS) break;
    const bounded = value.length > PREFILL_MAX_VALUE_CHARS ? value.slice(0, PREFILL_MAX_VALUE_CHARS) : value;
    if (!named) {
      prefill[key] = bounded;
      continue;
    }
    const converted = jotformPrefillValue(named, bounded);
    if (converted !== undefined) byName[named.key] = converted;
  }
  return { ...byName, ...prefill };
}

// Nettoie une valeur JSON quelconque pour un stockage en brouillon : types primitifs uniquement,
// chaînes tronquées, profondeur et cardinalité bornées, tout le reste (fonctions, symboles,
// undefined, NaN/Infinity) est abandonné.
function cleanValue(value: unknown, depth: number): unknown {
  if (value === null) return null;
  if (typeof value === "string") {
    return value.length > PREFILL_MAX_VALUE_CHARS ? value.slice(0, PREFILL_MAX_VALUE_CHARS) : value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (depth >= DRAFT_MAX_DEPTH) return undefined;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value.slice(0, DRAFT_MAX_ITEMS)) {
      const clean = cleanValue(item, depth + 1);
      if (clean !== undefined) items.push(clean);
    }
    return items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, DRAFT_MAX_ITEMS)) {
      const clean = cleanValue(entry, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  return undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Conteneurs repris dans un brouillon (jamais par l'URL) : tableaux à lignes et adresses. Leurs
// sous-champs passent par le même filtre que les champs de surface.
const DRAFT_CONTAINER_TYPES = new Set(["container", "datagrid"]);

// Champs d'un niveau de données (surface du formulaire, colonnes d'un tableau, sous-champs d'une
// adresse), hors champs sensibles et conteneurs non pris en charge.
function draftFields(components: unknown): Map<string, FormioComponent> {
  const fields = new Map<string, FormioComponent>();
  forEachComponent(components, (component, nested) => {
    if (nested || component.input !== true) return;
    if (typeof component.key !== "string" || component.key === "") return;
    if (SENSITIVE_TYPES.has(component.type)) return;
    // Formio pose `tree: true` sur ses propres tableaux et conteneurs : le type tranche d'abord.
    const container = DRAFT_CONTAINER_TYPES.has(component.type);
    if (!container && (DATA_NESTING_TYPES.has(component.type) || component.tree === true)) return;
    fields.set(component.key, component);
  });
  return fields;
}

function cleanDraftFields(components: unknown, data: Record<string, unknown>, depth: number): Record<string, unknown> {
  const fields = draftFields(components);
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, value] of Object.entries(data)) {
    const component = fields.get(key);
    if (!component) continue;
    if (++count > DRAFT_MAX_KEYS) break;
    const clean = cleanDraftValue(component, value, depth);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

function cleanDraftValue(component: FormioComponent, value: unknown, depth: number): unknown {
  // Valeur d'un widget de bibliothèque : gardée entière ou abandonnée, jamais tronquée (elle est souvent
  // un JSON sérialisé, illisible une fois coupé).
  if (isLibraryComponent(component)) return isBoundedValue(value) ? value : undefined;
  if (!DRAFT_CONTAINER_TYPES.has(component.type)) return cleanValue(value, depth);
  if (depth >= DRAFT_MAX_DEPTH) return undefined;
  if (component.type === "container") {
    return isRecord(value) ? cleanDraftFields(component.components, value, depth + 1) : undefined;
  }
  if (!Array.isArray(value)) return undefined;
  return value
    .slice(0, DRAFT_MAX_ITEMS)
    .filter(isRecord)
    .map((row) => cleanDraftFields(component.components, row, depth + 2));
}

// Données d'un brouillon répondant : seules les clés autorisées du schéma publié sont conservées,
// les valeurs nettoyées ; un tableau ou une adresse est réduit à ses sous-champs déclarés. Un champ
// fichier/caché n'est jamais repris, même s'il était présent dans la saisie (le répondant redépose
// ses fichiers à la reprise).
export function sanitizeDraftData(schema: FormioSchema, data: unknown): Record<string, unknown> {
  return isRecord(data) ? cleanDraftFields(schema.components, data, 0) : {};
}
