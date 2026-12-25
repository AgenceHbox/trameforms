// Réponse d'un widget, présentée à une personne : récapitulatif du répondant, écran des réponses, PDF et
// e-mails. Pour l'affichage seulement : la valeur enregistrée et transmise ne passe jamais par ici.
//
// Certains widgets renvoient plusieurs informations dans un seul texte JSON (héritage de Jotform). Ce
// texte n'est relu que pour un champ widget : le même texte, saisi dans un champ ordinaire, reste tel quel.

import { isLibraryComponent } from "./library";
import { isWidgetType } from "./registry";

export function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}

// Au rendu, un widget du dépôt porte le type de sa version (carte__1_0_0, voir pinning.ts).
const VERSION_SUFFIX = /__\d+_\d+_\d+$/;

export function isWidgetComponent(component: { type?: unknown }): boolean {
  if (isLibraryComponent(component)) return true;
  try {
    return typeof component.type === "string" && isWidgetType(component.type.replace(VERSION_SUFFIX, ""));
  } catch {
    // Registre invalide : signalé ailleurs, il n'empêche pas d'afficher une réponse.
    return false;
  }
}

// Texte JSON d'un objet ou d'une liste → sa valeur ; toute autre valeur est rendue telle quelle.
export function parsedWidgetValue(value: unknown): unknown {
  if (typeof value !== "string" || !/^\s*[{[]/.test(value)) return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

// Informations à montrer d'un objet : son nom d'abord, sans les clés techniques (« _base_email »).
const NAME_KEYS = new Set(["nom", "name", "label", "titre", "title"]);
export function shownEntries(value: object): [string, unknown][] {
  const entries = Object.entries(value).filter(([key]) => !key.startsWith("_"));
  const isName = ([key]: [string, unknown]) => NAME_KEYS.has(key.toLowerCase());
  return [...entries.filter(isName), ...entries.filter((entry) => !isName(entry))];
}

function texts(value: unknown, key?: string): string[] {
  if (typeof value === "string") {
    const text = value.trim();
    return text === "" || /^data:/i.test(text) ? [] : [text];
  }
  if (typeof value === "number" || typeof value === "boolean") {
    const text = typeof value === "number" ? String(value) : value ? "Oui" : "Non";
    // « 2 » ou « Oui » ne dit rien sans son nom ; un texte se comprend seul.
    return [key ? `${humanizeKey(key)} : ${text}` : text];
  }
  if (Array.isArray(value)) return value.flatMap((item) => texts(item, key));
  if (value && typeof value === "object") return shownEntries(value).flatMap(([name, item]) => texts(item, name));
  return [];
}

// Réponse en une ligne, chaque information une seule fois ; null si elle n'a rien à montrer.
export function widgetSummary(value: unknown): string | null {
  return [...new Set(texts(parsedWidgetValue(value)))].join(", ") || null;
}
