// Helpers PURS du schéma de brouillon pour l'éditeur piste C (Phase 3 lot 4).
//
// La colle DOM (builder-dom.ts) pilote le builder Form.io par son propre mécanisme de
// dépôt (`onDrop`) : ces fonctions décident où insérer ou déplacer un composant dans
// l'arbre du schéma, sans DOM et sans Form.io — donc testables. Les tableaux retournés
// sont des références vers l'arbre vivant de `builder.form` : la colle les compare par
// identité aux `formioContainer` posés sur les éléments du canevas.

import { formioComponentNames } from "@/lib/formio-builder-fr";
import { SUBMIT_LABEL } from "@/lib/submit-label";
import { isStaticLibraryComponent } from "@/lib/widgets/library";
import { LIBRARY_GROUP_KEY, libraryEntryId } from "@/lib/widgets/library-builder";
import { WIDGET_EDITOR_MESSAGES } from "@/lib/widgets/library-messages";

export type ComponentSchema = {
  key?: string;
  type?: string;
  label?: string;
  input?: boolean;
  placeholder?: string;
  description?: string;
  validate?: { required?: boolean };
  components?: unknown;
  columns?: unknown;
  rows?: unknown;
  [property: string]: unknown;
};

export type ComponentRef = {
  schema: ComponentSchema;
  /** Tableau du schéma qui contient ce composant (identité utilisée côté DOM). */
  parentArray: ComponentSchema[];
  index: number;
};

// Les tableaux de sous-composants Form.io : `components` (tout conteneur), `columns[].components`
// (colonnes) et `rows[][].components` (tableaux). Même couverture que eachComponent du moteur.
function childArrays(schema: ComponentSchema): ComponentSchema[][] {
  const arrays: ComponentSchema[][] = [];
  if (Array.isArray(schema.components)) arrays.push(schema.components as ComponentSchema[]);
  if (Array.isArray(schema.columns)) {
    for (const column of schema.columns as ComponentSchema[]) {
      if (column && Array.isArray(column.components)) arrays.push(column.components as ComponentSchema[]);
    }
  }
  if (Array.isArray(schema.rows)) {
    for (const row of schema.rows as unknown[]) {
      if (!Array.isArray(row)) continue;
      for (const cell of row as ComponentSchema[]) {
        if (cell && Array.isArray(cell.components)) arrays.push(cell.components as ComponentSchema[]);
      }
    }
  }
  return arrays;
}

/** Parcourt tous les composants du schéma, parents d'abord. */
export function eachComponentSchema(
  schema: unknown,
  visit: (component: ComponentSchema, parentArray: ComponentSchema[]) => void,
): void {
  if (!schema || typeof schema !== "object") return;
  const root = schema as ComponentSchema;
  const walk = (array: ComponentSchema[]) => {
    for (const component of array) {
      if (!component || typeof component !== "object") continue;
      visit(component, array);
      for (const childArray of childArrays(component)) walk(childArray);
    }
  };
  for (const array of childArrays(root)) walk(array);
}

/** Retrouve un composant par sa clé, avec le tableau qui le contient. */
export function findComponentRef(form: unknown, key: string): ComponentRef | null {
  let found: ComponentRef | null = null;
  eachComponentSchema(form, (component, parentArray) => {
    if (found === null && component.key === key) {
      found = { schema: component, parentArray, index: parentArray.indexOf(component) };
    }
  });
  return found;
}

/** Bouton d'envoi (Formio traite un bouton sans action comme tel). */
export const isSubmitButton = (component: ComponentSchema | undefined): boolean =>
  component?.type === "button" && (component.action === "submit" || component.action === undefined);

/** Fin utile d'un tableau : avant le bouton d'envoi qui le termine. */
export function endIndex(array: ComponentSchema[]): number {
  let index = array.length;
  while (index > 0 && isSubmitButton(array[index - 1])) index -= 1;
  return index;
}

/**
 * Schéma à ouvrir dans l'éditeur. Sur une seule page, Formio ajoute lui-même un bouton « Submit » s'il
 * n'y en a pas : le nôtre prend sa place, à l'identique mais en français. Un formulaire à étapes n'en a
 * pas (Formio y dessine sa navigation).
 */
export function withSubmitButton<T extends object>(schema: T): T {
  const { display, components } = schema as { display?: unknown; components?: unknown };
  const list = (Array.isArray(components) ? components : []) as ComponentSchema[];
  if (display === "wizard" || list.some(isSubmitButton)) return schema;
  const button = { type: "button", label: SUBMIT_LABEL, key: "submit", size: "md", block: false, action: "submit", disableOnInvalid: true, theme: "primary" };
  return { ...schema, components: [...list, button] };
}

/**
 * Point d'insertion d'un « clic-ajouter » (WCAG 2.5.7) : sous le composant sélectionné
 * (même tableau, juste après lui), sinon à la fin du formulaire ; toujours avant le bouton
 * d'envoi qui termine le tableau. L'index retourné est celui AVANT lequel le nouveau schéma
 * sera inséré.
 */
