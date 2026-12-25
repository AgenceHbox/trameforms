/**
 * Widgets of the workspace's library (docs/widgets/bibliotheque.md of Trameforms).
 *
 * In a schema they all share one Formio type; `trameformsWidget.id` tells which
 * one, and `widgetSettings` holds its settings. The list comes from
 * `GET /api/v1/widgets?status=all`, which never gives the code of a widget:
 * nothing of it runs here. Its texts come from its author and are only ever
 * shown as text.
 */

import { camelKey, eachComponent, isRecord, textOf } from './schema.js';

/** @typedef {import('./schema.js').Component} Component */

/**
 * @typedef {object} WidgetSetting
 * @property {string} key
 * @property {'string' | 'text' | 'number' | 'boolean' | 'select' | 'color'} type
 * @property {string} label
 * @property {unknown} [default]
 * @property {string[]} [options]
 * @property {string} [help]
 * @property {{ key: string, equals: unknown }} [showIf]
 * @property {boolean} [disabled]
 */

/**
 * @typedef {object} LibraryWidget
 * @property {string} id
 * @property {string} version
 * @property {string} label
 * @property {string} description
 * @property {string} icon
 * @property {boolean} active - Offered in the palette. False: still editable where it is placed.
 * @property {boolean} isStatic - Shows a content, asks nothing.
 * @property {string} defaultLabel
 * @property {boolean} hideLabel
 * @property {boolean} required
 * @property {boolean} once - At most one per form.
 * @property {string[]} hosts - External services it may contact from the respondent's browser.
 * @property {WidgetSetting[]} settings
 */

export const LIBRARY_TYPE = 'widgetBibliotheque';
const KIND_PREFIX = 'widget:';

/** Palette kind of a library widget: prefixed, an identifier may be the name of a field type. */
export const libraryKind = (id) => `${KIND_PREFIX}${id}`;

/** @param {string} kind @param {LibraryWidget[]} library */
export const widgetOfKind = (kind, library) => library.find((widget) => libraryKind(widget.id) === kind);

const SETTING_TYPES = new Set(['string', 'text', 'number', 'boolean', 'select', 'color']);

/** A setting of a type this version does not know is left out: its value is kept as is. */
const isSetting = (setting) =>
  isRecord(setting) && typeof setting.key === 'string' && typeof setting.label === 'string' && SETTING_TYPES.has(setting.type) &&
  (setting.type !== 'select' || (Array.isArray(setting.options) && setting.options.every((option) => typeof option === 'string')));

/**
 * Library widgets among the widgets an instance lists. An older instance has
 * none, or sends entries without these properties: they are ignored.
 * @param {unknown} list
 * @returns {LibraryWidget[]}
 */
export function readLibrary(list) {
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
        hosts: Array.isArray(item.hosts) ? item.hosts.filter((host) => typeof host === 'string' && host !== '') : [],
        settings: Array.isArray(item.settings) ? item.settings.filter(isSetting) : [],
      };
    });
}

/** Identifier of the library widget a component shows, or null when it is not one. */
export function widgetIdOf(component) {
  if (!isRecord(component) || component.type !== LIBRARY_TYPE || !isRecord(component.trameformsWidget)) return null;
  return textOf(component.trameformsWidget.id) || null;
}

/** @param {unknown} component @param {LibraryWidget[]} library */
export function widgetOf(component, library) {
  const id = widgetIdOf(component);
  return id === null ? undefined : library.find((widget) => widget.id === id);
}

/** Same rule as the server: a value of another type gives way to the default one. */
function isValidValue(setting, value) {
  switch (setting.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'select':
      return typeof value === 'string' && setting.options.includes(value);
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    default:
      return typeof value === 'string';
  }
}

/**
 * Settings the widget will receive: those of the component, else the defaults.
 * @param {Pick<LibraryWidget, 'settings'>} widget
 * @param {Component} [component]
 * @returns {Record<string, any>}
 */
export function settingValues(widget, component) {
  const given = isRecord(component?.widgetSettings) ? component.widgetSettings : {};
  /** @type {Record<string, any>} */
  const values = {};
  for (const setting of widget.settings) {
    const value = Object.hasOwn(given, setting.key) ? given[setting.key] : undefined;
    if (!setting.disabled && isValidValue(setting, value)) values[setting.key] = value;
    else if (setting.default !== undefined) values[setting.key] = setting.default;
  }
  return values;
}

/**
 * Settings to show for these values. One appears when its condition is met and
 * the setting it depends on appears too; a disabled one never does, but its
 * default value counts in the conditions.
 * @param {Pick<LibraryWidget, 'settings'>} widget
 * @param {Record<string, any>} values
 */
export function shownSettings({ settings }, values) {
  /** @type {Set<string>} */
  const reached = new Set();
  for (const { key, showIf, disabled } of settings) {
    const met = !showIf || (reached.has(showIf.key) && values[showIf.key] === showIf.equals);
    if (disabled || met) reached.add(key);
  }
  return settings.filter((setting) => !setting.disabled && reached.has(setting.key));
}

/** Set one setting; `undefined` removes it, and its default value applies again. */
export function withSetting(component, key, value) {
  const { [key]: previous, ...others } = isRecord(component.widgetSettings) ? component.widgetSettings : {};
  return { ...component, widgetSettings: value === undefined ? others : { ...others, [key]: value } };
}

/**
 * The component to place in a draft. No version: publishing pins it.
 * @param {LibraryWidget} widget
 * @returns {Component}
 */
export function createLibraryField(widget) {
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

/** Whether nothing more of this widget can be placed: at most one per form, and it is there. */
export function isExhausted(widget, schema) {
  if (!widget.once) return false;
  let placed = false;
  eachComponent(schema, (component) => {
    if (widgetIdOf(component) === widget.id) placed = true;
  });
  return placed;
}
