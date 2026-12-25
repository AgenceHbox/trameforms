// Widgets de bibliothèque (ADR 0003) : ce que partagent le navigateur et le serveur. Aucun accès à la
// base ni à node ici.
//
// Dans un schéma, tous ces widgets ont le même type Formio (LIBRARY_WIDGET_TYPE) ; la référence
// `trameformsWidget: { id, version }` dit lequel. Un brouillon ne porte que `id` ; la publication ajoute
// la version active (pinning.ts). Les réglages vivent sous `widgetSettings`, à l'écart des propriétés de
// Formio.

import type { FormioComponent } from "../jotform/import";
import { MAX_WIDGET_HEIGHT, MIN_WIDGET_HEIGHT, settingValueValid, type WidgetManifest } from "./manifest";
import type { RegisteredWidget } from "./registry";

export const LIBRARY_WIDGET_TYPE = "widgetBibliotheque";
// Description du cadre, posée par le serveur au rendu (schemaForRender), jamais lue d'un schéma stocké.
export const WIDGET_FRAME_KEY = "trameformsFrame";
export const WIDGET_SETTINGS_KEY = "widgetSettings";
export const DEFAULT_WIDGET_HEIGHT = 150;
// Bac à sable de tous les cadres : scripts seulement. Jamais `allow-same-origin`, qui rendrait au widget
// l'origine de l'application.
export const WIDGET_SANDBOX = "allow-scripts";

// Catégories de la bibliothèque (liste fermée). Clés neutres ; libellés dans library-messages.ts.
export const WIDGET_CATEGORIES = ["text", "choice", "datetime", "media", "location", "calculation", "display", "integration", "other"] as const;
export type WidgetCategory = (typeof WIDGET_CATEGORIES)[number];

export type WidgetSource = { type: "inline"; html: string; css: string; js: string } | { type: "hosted"; url: string };

export type WidgetFrameProps = {
  src: string;
  // Hôtes tiers annoncés au répondant (widgetHosts).
  hosts: string[];
  height: number;
  settings: Record<string, unknown>;
  // Schéma de la valeur ; null pour un widget statique.
  valueSchema: Record<string, unknown> | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isLibraryComponent = (component: { type?: unknown }) => component.type === LIBRARY_WIDGET_TYPE;
// Widget statique posé dans un formulaire : ni question ni réponse.
export const isStaticLibraryComponent = (component: { type?: unknown; input?: unknown }) =>
  isLibraryComponent(component) && component.input === false;

export function clampWidgetHeight(height: number): number {
  return Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, Math.ceil(height)));
}

// Réglages remis au widget : seules les clés déclarées, du bon type ; sinon la valeur par défaut.
// Un réglage désactivé garde toujours sa valeur par défaut.
export function resolveWidgetSettings(manifest: Pick<WidgetManifest, "settings">, raw: unknown): Record<string, unknown> {
  const given = isRecord(raw) ? raw : {};
  const settings: Record<string, unknown> = {};
  for (const setting of manifest.settings ?? []) {
    const value = Object.hasOwn(given, setting.key) ? given[setting.key] : undefined;
    if (!setting.disabled && settingValueValid(setting, value)) settings[setting.key] = value;
    else if (setting.default !== undefined) settings[setting.key] = setting.default;
  }
  return settings;
}

// Composant à poser dans un brouillon (palettes).
export function libraryWidgetComponent(manifest: WidgetManifest): Record<string, unknown> {
  return {
    type: LIBRARY_WIDGET_TYPE,
    key: "widget",
    label: manifest.defaultLabel ?? manifest.label,
    hideLabel: manifest.hideLabel === true,
    input: manifest.kind === "field",
    ...(manifest.kind === "field" ? { validate: { required: manifest.required === true } } : {}),
    trameformsWidget: { id: manifest.id },
    [WIDGET_SETTINGS_KEY]: resolveWidgetSettings(manifest, {}),
  };
}

// Hôtes tiers que joint un widget : son hébergeur, s'il en a un, puis ceux que déclare son manifeste.
export function widgetHosts(manifest: Pick<WidgetManifest, "permissions">, hostedUrl: string | null): string[] {
  const declared = manifest.permissions.flatMap((permission) => permission.hosts ?? []);
  return [...new Set([...(hostedUrl ? [new URL(hostedUrl).host] : []), ...declared])];
}

export function widgetFrameProps(widget: RegisteredWidget, component: FormioComponent, frameBase: string): WidgetFrameProps {
  const { manifest, library } = widget;
  if (!library) throw new Error(`« ${widget.id} » n'est pas un widget de bibliothèque`);
  return {
    src: library.hostedUrl ?? `${frameBase}/${library.versionId}`,
    hosts: widgetHosts(manifest, library.hostedUrl),
    height: clampWidgetHeight(manifest.height ?? DEFAULT_WIDGET_HEIGHT),
    settings: resolveWidgetSettings(manifest, component[WIDGET_SETTINGS_KEY]),
    valueSchema: manifest.value?.schema ?? null,
  };
}

// Adresse https d'un widget hébergé ailleurs, normalisée ; null si elle est refusée.
export function hostedWidgetUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  // La forme normalisée peut être plus longue (accents encodés) : relue plus tard, elle doit encore passer.
  return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2000 ? url.href : null;
}

const FRAME_PATH = /^(?:\/admin(?:\/w\/[a-z0-9-]+)?)?\/widget-frame\/[0-9a-f-]{36}$/;

// Le navigateur ne charge que le cadre de l'instance ou une adresse https : un schéma forgé ne peut
// désigner ni `javascript:` ni une autre page de l'application.
export const isFrameSrcAllowed = (src: unknown): src is string =>
  typeof src === "string" && (FRAME_PATH.test(src) || hostedWidgetUrl(src) !== null);