export function insertionPoint(
  form: unknown,
  selectedKey: string | null,
): { parentArray: ComponentSchema[]; index: number } {
  const root = (form ?? {}) as ComponentSchema;
  const rootArray = Array.isArray(root.components) ? (root.components as ComponentSchema[]) : [];
  const ref = selectedKey === null ? null : findComponentRef(form, selectedKey);
  if (ref === null) return { parentArray: rootArray, index: endIndex(rootArray) };
  return { parentArray: ref.parentArray, index: Math.min(ref.index + 1, endIndex(ref.parentArray)) };
}

/**
 * Déplacement Monter/Descendre : l'index AVANT lequel réinsérer le composant dans son
 * tableau (après l'avoir retiré), ou `null` si le mouvement est impossible (déjà en
 * première / dernière position, ou champ juste avant le bouton d'envoi qui termine la
 * liste). Calculé sur l'état AVANT retrait, comme onDrop.
 */
export function moveInsertionIndex(ref: ComponentRef, direction: "up" | "down"): number | null {
  const last = ref.parentArray.length - 1;
  if (direction === "up") return ref.index > 0 ? ref.index - 1 : null;
  if (ref.index >= last) return null;
  if (!isSubmitButton(ref.schema) && ref.index + 1 >= endIndex(ref.parentArray)) return null;
  // Descendre d'un cran : après retrait, insérer avant l'élément qui suivait le suivant ;
  // si le composant était en avant-dernière position, il termine en queue de tableau.
  return ref.index + 2 <= last ? ref.index + 2 : ref.parentArray.length;
}

// Types de composants qui ne sont pas des questions : même liste que NON_QUESTION_TYPES côté
// serveur (src/lib/drafts.ts, non importable ici : dépendances Prisma).
const NON_FIELD_TYPES = new Set([
  "button",
  "hidden",
  "htmlelement",
  "content",
  "panel",
  "columns",
  "table",
  "tabs",
  "tab",
  "well",
  "fieldset",
  "container",
  "datagrid",
  "editgrid",
  "form",
  "wizard",
  "day-layout",
]);

/** Compte les questions du schéma (barre mobile de l'éditeur), sans dépendances serveur. */
export function countFields(schema: unknown): number {
  let count = 0;
  eachComponentSchema(schema, (component) => {
    const type = typeof component.type === "string" ? component.type : "";
    const isField =
      type !== "button" &&
      type !== "hidden" &&
      !isStaticLibraryComponent(component) &&
      (component.input === true || (type !== "" && typeof component.key === "string" && !NON_FIELD_TYPES.has(type)));
    if (isField) count += 1;
  });
  return count;
}

/** Le schéma porte-t-il un bouton d'envoi (récapitulatif de publication, garde « Publier »). */
export function hasSubmitButton(schema: unknown): boolean {
  let found = false;
  eachComponentSchema(schema, (component) => {
    if (isSubmitButton(component)) found = true;
  });
  return found;
}

// ---------------------------------------------------------------------------
// Palette (données lues dans builder.groups, filtrées par la recherche).
// ---------------------------------------------------------------------------

export type PaletteEntryData = {
  /** Clé dans le groupe (attribut data-key du dépôt simulé). */
  key: string;
  /** Type Form.io du composant (attribut data-type). */
  type: string;
  title: string;
  /** Widget de bibliothèque : icône et description de sa fiche. */
  icon?: string;
  description?: string;
  /** Raison pour laquelle l'entrée ne peut plus être ajoutée. */
  blocked?: string;
};

export type PaletteGroupData = {
  key: string;
  title: string;
  default: boolean;
  entries: PaletteEntryData[];
};

/**
 * Nom français d'un type de composant, pour les libellés de l'éditeur. `widgetTitles` : noms des
 * widgets du dépôt par type (registerBuilderWidgets).
 */
export function componentTypeTitle(type: string, widgetTitles: Record<string, string> = {}): string {
  return widgetTitles[type] ?? formioComponentNames[type]?.title ?? type;
}

/**
 * Complète le groupe de la bibliothèque : textes et icône de la fiche (le builder n'en porte que la
 * version échappée), ouverture d'office, et blocage des widgets « une seule fois » déjà posés.
 */
export function withLibraryCards(
  groups: PaletteGroupData[],
  widgets: readonly { id: string; label: string; description: string; icon: string }[],
  exhausted: readonly string[],
): PaletteGroupData[] {
  return groups.map((group) => {
    if (group.key !== LIBRARY_GROUP_KEY) return group;
    const entries = group.entries.map((entry) => {
      const widget = widgets.find(({ id }) => id === libraryEntryId(entry.key));
      if (!widget) return entry;
      const blocked = exhausted.includes(widget.id) ? { blocked: WIDGET_EDITOR_MESSAGES.alreadyPlaced } : {};
      return { ...entry, title: widget.label, description: widget.description, icon: widget.icon, ...blocked };
    });
    return { ...group, default: true, entries };
  });
}

/** Filtre les groupes de la palette par titre ou clé (recherche à chaque frappe). */
export function filterPalette(groups: PaletteGroupData[], query: string): PaletteGroupData[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return groups;
  return groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) => [entry.title, entry.key, entry.description ?? ""].some((text) => text.toLowerCase().includes(needle)),
      ),
    }))
    .filter((group) => group.entries.length > 0);
}

/** Nombre d'entrées visibles, pour la région status de la recherche. */
export function countPaletteEntries(groups: PaletteGroupData[]): number {
  return groups.reduce((total, group) => total + group.entries.length, 0);
}
