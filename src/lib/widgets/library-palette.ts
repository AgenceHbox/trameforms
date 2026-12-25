// Widgets de bibliothèque dans les palettes (ADR 0003) : ce que l'API donne aux éditeurs des plugins, et
// ce que l'éditeur du site ajoute pour l'aperçu. Jamais la source d'un widget. Partagé entre le serveur et
// le navigateur : aucun accès à la base ici.

import type { FormioComponent, FormioSchema } from "../jotform/import";
import {
  isLibraryComponent,
  LIBRARY_WIDGET_TYPE,
  libraryWidgetComponent,
  resolveWidgetSettings,
  WIDGET_SETTINGS_KEY,
  widgetFrameProps,
  widgetHosts,
  type WidgetFrameProps,
} from "./library";
import type { CurrentLibraryWidget } from "./library-store";
import type { WidgetManifest, WidgetSetting } from "./manifest";
import { forEachComponent, libraryWidgetId } from "./pinning";

export type LibraryPaletteWidget = {
  type: typeof LIBRARY_WIDGET_TYPE;
  id: string;
  version: string;
  label: string;
  extra: false;
  status: "active" | "disabled";
  // « field » : pose une question. « display » : contenu statique, sans réponse.
  kind: WidgetManifest["kind"];
  description: string;
  category: string;
  icon: string;
  defaultLabel: string;
  hideLabel: boolean;
  required: boolean;
  multiplePerForm: boolean;
  // Hôtes externes que le widget peut joindre chez le répondant ; vide s'il n'en joint aucun.
  hosts: string[];
  settings: WidgetSetting[];
};

export function libraryPaletteWidget({ widget, card, status }: CurrentLibraryWidget): LibraryPaletteWidget {
  const { manifest } = widget;
  return {
    type: LIBRARY_WIDGET_TYPE,
    id: widget.id,
    version: widget.version,
    label: card.name,
    extra: false,
    status,
    kind: manifest.kind,
    description: card.summary,
    category: card.category,
    icon: card.icon,
    defaultLabel: manifest.defaultLabel ?? manifest.label,
    hideLabel: manifest.hideLabel === true,
    required: manifest.kind === "field" && manifest.required === true,
    multiplePerForm: manifest.multiplePerForm !== false,
    hosts: widgetHosts(manifest, widget.library?.hostedUrl ?? null),
    settings: manifest.settings,
  };
}

// Widget tel que le reçoit l'éditeur du site : la palette, le composant à poser et le cadre d'aperçu.
export type LibraryEditorWidget = LibraryPaletteWidget & {
  component: Record<string, unknown>;
  frame: WidgetFrameProps;
};

export function libraryEditorWidget(current: CurrentLibraryWidget, frameBase: string): LibraryEditorWidget {
  const component = libraryWidgetComponent(current.widget.manifest);
  return {
    ...libraryPaletteWidget(current),
    component,
    frame: widgetFrameProps(current.widget, component as FormioComponent, frameBase),
  };
}

// Cadre d'un composant du brouillon, avec ses réglages du moment ; null si le widget n'est pas connu.
export function editorFrameProps(component: Record<string, unknown>, widgets: readonly LibraryEditorWidget[]): WidgetFrameProps | null {
  const widget = libraryWidgetOf(component, widgets);
  return widget ? { ...widget.frame, settings: resolveWidgetSettings(widget, component[WIDGET_SETTINGS_KEY]) } : null;
}

export function libraryWidgetOf<T extends { id: string }>(component: Record<string, unknown>, widgets: readonly T[]): T | undefined {
  const id = isLibraryComponent(component) ? libraryWidgetId(component as FormioComponent) : null;
  return id === null ? undefined : widgets.find((widget) => widget.id === id);
}

// Identifiants des widgets de bibliothèque posés sous ces composants, un par pose.
export function libraryWidgetIds(components: unknown): string[] {
  const ids: string[] = [];
  forEachComponent(components, (component) => {
    const id = libraryWidgetId(component);
    if (id) ids.push(id);
  });
  return ids;
}

// Widgets « une seule fois par formulaire » que ce schéma contient déjà : plus rien à en poser.
export function exhaustedWidgets(schema: Partial<FormioSchema>, widgets: readonly Pick<LibraryPaletteWidget, "id" | "multiplePerForm">[]): string[] {
  const placed = new Set(libraryWidgetIds(schema.components));
  return widgets.filter((widget) => !widget.multiplePerForm && placed.has(widget.id)).map(({ id }) => id);
}

// Widgets « une seule fois » qu'un ajout de ces composants mettrait en double dans le schéma.
export function repeatedWidgets<T extends Pick<LibraryPaletteWidget, "id" | "multiplePerForm">>(schema: Partial<FormioSchema>, added: unknown, widgets: readonly T[]): T[] {
  const ids = [...libraryWidgetIds(schema.components), ...libraryWidgetIds(added)];
  const adding = new Set(libraryWidgetIds(added));
  return widgets.filter((widget) => !widget.multiplePerForm && adding.has(widget.id) && ids.filter((id) => id === widget.id).length > 1);
}

// Un réglage s'affiche si sa condition est remplie, et si le réglage dont il dépend s'affiche aussi. Un
// réglage désactivé ne s'affiche jamais, mais sa valeur par défaut compte dans les conditions.
export function isSettingShown(settings: readonly WidgetSetting[], values: Record<string, unknown>, setting: WidgetSetting): boolean {
  if (setting.disabled) return false;
  if (!setting.showIf) return true;
  const { key, equals } = setting.showIf;
  const index = settings.indexOf(setting);
  const source = settings.slice(0, index).find((candidate) => candidate.key === key);
  if (!source || values[key] !== equals) return false;
  return source.disabled === true || isSettingShown(settings, values, source);
}
