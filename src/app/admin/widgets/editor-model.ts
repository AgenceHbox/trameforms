// Modèle de l'éditeur de widgets : état des champs de l'écran, contrôles, et passage dans les deux sens
// avec ce que gardent les fonctions serveur (WidgetInput). Module pur, partagé par le navigateur et le
// serveur. Le serveur refait tous ses contrôles : ceux d'ici servent à les dire en clair, au bon endroit.

import { hostedWidgetUrl, WIDGET_CATEGORIES, type WidgetSource } from "@/lib/widgets/library";
import type { WidgetInput } from "@/lib/widgets/library-commands";
import {
  MAX_PATTERN_VALUE_LENGTH,
  MAX_WIDGET_HEIGHT,
  MIN_WIDGET_HEIGHT,
  settingValueValid,
  type WidgetManifest,
  type WidgetSetting,
  type WidgetSettingType,
} from "@/lib/widgets/manifest";
import { DEFAULT_WIDGET_ICON } from "@/lib/widgets/icons";
import { unsafePattern } from "@/lib/widgets/value-schema";
import { BLOCKED, PROBLEMS, T } from "./messages";

export type ValueKind = "text" | "number" | "boolean" | "choice" | "fields" | "none" | "custom";
export type FieldKind = "text" | "number" | "boolean" | "choice";

// Les nombres et les listes sont gardés tels que saisis (texte ; un élément par ligne).
export type FieldForm = { uid: string; name: string; kind: FieldKind; choices: string; required: boolean };
export type ValueForm = {
  kind: ValueKind;
  minLength: string;
  maxLength: string;
  pattern: string;
  min: string;
  max: string;
  integer: boolean;
  choices: string;
  fields: FieldForm[];
  // Schéma d'un widget importé que l'écran ne sait pas représenter : gardé à l'identique.
  custom: Record<string, unknown> | null;
};

export type SettingForm = {
  uid: string;
  key: string;
  // Le nom dans le code suit le nom visible tant que l'auteur ne l'a pas écrit lui-même.
  keyEdited: boolean;
  label: string;
  help: string;
  type: WidgetSettingType;
  options: string;
  default: string;
  conditionKey: string;
  conditionValue: string;
  hideLabel: boolean;
  disabled: boolean;
};

export type EditorState = {
  key: string;
  name: string;
  summary: string;
  description: string;
  category: string;
  icon: string;
  author: string;
  demoUrl: string;
  videoUrl: string;
  screenshot: string;
  accessible: boolean;
  sourceType: WidgetSource["type"];
  html: string;
  css: string;
  js: string;
  url: string;
  value: ValueForm;
  defaultLabel: string;
  hideLabel: boolean;
  required: boolean;
  multiple: boolean;
  height: string;
  settings: SettingForm[];
  hosts: string;
  hostsReason: string;
};

// `field` : identifiant du champ de l'écran où corriger.
export type Problem = { field: string; message: string };

export const MAX_SOURCE_BYTES = 256 * 1024;

// Identifiant d'écran d'une ligne de liste, jamais enregistré. Tiré au hasard et non compté : les premières
// lignes le reçoivent du serveur, un compteur repartirait de 1 dans le navigateur et le donnerait deux fois.
export const newUid = () => `n${Math.random().toString(36).slice(2, 12)}`;

const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
const withoutAccents = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const EMPTY_VALUE: ValueForm = {
  kind: "text",
  minLength: "",
  maxLength: "1000",
  pattern: "",
  min: "",
  max: "",
  integer: false,
  choices: "",
  fields: [],
  custom: null,
};

export const newField = (): FieldForm => ({ uid: newUid(), name: "", kind: "text", choices: "", required: false });
export const newSetting = (): SettingForm => ({
  uid: newUid(),
  key: "",
  keyEdited: false,
  label: "",
  help: "",
  type: "string",
  options: "",
  default: "",
  conditionKey: "",
  conditionValue: "",
  hideLabel: false,
  disabled: false,
});

