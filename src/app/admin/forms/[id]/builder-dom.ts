"use client";

// Colle DOM entre l'éditeur React et les INTERNES du builder Form.io 5.6.1 (Phase 3 lot 4).
//
// Spike du 19/12/2026 (node_modules/@formio/js/lib/mjs/WebformBuilder.js) : plutôt que de
// réimplémenter l'ajout/déplacement de composants, l'éditeur rejoue le PROPRE mécanisme de
// dépôt du builder — `builder.onDrop(element, target, source, sibling)` — avec des éléments
// fabriqués ou pris dans le canevas. Tout le comportement natif est ainsi conservé :
// génération de clé unique, gardes disableSiblings/uniqueComponent, uniquify, reconstruction
// du canevas, ouverture du dialogue d'édition sur un ajout, événements `change`.
//
// Points d'ancrage utilisés (internes Form.io, à revérifier à chaque montée de version) :
// - les zones de dépôt portent `.formioContainer` (tableau du schéma) et `.formioComponent`
//   (instance parente), posés par le hook `attachComponents` ;
// - les composants du canevas sont des `.builder-component` avec `.formioComponent`, SANS
//   attributs data-key/data-group (sinon onDrop les prendrait pour des nouveautés) ;
// - les entrées de palette natives portent data-key/data-type/data-group + classe `drag-copy` ;
// - `initDragula` recrée dragula à chaque attache du builder : nos conteneurs de palette y
//   sont repoussés par un wrapper (mécanisme prévu : le hook pousse déjà des conteneurs).

import {
  endIndex,
  findComponentRef,
  insertionPoint,
  isSubmitButton,
  moveInsertionIndex,
  type ComponentSchema,
  type PaletteGroupData,
} from "./editor-schema";
import { DIALOG_TITLE_ID } from "./builder-templates";

// Surface interne du builder utilisée par l'éditeur. Typée largemente : ce sont des internes
// Form.io, pas une API publique stable.
export type BuilderInternals = {
  form: { components?: ComponentSchema[] };
  schema: object;
  webform: unknown;
  groups: Record<
    string,
    {
      key?: string;
      title?: string;
      default?: boolean;
      components?: Record<string, { key?: string; title?: string; description?: string; schema?: { type?: string } }>;
      componentOrder?: string[];
    }
  >;
  groupOrder: string[];
  dragula: { containers: Element[] } | null;
  /** Fenêtre de réglages ouverte (WebformBuilder.editComponent). */
  dialog?: HTMLElement | null;
  initDragula: () => void;
  editComponent: (component: ComponentSchema, ...rest: unknown[]) => unknown;
  pasteComponent: (component: unknown) => unknown;
  onDrop: (element: Element, target: Element, source: Element, sibling: Element | null) => unknown;
  emit: (event: string, ...args: unknown[]) => void;
  on: (event: string, handler: (...args: unknown[]) => void) => void;
  destroy?: () => void;
};

type DomWithFormio = Element & {
  formioContainer?: ComponentSchema[];
  formioComponent?: { component?: { key?: string }; path?: string[] | string };
};

const SELECTED_CLASS = "builder-component-selected";

// ---------------------------------------------------------------------------
// Lecture de la palette dans les groupes du builder.
// ---------------------------------------------------------------------------

