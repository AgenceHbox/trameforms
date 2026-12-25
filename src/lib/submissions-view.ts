// Aides de l'écran « Réponses » (G6) : extraire les premières questions du schéma pour en faire les
// colonnes du tableau, lire une valeur de réponse, exporter en CSV et normaliser le filtre de dates.
// Fonctions pures, sans base : testables et partagées entre l'écran et la route d'export.

import { Utils } from "@formio/core";
import type { Prisma } from "@/generated/prisma/client";
import { isLibraryComponent } from "./widgets/library";
import { humanizeKey, isWidgetComponent, parsedWidgetValue, widgetSummary } from "./widgets/readable-value";

export { humanizeKey };

export type SchemaComponent = {
  key?: unknown;
  type?: unknown;
  label?: unknown;
  title?: unknown;
  input?: unknown;
  hidden?: boolean;
  protected?: boolean;
  clearOnHide?: boolean;
  components?: unknown[];
  columns?: unknown[];
  rows?: unknown[][];
};

export type QuestionColumn = { key: string; label: string };

// Types sans « réponse » propre : boutons, blocs de structure, champs jamais réaffichés (mot de passe,
// signature). Même règle que le récapitulatif public (RGPD) et que le tableau de bord.
const NON_QUESTION_TYPES = new Set([
  "button",
  "htmlelement",
  "content",
  "hidden",
  "password",
  "signature",
  "columns",
  "fieldset",
  "panel",
  "container",
  "table",
  "tabs",
  "well",
  "datagrid",
  "editgrid",
]);

// Un composant est-il soustrait à l'affichage ? « always » : protégé, ou caché sans condition, lui ou un
// bloc parent. « conditional » : caché AVEC une condition d'affichage, lui ou un bloc parent. Formio
// ignore alors `hidden` et montre le champ quand la condition est remplie ; sinon le serveur vide la
// valeur (`validateSubmission`). Une valeur enregistrée a donc été montrée au répondant : elle se
// réaffiche. Exception : `clearOnHide: false` garde la valeur d'un champ jamais montré, il reste exclu
// (sans effet sur un bloc : ses champs sont vidés un par un, et Formio le pose par défaut aux panneaux).
type Concealment = "none" | "conditional" | "always";

function concealment(c: SchemaComponent, parent: Concealment): Concealment {
  if (parent === "always" || c.protected || (c.hidden && !Utils.hasCondition(c as never))) return "always";
  if (parent === "none" && !c.hidden) return "none";
  const isBlock = [c.components, c.columns, c.rows].some(Array.isArray);
  return c.clearOnHide === false && !isBlock ? "always" : "conditional";
}

function walkComponents(list: unknown, visit: (c: SchemaComponent) => void, prefix = "", parent: Concealment = "none"): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const c = item as SchemaComponent;
    const inside = concealment(c, parent);
    if (inside === "always" || c.type === "hidden" || c.type === "password") continue;
    const key = typeof c.key === "string" ? prefix + c.key : undefined;
    visit({ ...c, key });
    if (c.type === "datagrid" || c.type === "editgrid") continue;
    walkComponents(c.components, visit, c.type === "container" && key ? key + "." : prefix, inside);
    const columns = c.columns as Array<{ components?: unknown[] }> | undefined;
    if (Array.isArray(columns)) for (const col of columns) walkComponents(col?.components, visit, prefix, inside);
    const rows = c.rows as Array<Array<{ components?: unknown[] }>> | undefined;
    if (Array.isArray(rows)) for (const row of rows) for (const cell of Array.isArray(row) ? row : []) walkComponents(cell?.components, visit, prefix, inside);
  }
}

