/**
 * Editor state: a pure reducer over the Formio schema.
 *
 * The schema in the state is the one received from Trameforms, patched one
 * component at a time: every component the person did not touch stays the same
 * object, and saving an untouched form sends back exactly what was read.
 */

import { capabilities, isComparable, kindOf, optionsOf, withOptions } from './fields.js';
import { camelKey, dependents, eachComponent, isRecord, readCondition, schemaKeys, textOf, uniqueKey, writeCondition } from './schema.js';

/** @typedef {import('./schema.js').Component} Component */
/** @typedef {import('./schema.js').Schema} Schema */

/**
 * @typedef {object} Snapshot
 * @property {Schema} schema
 * @property {string[][]} uids - Stable identity of each component, per page.
 * @property {number} page
 * @property {string | null} selected
 * @property {ReadonlySet<string>} fresh - Fields (`uid`) and options (`uid/value`)
 *   never saved yet: their key still follows their label.
 */

/**
 * @typedef {Snapshot & { past: Snapshot[], future: Snapshot[], saved: Schema, tag: string | null }} EditorState
 */

export const EMPTY_SCHEMA = { display: 'form', components: [] };
const HISTORY_LIMIT = 100;

let counter = 0;
/** Identity of a component on screen. Never written in the schema. */
export const newUid = () => `c${(counter += 1)}`;

// --- Pages: a wizard is edited one step (root panel) at a time ---

const rootComponents = (schema) => (Array.isArray(schema.components) ? schema.components : []);

/**
 * Lists the editor works on. A one-page form has a single list, its root. In a
 * wizard, Formio only shows root panels: each one is a step, with its list.
 * @param {Schema} schema
 * @returns {{ index: number, title: string, components: Component[] }[]}
 */
export function pagesOf(schema) {
  if (schema.display !== 'wizard') return [{ index: -1, title: '', components: rootComponents(schema) }];
  return rootComponents(schema).flatMap((component, index) =>
    isRecord(component) && component.type === 'panel'
      ? [
          {
            index,
            title: textOf(component.title) || textOf(component.label),
            components: Array.isArray(component.components) ? component.components : [],
          },
        ]
      : [],
  );
}

/** @param {Snapshot} state */
export const currentList = (state) => pagesOf(state.schema)[state.page]?.components ?? [];

/** @param {Schema} schema @param {number} page @param {Component[]} list */
function replaceList(schema, page, list) {
  const target = pagesOf(schema)[page];
  if (!target) return schema;
  if (target.index === -1) return { ...schema, components: list };
  return {
    ...schema,
    components: rootComponents(schema).map((component, i) => (i === target.index ? { ...component, components: list } : component)),
  };
}

/** Components this editor may patch: those of the pages, not what a layout holds. */
export const editableComponents = (schema) => new Set(pagesOf(schema).flatMap((page) => page.components));

/** Where a new field goes when nothing is selected: before the send button that closes the list. */
export function endIndex(list) {
  let index = list.length;
  while (index > 0 && kindOf(list[index - 1]) === 'submit') index -= 1;
  return index;
}

/** Whether the form can be sent: Formio adds its own button to a wizard. */
export function canBeSubmitted(schema) {
  let submit = schema.display === 'wizard';
  eachComponent(schema, (component) => {
    if (kindOf(component) === 'submit') submit = true;
  });
  return submit;
}

// --- State ---

/** @param {unknown} schema @returns {EditorState} */
export function initEditor(schema) {
  const usable = /** @type {Schema} */ (isRecord(schema) ? schema : EMPTY_SCHEMA);
  return {
    schema: usable,
    uids: pagesOf(usable).map((page) => page.components.map(newUid)),
    page: 0,
    selected: null,
    fresh: new Set(),
    past: [],
    future: [],
    saved: usable,
    tag: null,
  };
}

/** @param {EditorState} state */
export const isDirty = (state) => state.schema !== state.saved;

/** @param {Snapshot} state */
export function selectedComponent(state) {
  const index = state.selected === null ? -1 : (state.uids[state.page]?.indexOf(state.selected) ?? -1);
  return index === -1 ? null : currentList(state)[index];
}

/** @param {Snapshot} state @returns {Snapshot} */
const snapshot = ({ schema, uids, page, selected, fresh }) => ({ schema, uids, page, selected, fresh });

