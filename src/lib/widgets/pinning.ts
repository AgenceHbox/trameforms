// Épinglage des widgets dans les schémas publiés (ADR 0002, « les formulaires publiés ne bougent
// jamais »).
//
// À la publication, chaque composant widget reçoit une référence `trameformsWidget: { id, version }` vers
// la version la plus récente du registre. Ensuite, le rendu ET la validation résolvent cette
// version exacte — jamais la plus récente — : mettre à jour un widget au registre ne change pas
// un formulaire déjà publié. Une référence absente du registre est une erreur explicite (échec
// fermé) : on ne rend ni ne valide un formulaire avec un autre code que celui qu'il a figé.
//
// Les schémas publiés avant l'épinglage n'ont pas de référence : ils résolvent la version de
// référence du type (la plus ancienne, 1.0.0 pour le contrat v1), celle qu'ils utilisaient.

//
// Widgets de bibliothèque (ADR 0003) : même règle, mais leurs versions viennent de la base. L'appelant
// les charge (library-store.ts) et les passe dans `library` ; ces fonctions restent sans accès base.

import type { FormioComponent, FormioSchema } from "../jotform/import";
import { isLibraryComponent, resolveWidgetSettings, WIDGET_FRAME_KEY, WIDGET_SETTINGS_KEY, widgetFrameProps } from "./library";
import { WIDGET_PIN_MESSAGES } from "./library-messages";
import {
  baselineWidgetByType,
  isWidgetReviewed,
  isWidgetType,
  latestWidgetByType,
  loadWidgetRegistry,
  widgetByRef,
  type RegisteredWidget,
} from "./registry";

export type WidgetPin = { id: string; version: string };

