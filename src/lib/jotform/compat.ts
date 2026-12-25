// Reconstruit le payload qu'aurait envoyé Jotform, à partir d'une soumission Formio.
//
// Contrat vérifié sur une vraie soumission Exemple (gabarit_soumission_jotform.json) :
// - toutes les clés `q<qid>_<name>` sont présentes, y compris celles des parcours masqués,
//   avec une valeur vide du bon type ;
// - nom complet → {first, last} ; date → {day, month, year} sur 2/2/4 chiffres ;
// - widgets (téléphone, adresse GeoComplete — widget hbox.geocomplete, valeur déjà chaîne —,
//   listes dynamiques…) → chaîne simple ;
// - le webhook reçoit {formID, submissionID, ip, formTitle, type, rawRequest} où
//   rawRequest est le JSON sérialisé de l'objet ci-dessus.

import { LISTE_CLASSABLE_TYPE, parseListeClassableOrdre, serializeListeClassable } from "../liste-classable";
import { isLibraryComponent } from "../widgets/library";
import { jotformComponents, type FormioComponent, type FormioSchema } from "./import";
import { parseListeParametrableValue, serializeListeParametrable } from "./liste-parametrable";

type Data = Record<string, unknown>;
export type RawRequest = Record<string, unknown>;

const EMPTY_DATE = { day: "", month: "", year: "" };
const ADDRESS_KEYS = ["addr_line1", "addr_line2", "city", "state", "postal", "country"];

function str(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function toJotformDate(value: unknown, dayFirst: boolean) {
  const text = str(value);
  const parts = text.split("/");
  if (parts.length !== 3) return { ...EMPTY_DATE };
  const [a, b, year] = parts;
  const [day, month] = dayFirst ? [a, b] : [b, a];
  // Formio code les parties manquantes par "00" / "0000".
  const clean = (part: string, width: number) => (Number(part) === 0 ? "" : part.padStart(width, "0"));
  return { day: clean(day, 2), month: clean(month, 2), year: clean(year, 4) };
}

function subObject(value: unknown, keys: string[]) {
  const source = (value && typeof value === "object" ? value : {}) as Data;
  return Object.fromEntries(keys.map((key) => [key, str(source[key])]));
}

function selectedLabels(component: FormioComponent, value: unknown): string[] | "" {
  if (!value || typeof value !== "object") return "";
  const checked = Object.entries(value as Record<string, boolean>)
    .filter(([, isChecked]) => isChecked)
    .map(([key]) => key);
  if (checked.length === 0) return "";
  const values = (component.values as { label: string; value: string }[] | undefined) ?? [];
  return checked.map((key) => values.find((v) => v.value === key)?.label ?? key);
}

function convertValue(component: FormioComponent, value: unknown): unknown {
  const props = (component.properties ?? {}) as { jotformType?: string };
  switch (props.jotformType) {
    case "control_fullname":
      return subObject(value, ["first", "last"]);
    case "control_datetime":
      return toJotformDate(value, component.dayFirst !== false);
    case "control_address":
      return subObject(value, ADDRESS_KEYS);
    case "control_phone":
      return { full: str(value) };
    case "control_checkbox":
      if (component.type === "checkbox") return value === true ? [""] : "";
      return selectedLabels(component, value);
    case "control_fileupload":
      // Dépôt remplacé par un lien (adaptations-exemple.ts) : même forme qu'un dépôt d'un seul fichier.
      if (component.type === "url") return str(value).trim() ? [str(value).trim()] : "";
      return Array.isArray(value) ? value.map((file) => str((file as Data).url)) : "";
    case "control_widget":
      if (component.type === "day") return toJotformDate(value, component.dayFirst !== false);
      if (component.type === "file") return Array.isArray(value) ? value.map((file) => str((file as Data).url)) : "";
      if (component.type === "datagrid") return serializeListeParametrable(component, value);
      // Liste classable : options dans l'ordre choisi, une par ligne (comme les listes dynamiques).
      if (component.type === LISTE_CLASSABLE_TYPE) return (parseListeClassableOrdre(value) ?? []).join("\r\n");
      // Widget de bibliothèque : un widget Jotform n'envoie que du texte, un objet part donc en JSON.
      if (isLibraryComponent(component) && value && typeof value === "object") return JSON.stringify(value);
      return str(value);
    case "control_matrix":
      return value && typeof value === "object" ? value : "";
    default:
      return str(value);
  }
}

// Valeurs Formio → objet rawRequest Jotform (non sérialisé).
export function toRawRequest(schema: FormioSchema, data: Data, meta: { legacyFormId: string; submittedAt: Date }): RawRequest {
  const raw: RawRequest = {
    slug: `submit/${meta.legacyFormId}`,
    submitSource: "form",
    submitDate: String(meta.submittedAt.getTime()),
    path: `/submit/${meta.legacyFormId}`,
  };
  for (const component of jotformComponents(schema)) {
    raw[component.key] = convertValue(component, data[component.key]);
  }
  return raw;
}

// Identifiant de soumission au format Jotform : 19 chiffres.
export function jotformSubmissionId(now = Date.now()): string {
  const random = Math.floor(Math.random() * 1_000_000).toString().padStart(6, "0");
  return `${now}${random}`.slice(0, 19);
}

export function toWebhookBody(params: {
  legacyFormId: string;
  formTitle: string;
  submissionId: string;
  ip: string;
  rawRequest: RawRequest;
}) {
  return {
    formID: params.legacyFormId,
    submissionID: params.submissionId,
    ip: params.ip,
    formTitle: params.formTitle,
    type: "WEB",
    rawRequest: JSON.stringify(params.rawRequest),
  };
}

// Sens inverse : rawRequest Jotform → données Formio. Sert au contrôle de parité
// (aller-retour sur le code réel du workflow n8n) et à la reprise de l'historique Jotform.
export function fromRawRequest(schema: FormioSchema, raw: RawRequest): Data {
  const data: Data = {};
  for (const component of jotformComponents(schema)) {
    const value = raw[component.key];
    if (value === undefined || value === "") continue;
    const props = (component.properties ?? {}) as { jotformType?: string };
    const isDate = props.jotformType === "control_datetime" || component.type === "day";

    if (isDate && value && typeof value === "object") {
      const { day = "", month = "", year = "" } = value as Record<string, string>;
      if (day && month && year) {
        const [first, second] = component.dayFirst === false ? [month, day] : [day, month];
        data[component.key] = `${first.padStart(2, "0")}/${second.padStart(2, "0")}/${year}`;
      }
    } else if (component.type === "checkbox") {
      data[component.key] = Array.isArray(value) && value.length > 0;
    } else if (component.type === "selectboxes" && Array.isArray(value)) {
      const values = (component.values as { label: string; value: string }[] | undefined) ?? [];
      data[component.key] = Object.fromEntries(
        values.map((option) => [option.value, value.includes(option.label)]),
      );
    } else if (props.jotformType === "control_phone" && value && typeof value === "object") {
      data[component.key] = str((value as Data).full);
    } else if (component.type === "datagrid") {
      const rows = parseListeParametrableValue(component, value);
      if (rows) data[component.key] = rows;
    } else if (component.type === LISTE_CLASSABLE_TYPE) {
      data[component.key] = serializeListeClassable(str(value).split(/\r?\n/));
    } else if (component.type === "url" && Array.isArray(value)) {
      data[component.key] = str(value[0]);
    } else {
      data[component.key] = value;
    }
  }
  return data;
}
