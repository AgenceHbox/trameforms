// Widgets de la bibliothèque de l'espace (docs/widgets/bibliotheque.md de Trameforms).
//
// Port TypeScript de apps/timon/src/model/library.js. Dans un schéma, ils ont tous le même type
// Formio ; `trameformsWidget.id` dit lequel et `widgetSettings` porte ses paramètres. La liste
// vient de `GET /api/v1/widgets?status=all`, qui ne donne jamais le code d'un widget : rien de lui
// ne s'exécute ici. Ses textes viennent de son auteur, affichés seulement comme du texte.

import { camelKey, eachComponent, isRecord, textOf, type Component, type Schema } from './schema';

export type WidgetSetting = {
  key: string;
  type: 'string' | 'text' | 'number' | 'boolean' | 'select' | 'color';
  label: string;
  default?: unknown;
  options?: string[];
  help?: string;
  showIf?: { key: string; equals: unknown };
  disabled?: boolean;
};

export type LibraryWidget = {
  id: string;
  version: string;
  label: string;
  description: string;
  icon: string;
  /** Proposé dans la palette. Faux : reste modifiable là où il est posé. */
  active: boolean;
  /** Affiche un contenu, ne pose pas de question. */
  isStatic: boolean;
  defaultLabel: string;
  hideLabel: boolean;
  required: boolean;
  /** Une seule fois par formulaire. */
  once: boolean;
  /** Services externes qu'il peut joindre depuis le navigateur du répondant. */
  hosts: string[];
  settings: WidgetSetting[];
};

export const LIBRARY_TYPE = 'widgetBibliotheque';
const KIND_PREFIX = 'widget:';

/** Type de palette d'un widget : préfixé, un identifiant pouvant être le nom d'un type de champ. */
export const libraryKind = (id: string): string => `${KIND_PREFIX}${id}`;

export const widgetOfKind = (kind: string, library: readonly LibraryWidget[]): LibraryWidget | undefined =>
  library.find((widget) => libraryKind(widget.id) === kind);

const SETTING_TYPES = new Set<unknown>(['string', 'text', 'number', 'boolean', 'select', 'color']);

/** Un paramètre d'un type inconnu de cette version est écarté : sa valeur est conservée telle quelle. */
const isSetting = (setting: unknown): setting is WidgetSetting =>
  isRecord(setting) && typeof setting.key === 'string' && typeof setting.label === 'string' && SETTING_TYPES.has(setting.type) &&
  (setting.type !== 'select' || (Array.isArray(setting.options) && setting.options.every((option: unknown) => typeof option === 'string')));

/**
 * Widgets de bibliothèque parmi ceux que liste une instance. Une instance plus ancienne n'en a
 * pas, ou rend des entrées sans ces propriétés : elles sont ignorées.
 */
export function readLibrary(list: unknown): LibraryWidget[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => isRecord(item) && item.type === LIBRARY_TYPE && typeof item.id === 'string' && item.id !== '')
    .map((item) => {
      const label = textOf(item.label) || item.id;
      return {
        id: item.id,
        version: textOf(item.version),
        label,
        description: textOf(item.description),
        icon: textOf(item.icon),
        active: item.status !== 'disabled',
        isStatic: item.kind === 'display',
        defaultLabel: textOf(item.defaultLabel) || label,
        hideLabel: item.hideLabel === true,
        required: item.required === true,
        once: item.multiplePerForm === false,
        hosts: Array.isArray(item.hosts) ? item.hosts.filter((host: unknown): host is string => typeof host === 'string' && host !== '') : [],
        settings: Array.isArray(item.settings) ? item.settings.filter(isSetting) : [],
      };
    });
}

/** Identifiant du widget de bibliothèque que montre un composant, ou null si ce n'en est pas un. */
export function widgetIdOf(component: unknown): string | null {
  if (!isRecord(component) || component.type !== LIBRARY_TYPE || !isRecord(component.trameformsWidget)) return null;
  return textOf(component.trameformsWidget.id) || null;
}

export function widgetOf(component: unknown, library: readonly LibraryWidget[]): LibraryWidget | undefined {
  const id = widgetIdOf(component);
  return id === null ? undefined : library.find((widget) => widget.id === id);
}

/** Même règle que le serveur : une valeur d'un autre type cède la place à celle par défaut. */
function isValidValue(setting: WidgetSetting, value: unknown): boolean {
  switch (setting.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'select':
      return typeof value === 'string' && (setting.options ?? []).includes(value);
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    default:
      return typeof value === 'string';
  }
}

/** Paramètres que recevra le widget : ceux du composant, sinon ceux par défaut. */
export function settingValues(widget: Pick<LibraryWidget, 'settings'>, component?: Component): Record<string, any> {
  const given: Record<string, unknown> = isRecord(component?.widgetSettings) ? component.widgetSettings : {};
  const values: Record<string, any> = {};
  for (const setting of widget.settings) {
    const value = Object.hasOwn(given, setting.key) ? given[setting.key] : undefined;
    if (!setting.disabled && isValidValue(setting, value)) values[setting.key] = value;
    else if (setting.default !== undefined) values[setting.key] = setting.default;
  }
  return values;
}

/**
 * Paramètres à montrer pour ces valeurs. L'un d'eux s'affiche quand sa condition est remplie et que
 * celui dont il dépend s'affiche aussi ; un paramètre désactivé ne s'affiche jamais, mais sa valeur
 * par défaut compte dans les conditions.
 */
export function shownSettings({ settings }: Pick<LibraryWidget, 'settings'>, values: Record<string, unknown>): WidgetSetting[] {
  const reached = new Set<string>();
  for (const { key, showIf, disabled } of settings) {
    const met = !showIf || (reached.has(showIf.key) && values[showIf.key] === showIf.equals);
    if (disabled || met) reached.add(key);
  }
  return settings.filter((setting) => !setting.disabled && reached.has(setting.key));
}

/** Pose un paramètre ; `undefined` le retire, et sa valeur par défaut s'applique à nouveau. */
export function withSetting(component: Component, key: string, value: unknown): Component {
  const { [key]: previous, ...others } = isRecord(component.widgetSettings) ? component.widgetSettings : {};
  return { ...component, widgetSettings: value === undefined ? others : { ...others, [key]: value } };
}

/** Composant à poser dans un brouillon. Sans version : la publication la fixe. */
export function createLibraryField(widget: LibraryWidget): Component {
  return {
    type: LIBRARY_TYPE,
    key: camelKey(widget.defaultLabel, 'widget'),
    label: widget.defaultLabel,
    hideLabel: widget.hideLabel,
    input: !widget.isStatic,
    ...(widget.isStatic ? {} : { validate: { required: widget.required } }),
    trameformsWidget: { id: widget.id },
    widgetSettings: settingValues(widget),
  };
}

/** Vrai si ce widget ne peut plus être posé : une seule fois par formulaire, et il y est. */
export function isExhausted(widget: LibraryWidget, schema: Schema): boolean {
  if (!widget.once) return false;
  let placed = false;
  eachComponent(schema, (component) => {
    if (widgetIdOf(component) === widget.id) placed = true;
  });
  return placed;
}