/** Groupes de la palette tels que le builder les a construits (intention + widgets). */
export function paletteGroupsFrom(builder: BuilderInternals): PaletteGroupData[] {
  const groups: PaletteGroupData[] = [];
  for (const groupKey of builder.groupOrder ?? []) {
    const group = builder.groups?.[groupKey];
    if (!group) continue;
    const components = group.components ?? {};
    const order = group.componentOrder ?? Object.keys(components);
    const entries = order
      .map((key) => components[key])
      .filter((component): component is NonNullable<typeof component> => Boolean(component))
      .map((component) => ({
        key: component.key ?? "",
        type: component.schema?.type ?? "",
        title: component.title ?? component.key ?? "",
        ...(component.description ? { description: component.description } : {}),
      }))
      .filter((entry) => entry.key !== "");
    if (entries.length === 0) continue;
    groups.push({
      key: groupKey,
      title: group.title ?? groupKey,
      default: group.default === true,
      entries,
    });
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Repérage dans le canevas.
// ---------------------------------------------------------------------------

/** Zone de dépôt racine du formulaire (celle que vise `addNewComponent` en natif). */
export function rootDropZone(host: HTMLElement, builder: BuilderInternals): DomWithFormio | null {
  const byClass = host.querySelector<DomWithFormio>(".formio-builder-form");
  if (byClass?.formioContainer) return byClass;
  return findDropZone(host, (element) => element.formioComponent === builder.webform);
}

/** Zone de dépôt dont le tableau schéma est celui donné (comparaison par identité). */
export function dropZoneFor(host: HTMLElement, array: ComponentSchema[]): DomWithFormio | null {
  return findDropZone(host, (element) => element.formioContainer === array);
}

function findDropZone(
  host: HTMLElement,
  match: (element: DomWithFormio) => boolean,
): DomWithFormio | null {
  for (const element of host.querySelectorAll<DomWithFormio>("*")) {
    if (element.formioContainer && match(element)) return element;
  }
  return null;
}

/** Ancêtre le plus proche (ou l'élément lui-même) portant un `formioContainer`. */
export function containerOf(element: Element | null): DomWithFormio | null {
  let current = element as DomWithFormio | null;
  while (current) {
    if (current.formioContainer) return current;
    current = current.parentElement as DomWithFormio | null;
  }
  return null;
}

/** Élément canevas (`.builder-component`) d'un composant, dans une zone de dépôt donnée. */
export function componentElement(host: HTMLElement, key: string, within?: Element): DomWithFormio | null {
  const scope = within ?? host;
  for (const element of scope.querySelectorAll<DomWithFormio>(".builder-component")) {
    if (element.formioComponent?.component?.key !== key) continue;
    if (within && containerOf(element) !== within) continue;
    return element;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Sélection.
// ---------------------------------------------------------------------------

/** Marque visuellement le composant sélectionné (classe native du builder, recolorée en CSS). */
export function applySelectionClass(host: HTMLElement, key: string | null): void {
  for (const element of host.querySelectorAll(`.${SELECTED_CLASS}`)) {
    element.classList.remove(SELECTED_CLASS);
  }
  if (key === null) return;
  componentElement(host, key)?.classList.add(SELECTED_CLASS);
}

/** Clé du composant sous le cible d'un clic dans le canevas, ou null. */
export function componentKeyAt(host: HTMLElement, target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const component = target.closest<DomWithFormio>(".builder-component");
  if (!component || !host.contains(component)) return null;
  return component.formioComponent?.component?.key ?? null;
}

// ---------------------------------------------------------------------------
// Dépôts simulés (clic-ajouter, Monter/Descendre) via onDrop.
// ---------------------------------------------------------------------------

function paletteEventElement(entry: { key: string; type: string }, groupKey: string): Element {
  // Même contrat que les entrées de la palette native (template builderSidebarGroup).
  const element = document.createElement("span");
  element.setAttribute("data-key", entry.key);
  element.setAttribute("data-type", entry.type);
  element.setAttribute("data-group", groupKey);
  element.className = "drag-copy";
  return element;
}

/**
 * Un champ déposé après le bouton d'envoi qui termine la liste prend place juste avant lui ; seul un
 * bouton d'envoi peut aller plus bas. Vaut pour tout dépôt (souris, clic-ajouter, Monter/Descendre),
 * qui passent tous par `onDrop`.
 */
export function keepSubmitLast(builder: BuilderInternals, host: HTMLElement): void {
  const original = builder.onDrop.bind(builder);
  builder.onDrop = (element, target, source, sibling) => {
    const list = (target as DomWithFormio | null)?.formioContainer;
    const moved = (element as DomWithFormio).formioComponent?.component as ComponentSchema | undefined;
    // Un bouton pris dans la palette peut devenir un bouton d'envoi : sa place est laissée au choix.
    const isButton = element.getAttribute("data-type") === "button" || isSubmitButton(moved);
    if (!list || isButton) return original(element, target, source, sibling);
    const end = endIndex(list);
    const siblingKey = (sibling as DomWithFormio | null)?.formioComponent?.component?.key;
    const wanted = sibling === null ? list.length : list.findIndex((component) => component.key === siblingKey);
    const submitKey = wanted > end || (wanted === list.length && end < list.length) ? list[end]?.key : undefined;
    const submit = submitKey === undefined ? null : componentElement(host, submitKey, target);
    return original(element, target, source, submit ?? sibling);
  };
}

/**
 * Clic-ajouter (WCAG 2.5.7) : rejoue un dépôt de palette. Insère sous la sélection
 * (ou en fin de formulaire sans sélection) et ouvre le dialogue d'édition comme le
 * glisser-déposer natif. Rend false si le dépôt n'a pas pu être joué.
 */
export function simulatePaletteDrop(
  builder: BuilderInternals,
  host: HTMLElement,
  entry: { key: string; type: string },
  groupKey: string,
  selectedKey: string | null,
): boolean {
  const point = insertionPoint(builder.form, selectedKey);
  const target = dropZoneFor(host, point.parentArray) ?? rootDropZone(host, builder);
  if (!target?.formioContainer) return false;
  // Insérer AVANT le composant qui occupe l'index visé (ou en queue si index = longueur).
  const next = point.parentArray[point.index] as ComponentSchema | undefined;
  const sibling = next?.key ? componentElement(host, next.key, target) : null;
  const element = paletteEventElement(entry, groupKey);
  builder.onDrop(element, target, element, sibling);
  return true;
}

/**
 * Monter/Descendre : rejoue un déplacement dans le même conteneur (chemin « move » de
 * onDrop, celui du glisser-déposer intra-canevas). Rend false si impossible.
 */
export function simulateMove(
  builder: BuilderInternals,
  host: HTMLElement,
  key: string,
  direction: "up" | "down",
): boolean {
  const ref = findComponentRef(builder.form, key);
  if (ref === null) return false;
  const insertBefore = moveInsertionIndex(ref, direction);
  if (insertBefore === null) return false;
  const element = componentElement(host, key);
  const target = dropZoneFor(host, ref.parentArray);
  if (!element || !target?.formioContainer) return false;
  // onDrop retire d'abord le composant de source.formioContainer, puis l'insère avant
  // `sibling` (ou en queue si null) : l'index est calculé sur l'état AVANT retrait.
  const siblingSchema = ref.parentArray[insertBefore] as ComponentSchema | undefined;
  const sibling = siblingSchema?.key && siblingSchema.key !== key
    ? componentElement(host, siblingSchema.key, target)
    : null;
  builder.onDrop(element, target, target, sibling);
  return true;
}

/** Ouvre le dialogue d'édition natif du composant (bouton d'action du canevas). */
export function openComponentEdit(host: HTMLElement, key: string): boolean {
  const element = componentElement(host, key);
  const button = element?.querySelector<HTMLElement>('[ref="editComponent"], .component-settings-button-edit');
  if (!button) return false;
  button.click();
  return true;
}

/**
 * Signale le composant dont le dialogue d'édition va s'ouvrir. Formio construit ce dialogue à partir
 * du seul type du composant : c'est ainsi que les réglages d'un widget de bibliothèque sont trouvés.
 */
export function watchEditedComponent(builder: BuilderInternals, onEdit: (component: ComponentSchema) => void): void {
  const original = builder.editComponent.bind(builder);
  builder.editComponent = (component, ...rest) => {
    onEdit(component);
    return original(component, ...rest);
  };
}

/** Option de la fenêtre de réglages (`editForm` du builder) reconnue par installPlainEditors. */
export const PLAIN_EDITORS = { tfPlainEditors: true };

type TextArea = {
  component: { editor?: unknown; wysiwyg?: unknown; as?: unknown; rows?: unknown };
  options?: object;
  dataValue?: unknown;
  init(): void;
  renderElement(value: unknown, index?: number): string;
  setValue(value: unknown, flags?: object): unknown;
  setValueAt(index: number, value: unknown, flags?: object): void;
  normalizeValue(value: unknown): unknown;
  getValue(): unknown;
};
const plainTextAreas = new WeakSet<object>();
const isObject = (value: unknown) => typeof value === "object" && value !== null;

/** Texte montré pour une valeur : le JSON d'un objet dans une zone JSON, rien dans une zone de code. */
export const editorText = (value: unknown, json: boolean): string =>
  typeof value === "string" ? value : isObject(value) && json ? JSON.stringify(value, null, 2) : "";

/** Valeur d'un texte saisi : un objet ou une liste JSON dans une zone JSON, sinon le texte tel quel. */
export function editorValue(text: string, json: boolean, current: unknown): unknown {
  // Logique JSON et code partagent la même donnée : la zone de code, vide, ne doit pas effacer l'objet.
  if (!json) return text === "" && isObject(current) ? current : text;
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : text;
  } catch {
    return text;
  }
}

/**
 * Description, info-bulle, code et JSON d'un champ : Form.io les confie à un éditeur chargé depuis son CDN,
 * que la politique de sécurité bloque. Il ne restait alors aucune zone de saisie ; dans la fenêtre de
 * réglages, une zone de texte ordinaire le remplace.
 *
 * La zone de texte ordinaire de Form.io range le texte à la place de la valeur (`{}` devient `"{}"`, un
 * réglage vide devient `""` entre guillemets, un peu plus à chaque passage) : la valeur est gardée intacte,
 * seul son texte est affiché.
 */
export function installPlainEditors(TextAreaClass: { prototype: object } | undefined): void {
  if (!TextAreaClass || plainTextAreas.has(TextAreaClass)) return;
  plainTextAreas.add(TextAreaClass);
  const prototype = TextAreaClass.prototype as TextArea;
  const parent = Object.getPrototypeOf(prototype) as TextArea;
  const { init, renderElement, setValue, setValueAt, normalizeValue, getValue } = prototype;
  const isPlain = (area: TextArea) => area.options !== undefined && "tfPlainEditors" in area.options;
  const isJson = (area: TextArea) => area.component.as === "json";

  prototype.init = function (this: TextArea) {
    if (isPlain(this)) {
      this.component.editor = "";
      this.component.wysiwyg = false;
      if (isJson(this)) this.component.rows = 12;
    }
    init.call(this);
  };
  prototype.renderElement = function (this: TextArea, value, index) {
    return renderElement.call(this, isPlain(this) ? editorText(value, isJson(this)) : value, index);
  };
  prototype.setValue = function (this: TextArea, value, flags) {
    return (isPlain(this) ? parent.setValue : setValue).call(this, value, flags);
  };
  prototype.setValueAt = function (this: TextArea, index, value, flags) {
    setValueAt.call(this, index, isPlain(this) ? editorText(value, isJson(this)) : value, flags);
  };
  prototype.normalizeValue = function (this: TextArea, value) {
    return isPlain(this) && isObject(value) ? value : normalizeValue.call(this, value);
  };
  prototype.getValue = function (this: TextArea) {
    if (!isPlain(this)) return getValue.call(this);
    const text = parent.getValue.call(this);
    return typeof text === "string" ? editorValue(text, isJson(this), this.dataValue) : text;
  };
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const isShown = (element: Element) => element.getClientRects().length > 0;

/** Rend visible la première erreur de la fenêtre de réglages, même dans un onglet fermé. */
function revealFirstError(dialog: HTMLElement): void {
  const field = dialog.querySelector(".component-edit-tabs :is(.formio-error-wrapper, .has-error, .is-invalid)");
  const pane = field?.closest(".tab-pane");
  if (!field || !pane) return;
  if (!isShown(pane)) {
    const panes = [...(pane.parentElement?.children ?? [])].filter((element) => element.classList.contains("tab-pane"));
    pane.parentElement?.querySelectorAll<HTMLElement>(":scope > .card-header .nav-link")[panes.indexOf(pane)]?.click();
  }
  const input = field.matches("input, select, textarea") ? field : field.querySelector("input, select, textarea");
  field.scrollIntoView({ block: "center" });
  (input as HTMLElement | null)?.focus();
}

/**
 * Fenêtre de réglages d'un champ : nom et rôle pour les lecteurs d'écran, focus gardé dans la fenêtre,
 * Échap pour annuler, focus rendu à la fermeture. Form.io ne fait rien de cela. `onSaved` est appelé quand
 * le champ a vraiment été enregistré, pas pour un simple déplacement (même événement chez Form.io).
 */
export function superviseEditDialog(builder: BuilderInternals, host: HTMLElement, onSaved: (component: ComponentSchema) => void): void {
  let saving = false;
  builder.on("editComponent", (component) => {
    const dialog = builder.dialog;
    const content = dialog?.querySelector<HTMLElement>(".formio-dialog-content");
    if (!dialog || !content) return;
    const key = (component as ComponentSchema | undefined)?.key;
    content.setAttribute("aria-modal", "true");
    content.setAttribute("aria-labelledby", DIALOG_TITLE_ID);
    content.tabIndex = -1;
    content.querySelector(".formio-dialog-close")?.setAttribute("aria-label", "Fermer sans enregistrer");
    content.focus();

    const onClick = (event: MouseEvent) => {
      const ref = (event.target as Element).closest("button[ref]")?.getAttribute("ref");
      if (ref === "saveButton") {
        // Form.io a déjà traité ce clic : la fenêtre encore ouverte veut dire qu'un réglage est refusé.
        if (builder.dialog === dialog) revealFirstError(dialog);
      } else if (ref === "previewButton") {
        // Le contenu vient d'être redessiné.
        dialog.querySelector<HTMLElement>('button[ref="previewButton"]')?.focus();
      }
    };
    const onSaveClick = (event: MouseEvent) => {
      saving = (event.target as Element).closest('button[ref="saveButton"]') !== null;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !dialog.querySelector(".choices.is-open")) {
        event.preventDefault();
        dialog.querySelector<HTMLElement>('button[ref="cancelButton"]')?.click();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...content.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isShown);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const outside = !content.contains(active);
      if (event.shiftKey ? outside || active === first || active === content : outside || active === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    dialog.addEventListener("click", onSaveClick, true);
    dialog.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    dialog.addEventListener("close", () => {
      document.removeEventListener("keydown", onKeyDown);
      // Le canevas a pu être redessiné depuis l'ouverture : le bouton est cherché de nouveau.
      if (key) componentElement(host, key)?.querySelector<HTMLElement>('[ref="editComponent"]')?.focus();
    });
  });
  builder.on("saveComponent", (component) => {
    if (!saving) return;
    saving = false;
    const saved = component as ComponentSchema;
    // Le bouton qui avait ouvert la fenêtre a pu disparaître avec le canevas redessiné.
    if (document.activeElement === document.body && saved.key) (componentElement(host, saved.key) as HTMLElement | null)?.focus();
    onSaved(saved);
  });
}

// Presse-papiers de Formio (copyComponent).
const CLIPBOARD_KEY = "formio.clipboard";

/** Laisse `allow` refuser un collage (widget limité à une pose par formulaire). */
export function guardPaste(builder: BuilderInternals, allow: (copied: ComponentSchema) => boolean): void {
  const original = builder.pasteComponent.bind(builder);
  builder.pasteComponent = (component) => {
    const copied = window.sessionStorage.getItem(CLIPBOARD_KEY);
    if (copied && !allow(JSON.parse(copied) as ComponentSchema)) return;
    return original(component);
  };
}

// ---------------------------------------------------------------------------
// Glisser-déposer depuis la palette personnalisée.
// ---------------------------------------------------------------------------

/** Pousse des conteneurs de palette dans dragula (jamais deux fois le même). */
export function pushPaletteContainers(builder: BuilderInternals, containers: Element[]): void {
  const dragula = builder.dragula;
  if (!dragula) return;
  for (const container of containers) {
    if (!dragula.containers.includes(container)) dragula.containers.push(container);
  }
}

const DRAGULA_PATCHED = Symbol("tfDragulaPatched");

/**
 * Installe UN wrapper sur `initDragula` : le builder rappelle cette méthode à chaque
 * reconstruction du canevas, ce qui recréerait dragula sans nos conteneurs de palette.
 * Le wrapper les repousse après chaque appel (mécanisme d'extension prévu : le hook
 * attachComponents pousse déjà des conteneurs dans dragula.containers). Les conteneurs
 * portent `no-drop` : on ne peut rien déposer DANS la palette. Sans effet si déjà posé.
 */
export function patchInitDragula(builder: BuilderInternals, getContainers: () => Element[]): void {
  const flagged = builder as BuilderInternals & { [DRAGULA_PATCHED]?: boolean };
  if (flagged[DRAGULA_PATCHED]) return;
  flagged[DRAGULA_PATCHED] = true;
  const original = builder.initDragula.bind(builder);
  builder.initDragula = () => {
    original();
    pushPaletteContainers(builder, getContainers());
  };
  pushPaletteContainers(builder, getContainers());
}
