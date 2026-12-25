// Widgets du registre dans le builder admin Formio (ADR 0002).
//
// Le builder édite un BROUILLON : chaque widget y est enregistré sous son type de base (ex.
// `carte`), avec le module de sa version revue la plus récente — celle que la publication
// épinglera. Le rendu public, lui, enregistre chaque version sous son type propre
// (runtimeWidgetType) et résout la version épinglée : rien ici ne touche un formulaire publié.
//
// Seuls les modules revus dans Git (WIDGET_MODULES) sont enregistrés : aucun HTML ni JavaScript
// fourni à chaud n'est exécuté dans le builder.

import { registerLibraryWidgetComponent } from "@/app/f/[slug]/library-widget-component";
import { WIDGET_MODULES } from "@/app/f/[slug]/widgets";
import { LIBRARY_WIDGET_TYPE } from "@/lib/widgets/library";
import { libraryBuilderGroup, libraryBuilderInfo, librarySettingsTabs } from "@/lib/widgets/library-builder";
import { libraryWidgetOf, type LibraryEditorWidget } from "@/lib/widgets/library-palette";
import {
  builderComponentInfo,
  widgetBuilderGroup,
  widgetPaletteEntries,
  widgetSettingsTab,
  type BuilderGroup,
  type PaletteEntry,
} from "@/lib/widgets/palette";
import { loadWidgetRegistry, widgetByRef, widgetRef, type RegisteredWidget } from "@/lib/widgets/registry";

type EditForm = (...extend: unknown[]) => unknown;
type ComponentClass = { editForm?: EditForm; builderInfo?: unknown };
export type BuilderComponents = {
  components: Record<string, unknown>;
  addComponent: (name: string, component: unknown) => void;
};
type RegisterModule = (typeof WIDGET_MODULES)[string];

// Enregistre les widgets revus sous leur type de base, avec leur entrée de palette et leur
// onglet de réglages, et renvoie le groupe à passer dans l'option `builder` de Formio, avec le nom
// de chaque widget par type (panneau de réglages). Un widget au registre sans module est signalé et absent de la palette, jamais rendu à moitié.
// Un module extra non activé (`enabledExtras`, voir extras.ts) est enregistré, donc modifiable dans
// un brouillon qui le contient déjà, mais n'a pas d'entrée de palette.
export function registerBuilderWidgets(
  Components: BuilderComponents,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
  modules: Record<string, RegisterModule> = WIDGET_MODULES,
  enabledExtras: readonly string[] = [],
): { group: BuilderGroup; titles: Record<string, string>; errors: string[] } {
  const errors: string[] = [];
  const visible = (entry: PaletteEntry) => !entry.extra || enabledExtras.includes(entry.id);
  const entries = widgetPaletteEntries(registry).filter((entry) => {
    const ref = widgetRef(entry.id, entry.version);
    const register = modules[ref];
    if (!register) {
      errors.push(`Widget « ${ref} » au registre sans module d'enregistrement (src/app/f/[slug]/widgets.ts).`);
      return false;
    }
    register(Components as Parameters<RegisterModule>[0], entry.type);
    const Component = Components.components[entry.type] as ComponentClass | undefined;
    if (!Component) {
      errors.push(`Widget « ${ref} » : le module n'a pas enregistré le type « ${entry.type} ».`);
      return false;
    }
    const widget = widgetByRef(entry.id, entry.version, registry)!;
    // Formulaire d'édition générique des champs Formio, plus l'onglet « Widget » du manifeste.
    // Lu sur `field` (hérité de Component) : ré-enregistrer n'empile jamais les onglets.
    const baseEditForm = (Components.components.field as ComponentClass).editForm;
    // Formio ajoute de lui-même à la palette tout composant qui nomme un groupe existant.
    const builderInfo = () => ({ ...builderComponentInfo(entry), ...(visible(entry) ? {} : { group: "" }) });
    Object.defineProperty(Component, "builderInfo", { configurable: true, get: () => builderInfo() });
    if (baseEditForm) {
      Object.defineProperty(Component, "editForm", {
        configurable: true,
        writable: true,
        value: (...extend: unknown[]) => baseEditForm([widgetSettingsTab(widget)], ...extend),
      });
    }
    return true;
  });
  return { group: widgetBuilderGroup(entries.filter(visible)), titles: Object.fromEntries(entries.map((entry) => [entry.type, entry.title])), errors };
}

// Widgets de la bibliothèque de l'espace (ADR 0003) : un seul composant Formio pour tous, dont le titre et
// les réglages suivent le widget en cours d'édition (`edited`, voir watchEditedComponent). Leur code reste
// dans son cadre isolé ; ici on n'enregistre que le composant qui affiche ce cadre.
export function registerBuilderLibrary(
  Components: BuilderComponents,
  widgets: readonly LibraryEditorWidget[],
  edited: () => Record<string, unknown> | null,
): BuilderGroup {
  registerLibraryWidgetComponent(Components);
  const Component = Components.components[LIBRARY_WIDGET_TYPE] as ComponentClass;
  const baseEditForm = (Components.components.field as ComponentClass).editForm;
  const current = () => {
    const component = edited();
    return component ? libraryWidgetOf(component, widgets) : undefined;
  };
  Object.defineProperty(Component, "builderInfo", { configurable: true, get: () => libraryBuilderInfo(current()) });
  if (baseEditForm) {
    Object.defineProperty(Component, "editForm", {
      configurable: true,
      writable: true,
      value: (...extend: unknown[]) => baseEditForm(librarySettingsTabs(current()), ...extend),
    });
  }
  return libraryBuilderGroup(widgets);
}
