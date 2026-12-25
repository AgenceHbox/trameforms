/**
 * Field catalogue: what the palette offers, the Formio component each entry
 * creates, and what the editor can change on a component it is given.
 *
 * Defaults follow Trameforms' own conventions (src/lib/jotform/import.ts,
 * widgets/<id>/<version>/widget.json). None of them holds code: the API would
 * refuse it (`code_not_allowed`).
 */

import { createLibraryField, LIBRARY_TYPE, widgetIdOf, widgetOfKind } from './library.js';
import { camelKey, excerpt, headingHtml, headingText, isRecord, paragraphHtml, paragraphText, textOf } from './schema.js';

/** @typedef {import('./schema.js').Component} Component */
/** @typedef {{ label: string, value: string } & Record<string, any>} Option */

const choices = (t) =>
  [1, 2].map((n) => {
    const label = t('defaults.option', { n: String(n) });
    return { label, value: camelKey(label, `option${n}`) };
  });

/**
 * Palette entries, in display order. `create` returns the type-specific
 * properties; `createField` adds key, label and input.
 * @type {{ kind: string, group: string, input?: boolean, extra?: boolean, create: (t: Function) => Component }[]}
 */
export const PALETTE = [
  { kind: 'textfield', group: 'questions', create: () => ({ type: 'textfield' }) },
  { kind: 'textarea', group: 'questions', create: () => ({ type: 'textarea' }) },
  { kind: 'email', group: 'questions', create: () => ({ type: 'email' }) },
  { kind: 'phoneNumber', group: 'questions', create: () => ({ type: 'phoneNumber', inputMask: '' }) },
  { kind: 'number', group: 'questions', create: () => ({ type: 'number' }) },
  {
    kind: 'date',
    group: 'questions',
    create: () => ({
      type: 'day',
      fields: { day: { hide: false }, month: { hide: false }, year: { hide: false } },
      dayFirst: true,
    }),
  },
  {
    kind: 'file',
    group: 'questions',
    create: () => ({ type: 'file', storage: 'url', url: '/api/uploads', multiple: false, fileMaxSize: '10MB' }),
  },
  { kind: 'select', group: 'choices', create: (t) => ({ type: 'select', widget: 'html5', data: { values: choices(t) } }) },
  { kind: 'radio', group: 'choices', create: (t) => ({ type: 'radio', values: choices(t) }) },
  { kind: 'selectboxes', group: 'choices', create: (t) => ({ type: 'selectboxes', values: choices(t) }) },
  { kind: 'checkbox', group: 'choices', create: () => ({ type: 'checkbox' }) },
  {
    kind: 'heading',
    group: 'content',
    input: false,
    create: (t) => ({ type: 'htmlelement', tag: 'h2', content: headingHtml(t('fields.heading')) }),
  },
  {
    kind: 'paragraph',
    group: 'content',
    input: false,
    create: (t) => ({ type: 'content', html: paragraphHtml(t('defaults.paragraph')) }),
  },
  { kind: 'submit', group: 'content', create: () => ({ type: 'button', action: 'submit' }) },
  {
    kind: 'adresse',
    group: 'widgets',
    create: () => ({ type: 'adresse', inclureCoordonnees: false, politiqueConfidentialiteUrl: '' }),
  },
  { kind: 'signatureDessin', group: 'widgets', create: () => ({ type: 'signatureDessin' }) },
  {
    kind: 'listeClassable',
    group: 'widgets',
    create: (t) => ({ type: 'listeClassable', options: choices(t).map((option) => option.label).join('\n') }),
  },
  {
    kind: 'carte',
    group: 'widgets',
    create: () => ({ type: 'carte', provider: 'osm', googleMapsKey: '', zoom: 12, precision: 5, cliquable: true }),
  },
  { kind: 'etablissementScolaire', group: 'widgets', create: () => ({ type: 'etablissementScolaire' }), extra: true },
];

/**
 * What the palette offers. An extra module (a made-to-measure widget) appears
 * only when the connected instance has it enabled; a form that already holds
 * one stays editable either way.
 * @param {string[]} available - Widget types the instance offers.
 */
export const paletteFor = (available) => PALETTE.filter((entry) => !entry.extra || available.includes(entry.kind));

export const PALETTE_GROUPS = ['questions', 'choices', 'content', 'widgets'];

const paletteEntry = (kind) => PALETTE.find((entry) => entry.kind === kind);

/**
 * A new component for a palette entry. The caller gives it a unique key.
 * @param {string} kind
 * @param {(key: string, params?: Record<string, string>) => string} t
 * @param {import('./library.js').LibraryWidget[]} [library]
 * @returns {Component}
 */
export function createField(kind, t, library = []) {
  const widget = widgetOfKind(kind, library);
  if (widget) return createLibraryField(widget);
  const entry = paletteEntry(kind);
  if (!entry) throw new Error(`Unknown field kind: ${kind}`);
  const label = kind === 'submit' ? t('defaults.submit') : t(`fields.${kind}`);
  const input = entry.input !== false;
  return {
    ...entry.create(t),
    key: kind === 'submit' ? 'submit' : camelKey(label, kind),
    input,
    ...(input ? { label } : {}),
  };
}

/** Kinds which are not a Formio `type`: a component of that type is an unknown one. */
const OWN_KINDS = new Set(['date', 'heading', 'paragraph', 'submit']);

