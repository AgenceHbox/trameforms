// Widget Jotform « Liste paramétrable » / « Liste configurable » (configurableList) : tableau dont
// le répondant ajoute les lignes. Le réglage `fields` décrit une colonne par ligne :
//
//   Prénom / Firstname: text
//   Sexe / Gender: dropdown :Féminin / Female,Masculin / Male:Choix / Please Select
//   Âge / Age:number:10:1,0,100
//   DOB:dateInput:d/m/y
//
// Converti en `datagrid` Formio. Le widget soumet le JSON sérialisé d'un tableau de lignes dont les
// clés sont les LIBELLÉS de colonne (lu ainsi par le workflow n8n de l'Application Form) : les
// colonnes Formio ont une clé neutre (`col1`, `col2`…) et le libellé est rétabli dans le payload.

import type { FormioComponent } from "./import";

type Row = Record<string, unknown>;

export type ListeParametrable = { columns: FormioComponent[]; unknownTypes: string[] };

const options = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((option) => option.trim())
    .filter(Boolean)
    .map((option) => ({ label: option, value: option }));

export function parseListeParametrable(fields: string): ListeParametrable {
  const unknownTypes: string[] = [];
  const columns = fields
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index): FormioComponent => {
      const [label, rawType = "text", ...args] = line.split(":").map((part) => part.trim());
      const column = { key: `col${index + 1}`, input: true, label };
      switch (rawType.toLowerCase()) {
        case "text":
          return { ...column, type: "textfield" };
        case "textarea":
          return { ...column, type: "textarea" };
        case "dropdown":
          return { ...column, type: "select", data: { values: options(args[0]) }, widget: "html5" };
        case "radio":
          return { ...column, type: "radio", values: options(args[0]) };
        case "number": {
          // « taille:défaut,min,max » : seules les bornes sont reprises.
          const [, min, max] = (args[1] ?? "").split(",").map((part) => part.trim());
          const bound = (value: string | undefined) => (value && Number.isFinite(Number(value)) ? Number(value) : undefined);
          return { ...column, type: "number", validate: { min: bound(min), max: bound(max) } };
        }
        case "date":
        case "dateinput":
          return {
            ...column,
            type: "day",
            dayFirst: !(args[0] ?? "").toLowerCase().startsWith("m"),
            fields: { day: { hide: false }, month: { hide: false }, year: { hide: false } },
          };
        default:
          unknownTypes.push(`${label} (${rawType})`);
          return { ...column, type: "textfield" };
      }
    });
  return { columns, unknownTypes };
}

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const columnsOf = (component: FormioComponent) =>
  (component.components ?? []).map((column) => ({ key: column.key, type: column.type, label: String(column.label ?? column.key) }));

// Lignes Formio → chaîne JSON du widget Jotform. Une ligne laissée entièrement vide est écartée.
export function serializeListeParametrable(component: FormioComponent, value: unknown): string {
  if (!Array.isArray(value)) return "";
  const columns = columnsOf(component);
  const rows = value.filter(isRow).map((row) =>
    Object.fromEntries(
      columns.map(({ key, type, label }) => {
        const cell = row[key];
        const empty = cell === null || cell === undefined || (type === "day" && /^0*\/0*\/0*$/.test(String(cell)));
        return [label, empty ? "" : String(cell)];
      }),
    ),
  );
  const filled = rows.filter((row) => Object.values(row).some((cell) => cell !== ""));
  return filled.length > 0 ? JSON.stringify(filled) : "";
}

// Sens inverse (reprise d'une soumission Jotform). null : la chaîne n'est pas un tableau de lignes.
export function parseListeParametrableValue(component: FormioComponent, value: unknown): Row[] | null {
  let rows = value;
  if (typeof rows === "string") {
    try {
      rows = JSON.parse(rows);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(rows)) return null;
  const columns = columnsOf(component);
  return rows.filter(isRow).map((row) => Object.fromEntries(columns.map(({ key, label }) => [key, row[label] ?? ""])));
}
