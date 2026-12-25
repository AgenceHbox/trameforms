// Catalogue de champs : ce que la palette propose, le composant Formio que
// chaque entrée crée, et ce que l'éditeur peut modifier sur un composant donné.
//
// Port TypeScript du modèle de l'éditeur visuel du plugin Timon
// (apps/timon/src/model/fields.js, tâche ca047e80). Les valeurs par défaut
// suivent les conventions de Trameforms (src/lib/jotform/import.ts,
// widgets/<id>/<version>/widget.json). Aucune ne porte de code : l'API le
// refuserait (`code_not_allowed`). Les libellés passent par le traducteur
// injecté `t` (descripteurs sources anglais, catalogues locales/*.json).

import { createLibraryField, LIBRARY_TYPE, widgetIdOf, widgetOfKind, type LibraryWidget } from './library';
import { camelKey, excerpt, headingHtml, headingText, isRecord, paragraphHtml, paragraphText, textOf, type Component, type Translate } from './schema';

export type Option = { label: string; value: string } & Record<string, any>;

const choices = (t: Translate): Option[] =>
  [1, 2].map((n) => {
    const label = t('Option {n}', { n: String(n) });
    return { label, value: camelKey(label, `option${n}`) };
  });

/** Descripteur source (anglais) du libellé de chaque type de champ. */
export const FIELD_DESCRIPTOR: Record<string, string> = {
  textfield: 'Short text',
  textarea: 'Long text',
  email: 'Email',
  phoneNumber: 'Phone',
  number: 'Number',
  date: 'Date',
  file: 'File',
  select: 'Drop-down list',
  radio: 'Single choice',
  selectboxes: 'Checkboxes',
  checkbox: 'Single checkbox',
  heading: 'Heading',
  paragraph: 'Text',
  submit: 'Send button',
  adresse: 'Address (France)',
  signatureDessin: 'Signature',
  listeClassable: 'Ranking',
  carte: 'Map',
  etablissementScolaire: 'French school',
};

export type PaletteEntry = { kind: string; group: string; input?: boolean; extra?: boolean; create: (t: Translate) => Component };