/**
 * Apply a change to the current list and remember the previous state. Changes
 * sharing a `tag` (typing in one field) make a single undo step.
 * @param {EditorState} state
 * @param {Partial<Snapshot>} change
 * @param {string | null} [tag]
 * @returns {EditorState}
 */
function commit(state, change, tag = null) {
  const merged = tag !== null && tag === state.tag;
  return {
    ...state,
    ...change,
    past: merged ? state.past : [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
    future: [],
    tag,
  };
}

/** @param {EditorState} state @param {Component[]} list @param {string[]} uids */
const listChange = (state, list, uids) => ({
  schema: replaceList(state.schema, state.page, list),
  uids: state.uids.map((page, i) => (i === state.page ? uids : page)),
});

const insertAt = (array, index, item) => [...array.slice(0, index), item, ...array.slice(index)];

/** Patch every editable component of the schema; untouched ones stay the same object. */
function mapEditable(schema, patch) {
  return pagesOf(schema).reduce((result, page, i) => {
    const list = page.components.map(patch);
    return list.some((component, j) => component !== page.components[j]) ? replaceList(result, i, list) : result;
  }, schema);
}

/** Make the simple conditions based on `from` follow it (`to` null: condition removed). */
function rewriteConditions(schema, from, to) {
  return mapEditable(schema, (component) => {
    const state = readCondition(component);
    if (state.kind !== 'simple' || state.condition.when !== from.when) return component;
    if (from.eq !== undefined && state.condition.eq !== from.eq) return component;
    return writeCondition(component, to === null ? null : { ...state.condition, ...to });
  });
}

/** Keys which disappear with a component: its own, and those of the fields a layout holds. */
const blockKeys = (component) => [...schemaKeys(component)];

/** Answer which disappears with an option, or null when another option still gives it. */
function lostValue(options, index) {
  const value = String(options[index]?.value ?? '');
  return value === '' || options.some((option, i) => i !== index && String(option.value) === value) ? null : value;
}

/**
 * @typedef {{ type: 'add', component: Component, uid: string, index?: number }
 *  | { type: 'move', uid: string, before: number }
 *  | { type: 'moveBy', uid: string, delta: -1 | 1 }
 *  | { type: 'duplicate', uid: string, newUid: string, label: string }
 *  | { type: 'remove', uid: string }
 *  | { type: 'patch', uid: string, patch: (component: Component) => Component, tag?: string }
 *  | { type: 'label', uid: string, label: string }
 *  | { type: 'addOption', uid: string, label: string }
 *  | { type: 'optionLabel', uid: string, index: number, label: string }
 *  | { type: 'moveOption', uid: string, index: number, delta: -1 | 1 }
 *  | { type: 'removeOption', uid: string, index: number }
 *  | { type: 'select', uid: string | null }
 *  | { type: 'page', page: number }
 *  | { type: 'undo' } | { type: 'redo' }
 *  | { type: 'saved', sent: Schema, stored?: Schema }
 *  | { type: 'load', state: EditorState }} EditorAction
 */

/** @param {EditorState} state @param {EditorAction} action @returns {EditorState} */
export function editorReducer(state, action) {
  const list = currentList(state);
  const uids = state.uids[state.page] ?? [];
  const at = 'uid' in action && action.uid !== null ? uids.indexOf(action.uid) : -1;

  switch (action.type) {
    case 'load':
      return action.state;

    case 'select':
      return { ...state, selected: action.uid, tag: null };

    case 'page':
      return { ...state, page: action.page, selected: null, tag: null };

    case 'add': {
      if (!pagesOf(state.schema)[state.page]) return state;
      const selectedAt = state.selected === null ? -1 : uids.indexOf(state.selected);
      const end = endIndex(list);
      const wanted = action.index ?? (selectedAt === -1 ? end : Math.min(selectedAt + 1, end));
      // Dropped at the very end of the list, a field still goes before the send button.
      const index = Math.max(0, Math.min(wanted, end));
      const component = { ...action.component, key: uniqueKey(action.component.key, schemaKeys(state.schema)) };
      return commit(state, {
        ...listChange(state, insertAt(list, index, component), insertAt(uids, index, action.uid)),
        selected: action.uid,
        fresh: new Set([...state.fresh, action.uid]),
      });
    }

    case 'move': {
      if (at === -1) return state;
      // `before` is an index of the list as displayed, the moved field included.
      let target = action.before > at ? action.before - 1 : action.before;
      if (target < 0 || target >= list.length) return state;
      const without = (array) => array.filter((_, i) => i !== at);
      // Only the send button itself can go after the fields that precede it.
      if (kindOf(list[at]) !== 'submit') target = Math.min(target, endIndex(without(list)));
      if (target === at) return state;
      return commit(state, {
        ...listChange(state, insertAt(without(list), target, list[at]), insertAt(without(uids), target, action.uid)),
        selected: action.uid,
      });
    }

    case 'moveBy':
      return editorReducer(state, {
        type: 'move',
        uid: action.uid,
        before: action.delta === -1 ? at - 1 : at + 2,
      });

    case 'duplicate': {
      if (at === -1 || kindOf(list[at]) === null) return state;
      // `id` and the Jotform question number identify the original alone.
      const { id, ...copy } = structuredClone(list[at]);
      if (isRecord(copy.properties)) {
        const { jotformQid, jotformType, ...properties } = copy.properties;
        copy.properties = properties;
      }
      copy.key = uniqueKey(textOf(copy.key) || 'field', schemaKeys(state.schema));
      if (typeof copy.label === 'string' && kindOf(copy) !== 'submit') copy.label = action.label;
      return commit(state, {
        ...listChange(state, insertAt(list, at + 1, copy), insertAt(uids, at + 1, action.newUid)),
        selected: action.newUid,
        fresh: new Set([...state.fresh, action.newUid]),
      });
    }

    case 'remove': {
      if (at === -1) return state;
      const nextUids = uids.filter((_, i) => i !== at);
      const change = listChange(state, list.filter((_, i) => i !== at), nextUids);
      return commit(state, {
        ...change,
        schema: blockKeys(list[at]).reduce((schema, key) => rewriteConditions(schema, { when: key }, null), change.schema),
        selected: nextUids[Math.min(at, nextUids.length - 1)] ?? null,
      });
    }

    case 'patch': {
      if (at === -1) return state;
      const component = action.patch(list[at]);
      if (component === list[at]) return state;
      const change = listChange(state, list.map((item, i) => (i === at ? component : item)), uids);
      return commit(state, change, action.tag ? `${action.uid}:${action.tag}` : null);
    }

    case 'label': {
      if (at === -1) return state;
      const previous = list[at];
      /** @type {Component} */
      let component = { ...previous, label: action.label };
      let { schema } = state;
      if (state.fresh.has(action.uid) && kindOf(previous) !== 'submit' && action.label.trim() !== '') {
        const taken = schemaKeys(schema);
        taken.delete(previous.key);
        component = { ...component, key: uniqueKey(camelKey(action.label, textOf(previous.key) || 'field'), taken) };
        if (component.key !== previous.key) schema = rewriteConditions(schema, { when: previous.key }, { when: component.key });
      }
      const renamed = currentList({ ...state, schema }).map((item, i) => (i === at ? component : item));
      return commit(state, listChange({ ...state, schema }, renamed, uids), `${action.uid}:label`);
    }

    case 'addOption':
    case 'optionLabel':
    case 'moveOption':
    case 'removeOption':
      return at === -1 ? state : editOptions(state, action, list, uids, at);

    case 'undo': {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return { ...state, ...previous, past: state.past.slice(0, -1), future: [snapshot(state), ...state.future], tag: null };
    }

    case 'redo': {
      const [next, ...future] = state.future;
      if (!next) return state;
      return { ...state, ...next, past: [...state.past, snapshot(state)], future, tag: null };
    }

    case 'saved': {
      // The server may adjust the schema (send button label): adopt its version
      // when nothing changed meanwhile and the fields still match one to one.
      const { sent, stored } = action;
      const unchanged = state.schema === sent;
      const matches =
        stored !== undefined &&
        pagesOf(stored).length === state.uids.length &&
        pagesOf(stored).every((page, i) => page.components.length === state.uids[i].length);
      const schema = unchanged && matches ? stored : state.schema;
      return { ...state, schema, saved: unchanged ? schema : sent, fresh: unchanged ? new Set() : state.fresh, tag: null };
    }

    default:
      return state;
  }
}

/** Options of a choice field. Values already saved never change: responses use them. */
function editOptions(state, action, list, uids, at) {
  const component = list[at];
  const options = optionsOf(component);
  if (options === null) return state;
  const { uid } = action;
  const fresh = new Set(state.fresh);
  let { schema } = state;
  let next = options;
  let tag = null;

  if (action.type === 'addOption') {
    const value = uniqueKey(camelKey(action.label, 'option'), new Set(options.map((option) => String(option.value))));
    next = [...options, { label: action.label, value }];
    fresh.add(`${uid}/${value}`);
  } else if (action.type === 'optionLabel') {
    const option = options[action.index];
    if (!option) return state;
    tag = `${uid}:option${action.index}`;
    let { value } = option;
    if ((fresh.has(uid) || fresh.has(`${uid}/${value}`)) && action.label.trim() !== '') {
      const others = new Set(options.filter((_, i) => i !== action.index).map((item) => String(item.value)));
      value = uniqueKey(camelKey(action.label, String(value)), others);
      if (value !== option.value) {
        if (fresh.delete(`${uid}/${option.value}`)) fresh.add(`${uid}/${value}`);
        schema = rewriteConditions(schema, { when: component.key, eq: String(option.value) }, { eq: value });
      }
    }
    next = options.map((item, i) => (i === action.index ? { ...item, label: action.label, value } : item));
  } else if (action.type === 'moveOption') {
    const target = action.index + action.delta;
    if (!options[action.index] || !options[target]) return state;
    next = [...options];
    [next[action.index], next[target]] = [next[target], next[action.index]];
  } else {
    if (!options[action.index]) return state;
    const value = lostValue(options, action.index);
    if (value !== null) schema = rewriteConditions(schema, { when: component.key, eq: value }, null);
    next = options.filter((_, i) => i !== action.index);
  }

  const patched = withOptions(currentList({ ...state, schema })[at], next);
  const changed = currentList({ ...state, schema }).map((item, i) => (i === at ? patched : item));
  return commit(state, { ...listChange({ ...state, schema }, changed, uids), fresh }, tag);
}

// --- Questions asked by the interface ---

/**
 * Who depends on this component, or on a field it holds: decides whether it can
 * be removed, and what to say. What disappears with it does not count.
 */
export function removalImpact(state, uid) {
  const component = currentList(state)[state.uids[state.page].indexOf(uid)];
  const removed = new Set();
  eachComponent(component, (item) => removed.add(item));
  const editable = editableComponents(state.schema);
  /** @type {Map<Component, 'simple' | 'locked'>} locked wins over simple. */
  const impact = new Map();
  for (const key of blockKeys(component)) {
    const found = dependents(state.schema, key, editable);
    for (const item of found.simple) if (!impact.has(item)) impact.set(item, 'simple');
    for (const item of found.locked) impact.set(item, 'locked');
  }
  // Schema order: the order the fields appear in, as the confirmation lists them.
  const simple = [];
  const locked = [];
  eachComponent(state.schema, (item) => {
    if (removed.has(item)) return;
    const kind = impact.get(item);
    if (kind === 'simple') simple.push(item);
    else if (kind === 'locked') locked.push(item);
  });
  return { simple, locked };
}

/** Who depends on this option of a choice field. */
export function optionRemovalImpact(state, uid, index) {
  const component = currentList(state)[state.uids[state.page].indexOf(uid)];
  const value = component ? lostValue(optionsOf(component) ?? [], index) : null;
  if (value === null || typeof component.key !== 'string') return { simple: [], locked: [] };
  return dependents(state.schema, component.key, editableComponents(state.schema), value);
}

/**
 * Fields the condition of `component` can be based on: comparable ones, except
 * itself and those which already depend on it (they would hide each other).
 */
export function conditionSources(schema, component) {
  const all = [...editableComponents(schema)].filter(isRecord);
  const dependsOn = new Map(
    all.map((item) => {
      const state = readCondition(item);
      return [item.key, state.kind === 'simple' ? state.condition.when : null];
    }),
  );
  const reaches = (key) => {
    const seen = new Set();
    for (let k = key; k && !seen.has(k); k = dependsOn.get(k)) {
      if (k === component.key) return true;
      seen.add(k);
    }
    return false;
  };
  return all.filter((item) => typeof item.key === 'string' && isComparable(item) && !reaches(item.key));
}

/** Set or clear `validate.required` without touching the other rules. */
export const withRequired = (component, required) =>
  capabilities(component).required ? { ...component, validate: { ...component.validate, required } } : component;