// Parcours sans aucun filtre (contrairement à walkComponents) : collecte les chemins des composants
// jamais réaffichés — champ masqué, protégé, mot de passe, signature. Sert au PDF récapitulatif à ne
// pas lister une valeur que l'écran des réponses exclut déjà de ses colonnes. Contrairement à
// walkComponents, on descend aussi DANS les datagrid/editgrid (chemin « grille.champ ») : leurs
// lignes sont des tableaux de la donnée, et un champ sensible qui y est imbriqué ne doit pas fuiter.
//
// `concealed` : le composant ou un bloc parent est masqué ou protégé (`concealment`). Un panneau ou une
// colonne ne figure pas dans la donnée : sans cet héritage, les champs d'un panneau masqué
// ressortiraient comme clés ordinaires.
export function walkAllComponents(
  list: unknown,
  visit: (c: SchemaComponent, concealed: boolean) => void,
  prefix = "",
  parent: Concealment = "none",
): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const c = item as SchemaComponent;
    const key = typeof c.key === "string" ? prefix + c.key : undefined;
    const inside = concealment(c, parent);
    visit({ ...c, key }, inside === "always");
    if ((c.type === "datagrid" || c.type === "editgrid") && key) {
      walkAllComponents(c.components, visit, key + ".", inside);
      continue;
    }
    if (c.type === "datagrid" || c.type === "editgrid") continue;
    walkAllComponents(c.components, visit, c.type === "container" && key ? key + "." : prefix, inside);
    const columns = c.columns as Array<{ components?: unknown[] }> | undefined;
    if (Array.isArray(columns)) for (const col of columns) walkAllComponents(col?.components, visit, prefix, inside);
    const rows = c.rows as Array<Array<{ components?: unknown[] }>> | undefined;
    if (Array.isArray(rows)) for (const row of rows) for (const cell of Array.isArray(row) ? row : []) walkAllComponents(cell?.components, visit, prefix, inside);
  }
}

// Chemins (pointillés) des champs exclus de tout réaffichage : « cle » ou « conteneur.grille.champ ».
export function excludedKeys(schema: object): Set<string> {
  const keys = new Set<string>();
  walkAllComponents((schema as { components?: unknown[] }).components, (c, concealed) => {
    const type = typeof c.type === "string" ? c.type : "";
    if (concealed || type === "hidden" || type === "password" || type === "signature") {
      if (typeof c.key === "string" && c.key) keys.add(c.key);
    }
  });
  return keys;
}

// Cases à cocher et questionnaires : la donnée ne porte que des valeurs techniques ({ seo: true }),
// leurs libellés sont dans le schéma.
type ChoiceComponent = SchemaComponent & { values?: unknown; questions?: unknown };
export type ChoiceComponents = Map<string, ChoiceComponent>;

export function choiceComponents(schema: unknown): ChoiceComponents {
  const choices: ChoiceComponents = new Map();
  walkAllComponents((schema as { components?: unknown } | null)?.components, (c) => {
    if ((c.type === "selectboxes" || c.type === "survey") && typeof c.key === "string" && !choices.has(c.key)) choices.set(c.key, c);
  });
  return choices;
}

// Libellé d'une option { value, label }, à défaut sa valeur technique.
function optionLabel(options: unknown, value: string): string {
  const option = (Array.isArray(options) ? options : []).find((o) => o && String(o.value) === value);
  return typeof option?.label === "string" && option.label.trim() ? option.label.trim() : value;
}

// Cases à cocher : { seo: true, pub: false } → libellés cochés. Questionnaire : { accueil: "oui" } →
// « question : réponse ». `cellValue` n'en garderait que les valeurs, sans dire à quoi elles répondent.
function choiceText(c: ChoiceComponent, value: Record<string, unknown>): string {
  if (c.type === "selectboxes") {
    return Object.entries(value).filter(([, on]) => on === true).map(([key]) => optionLabel(c.values, key)).join(", ");
  }
  return Object.entries(value)
    .filter(([, answer]) => (typeof answer === "string" && answer.trim()) || typeof answer === "number")
    .map(([key, answer]) => `${optionLabel(c.questions, key)} : ${optionLabel(c.values, String(answer))}`)
    .join(", ");
}

function resolveChoiceValue(value: unknown, base: string, choices: ChoiceComponents): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveChoiceValue(item, base, choices));
  if (!value || typeof value !== "object") return value;
  const choice = choices.get(base);
  if (choice) return choiceText(choice, value as Record<string, unknown>);
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, resolveChoiceValue(child, base ? `${base}.${key}` : key, choices)] as const),
  );
}

// Remplace ces deux types de champ par leur texte partout dans la réponse, conteneurs et lignes de
// grille compris (mêmes chemins pointillés que `maskExcludedPaths`). Règle commune à l'écran des
// réponses, à l'export CSV, au PDF et aux e-mails.
export function resolveChoices(data: Record<string, unknown>, choices: ChoiceComponents | undefined): Record<string, unknown> {
  return choices?.size ? (resolveChoiceValue(data, "", choices) as Record<string, unknown>) : data;
}

