// Conversion d'un formulaire Jotform (questions + propriétés) en schéma Formio.js.
//
// Règle d'or : la clé de chaque composant est la clé Jotform d'origine `q<qid>_<name>`
// et `properties.jotformType` mémorise le type source. Le module `compat` s'en sert pour
// reconstruire un `rawRequest` identique à celui de Jotform.
//
// Ce qui ne se convertit pas automatiquement est listé dans `warnings` : rien n'est
// approximé en silence.

import {
  GEOCOMPLETE_TYPE,
  JOTFORM_GEOCOMPLETE_CFNAME,
  JOTFORM_GEOCOMPLETE_SRC,
  estCleGoogle,
  normaliserPays,
} from "../geocomplete";
import { LISTE_CLASSABLE_SEPARATEUR, LISTE_CLASSABLE_TYPE } from "../liste-classable";
import { JOTFORM_COUNTRIES } from "./countries";
import { parseDynamicList } from "./dynamic-list";
import { parseListeParametrable } from "./liste-parametrable";
import type {
  JotformAction,
  JotformCondition,
  JotformProperties,
  JotformQuestion,
  JotformQuestions,
  JotformTerm,
} from "./types";

export type FormioComponent = Record<string, unknown> & {
  key: string;
  type: string;
  components?: FormioComponent[];
};

export type FormioSchema = {
  display: "form" | "wizard";
  components: FormioComponent[];
};

export type ImportResult = {
  schema: FormioSchema;
  thankYouUrl?: string;
  warnings: string[];
};

type SimpleCondition = { component: string; operator: string; value?: string };

const PHONE_WIDGETS = new Set([
  "Sélecteur de n° de téléphone international",
  "International Telephone Picker",
]);
const COUNTRY_WIDGETS = new Set(["Country Picker", "Sélecteur de pays"]);
const LIST_WIDGETS = new Set(["Liste paramétrable", "Liste configurable", "Configurable List"]);
const ORDER_WIDGETS = new Set(["Liste classable", "Orderable List"]);
// Sous-champs affichés d'une adresse Jotform (réglage `subfields`, ex. « |zip|city »).
const ADDRESS_SUBFIELDS: Record<string, string> = {
  st1: "addr_line1",
  st2: "addr_line2",
  city: "city",
  state: "state",
  zip: "postal",
  country: "country",
};
// Vidéo et son : aucun de ces formats n'est accepté par /api/uploads (src/lib/uploads.ts).
const MEDIA_EXTENSION = /^(mpe?g|flv|avi|mp4|mov|wmv|webm|mp3|wma|wav|m4a)$/;
// Titre de saut de page laissé par défaut dans Jotform : ce n'est pas un titre d'étape.
const GENERIC_PAGE_TITLE = /^(saut de page|page suivante|page break|next page)\b/i;

export function jotformKey(question: Pick<JotformQuestion, "qid" | "name">): string {
  return `q${question.qid}_${question.name}`;
}

function splitOptions(options: string | undefined) {
  return (options ?? "")
    .split("|")
    .map((option) => option.trim())
    .filter(Boolean)
    .map((option) => ({ label: option, value: option }));
}

function parseSublabels(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    // Jotform sérialise ces objets avec des quotes simples (repr Python).
    return JSON.parse(raw.replace(/'/g, '"'));
  } catch {
    return {};
  }
}

function asArray<T>(value: T[] | string | undefined): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    return JSON.parse(value) as T[];
  } catch {
    return [];
  }
}