/** Known inputs without a palette entry: their label, help and required flag are still editable. */
const EXTRA_KINDS = new Set(['url', 'time', 'currency', 'geocomplete']);
const PLACEHOLDER_KINDS = new Set(['textfield', 'textarea', 'email', 'phoneNumber', 'number', 'url', 'currency', 'geocomplete']);
const COMPARABLE_KINDS = new Set([
  'textfield', 'email', 'phoneNumber', 'number', 'select', 'radio', 'selectboxes', 'checkbox', 'url', 'currency',
]);

/**
 * Kind of a component, or null when this editor cannot edit it: layouts,
 * unknown types, action buttons. Such a component is kept as is.
 * @param {unknown} component
 * @returns {string | null}
 */
export function kindOf(component) {
  if (!isRecord(component) || typeof component.type !== 'string') return null;
  const { type } = component;
  if (type === 'button') return (component.action ?? 'submit') === 'submit' ? 'submit' : null;
  if (type === 'htmlelement') return /^h[1-6]$/.test(textOf(component.tag)) ? 'heading' : null;
  if (type === 'content') return 'paragraph';
  if (type === 'day' || type === 'datetime') return 'date';
  if (type === LIBRARY_TYPE) return widgetIdOf(component) === null ? null : LIBRARY_TYPE;
  if (EXTRA_KINDS.has(type)) return type;
  return paletteEntry(type) && !OWN_KINDS.has(type) ? type : null;
}

const isPlainOption = (option) =>
  isRecord(option) && typeof option.label === 'string' && (typeof option.value === 'string' || typeof option.value === 'number');

/**
 * Options of a choice field, or null when they come from elsewhere (an address,
 * code, a resource): those are edited in Trameforms.
 * @param {Component} component
 * @returns {Option[] | null}
 */
export function optionsOf(component) {
  let values;
  if (component.type === 'select') {
    if (component.dataSrc !== undefined && component.dataSrc !== 'values') return null;
    values = isRecord(component.data) ? component.data.values : undefined;
  } else if (component.type === 'radio' || component.type === 'selectboxes') {
    if (component.dataSrc !== undefined && component.dataSrc !== 'values') return null;
    values = component.values;
  } else if (component.type === 'listeClassable') {
    return textOf(component.options)
      .split(/\r?\n/)
      .map((line) => ({ label: line, value: line }));
  } else {
    return null;
  }
  if (values === undefined) return [];
  return Array.isArray(values) && values.every(isPlainOption) ? values : null;
}

/** @param {Component} component @param {Option[]} options */
export function withOptions(component, options) {
  if (component.type === 'select') return { ...component, data: { ...component.data, values: options } };
  if (component.type === 'listeClassable') {
    // The widget joins the ranked answers with `|`: an option cannot hold one.
    return { ...component, options: options.map((option) => option.label.replace(/\|/g, '/')).join('\n') };
  }
  return { ...component, values: options };
}

/**
 * Text of a heading or paragraph, or null when it holds rich formatting.
 * @param {Component} component
 */
export function contentText(component) {
  return component.type === 'htmlelement' ? headingText(component.content) : paragraphText(component.html);
}

export function withContentText(component, text) {
  return component.type === 'htmlelement'
    ? { ...component, content: headingHtml(text) }
    : { ...component, html: paragraphHtml(text) };
}

const HTML_IN_TEXT = /<[a-z!/]|&#?\w+;/i;

/**
 * What the settings panel can change on a component. A property holding
 * something else than plain text (HTML in a label…) is left to Trameforms.
 * @param {Component} component
 */
export function capabilities(component) {
  const kind = kindOf(component);
  const plain = (value) => value === undefined || value === null || (typeof value === 'string' && !HTML_IN_TEXT.test(value));
  const question = kind !== null && !['heading', 'paragraph', 'submit'].includes(kind);
  const isStatic = kind === LIBRARY_TYPE && component.input === false;
  return {
    label: (question || kind === 'submit') && plain(component.label),
    content: (kind === 'heading' || kind === 'paragraph') && contentText(component) !== null,
    help: question && plain(component.description),
    placeholder: PLACEHOLDER_KINDS.has(/** @type {string} */ (kind)) && plain(component.placeholder),
    required: question && !isStatic && (component.validate === undefined || isRecord(component.validate)),
    options: optionsOf(component) !== null,
    hasOptions: ['select', 'radio', 'selectboxes', 'listeClassable'].includes(/** @type {string} */ (kind)),
    condition: question || kind === 'heading' || kind === 'paragraph',
  };
}

/** Whether a display condition can be based on this field. */
export const isComparable = (component) => COMPARABLE_KINDS.has(/** @type {string} */ (kindOf(component)));

/** Name shown for a component, always as plain text. '' when it has none. */
export function titleOf(component) {
  if (!isRecord(component)) return '';
  const kind = kindOf(component);
  if (kind === 'heading') return contentText(component) ?? fallbackTitle(component);
  if (kind === 'paragraph') return (contentText(component) ?? fallbackTitle(component)).split('\n')[0];
  return textOf(component.label).replace(/<[^>]*>/g, ' ').trim() || textOf(component.title) || textOf(component.legend) || textOf(component.key);
}

const fallbackTitle = (component) => excerpt(component.content || component.html, 80);