// Masque récursivement les valeurs dont le chemin (pointillé) est exclu du réaffichage (mot de passe,
// signature, champ masqué/protégé — y compris imbriqué dans un conteneur ou une ligne de datagrid, où
// la donnée est un tableau d'objets). Toute valeur exclue devient « — » avant le moindre rendu.
export function maskExcludedPaths(value: unknown, base: string, excluded: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => maskExcludedPaths(item, base, excluded));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const path = base ? `${base}.${key}` : key;
      out[key] = excluded.has(path) ? "—" : maskExcludedPaths(child, path, excluded);
    }
    return out;
  }
  return value;
}

// Chemins des champs widget, et s'ils viennent de la bibliothèque : leur réponse a une présentation à elle.
type WidgetFields = Map<string, { library: boolean }>;

function widgetFields(schema: unknown): WidgetFields {
  const fields: WidgetFields = new Map();
  walkAllComponents((schema as { components?: unknown } | null)?.components, (c) => {
    if (typeof c.key === "string" && !fields.has(c.key) && isWidgetComponent(c)) fields.set(c.key, { library: isLibraryComponent(c) });
  });
  return fields;
}

// Présentation des réponses de widgets (readable-value.ts) : « text » en une ligne ; « parsed » garde les
// informations séparées, pour l'écran d'une réponse ; « raw » n'y touche pas, pour un fichier de données.
export type WidgetDisplay = "text" | "parsed" | "raw";

function resolveWidgets(value: unknown, base: string, fields: WidgetFields, display: WidgetDisplay): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveWidgets(item, base, fields, display));
  const field = fields.get(base);
  if (field) {
    const parsed = parsedWidgetValue(value);
    if (display === "parsed") return parsed;
    return field.library || parsed !== value ? widgetSummary(parsed) : value;
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveWidgets(child, base ? `${base}.${key}` : key, fields, display)] as const));
}

// Règles d'affichage d'une réponse, tirées de la version à laquelle elle a répondu : un champ peut être
// un mot de passe dans une version et un texte dans la suivante.
export type DisplayRules = { excluded: Set<string>; choices: ChoiceComponents; widgets: WidgetFields };

export function displayRules(schema: unknown): DisplayRules {
  return { excluded: excludedKeys((schema ?? {}) as object), choices: choiceComponents(schema), widgets: widgetFields(schema) };
}

// Seule porte d'entrée des données d'une réponse vers un affichage (écran de la réponse, liste, export
// CSV, PDF, e-mails) : valeurs exclues masquées à tous les niveaux, PUIS choix et widgets résolus. Version
// inconnue : rien n'est affiché, faute de savoir ce qui est sensible.
export function displayData(data: unknown, rules: DisplayRules | undefined, widgets: WidgetDisplay = "text"): Record<string, unknown> {
  if (!rules) return {};
  const safe = resolveChoices(maskExcludedPaths(data ?? {}, "", rules.excluded) as Record<string, unknown>, rules.choices);
  return widgets === "raw" || rules.widgets.size === 0 ? safe : (resolveWidgets(safe, "", rules.widgets, widgets) as Record<string, unknown>);
}

// Un fichier déposé dans un champ exclu n'est ni nommé ni proposé : `Attachment.fieldKey` ne garde que
// la clé du champ, sans son conteneur, d'où la comparaison sur le dernier segment du chemin.
export function visibleAttachments<T extends { fieldKey: string }>(attachments: T[], excluded: Set<string>): T[] {
  const names = new Set([...excluded].map((path) => path.split(".").pop()));
  return attachments.filter(({ fieldKey }) => !names.has(fieldKey));
}

// Les `count` premières questions du schéma, dans l'ordre de lecture (les champs imbriqués d'un
// conteneur ou d'une colonne sont visités dans l'ordre). « input === false » n'est pas une question.
export function firstQuestions(schema: object, count = 3): QuestionColumn[] {
  const columns: QuestionColumn[] = [];
  const seen = new Set<string>();
  walkComponents((schema as { components?: unknown[] }).components, (c) => {
    if (columns.length >= count) return;
    const type = typeof c.type === "string" ? c.type : "";
    if (NON_QUESTION_TYPES.has(type)) return;
    if (c.input === false) return;
    const key = typeof c.key === "string" ? c.key : "";
    if (!key || seen.has(key)) return;
    const label =
      (typeof c.label === "string" && c.label.trim() ? c.label.trim() : null) ??
      (typeof c.title === "string" && c.title.trim() ? c.title.trim() : null) ??
      humanizeKey(key);
    seen.add(key);
    columns.push({ key, label });
  });
  return columns;
}