function base(question: JotformQuestion, type: string, extra: Record<string, unknown> = {}): FormioComponent {
  // Jotform ne valide pas un champ masqué, même marqué obligatoire.
  const hidden = question.hidden === "Yes";
  return {
    key: jotformKey(question),
    type,
    input: true,
    label: stripHtml(question.text ?? question.name),
    validate: { required: question.required === "Yes" && !hidden },
    ...(hidden ? { hidden: true } : {}),
    ...(!hidden && question.readonly === "Yes" ? { disabled: true } : {}),
    properties: { jotformQid: question.qid, jotformType: question.type },
    ...extra,
  };
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function textInput(question: JotformQuestion, label: string, key: string): FormioComponent {
  return { key, type: "textfield", input: true, label, validate: { required: question.required === "Yes" } };
}

function convertQuestion(question: JotformQuestion, warnings: string[]): FormioComponent | null {
  const key = jotformKey(question);
  const sublabels = parseSublabels(question.sublabels);

  switch (question.type) {
    case "control_button":
      return null;
    case "control_head":
      return {
        key: `head${question.qid}`,
        type: "htmlelement",
        input: false,
        tag: "h2",
        content: question.text ?? "",
      };
    case "control_text":
      return { key: `text${question.qid}`, type: "content", input: false, html: question.text ?? "" };
    case "control_divider":
      return { key: `divider${question.qid}`, type: "htmlelement", input: false, tag: "hr", content: "" };
    case "control_textbox":
      return base(question, "textfield", question.validation === "Email" ? { type: "email" } : {});
    case "control_email":
      return base(question, "email");
    case "control_textarea":
      return base(question, "textarea");
    case "control_number":
      return base(question, "number");
    case "control_dropdown":
      return base(question, "select", { data: { values: splitOptions(question.options) }, widget: "html5" });
    case "control_radio":
      return base(question, "radio", { values: splitOptions(question.options) });
    case "control_hidden":
      // Champ d'intégration (ex. identifiant de dossier prérempli par le lien) : jamais visible.
      return base(question, "textfield", { hidden: true, validate: { required: false } });
    case "control_checkbox":
      // Sans option, Jotform affiche une case unique (consentement) qui soumet [""] une fois cochée.
      return splitOptions(question.options).length === 0 ? base(question, "checkbox") : checkboxes(question, warnings);
    case "control_scale": {
      const from = Number(question.scaleFrom ?? "1");
      const amount = Number(question.scaleAmount ?? "5");
      const values = Array.from({ length: amount }, (_, i) => String(from + i)).map((v) => ({ label: v, value: v }));
      return base(question, "radio", { values, inline: true, description: [question.fromText, question.toText].filter(Boolean).join(" → ") });
    }
    case "control_fullname":
      return base(question, "container", {
        input: true,
        components: [
          textInput(question, sublabels.first ?? "Prénom", "first"),
          textInput(question, sublabels.last ?? "Nom", "last"),
        ],
      });
    case "control_datetime":
      return base(question, "day", {
        fields: { day: { hide: false }, month: { hide: false }, year: { hide: false } },
        dayFirst: true,
      });
    case "control_address": {
      // Seuls les sous-champs affichés par Jotform sont repris : une « ville de séjour » obligatoire
      // ne doit pas exiger une rue et un code postal. Sans réglage exploitable : l'adresse complète.
      const all = Object.values(ADDRESS_SUBFIELDS);
      const shown = (question.subfields ?? "").split("|").map((sub) => ADDRESS_SUBFIELDS[sub.trim()]).filter(Boolean);
      const subfields = shown.length > 0 ? all.filter((sub) => shown.includes(sub)) : all;
      return base(question, "container", {
        components: subfields.map((sub) => ({
          ...textInput(question, sublabels[sub] ?? sub, sub),
          validate: { required: question.required === "Yes" && ["addr_line1", "city", "postal"].includes(sub) },
        })),
      });
    }
    case "control_phone":
      return base(question, "phoneNumber", { inputMask: "" });
    case "control_fileupload": {
      const extensions = (question.extensions ?? "").split(",").map((ext) => ext.trim().toLowerCase()).filter(Boolean);
      if (extensions.length > 0 && extensions.every((ext) => MEDIA_EXTENSION.test(ext))) {
        warnings.push(`${key} : dépôt réservé à la vidéo ou au son (${extensions.join(", ")}), formats refusés par Trameforms : aucun fichier ne pourra être déposé.`);
      }
      return base(question, "file", {
        storage: "url",
        url: "/api/uploads",
        multiple: question.allowMultiple === "Yes",
        filePattern: extensions.map((ext) => `.${ext}`).join(","),
        fileMaxSize: question.maxFileSize ? `${question.maxFileSize}KB` : "10MB",
      });
    }
    case "control_signature":
      return base(question, "signature");
    case "control_matrix": {
      const rows = splitOptions(question.mrows);
      const columns = splitOptions(question.mcolumns);
      if (question.inputType && !["Radio Button", "Radio"].includes(question.inputType)) {
        // `survey` ne propose qu'un choix par ligne : les colonnes de saisie (année, date…) sont perdues.
        warnings.push(`${key} : matrice de type « ${question.inputType} » réduite à un choix unique par ligne, colonnes de saisie à recréer.`);
      }
      return base(question, "survey", { questions: rows, values: columns });
    }
    case "control_widget":
      return convertWidget(question, warnings);
    default:
      warnings.push(`${key} : type Jotform « ${question.type} » non pris en charge, champ texte provisoire.`);
      return base(question, "textfield");
  }
}

// Cases à cocher : option « Autre » et nombre de choix autorisé par Jotform.
function checkboxes(question: JotformQuestion, warnings: string[]): FormioComponent {
  const values = splitOptions(question.options);
  if (question.allowOther === "Yes") {
    const other = question.otherText?.trim() || "Autre";
    if (!values.some((option) => option.value === other)) values.push({ label: other, value: other });
    warnings.push(`${jotformKey(question)} : option « ${other} » reprise en simple case, sans la saisie libre de Jotform.`);
  }
  const component = base(question, "selectboxes", { values });
  const min = Number(question.minSelection);
  const max = Number(question.maxSelection);
  component.validate = {
    ...(component.validate as object),
    ...(min > 0 ? { minSelectedCount: min } : {}),
    ...(max > 0 ? { maxSelectedCount: max } : {}),
  };
  return component;
}

function convertWidget(question: JotformQuestion, warnings: string[]): FormioComponent {
  const key = jotformKey(question);
  const widget = question.cfname ?? "";
  const tagged = (component: FormioComponent) => ({
    ...component,
    properties: { ...(component.properties as object), jotformWidget: widget },
  });

  if (PHONE_WIDGETS.has(widget)) {
    return tagged(base(question, "textfield", { inputType: "tel", properties: { jotformQid: question.qid, jotformType: question.type, intlPhone: "true", defaultCountry: question.default ?? "France" } }));
  }
  if (widget === "Vérificateur d'Emails") return tagged(base(question, "email"));
  if (widget === JOTFORM_GEOCOMPLETE_CFNAME || `${question.finalSrc ?? ""} ${question.frameSrc ?? ""}`.includes(JOTFORM_GEOCOMPLETE_SRC)) {
    return tagged(geoComplete(question, warnings));
  }
  if (widget === "Listes déroulantes dynamiques") {
    const values = parseDynamicList(question.list ?? "");
    if (values.length === 0) warnings.push(`${key} : liste dynamique vide après analyse.`);
    return tagged(base(question, "select", { data: { values }, widget: "html5" }));
  }
  if (COUNTRY_WIDGETS.has(widget)) return tagged(countryPicker(question));
  if (widget === "Sélecteur de date") return tagged(base(question, "day", { dayFirst: true }));
  if (widget === "File Uploader par Uploadcare" || widget === "Photo") {
    return tagged(base(question, "file", { storage: "url", url: "/api/uploads", multiple: widget !== "Photo", image: widget === "Photo" }));
  }
  if (LIST_WIDGETS.has(widget)) {
    const { columns, unknownTypes } = parseListeParametrable(question.fields ?? "");
    if (columns.length > 0) {
      if (unknownTypes.length > 0) warnings.push(`${key} : colonnes de type inconnu converties en texte : ${unknownTypes.join(", ")}.`);
      const component = base(question, "datagrid", { components: columns });
      const required = (component.validate as { required: boolean }).required;
      // Une ligne vide ne vaut pas réponse : la première colonne porte aussi l'obligation.
      if (required) columns[0].validate = { ...(columns[0].validate as object | undefined), required: true };
      const limit = Number(question.limit);
      if (limit > 0) component.validate = { required, maxLength: limit };
      const addLabel = question.labelAdd?.trim();
      return tagged({ ...component, ...(addLabel ? { addAnother: addLabel } : {}) });
    }
  }
  if (ORDER_WIDGETS.has(widget)) {
    const items = (question.items ?? "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (items.length > 0 && !items.some((item) => item.includes(LISTE_CLASSABLE_SEPARATEUR))) {
      return tagged(base(question, LISTE_CLASSABLE_TYPE, { options: items.join("\n") }));
    }
  }
  warnings.push(`${key} : widget « ${widget} » sans équivalent automatique (composant H-Box à fournir), champ texte provisoire.`);
  return tagged(base(question, "textfield"));
}

// GeoComplete Jotform → widget hbox.geocomplete. La valeur reste une chaîne (payload Jotform
// inchangé) ; les réglages placeholder, allowedCountry et apiKey sont repris sur le composant. La clé
// Google est une clé publique de navigateur portée par le formulaire : elle n'est reprise que si elle
// a la forme d'une clé (un export masqué « REDACTED » laisse le champ en saisie libre).
function geoComplete(question: JotformQuestion, warnings: string[]): FormioComponent {
  const placeholder = (question.placeholder ?? "").trim();
  const googleMapsKey = estCleGoogle(question.apiKey) ? question.apiKey.trim() : "";
  if (!googleMapsKey) {
    warnings.push(
      `${jotformKey(question)} : clé Google du widget GeoComplete absente ou masquée, saisie libre sans suggestions (renseigner « googleMapsKey »).`,
    );
  }
  return base(question, GEOCOMPLETE_TYPE, {
    // Question sans intitulé dans Jotform : un champ sans libellé serait inutilisable au clavier.
    ...(stripHtml(question.text ?? "") ? {} : { label: "Adresse" }),
    ...(placeholder ? { placeholder } : {}),
    allowedCountry: normaliserPays(question.allowedCountry),
    googleMapsKey,
  });
}

// Sélecteur de pays Jotform : liste exacte du widget, valeur soumise selon son réglage
// « Submission Value » (nom anglais complet par défaut, code pays si « Abbreviation »).
function countryPicker(question: JotformQuestion): FormioComponent {
  const byCode = (question.submit ?? "").toLowerCase() === "abbreviation";
  const values = JOTFORM_COUNTRIES.map((country) => ({ label: country.name, value: byCode ? country.code : country.name }));
  // Pays par défaut du widget (« None » / « Aucune » : aucun).
  const preset = JOTFORM_COUNTRIES.find((country) => country.name === question.country || country.code === question.country);
  const component = base(question, "select", {
    dataSrc: "values",
    data: { values },
    widget: "choicesjs",
    searchEnabled: true,
    ...(preset ? { defaultValue: byCode ? preset.code : preset.name } : {}),
  });
  // Une valeur hors liste est refusée côté serveur comme côté navigateur.
  component.validate = { ...(component.validate as object), onlyAvailableItems: true };
  return component;
}

// --- Conditions -------------------------------------------------------------------

function mapTerm(term: JotformTerm, keysByQid: Map<string, string>, warnings: string[]): SimpleCondition | null {
  const component = keysByQid.get(term.field);
  if (!component) {
    warnings.push(`Condition sur le champ ${term.field} introuvable : ignorée.`);
    return null;
  }
  // Les options sont importées sans espace de bord (splitOptions) : la valeur comparée aussi, sinon
  // « Oui » n'est jamais égal à « Oui␠ » et le champ conditionnel ne s'affiche jamais.
  const value = typeof term.value === "string" ? term.value.trim() : term.value;
  switch (term.operator) {
    case "equals":
      return { component, operator: "isEqual", value };
    case "notEquals":
      return { component, operator: "isNotEqual", value };
    case "isFilled":
      return { component, operator: "isNotEmpty" };
    case "isEmpty":
      return { component, operator: "isEmpty" };
    case "contains":
      return { component, operator: "includes", value };
    case "notContains":
      return { component, operator: "notIncludes", value };
    case "greaterThan":
      return { component, operator: "greaterThan", value };
    case "lessThan":
      return { component, operator: "lessThan", value };
    default:
      warnings.push(`Opérateur Jotform « ${term.operator} » non converti (champ ${component}).`);
      return null;
  }
}

type FieldRule = { show: boolean; link: string; conditions: SimpleCondition[] };

function applyConditions(
  conditions: JotformCondition[],
  components: Map<string, FormioComponent>,
  keysByQid: Map<string, string>,
  pageOfQid: Map<string, number>,
  pages: FormioComponent[],
  warnings: string[],
) {
  const fieldRules = new Map<string, FieldRule[]>();
  const pageSkips = new Map<number, SimpleCondition[][]>();

  for (const condition of conditions) {
    const terms = asArray<JotformTerm>(condition.terms);
    const actions = asArray<JotformAction>(condition.action);
    const mapped = terms.map((t) => mapTerm(t, keysByQid, warnings)).filter((c): c is SimpleCondition => c !== null);
    if (mapped.length === 0) continue;

    if (condition.type === "field") {
      for (const action of actions) {
        // « HideMultiple » / « ShowMultiple » : une seule action pour plusieurs champs (`fields`).
        const qids = action.fields ? asArray<string>(action.fields) : action.field ? [action.field] : [];
        const show = !String(action.visibility ?? "").startsWith("Hide");
        for (const qid of qids) {
          const target = keysByQid.get(String(qid));
          if (!target) {
            warnings.push(`Condition ${show ? "affichant" : "masquant"} le champ ${qid} introuvable : ignorée.`);
            continue;
          }
          const rules = fieldRules.get(target) ?? [];
          rules.push({ show, link: condition.link, conditions: mapped });
          fieldRules.set(target, rules);
        }
      }
    } else if (condition.type === "page") {
      for (const action of actions) {
        const fromPage = pageOfQid.get(terms[0]?.field ?? "") ?? 0;
        const toPage = Number(String(action.skipTo ?? "").replace("page-", "")) - 1;
        if (!["skipTo", "hidePage"].includes(action.skipHide ?? "") || Number.isNaN(toPage)) {
          warnings.push(`Saut de page « ${action.skipHide} → ${action.skipTo} » non converti.`);
          continue;
        }
        if (action.skipHide === "hidePage") {
          pageSkips.set(toPage, [...(pageSkips.get(toPage) ?? []), mapped]);
          continue;
        }
        // Sauter de la page A à la page B revient à masquer les pages strictement entre les deux.
        for (let page = fromPage + 1; page < toPage; page++) {
          const skips = pageSkips.get(page) ?? [];
          skips.push(mapped);
          pageSkips.set(page, skips);
        }
      }
    } else if (condition.type === "calculation") {
      const result = actions[0]?.resultField ? keysByQid.get(actions[0].resultField) : undefined;
      warnings.push(`Calcul Jotform « ${actions[0]?.equation ?? "?"} » → ${result ?? "?"} : à réécrire en calculateValue.`);
    }
  }

  for (const [key, rules] of fieldRules) {
    const component = components.get(key);
    if (!component) continue;
    const allShow = rules.every((r) => r.show);
    const allHide = rules.every((r) => !r.show);
    const singleTermOrAny = rules.every((r) => r.conditions.length === 1 || r.link === "Any");
    if ((allShow || allHide) && (rules.length === 1 || singleTermOrAny)) {
      // Plusieurs conditions Jotform sur un même champ se combinent en OU.
      const conjunction = rules.length === 1 && rules[0].link === "All" ? "all" : "any";
      component.conditional = { show: allShow, conjunction, conditions: rules.flatMap((r) => r.conditions) };
    } else {
      warnings.push(`${key} : combinaison de conditions Afficher/Masquer à vérifier manuellement (${rules.length} règles).`);
      component.conditional = { show: rules[0].show, conjunction: "any", conditions: rules[0].conditions };
    }
  }

  for (const [page, skips] of pageSkips) {
    const panel = pages[page];
    if (!panel) continue;
    const single = skips.every((s) => s.length === 1);
    if (!single) warnings.push(`Page ${page + 1} : saut conditionnel à plusieurs termes, combinaison simplifiée en OU.`);
    panel.conditional = { show: false, conjunction: "any", conditions: skips.flat() };
  }
}

// --- Point d'entrée -----------------------------------------------------------------

export function importJotformForm(questions: JotformQuestions, properties: JotformProperties = {}): ImportResult {
  const warnings: string[] = [];
  const ordered = Object.values(questions).sort((a, b) => Number(a.order) - Number(b.order));

  const pages: FormioComponent[] = [];
  const newPage = (title: string) => {
    const panel: FormioComponent = {
      key: `page${pages.length + 1}`,
      type: "panel",
      title,
      input: false,
      components: [],
    };
    pages.push(panel);
    return panel;
  };

  let current = newPage("Page 1");
  const components = new Map<string, FormioComponent>();
  const keysByQid = new Map<string, string>();
  const pageOfQid = new Map<string, number>();

  for (const question of ordered) {
    if (question.type === "control_pagebreak") {
      current = newPage(stripHtml(question.text ?? `Page ${pages.length + 1}`));
      continue;
    }
    const component = convertQuestion(question, warnings);
    if (!component) continue;
    current.components!.push(component);
    components.set(component.key, component);
    keysByQid.set(question.qid, component.key);
    pageOfQid.set(question.qid, pages.length - 1);
  }

  applyConditions(properties.conditions ?? [], components, keysByQid, pageOfQid, pages, warnings);

  const nonEmptyPages = pages.filter((page) => page.components!.length > 0);
  // Saut de page sans vrai titre : l'étape prend l'intitulé de la page, à défaut son numéro.
  nonEmptyPages.forEach((page, index) => {
    const title = String(page.title ?? "");
    if (title && !GENERIC_PAGE_TITLE.test(title) && !/^Page \d+$/.test(title)) return;
    const head = page.components!.find((component) => component.key.startsWith("head"));
    page.title = stripHtml(String(head?.content ?? "")) || `Page ${index + 1}`;
  });
  const schema: FormioSchema =
    nonEmptyPages.length > 1
      ? { display: "wizard", components: nonEmptyPages }
      : { display: "form", components: [...(nonEmptyPages[0]?.components ?? []), submitButton()] };

  return {
    schema,
    thankYouUrl: typeof properties.thankurl === "string" && properties.thankurl ? properties.thankurl : undefined,
    warnings,
  };
}

function submitButton(): FormioComponent {
  return { key: "submit", type: "button", action: "submit", label: "Envoyer", input: true };
}

// Parcourt un schéma Formio et renvoie les composants porteurs d'une clé Jotform.
export function jotformComponents(schema: FormioSchema): FormioComponent[] {
  const found: FormioComponent[] = [];
  const walk = (list: FormioComponent[] | undefined) => {
    for (const component of list ?? []) {
      const props = component.properties as { jotformType?: string } | undefined;
      if (props?.jotformType) found.push(component);
      else walk(component.components);
    }
  };
  walk(schema.components);
  return found;
}