/** Entrées de la palette, dans l'ordre d'affichage. */
export const PALETTE: PaletteEntry[] = [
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
    create: (t) => ({ type: 'htmlelement', tag: 'h2', content: headingHtml(t('Heading')) }),
  },
  {
    kind: 'paragraph',
    group: 'content',
    input: false,
    create: (t) => ({ type: 'content', html: paragraphHtml(t('Write your text here.')) }),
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

/** Palette proposée : un module extra n'apparaît que si l'instance Trameforms l'a activé. */
export const paletteFor = (available: readonly string[]): PaletteEntry[] =>
  PALETTE.filter((entry) => !entry.extra || available.includes(entry.kind));

export const PALETTE_GROUPS = ['questions', 'choices', 'content', 'widgets'] as const;

/** Libellé de groupe de palette, descripteur source. */
export const GROUP_DESCRIPTOR: Record<string, string> = {
  questions: 'Questions',
  choices: 'Choices',
  content: 'Content',
  widgets: 'Trameforms widgets',
};

const paletteEntry = (kind: string) => PALETTE.find((entry) => entry.kind === kind);

/**
 * Un nouveau composant pour une entrée de palette. L'appelant lui donne une
 * clé unique.
 */
export function createField(kind: string, t: Translate, library: readonly LibraryWidget[] = []): Component {
  const widget = widgetOfKind(kind, library);
  if (widget) return createLibraryField(widget);
  const entry = paletteEntry(kind);
  if (!entry) throw new Error(`Unknown field kind: ${kind}`);
  const label = kind === 'submit' ? t('Send my answers') : t(FIELD_DESCRIPTOR[kind] ?? kind);
  const input = entry.input !== false;
  return {
    ...entry.create(t),
    key: kind === 'submit' ? 'submit' : camelKey(label, kind),
    input,
    ...(input ? { label } : {}),
  };
}

/** Types qui ne sont pas un `type` Formio : un composant de ce type est inconnu. */
const OWN_KINDS = new Set(['date', 'heading', 'paragraph', 'submit']);

/** Entrées connues sans entrée de palette : libellé, aide et obligatoire restent modifiables. */
const EXTRA_KINDS = new Set(['url', 'time', 'currency', 'geocomplete']);
const PLACEHOLDER_KINDS = new Set(['textfield', 'textarea', 'email', 'phoneNumber', 'number', 'url', 'currency', 'geocomplete']);
const COMPARABLE_KINDS = new Set([
  'textfield', 'email', 'phoneNumber', 'number', 'select', 'radio', 'selectboxes', 'checkbox', 'url', 'currency',
]);

/**
 * Type d'un composant, ou null quand cet éditeur ne sait pas le modifier :
 * mises en page, types inconnus, boutons d'action. Un tel composant est
 * conservé tel quel.
 */
export function kindOf(component: unknown): string | null {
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

const isPlainOption = (option: unknown): option is Option =>
  isRecord(option) && typeof option.label === 'string' && (typeof option.value === 'string' || typeof option.value === 'number');

/**
 * Options d'un champ à choix, ou null quand elles viennent d'ailleurs (une
 * adresse, du code, une ressource) : elles se modifient dans Trameforms.
 */
export function optionsOf(component: Component): Option[] | null {
  let values: unknown;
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

export function withOptions(component: Component, options: Option[]): Component {
  if (component.type === 'select') return { ...component, data: { ...component.data, values: options } };
  if (component.type === 'listeClassable') {
    // Le widget joint les réponses classées avec `|` : une option ne peut pas en contenir un.
    return { ...component, options: options.map((option) => option.label.replace(/\|/g, '/')).join('\n') };
  }
  return { ...component, values: options };
}

/** Texte d'un titre ou paragraphe, ou null quand il porte une mise en forme riche. */
export function contentText(component: Component): string | null {
  return component.type === 'htmlelement' ? headingText(component.content) : paragraphText(component.html);
}

export function withContentText(component: Component, text: string): Component {
  return component.type === 'htmlelement'
    ? { ...component, content: headingHtml(text) }
    : { ...component, html: paragraphHtml(text) };
}

const HTML_IN_TEXT = /<[a-z!/]|&#?\w+;/i;

export type Capabilities = {
  label: boolean;
  content: boolean;
  help: boolean;
  placeholder: boolean;
  required: boolean;
  options: boolean;
  hasOptions: boolean;
  condition: boolean;
};

/**
 * Ce que le panneau de réglages peut modifier sur un composant. Une propriété
 * qui porte autre chose que du texte brut (du HTML dans un libellé…) reste à
 * Trameforms.
 */
export function capabilities(component: Component): Capabilities {
  const kind = kindOf(component);
  const plain = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && !HTML_IN_TEXT.test(value));
  const question = kind !== null && !['heading', 'paragraph', 'submit'].includes(kind);
  const isStatic = kind === LIBRARY_TYPE && component.input === false;
  return {
    label: (question || kind === 'submit') && plain(component.label),
    content: (kind === 'heading' || kind === 'paragraph') && contentText(component) !== null,
    help: question && plain(component.description),
    placeholder: PLACEHOLDER_KINDS.has(kind ?? '') && plain(component.placeholder),
    required: question && !isStatic && (component.validate === undefined || isRecord(component.validate)),
    options: optionsOf(component) !== null,
    hasOptions: ['select', 'radio', 'selectboxes', 'listeClassable'].includes(kind ?? ''),
    condition: question || kind === 'heading' || kind === 'paragraph',
  };
}

/** Vrai si une condition d'affichage peut porter sur ce champ. */
export const isComparable = (component: Component): boolean => COMPARABLE_KINDS.has(kindOf(component) ?? '');

/** Nom affiché pour un composant, toujours en texte brut. '' quand il n'en a pas. */
export function titleOf(component: unknown): string {
  if (!isRecord(component)) return '';
  const kind = kindOf(component);
  if (kind === 'heading') return contentText(component) ?? fallbackTitle(component);
  if (kind === 'paragraph') return (contentText(component) ?? fallbackTitle(component)).split('\n')[0];
  return textOf(component.label).replace(/<[^>]*>/g, ' ').trim() || textOf(component.title) || textOf(component.legend) || textOf(component.key);
}

const fallbackTitle = (component: Component) => excerpt(component.content || component.html, 80);