export function responseQuestions(versions: { schema: unknown }[]): QuestionColumn[] {
  const keys = new Map<string, QuestionColumn>();
  for (const { schema } of versions) {
    for (const column of firstQuestions((schema ?? {}) as object, Infinity)) {
      if (!keys.has(column.key)) keys.set(column.key, column);
    }
  }
  return [...keys.values()];
}

export function selectedColumns(questions: QuestionColumn[], keys: string[]): QuestionColumn[] {
  const selection = [...new Set(keys)].flatMap(key => questions.find(q => q.key === key) ?? []).slice(0, 3);
  return selection.length ? selection : questions.slice(0, 3);
}

// Filtre Prisma (sans dépendance Prisma ici : un simple objet) de l'écran des réponses. La recherche
// porte sur les valeurs des colonnes affichées (les premières questions) et sur la référence ; la
// borne « au » est déjà la fin de journée (parseDateRange). `columns` vide avec une recherche : aucun
// champ texte connu, la recherche porte alors uniquement sur la référence. `rules` (par version) : une
// colonne n'est pas cherchée dans les réponses des versions où elle est exclue, sinon la recherche
// laisserait deviner une valeur affichée « — ».
export function buildSubmissionFilter(
  columns: QuestionColumn[],
  q: string | undefined,
  range: DateRange | null,
  rules: ReadonlyMap<string, DisplayRules> = new Map(),
): Prisma.SubmissionWhereInput {
  const where: Prisma.SubmissionWhereInput = {};
  if (range) where.createdAt = { gte: range.from, lte: range.to };

  const query = (q ?? "").trim();
  if (query) {
    const or: Prisma.SubmissionWhereInput[] = columns.map(({ key }) => {
      const path = key.split(".");
      // Exclue elle-même, ou par un conteneur qui la porte (même masquage que `maskExcludedPaths`).
      const masked = [...rules].filter(([, { excluded }]) => path.some((_, i) => excluded.has(path.slice(0, i + 1).join("."))));
      return {
        data: { path, string_contains: query, mode: "insensitive" },
        ...(masked.length ? { formVersionId: { notIn: masked.map(([versionId]) => versionId) } } : {}),
      };
    });
    or.push({ externalId: { contains: query, mode: "insensitive" } }, { id: { contains: query, mode: "insensitive" } });
    where.OR = or;
  }
  return where;
}

// Résumé du dialogue de publication (B3) : nombre de questions et présence du bouton d'envoi. Un
// bouton de type « button » avec la clé ou l'action `submit` est le bouton d'envoi (jamais supprimé,
// B2). Les champs de structure ne sont pas comptés.
export function publishSummary(schema: object): { fieldCount: number; hasSubmitButton: boolean } {
  let fieldCount = 0;
  let hasSubmitButton = false;
  walkComponents((schema as { components?: unknown[] }).components, (c) => {
    const type = typeof c.type === "string" ? c.type : "";
    if (type === "button") {
      const key = typeof c.key === "string" ? c.key : "";
      const action = (c as { action?: unknown }).action;
      if (key === "submit" || action === "submit") hasSubmitButton = true;
      return;
    }
    if (NON_QUESTION_TYPES.has(type)) return;
    if (c.input === false) return;
    if (typeof c.key === "string" && c.key) fieldCount++;
  });
  return { fieldCount, hasSubmitButton };
}

// État de transmission d'une réponse (lexique plateforme : « Transmission », jamais « Livraison »).
// `delivery` est la dernière livraison connue, ou null s'il n'y en a aucune (pas de destination).
export type Transmission = { label: string; tone: "ok" | "error" | "pending" | "none" };

export function transmissionStatus(delivery: { status: string; attempts: number } | null): Transmission {
  if (!delivery) return { label: "—", tone: "none" };
  if (delivery.status === "DELIVERED") return { label: "Transmise", tone: "ok" };
  if (delivery.status === "FAILED") {
    return { label: `Échec — ${delivery.attempts} tentative${delivery.attempts > 1 ? "s" : ""}`, tone: "error" };
  }
  return { label: "En attente", tone: "pending" };
}

