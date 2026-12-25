// Échange `postMessage` entre le formulaire et le cadre d'un widget de bibliothèque (ADR 0003).
//
// Messages à forme fermée : une clé en trop, un type inconnu ou une taille dépassée fait ignorer le
// message. L'identité de l'émetteur se vérifie par `event.source` (l'origine d'un cadre isolé vaut
// toujours « null »), dans library-widget-component.ts.
//
// Le widget ne reçoit que ses réglages, sa valeur, son étiquette, l'état lecture seule, le caractère
// obligatoire et la langue : jamais les autres réponses, l'adresse de la page ni l'identité du répondant.

import { clampWidgetHeight } from "./library";

export const WIDGET_PROTOCOL_VERSION = 1;

// Formulaire → widget.
export type HostMessage =
  | { trameforms: 1; type: "init"; settings: Record<string, unknown>; value: unknown; label: string; readOnly: boolean; required: boolean; locale: string }
  | { trameforms: 1; type: "update"; value: unknown; readOnly: boolean }
  // Demande de la valeur finale (envoi, étape suivante, brouillon) : le widget répond par « submit ».
  | { trameforms: 1; type: "submit" };

// Widget → formulaire.
export type WidgetMessage =
  | { type: "ready" }
  | { type: "value"; value: unknown }
  | { type: "submit"; value: unknown; valid: boolean }
  | { type: "height"; height: number };

const KEYS: Record<WidgetMessage["type"], readonly string[]> = {
  ready: [],
  value: ["value"],
  submit: ["value", "valid"],
  height: ["height"],
};

export const MAX_VALUE_CHARS = 100_000;
export const MAX_VALUE_NODES = 2_000;
export const MAX_VALUE_DEPTH = 6;

// Valeur JSON simple et bornée. Parcours itératif avec budget : une valeur énorme est refusée sans être
// parcourue en entier.
export function isBoundedValue(value: unknown): boolean {
  let chars = 0;
  let nodes = 0;
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  for (let item = stack.pop(); item; item = stack.pop()) {
    if (++nodes > MAX_VALUE_NODES || chars > MAX_VALUE_CHARS) return false;
    const { value: current, depth } = item;
    if (current === null || typeof current === "boolean") continue;
    if (typeof current === "number") {
      if (!Number.isFinite(current)) return false;
      continue;
    }
    if (typeof current === "string") {
      chars += current.length;
      continue;
    }
    if (typeof current !== "object" || depth >= MAX_VALUE_DEPTH) return false;
    const prototype = Object.getPrototypeOf(current);
    if (Array.isArray(current)) {
      if (current.length > MAX_VALUE_NODES) return false;
      for (const child of current) stack.push({ value: child, depth: depth + 1 });
      continue;
    }
    // Date, Map, Blob… traversent postMessage mais pas JSON.
    if (prototype !== Object.prototype && prototype !== null) return false;
    const entries = Object.entries(current);
    if (entries.length > MAX_VALUE_NODES) return false;
    for (const [key, child] of entries) {
      chars += key.length;
      stack.push({ value: child, depth: depth + 1 });
    }
  }
  return chars <= MAX_VALUE_CHARS;
}

// Message reçu d'un cadre, ou null s'il n'a pas exactement la forme attendue.
export function parseWidgetMessage(data: unknown): WidgetMessage | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;
  const { type } = message;
  if (message.trameforms !== WIDGET_PROTOCOL_VERSION || typeof type !== "string" || !Object.hasOwn(KEYS, type)) return null;
  const expected = ["trameforms", "type", ...KEYS[type as WidgetMessage["type"]]];
  const keys = Object.keys(message);
  if (keys.length !== expected.length || !expected.every((key) => Object.hasOwn(message, key))) return null;

  switch (type) {
    case "ready":
      return { type };
    case "height":
      return typeof message.height === "number" && Number.isFinite(message.height) ? { type, height: clampWidgetHeight(message.height) } : null;
    case "value":
      return isBoundedValue(message.value) ? { type, value: message.value } : null;
    case "submit":
      return typeof message.valid === "boolean" && isBoundedValue(message.value) ? { type, value: message.value, valid: message.valid } : null;
    default:
      return null;
  }
}