// Conteneurs Formio qui imbriquent les données (la valeur n'est plus à la racine de `data`).
const DATA_NESTING = new Set(["container", "datagrid", "editgrid", "datamap", "tree", "form", "dynamicWizard"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Parcourt tous les composants (pages, panneaux, colonnes, tableaux). `nested` : le composant est
// sous un conteneur qui imbrique les données.
export function forEachComponent(
  list: unknown,
  visit: (component: FormioComponent, nested: boolean) => void,
  nested = false,
) {
  if (!Array.isArray(list)) return;
  for (const component of list as FormioComponent[]) {
    if (!isRecord(component)) continue;
    visit(component, nested);
    const inner = nested || component.tree === true || DATA_NESTING.has(component.type);
    forEachComponent(component.components, visit, inner);
    // `rows` est un nombre de lignes sur un « Texte long » : seules les listes contiennent des champs.
    for (const column of Array.isArray(component.columns) ? component.columns : []) {
      forEachComponent(column?.components, visit, inner);
    }
    for (const row of Array.isArray(component.rows) ? component.rows : []) {
      for (const cell of Array.isArray(row) ? row : []) forEachComponent(cell?.components, visit, inner);
    }
  }
}

// Clé de la référence dans le composant. Pas « widget » : Formio l'emploie déjà (select, textfield).
export const WIDGET_PIN_KEY = "trameformsWidget";

const readPin = (component: FormioComponent): WidgetPin | "invalide" | undefined => {
  const pin = component[WIDGET_PIN_KEY];
  if (pin === undefined) return undefined;
  if (!isRecord(pin) || typeof pin.id !== "string" || typeof pin.version !== "string") return "invalide";
  return { id: pin.id, version: pin.version };
};

export type WidgetResolution =
  | { widget: RegisteredWidget; error?: undefined }
  | { widget?: undefined; error: string }
  | { widget?: undefined; error?: undefined };

// Version de widget qu'utilise ce composant. Vide : ce n'est pas un widget du registre.
export function resolveComponentWidget(
  component: FormioComponent,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
  library: RegisteredWidget[] = [],
): WidgetResolution {
  const pin = readPin(component);
  if (isLibraryComponent(component)) {
    if (!pin || pin === "invalide") return { error: `référence de widget invalide sur « ${component.key} »` };
    const widget = widgetByRef(pin.id, pin.version, library);
    return widget ? { widget } : { error: `le widget ${pin.id}@${pin.version} épinglé par « ${component.key} » est introuvable dans la bibliothèque` };
  }
  if (pin === "invalide") return { error: `référence de widget invalide sur « ${component.key} »` };
  if (pin) {
    const widget = widgetByRef(pin.id, pin.version, registry);
    if (!widget) {
      return { error: `le widget ${pin.id}@${pin.version} épinglé par « ${component.key} » n'est plus au registre` };
    }
    if (widget.type !== component.type) {
      return { error: `« ${component.key} » est de type « ${component.type} », pas « ${widget.type} » (${pin.id}@${pin.version})` };
    }
    if (!isWidgetReviewed(widget)) {
      return { error: `le widget ${pin.id}@${pin.version} épinglé par « ${component.key} » n'est pas revu (statut specification)` };
    }
    return { widget };
  }
  const widget = baselineWidgetByType(component.type, registry);
  if (widget) return { widget };
  if (isWidgetType(component.type, registry)) {
    return { error: `« ${component.key} » utilise le widget « ${component.type} », dont aucune version n'est encore revue` };
  }
  return {};
}

// Publication refusée : le schéma contient un widget dont aucune version n'est revue (paquet
// importé, encore au statut « specification »).
export class UnreviewedWidgetError extends Error {
  constructor(readonly keys: string[]) {
    super(`Publication impossible : widget non revu (statut specification) sur ${keys.map((key) => `« ${key} »`).join(", ")}.`);
    this.name = "UnreviewedWidgetError";
  }
}

// Publication refusée : un widget de bibliothèque est introuvable, désactivé ou mal placé.
export class LibraryWidgetPinError extends Error {
  constructor(readonly problems: string[]) {
    super(`Publication impossible : ${problems.join(" ; ")}.`);
    this.name = "LibraryWidgetPinError";
  }
}

// Identifiant du widget de bibliothèque que désigne ce composant (avec ou sans version), sinon null.
export function libraryWidgetId(component: FormioComponent): string | null {
  const pin = component[WIDGET_PIN_KEY];
  return isLibraryComponent(component) && isRecord(pin) && typeof pin.id === "string" ? pin.id : null;
}

// Épingle un composant de bibliothèque sur la version active : réglages réduits à ceux du manifeste,
// et un widget statique n'est ni une question ni un champ obligatoire, quoi que dise le brouillon.
function pinLibraryComponent(component: FormioComponent, nested: boolean, library: RegisteredWidget[], problems: string[]): RegisteredWidget | undefined {
  const label = String(component.label || component.key);
  const id = libraryWidgetId(component);
  delete component[WIDGET_FRAME_KEY];
  const widget = library.find((candidate) => candidate.id === id);
  if (!widget) {
    problems.push(WIDGET_PIN_MESSAGES.unavailable(label));
    return undefined;
  }
  const { manifest } = widget;
  if (manifest.kind === "field" && nested) problems.push(WIDGET_PIN_MESSAGES.nested(label));
  component[WIDGET_PIN_KEY] = { id: widget.id, version: widget.version } satisfies WidgetPin;
  component[WIDGET_SETTINGS_KEY] = resolveWidgetSettings(manifest, component[WIDGET_SETTINGS_KEY]);
  component.input = manifest.kind === "field";
  if (manifest.kind !== "field") delete component.validate;
  return widget;
}

// Copie du schéma à publier, chaque widget épinglé sur la version revue la plus récente du
// registre (une référence copiée d'un ancien schéma est remplacée : publier, c'est adopter la
// version courante). Un widget sans version revue refuse la publication (UnreviewedWidgetError).
// `library` : version active des widgets de bibliothèque cités par le schéma.
export function pinSchemaWidgets<T extends FormioSchema>(
  schema: T,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
  library: RegisteredWidget[] = [],
): T {
  const { copy, errors } = pinWidgets(schema, registry, library);
  if (errors.length > 0) throw errors[0];
  return copy;
}

// Brouillon tel qu'il serait publié maintenant, pour l'aperçu de l'administration : mêmes versions et même
// rendu que la page publique, cadres servis par `frameBase`. Ce qui empêcherait la publication est rendu
// dans `problems` au lieu d'arrêter l'aperçu ; un widget de bibliothèque introuvable s'y affiche
// « indisponible », sans cadre.
export function schemaForPreview<T extends FormioSchema>(schema: T, library: RegisteredWidget[], frameBase: string): { schema: T; problems: string[] } {
  const { copy, errors } = pinWidgets(schema, loadWidgetRegistry(), library);
  return { schema: schemaForRender(copy, undefined, library, frameBase).schema, problems: errors.map((error) => error.message) };
}

function pinWidgets<T extends FormioSchema>(schema: T, registry: RegisteredWidget[], library: RegisteredWidget[]): { copy: T; errors: Error[] } {
  const copy = structuredClone(schema);
  const unreviewed: string[] = [];
  const problems: string[] = [];
  const uses = new Map<RegisteredWidget, number>();
  forEachComponent(copy.components, (component, nested) => {
    if (isLibraryComponent(component)) {
      const widget = pinLibraryComponent(component, nested, library, problems);
      if (widget) uses.set(widget, (uses.get(widget) ?? 0) + 1);
      return;
    }
    const latest = latestWidgetByType(component.type, registry);
    if (latest) component[WIDGET_PIN_KEY] = { id: latest.id, version: latest.version } satisfies WidgetPin;
    else if (isWidgetType(component.type, registry)) unreviewed.push(component.key);
  });
  for (const [{ manifest }, count] of uses) {
    if (manifest.multiplePerForm === false && count > 1) problems.push(WIDGET_PIN_MESSAGES.once(manifest.label));
  }
  return {
    copy,
    errors: [
      ...(unreviewed.length > 0 ? [new UnreviewedWidgetError(unreviewed)] : []),
      ...(problems.length > 0 ? [new LibraryWidgetPinError(problems)] : []),
    ],
  };
}

// Type Formio sous lequel le navigateur enregistre une version précise d'un widget
// (ex. carte__1_0_0) : deux versions d'un même widget coexistent sur une instance.
export const runtimeWidgetType = (widget: Pick<RegisteredWidget, "type" | "version">) =>
  `${widget.type}__${widget.version.replace(/\./g, "_")}`;

// Copie du schéma pour le rendu navigateur : chaque widget prend le type Formio de sa version
// résolue. Les erreurs (référence inconnue) sont rendues à l'appelant, qui n'affiche pas le
// formulaire plutôt que de le rendre avec un autre code. Un widget de bibliothèque garde son type et
// reçoit la description de son cadre isolé, servie par `frameBase` (route publique par défaut).
export function schemaForRender<T extends FormioSchema>(
  schema: T,
  registry?: RegisteredWidget[],
  library: RegisteredWidget[] = [],
  frameBase = "/widget-frame",
): { schema: T; errors: string[] } {
  let widgets: RegisteredWidget[];
  try {
    widgets = registry ?? loadWidgetRegistry();
  } catch (error) {
    return { schema, errors: [error instanceof Error ? error.message : String(error)] };
  }
  const copy = structuredClone(schema);
  const errors: string[] = [];
  let answersOnSubmit = false;
  forEachComponent(copy.components, (component) => {
    const resolution = resolveComponentWidget(component, widgets, library);
    if (resolution.error) errors.push(resolution.error);
    else if (resolution.widget?.library) {
      component[WIDGET_FRAME_KEY] = widgetFrameProps(resolution.widget, component, frameBase);
      if ((component.validate as { required?: boolean } | undefined)?.required) answersOnSubmit = true;
    } else if (resolution.widget) component.type = runtimeWidgetType(resolution.widget);
  });
  // Un widget de bibliothèque peut ne donner sa réponse qu'à l'envoi (usage courant chez Jotform). Un
  // bouton désactivé tant qu'un champ obligatoire est vide ne pourrait alors jamais servir : il reste
  // actif, et l'envoi signale les champs manquants.
  if (answersOnSubmit) {
    forEachComponent(copy.components, (component) => {
      if (component.type === "button" && component.disableOnInvalid) component.disableOnInvalid = false;
    });
  }
  return { schema: copy, errors };
}