export function responseTransmission(deliveries: { status: string; attempts: number; kind?: string }[]): Transmission {
  // Seules les transmissions webhook/connecteur qualifient l'état « transmis » d'une réponse : un
  // e-mail de confirmation en échec ne rend pas la réponse « non transmise » (kind absent = webhook,
  // les appels historiques passent des objets sans kind).
  const webhooks = deliveries.filter((d) => d.kind === undefined || d.kind === "WEBHOOK");
  const failed = webhooks.find(d => d.status === "FAILED");
  return transmissionStatus(failed ?? webhooks.find(d => d.status === "PENDING") ?? webhooks[0] ?? null);
}

// Filtre « Transmissions en échec uniquement » de l'écran des réponses : scopé aux livraisons
// webhook/connecteur, même règle que responseTransmission — un e-mail (confirmation ou notification
// admin) en échec ne fait pas partie des « transmissions » de la réponse.
export function failedWebhookDeliveriesFilter(): Prisma.SubmissionWhereInput["deliveries"] {
  return { some: { status: "FAILED", kind: "WEBHOOK" } };
}

// Valeur lisible d'une cellule du tableau des réponses. Les objets (référentiels, listes, coordonnées)
// sont résumés de la même façon que le récapitulatif public ; « data:… » n'est jamais réaffiché.
export function cellValue(data: Record<string, unknown>, key: string): string {
  const value = key.split(".").reduce<unknown>((parent, part) =>
    parent && typeof parent === "object" && Object.hasOwn(parent, part) ? (parent as Record<string, unknown>)[part] : undefined, data);
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") {
    const v = value.trim();
    return !v || /^data:/i.test(v) ? "—" : v;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((v) => cellValue({ v }, "v")).filter((s) => s !== "—");
    return parts.length ? parts.join(", ") : "—";
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name.trim();
    if (typeof obj.originalName === "string" && obj.originalName.trim()) return obj.originalName.trim();
    if (typeof obj.formatted === "string" && obj.formatted.trim()) return obj.formatted.trim();
    if ("lat" in obj && "lng" in obj) return `${obj.lat}, ${obj.lng}`;
    return Object.values(obj).map(v => cellValue({ v }, "v")).filter(v => v !== "—").join(", ") || "—";
  }
  return "—";
}

// CSV RFC 4180 : guillemets échappés par doublement, préfixe BOM pour Excel en français.
// Exporté : partagé avec l'export agrégé du tableau de bord (statsToCsv).
export function csvEscape(value: string): string {
  if (/^\s*[=+@-]|^[\t\r\n]/.test(value)) value = "'" + value;
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export type CsvColumn = { key: string; label: string };

export function submissionsToCsv(
  rows: Array<{ receivedAt: Date; transmission: string; values: Record<string, string> }>,
  columns: CsvColumn[],
  receivedAtLabel = "Reçue le",
  transmissionLabel = "Transmission",
): string {
  const header = [receivedAtLabel, ...columns.map((c) => c.label), transmissionLabel];
  const lines = rows.map((row) => {
    const cells = [row.receivedAt.toISOString(), ...columns.map((c) => row.values[c.key] ?? ""), row.transmission];
    return cells.map((cell) => csvEscape(cell)).join(",");
  });
  return `﻿${[header.map(csvEscape).join(","), ...lines].join("\r\n")}`;
}

export type DateRange = { from?: Date; to?: Date };
export type DateRangeResult = { ok: true; range: DateRange } | { ok: false; error: string };

// Filtre de dates « du … au … » de l'écran : deux champs jj/mm/aaaa de type date. Bornes optionnelles ;
// la borne « au » est interprétée comme la fin de la journée (inclusive). Heures en UTC (fuseau explicité).
export function parseDateRange(du: string | undefined, au: string | undefined): DateRangeResult {
  const fromRaw = (du ?? "").trim();
  const toRaw = (au ?? "").trim();

  const parse = (raw: string, endOfDay: boolean): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!m) return null;
    const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0));
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) return null;
    return date;
  };

  const from = fromRaw === "" ? null : parse(fromRaw, false);
  const to = toRaw === "" ? null : parse(toRaw, true);

  if (fromRaw !== "" && !from) return { ok: false, error: "Date de début invalide (format attendu : AAAA-MM-JJ)." };
  if (toRaw !== "" && !to) return { ok: false, error: "Date de fin invalide (format attendu : AAAA-MM-JJ)." };
  if (from && to && from.getTime() > to.getTime()) {
    return { ok: false, error: "La date de début est postérieure à la date de fin." };
  }

  const range: DateRange = {
    from: from ?? undefined,
    to: to ?? undefined,
  };
  return { ok: true, range };
}
