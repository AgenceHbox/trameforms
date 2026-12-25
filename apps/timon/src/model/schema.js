/**
 * Pure helpers on a Formio schema: keys, plain text ↔ HTML, simple display
 * conditions, references between fields.
 *
 * Rule of the whole editor: a schema is never rebuilt, only patched. Anything
 * these helpers do not understand is left untouched, by reference.
 */

/** @typedef {Record<string, any>} Component */
/** @typedef {{ display?: string, components?: Component[] } & Record<string, any>} Schema */
/** @typedef {{ when: string, eq: string, negate: boolean }} Condition */

/** @returns {value is Record<string, any>} */
export const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A text property, or '' when it is missing or is not a text. */
export const textOf = (value) => (typeof value === 'string' ? value : '');

/**
 * Visit every component of a schema, at any depth (columns, tables, tabs…):
 * a component is an object carrying a `type`. The settings of a library widget
 * hold none, whatever the names its author gave them.
 * @param {unknown} node
 * @param {(component: Component) => void} visit
 */
export function eachComponent(node, visit) {
  if (Array.isArray(node)) {
    for (const item of node) eachComponent(item, visit);
    return;
  }
  if (!isRecord(node)) return;
  if (typeof node.type === 'string') visit(node);
  for (const [name, value] of Object.entries(node)) {
    if (typeof value === 'object' && name !== 'widgetSettings') eachComponent(value, visit);
  }
}

/** Every key used in the schema. */
export function schemaKeys(schema) {
  const keys = new Set();
  eachComponent(schema, (component) => {
    if (typeof component.key === 'string') keys.add(component.key);
  });
  return keys;
}

/** "Date d’arrivée" → "dateDArrivee": the convention of the Trameforms editor. */
export function camelKey(text, fallback = 'field') {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const key = words
    .map((word, i) => (i === 0 ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()))
    .join('')
    .slice(0, 60);
  if (key === '') return fallback;
  return /^[0-9]/.test(key) ? `n${key}` : key;
}

/** @param {string} base @param {{ has(key: string): boolean }} taken */
export function uniqueKey(base, taken) {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

// --- Plain text ↔ HTML (headings and paragraphs) ---

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decodeHtml = (html) => html.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]);

export const headingHtml = escapeHtml;