// Identifiant proposé pour un widget, depuis son nom.
export function widgetKeyFromName(name: string): string {
  const slug = withoutAccents(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return slug.length >= 3 ? `perso.${slug}` : "";
}

// Nom dans le code proposé pour un paramètre, depuis son nom visible : « Couleur de fond » → couleurDeFond.
export function settingKeyFromLabel(label: string): string {
  const words = withoutAccents(label).split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const key = words.map((word, index) => (index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join("");
  return key.replace(/^[^a-z]+/, "").slice(0, 40);
}

const STARTER = {
  html: `<div class="compteur">
  <button type="button" id="moins" aria-label="Retirer">−</button>
  <output id="total" aria-live="polite">0</output>
  <button type="button" id="plus" aria-label="Ajouter">+</button>
</div>`,
  css: `.compteur { display: flex; align-items: center; gap: 12px; padding: 8px; }
button { width: 44px; height: 44px; font-size: 20px; border: 1px solid #767676; border-radius: 8px; background: #fff; color: #1e1b16; }
output { min-width: 3ch; text-align: center; font-size: 20px; }`,
  js: `let total = 0;
let pas = 1;

function afficher() {
  document.getElementById("total").textContent = total;
}

function changer(difference) {
  if (JFCustomWidget.isReadOnly()) return;
  total = Math.max(0, total + difference);
  afficher();
  // Envoie la réponse au formulaire.
  JFCustomWidget.sendData({ value: total });
}

JFCustomWidget.subscribe("ready", function (data) {
  // Réponse déjà saisie, puis paramètre « Pas ».
  total = Number(data.value) || 0;
  pas = JFCustomWidget.getWidgetSetting("pas") || 1;
  afficher();
});

document.getElementById("plus").onclick = function () { changer(pas); };
document.getElementById("moins").onclick = function () { changer(-pas); };`,
};

// Widget de départ : un compteur qui marche tel quel, avec un paramètre.
export function starterState(author: string): EditorState {
  return {
    key: "",
    name: "",
    summary: "",
    description: "",
    category: "other",
    icon: DEFAULT_WIDGET_ICON,
    author,
    demoUrl: "",
    videoUrl: "",
    screenshot: "",
    accessible: false,
    sourceType: "inline",
    ...STARTER,
    url: "",
    value: { ...EMPTY_VALUE, kind: "number", min: "0", integer: true },
    defaultLabel: "",
    hideLabel: false,
    required: false,
    multiple: true,
    height: "",
    settings: [{ ...newSetting(), key: "pas", keyEdited: true, label: "Pas", help: "De combien avance le compteur à chaque appui.", type: "number", default: "1" }],
    hosts: "",
    hostsReason: "",
  };
}

// --- Valeur ----------------------------------------------------------------------------------------

const numberOf = (text: string): number | undefined => {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
};
const defined = (entries: Record<string, unknown>) => Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));

function fieldSchema(field: FieldForm): Record<string, unknown> {
  switch (field.kind) {
    case "choice":
      return { type: "string", enum: lines(field.choices) };
    case "text":
      return { type: "string", maxLength: 1000 };
    default:
      return { type: field.kind };
  }
}

// `value.schema` du manifeste ; null pour un widget sans réponse.
export function valueSchema(value: ValueForm): Record<string, unknown> | null {
  switch (value.kind) {
    case "none":
      return null;
    case "custom":
      return value.custom;
    case "text":
      return defined({ type: "string", minLength: numberOf(value.minLength), maxLength: numberOf(value.maxLength), pattern: value.pattern.trim() || undefined });
    case "number":
      return defined({ type: value.integer ? "integer" : "number", minimum: numberOf(value.min), maximum: numberOf(value.max) });
    case "boolean":
      return { type: "boolean" };
    case "choice":
      return { type: "string", enum: lines(value.choices) };
    case "fields":
      return {
        type: "object",
        additionalProperties: false,
        properties: Object.fromEntries(value.fields.map((field) => [field.name.trim(), fieldSchema(field)])),
        required: value.fields.filter((field) => field.required).map((field) => field.name.trim()),
      };
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) => (isRecord(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item));
const asText = (value: unknown) => (typeof value === "number" ? String(value) : "");
const asLines = (value: unknown) => (Array.isArray(value) ? value.join("\n") : "");

// Schéma enregistré → champs de l'écran. Si l'écran ne le rend pas exactement, il est gardé tel quel.
export function valueFormOf(schema: Record<string, unknown> | undefined): ValueForm {
  if (!schema) return { ...EMPTY_VALUE, kind: "none" };
  const guess: ValueForm = { ...EMPTY_VALUE, maxLength: "" };
  if (Array.isArray(schema.enum)) Object.assign(guess, { kind: "choice", choices: asLines(schema.enum) });
  else if (schema.type === "string") {
    Object.assign(guess, { kind: "text", minLength: asText(schema.minLength), maxLength: asText(schema.maxLength), pattern: typeof schema.pattern === "string" ? schema.pattern : "" });
  } else if (schema.type === "number" || schema.type === "integer") {
    Object.assign(guess, { kind: "number", integer: schema.type === "integer", min: asText(schema.minimum), max: asText(schema.maximum) });
  } else if (schema.type === "boolean") guess.kind = "boolean";
  else if (schema.type === "object" && isRecord(schema.properties)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    guess.kind = "fields";
    guess.fields = Object.entries(schema.properties).map(([name, raw]) => {
      const sub = isRecord(raw) ? raw : {};
      const kind: FieldKind = Array.isArray(sub.enum) ? "choice" : sub.type === "number" || sub.type === "boolean" ? sub.type : "text";
      return { uid: newUid(), name, kind, choices: asLines(sub.enum), required: required.includes(name) };
    });
  }
  return canonical(valueSchema(guess)) === canonical(schema) ? guess : { ...EMPTY_VALUE, kind: "custom", custom: schema };
}

// --- Paramètres ------------------------------------------------------------------------------------

// Texte saisi → valeur du type du paramètre ; undefined si le champ est vide ou ne convient pas.
export function settingValue(type: WidgetSettingType, text: string): string | number | boolean | undefined {
  if (text === "") return undefined;
  if (type === "boolean") return text === "true";
  return type === "number" ? numberOf(text) : text;
}

export function manifestSetting(form: SettingForm): WidgetSetting {
  return defined({
    key: form.key.trim(),
    type: form.type,
    label: form.label.trim(),
    default: settingValue(form.type, form.default),
    options: form.type === "select" ? lines(form.options) : undefined,
    help: form.help.trim() || undefined,
    hideLabel: form.hideLabel || undefined,
    disabled: form.disabled || undefined,
  }) as WidgetSetting;
}

export function manifestSettings(forms: SettingForm[]): WidgetSetting[] {
  return forms.map((form) => {
    const target = forms.find((other) => other.key.trim() === form.conditionKey && form.conditionKey !== "");
    const equals = target && settingValue(target.type, form.conditionValue);
    return { ...manifestSetting(form), ...(target && equals !== undefined ? { showIf: { key: form.conditionKey, equals } } : {}) };
  });
}

function settingForm(setting: WidgetSetting): SettingForm {
  return {
    uid: newUid(),
    key: setting.key,
    keyEdited: true,
    label: setting.label,
    help: setting.help ?? "",
    type: setting.type,
    options: asLines(setting.options),
    default: setting.default === undefined ? "" : String(setting.default),
    conditionKey: setting.showIf?.key ?? "",
    conditionValue: setting.showIf === undefined ? "" : String(setting.showIf.equals),
    hideLabel: setting.hideLabel === true,
    disabled: setting.disabled === true,
  };
}

// Paramètres à proposer pour ces réglages : ni désactivés, ni masqués par leur condition (ou par celle du
// paramètre dont ils dépendent).
export function visibleSettings(settings: WidgetSetting[], values: Record<string, unknown>): WidgetSetting[] {
  const shown = new Set<string>();
  return settings.filter((setting) => {
    const { showIf } = setting;
    if (setting.disabled || (showIf && !(shown.has(showIf.key) && values[showIf.key] === showIf.equals))) return false;
    shown.add(setting.key);
    return true;
  });
}

export function moveItem<Item>(list: Item[], from: number, to: number): Item[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// --- Hôtes -----------------------------------------------------------------------------------------

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

// Une ligne peut être une adresse complète collée telle quelle : seul le nom du site est gardé.
export function hostOf(line: string): string {
  const text = line.trim().toLowerCase();
  return text.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "");
}

export const declaredHosts = (text: string): string[] => [...new Set(lines(text).map(hostOf))].filter((host) => HOST.test(host));

export function addHost(text: string, host: string): string {
  return declaredHosts(text).includes(host) ? text : [...lines(text), host].join("\n");
}

// --- Contrôles -------------------------------------------------------------------------------------

const KEY = /^[a-z][a-z0-9-]{1,38}[a-z0-9](\.[a-z][a-z0-9-]{1,38}[a-z0-9])?$/;
const SETTING_KEY = /^[a-z][a-zA-Z0-9]*$/;
const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

const validNumber = (text: string) => text.trim() === "" || numberOf(text) !== undefined;
const validInteger = (text: string) => /^\d*$/.test(text.trim());

export const sourceBytes = (state: Pick<EditorState, "html" | "css" | "js">) => new TextEncoder().encode(state.html + state.css + state.js).length;

function choiceProblem(text: string): string | null {
  const choices = lines(text);
  if (choices.length === 0) return PROBLEMS.choices;
  const twice = choices.find((choice, index) => choices.indexOf(choice) !== index);
  return twice === undefined ? null : PROBLEMS.choicesTwice(twice);
}

function valueProblems(value: ValueForm): Problem[] {
  const problems: Problem[] = [];
  const add = (field: string, message: string | null) => message && problems.push({ field, message });
  if (value.kind === "text") {
    for (const name of ["minLength", "maxLength"] as const) if (!validInteger(value[name])) add(`value-${name}`, PROBLEMS.integer);
    if ((numberOf(value.minLength) ?? 0) > (numberOf(value.maxLength) ?? Infinity)) add("value-minLength", PROBLEMS.minMax);
    const pattern = value.pattern.trim();
    if (pattern) {
      try {
        new RegExp(pattern, "u");
        const reason = unsafePattern(pattern);
        add("value-pattern", reason && PROBLEMS.pattern(reason));
        if (!((numberOf(value.maxLength) ?? Infinity) <= MAX_PATTERN_VALUE_LENGTH)) add("value-maxLength", PROBLEMS.patternLength);
      } catch {
        add("value-pattern", PROBLEMS.patternInvalid);
      }
    }
  }
  if (value.kind === "number") {
    for (const name of ["min", "max"] as const) if (!validNumber(value[name])) add(`value-${name}`, PROBLEMS.number);
    if ((numberOf(value.min) ?? -Infinity) > (numberOf(value.max) ?? Infinity)) add("value-min", PROBLEMS.minMax);
  }
  if (value.kind === "choice") add("value-choices", choiceProblem(value.choices));
  if (value.kind === "fields") {
    if (value.fields.length === 0) add("value-add-field", PROBLEMS.fields);
    value.fields.forEach((field, index) => {
      const name = field.name.trim();
      if (!FIELD_NAME.test(name)) add(`field-${field.uid}-name`, PROBLEMS.fieldName);
      else if (value.fields.findIndex((other) => other.name.trim() === name) !== index) add(`field-${field.uid}-name`, PROBLEMS.fieldTwice);
      if (field.kind === "choice") add(`field-${field.uid}-choices`, choiceProblem(field.choices));
    });
  }
  return problems;
}

function settingProblems(settings: SettingForm[]): Problem[] {
  const problems: Problem[] = [];
  settings.forEach((form, index) => {
    const add = (name: string, message: string | null) => message && problems.push({ field: `setting-${form.uid}-${name}`, message });
    const key = form.key.trim();
    if (!form.label.trim()) add("label", PROBLEMS.settingLabel);
    if (!SETTING_KEY.test(key)) add("key", PROBLEMS.settingKey);
    else if (settings.findIndex((other) => other.key.trim() === key) !== index) add("key", PROBLEMS.settingTwice);
    if (form.type === "select") add("options", choiceProblem(form.options));
    if (form.default !== "" && !settingValueValid({ type: form.type, options: lines(form.options) }, settingValue(form.type, form.default))) add("default", PROBLEMS.settingDefault);
    if (form.conditionKey) {
      const target = settings.slice(0, index).find((other) => other.key.trim() === form.conditionKey);
      if (!target) add("condition", PROBLEMS.settingCondition);
      else if (!settingValueValid({ type: target.type, options: lines(target.options) }, settingValue(target.type, form.conditionValue))) {
        add("conditionValue", PROBLEMS.settingConditionValue);
      }
    }
  });
  return problems;
}

const within = (text: string, min: number, max: number) => text.trim().length >= min && text.trim().length <= max;

// Tout ce qui empêcherait l'enregistrement, dans l'ordre de l'écran.
export function editorProblems(state: EditorState): Problem[] {
  const problems: Problem[] = [];
  const need = (ok: boolean, field: string, message: string) => {
    if (!ok) problems.push({ field, message });
  };
  need(within(state.name, 2, 80), "name", PROBLEMS.name);
  need(KEY.test(state.key.trim()), "key", PROBLEMS.key);
  need(within(state.summary, 2, 160), "summary", PROBLEMS.summary);
  need(within(state.author, 1, 120), "author", PROBLEMS.author);
  need(within(state.description, 0, 4000), "description", PROBLEMS.description);
  for (const name of ["demoUrl", "videoUrl"] as const) need(state[name].trim() === "" || hostedWidgetUrl(state[name]) !== null, name, PROBLEMS.link);
  if (state.sourceType === "hosted") need(hostedWidgetUrl(state.url) !== null, "url", PROBLEMS.url);
  else {
    need((state.html + state.css + state.js).trim() !== "", "html", PROBLEMS.sourceEmpty);
    need(sourceBytes(state) <= MAX_SOURCE_BYTES, "html", PROBLEMS.sourceTooLarge);
  }
  problems.push(...valueProblems(state.value));
  const height = numberOf(state.height);
  need(
    state.height.trim() === "" || (validInteger(state.height) && height !== undefined && height >= MIN_WIDGET_HEIGHT && height <= MAX_WIDGET_HEIGHT),
    "height",
    PROBLEMS.height,
  );
  problems.push(...settingProblems(state.settings));
  for (const line of lines(state.hosts)) {
    const host = hostOf(line);
    if (/:\d+$/.test(host)) problems.push({ field: "hosts", message: PROBLEMS.hostPort(host) });
    else if (!HOST.test(host)) problems.push({ field: "hosts", message: PROBLEMS.host(line) });
  }
  return problems;
}

// --- Enregistrement --------------------------------------------------------------------------------

// « network:fetch » est la seule permission qu'un widget de bibliothèque puisse porter : le contrat refuse
// « uploads:write » et « form:fields:read » à un widget « iframe » (manifest.ts), à l'import comme à
// l'enregistrement. L'éditeur n'a donc rien d'autre à garder.
function permissionsOf(state: Pick<EditorState, "hosts" | "hostsReason">): WidgetManifest["permissions"] {
  const hosts = declaredHosts(state.hosts);
  return hosts.length === 0 ? [] : [{ id: "network:fetch", hosts, raison: state.hostsReason.trim() || T.hostsReasonDefault }];
}

export function widgetSource(state: EditorState): WidgetSource {
  return state.sourceType === "hosted"
    ? { type: "hosted", url: hostedWidgetUrl(state.url) ?? state.url }
    : { type: "inline", html: state.html, css: state.css, js: state.js };
}

export function widgetInput(state: EditorState): WidgetInput {
  const schema = valueSchema(state.value);
  return {
    name: state.name.trim(),
    summary: state.summary.trim(),
    description: state.description.trim(),
    category: state.category,
    icon: state.icon,
    author: state.author.trim(),
    demoUrl: state.demoUrl.trim() || null,
    videoUrl: state.videoUrl.trim() || null,
    screenshot: state.screenshot || null,
    accessible: state.accessible,
    definition: {
      kind: schema ? "field" : "display",
      settings: manifestSettings(state.settings),
      permissions: permissionsOf(state),
      ...(schema ? { value: { schema }, required: state.required } : {}),
      multiplePerForm: state.multiple,
      hideLabel: state.hideLabel,
      ...(state.defaultLabel.trim() ? { defaultLabel: state.defaultLabel.trim() } : {}),
      ...(numberOf(state.height) === undefined ? {} : { height: numberOf(state.height) }),
    },
    source: widgetSource(state),
  };
}

type WidgetCard = {
  key: string;
  name: string;
  summary: string;
  description: string;
  category: string;
  icon: string;
  author: string;
  demoUrl: string | null;
  videoUrl: string | null;
  screenshot: string | null;
  accessible: boolean;
};

export function editorState(card: WidgetCard, manifest: WidgetManifest, source: WidgetSource): EditorState {
  const network = manifest.permissions.filter(({ id }) => id === "network:fetch");
  const code = source.type === "inline" ? source : { html: "", css: "", js: "" };
  return {
    key: card.key,
    name: card.name,
    summary: card.summary,
    description: card.description,
    category: (WIDGET_CATEGORIES as readonly string[]).includes(card.category) ? card.category : "other",
    icon: card.icon,
    author: card.author,
    demoUrl: card.demoUrl ?? "",
    videoUrl: card.videoUrl ?? "",
    screenshot: card.screenshot ?? "",
    accessible: card.accessible,
    sourceType: source.type,
    html: code.html,
    css: code.css,
    js: code.js,
    url: source.type === "hosted" ? source.url : "",
    value: valueFormOf(manifest.kind === "display" ? undefined : manifest.value?.schema),
    defaultLabel: manifest.defaultLabel ?? "",
    hideLabel: manifest.hideLabel === true,
    required: manifest.required === true,
    multiple: manifest.multiplePerForm !== false,
    height: asText(manifest.height),
    settings: manifest.settings.map(settingForm),
    hosts: network.flatMap(({ hosts }) => hosts ?? []).join("\n"),
    hostsReason: [...new Set(network.map(({ raison }) => raison))].join(" "),
  };
}

// Ce que l'aperçu a besoin de savoir. Une saisie encore incomplète est mise de côté, sans tout arrêter.
export type PreviewWidget = {
  label: string;
  source: WidgetSource | null;
  permissions: WidgetManifest["permissions"];
  settings: WidgetSetting[];
  valueSchema: Record<string, unknown> | null;
  height: number | undefined;
};

export function previewWidget(state: EditorState): PreviewWidget {
  const wrong = new Set(editorProblems(state).map(({ field }) => field));
  const usable = state.settings.filter((form) => !["label", "key", "options"].some((name) => wrong.has(`setting-${form.uid}-${name}`)));
  const hasSource = state.sourceType === "hosted" ? !wrong.has("url") : (state.html + state.css + state.js).trim() !== "" && sourceBytes(state) <= MAX_SOURCE_BYTES;
  return {
    label: state.defaultLabel.trim() || state.name.trim() || T.previewFrame,
    source: hasSource ? widgetSource(state) : null,
    permissions: permissionsOf(state),
    settings: manifestSettings(usable).map((setting) => (setting.default !== undefined && !settingValueValid(setting, setting.default) ? { ...setting, default: undefined } : setting)),
    // Une expression refusée n'est pas essayée non plus : elle pourrait bloquer l'onglet.
    valueSchema: valueSchema(wrong.has("value-pattern") ? { ...state.value, pattern: "" } : state.value),
    height: wrong.has("height") ? undefined : numberOf(state.height),
  };
}

// --- Appels bloqués --------------------------------------------------------------------------------

export type BlockedCall = { text: string; host?: string };

// Dit à l'auteur ce que la politique de sécurité a bloqué ; `host` : site qu'il suffirait de déclarer.
export function explainBlocked(uri: string, directive: string, instanceOrigin: string): BlockedCall {
  if (uri === "eval" || uri === "wasm-eval" || uri === "trusted-types-policy") return { text: BLOCKED.eval };
  if (directive === "form-action") return { text: BLOCKED.form };
  if (directive.startsWith("frame-src")) return { text: BLOCKED.frame };
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return { text: BLOCKED.other(uri || directive) };
  }
  if (url.protocol === "wss:" || url.protocol === "ws:") return { text: BLOCKED.socket };
  if (url.origin === instanceOrigin) return { text: BLOCKED.relative(url.pathname) };
  if (url.protocol === "http:") return { text: BLOCKED.insecure(url.host) };
  if (url.protocol !== "https:") return { text: BLOCKED.other(uri) };
  if (url.port) return { text: BLOCKED.port(url.host) };
  return HOST.test(url.hostname) ? { text: BLOCKED.undeclared(url.hostname), host: url.hostname } : { text: BLOCKED.other(uri) };
}