/** Text of a heading, or null when it holds formatting this editor cannot edit. */
export function headingText(html) {
  if (typeof html !== 'string') return html === undefined ? '' : null;
  if (!/[<>]|&#?\w+;/.test(html)) return html;
  const text = decodeHtml(html);
  return headingHtml(text) === html ? text : null;
}

/** Blank lines separate paragraphs, a single line break stays a line break. */
export function paragraphHtml(text) {
  if (text === '') return '';
  return text
    .split('\n\n')
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Text of a paragraph, or null when it holds formatting this editor cannot edit. */
export function paragraphText(html) {
  if (typeof html !== 'string') return html === undefined ? '' : null;
  if (!/[<>]|&#?\w+;/.test(html)) return html;
  const text = decodeHtml(html.replace(/<\/p><p>/g, '\n\n').replace(/^<p>|<\/p>$/g, '').replace(/<br>/g, '\n'));
  return paragraphHtml(text) === html ? text : null;
}

/** Readable excerpt of a rich content. Only ever displayed as text, never as HTML. */
export function excerpt(html, max = 160) {
  const spaced = textOf(html).replace(/<\/?(?:p|div|br|h[1-6]|[uo]l|li|t[rdh])\b[^>]*>/gi, ' ');
  const text = decodeHtml(spaced.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// --- Display conditions ---

/** Properties Formio runs as code: never written here, only detected. */
const CODE_KEYS = [
  'customConditional', 'calculateValue', 'customDefaultValue', 'custom', 'json', 'logic', 'fetch',
  'customAction', 'conditionalAddButton', 'onChange', 'onClick', 'function', 'isValidCheck',
];

const isBlank = (value) =>
  value === undefined || value === null || value === false || value === '' ||
  (typeof value === 'string' && value.trim() === '') ||
  (typeof value === 'object' && Object.keys(value).length === 0);

/**
 * The display condition of a component:
 * - `none`: always shown;
 * - `simple`: one field compared with one value, which this editor edits;
 * - `advanced`: anything else (code, several rules, other operators): kept as is.
 * @param {Component} component
 * @returns {{ kind: 'none' } | { kind: 'simple', condition: Condition } | { kind: 'advanced' }}
 */
export function readCondition(component) {
  if (!isBlank(component.customConditional)) return { kind: 'advanced' };
  const conditional = component.conditional;
  if (isBlank(conditional)) return { kind: 'none' };
  if (!isRecord(conditional) || !isBlank(conditional.json)) return { kind: 'advanced' };

  const rules = conditional.conditions;
  if (!isBlank(rules)) {
    if (!Array.isArray(rules) || rules.length !== 1 || !isBlank(conditional.when) || isBlank(conditional.conjunction)) return { kind: 'advanced' };
    const [rule] = rules;
    const operator = isRecord(rule) ? rule.operator : null;
    if (!isRecord(rule) || typeof rule.component !== 'string' || (operator !== 'isEqual' && operator !== 'isNotEqual')) {
      return { kind: 'advanced' };
    }
    if (typeof rule.value === 'object' && rule.value !== null) return { kind: 'advanced' };
    const shown = conditional.show !== false && conditional.show !== 'false';
    return {
      kind: 'simple',
      condition: { when: rule.component, eq: String(rule.value ?? ''), negate: (operator === 'isNotEqual') === shown },
    };
  }

  if (isBlank(conditional.when)) return { kind: 'none' };
  if (typeof conditional.when !== 'string' || (typeof conditional.eq === 'object' && conditional.eq !== null)) {
    return { kind: 'advanced' };
  }
  return {
    kind: 'simple',
    condition: { when: conditional.when, eq: String(conditional.eq ?? ''), negate: String(conditional.show) !== 'true' },
  };
}

/**
 * Write a simple condition (null: always shown). The notation already in the
 * component is kept: Trameforms' own editor writes `conditions`, the API
 * documents `when`/`eq`.
 * @param {Component} component
 * @param {Condition | null} condition
 * @returns {Component}
 */
export function writeCondition(component, condition) {
  const previous = isRecord(component.conditional) ? component.conditional : {};
  if (condition === null) {
    const { show, when, eq, conjunction, conditions, ...others } = previous;
    const { conditional, ...rest } = component;
    return isBlank(others) || Object.values(others).every(isBlank) ? rest : { ...component, conditional: others };
  }
  const { when, eq, negate } = condition;
  if (Array.isArray(previous.conditions) && previous.conditions.length === 1) {
    return {
      ...component,
      conditional: {
        ...previous,
        show: true,
        conjunction: previous.conjunction ?? 'all',
        conditions: [
          { ...previous.conditions[0], component: when, operator: negate ? 'isNotEqual' : 'isEqual', value: eq },
        ],
      },
    };
  }
  const { conjunction, conditions, ...others } = previous;
  return { ...component, conditional: { ...others, show: !negate, when, eq } };
}

/**
 * Same result as the server for a simple condition (Formio legacy rule): used
 * by the preview, which never runs the schema's own code.
 * @param {Condition} condition
 * @param {Record<string, any>} values
 */
export function conditionMet({ when, eq, negate }, values) {
  const value = values[when];
  let equal;
  if (isRecord(value)) equal = value[eq] === true;
  else if (Array.isArray(value)) equal = value.map(String).includes(eq);
  else equal = String(value ?? '') === eq;
  return equal !== negate;
}

/**
 * Answers of a form nobody touched yet, as on the public page: the default
 * values, and `false` for a box left unchecked.
 * @param {Schema} schema
 */
export function initialValues(schema) {
  /** @type {Record<string, any>} */
  const values = {};
  eachComponent(schema, ({ type, key, defaultValue }) => {
    if (typeof key !== 'string') return;
    if (defaultValue !== undefined && defaultValue !== null) values[key] = defaultValue;
    else if (type === 'checkbox') values[key] = false;
  });
  return values;
}

/** Whether a component carries settings only Trameforms can edit (code, logic, several rules). */
export function hasAdvancedSettings(component) {
  if (readCondition(component).kind === 'advanced') return true;
  const own = ['calculateValue', 'customDefaultValue', 'logic', 'fetch', 'customAction', 'conditionalAddButton'];
  if (own.some((key) => !isBlank(component[key]))) return true;
  const validate = isRecord(component.validate) ? component.validate : {};
  return !isBlank(validate.custom) || !isBlank(validate.json);
}

/** Whether a JSON text mentions `name` as a whole word. */
const mentions = (json, name) =>
  new RegExp(`(^|[^\\w$])${JSON.stringify(name).slice(1, -1).replace(/[^\w]/g, '\\$&')}($|[^\\w$])`).test(json);

/**
 * Components whose display or logic depends on `key`, or only on its answer
 * `value` when one is given.
 * - `simple`: a simple condition of a top-level field, which can be removed;
 * - `locked`: anything else, which must not be broken from here.
 * @param {Schema} schema
 * @param {string} key
 * @param {Set<Component>} editable - Components this editor may patch.
 * @param {string} [value]
 */
export function dependents(schema, key, editable, value) {
  /** @type {{ simple: Component[], locked: Component[] }} */
  const found = { simple: [], locked: [] };
  eachComponent(schema, (component) => {
    if (component.key === key) return;
    const state = readCondition(component);
    const direct = state.kind === 'simple' && state.condition.when === key;
    // Other references: code, several rules, or a path (`container.key`).
    const holders = [component, component.validate, ...(direct ? [] : [component.conditional])].filter(isRecord);
    const locked = holders.some((holder) => {
      const texts = [...CODE_KEYS, 'conditions', 'when', 'eq'].filter((name) => !isBlank(holder[name])).map((name) => JSON.stringify(holder[name]));
      return texts.some((text) => mentions(text, key)) && (value === undefined || texts.some((text) => mentions(text, value)));
    });
    const simple = direct && (value === undefined || state.condition.eq === value);
    if (locked || (simple && !editable.has(component))) found.locked.push(component);
    else if (simple) found.simple.push(component);
  });
  return found;
}
