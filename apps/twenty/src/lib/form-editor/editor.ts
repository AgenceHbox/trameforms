// État de l'éditeur : un reducer pur sur le schéma Formio.
//
// Port TypeScript du modèle de l'éditeur visuel du plugin Timon
// (apps/timon/src/model/editor.js, tâche ca047e80), réutilisé tel quel par la
// console Twenty. Le schéma dans l'état est celui reçu de Trameforms, patché
// composant par composant : chaque composant que la personne n'a pas touché
// reste le même objet, et enregistrer un formulaire intact renvoie exactement
// ce qui a été lu.

import { capabilities, isComparable, kindOf, optionsOf, withOptions, type Option } from './fields';
import {
  camelKey, dependents, eachComponent, isRecord, readCondition, schemaKeys, textOf, uniqueKey, writeCondition,
  type Component, type Schema,
} from './schema';

export type Snapshot = {
  schema: Schema;
  /** Identité stable de chaque composant, par page. */
  uids: string[][];
  page: number;
  selected: string | null;
  /** Champs (`uid`) et options (`uid/value`) jamais enregistrés : leur clé suit encore leur libellé. */
  fresh: ReadonlySet<string>;
};

export type EditorState = Snapshot & { past: Snapshot[]; future: Snapshot[]; saved: Schema; tag: string | null };

export const EMPTY_SCHEMA: Schema = { display: 'form', components: [] };
const HISTORY_LIMIT = 100;

let counter = 0;
/** Identité d'un composant à l'écran. Jamais écrite dans le schéma. */
export const newUid = () => `c${(counter += 1)}`;

// --- Pages : un assistant se modifie étape par étape (panel racine) ---

const rootComponents = (schema: Schema): Component[] => (Array.isArray(schema.components) ? schema.components : []);

export type Page = { index: number; title: string; components: Component[] };

/**
 * Les listes sur lesquelles travaille l'éditeur. Un formulaire d'une page n'en
 * a qu'une, sa racine. Dans un assistant, Formio ne montre que les panels
 * racine : chacun est une étape, avec sa liste.
 */
export function pagesOf(schema: Schema): Page[] {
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

export const currentList = (state: Snapshot): Component[] => pagesOf(state.schema)[state.page]?.components ?? [];

function replaceList(schema: Schema, page: number, list: Component[]): Schema {
  const target = pagesOf(schema)[page];
  if (!target) return schema;
  if (target.index === -1) return { ...schema, components: list };
  return {
    ...schema,
    components: rootComponents(schema).map((component, i) => (i === target.index ? { ...component, components: list } : component)),
  };
}

/** Composants que cet éditeur peut patcher : ceux des pages, pas ce qu'une mise en page porte. */
export const editableComponents = (schema: Schema): Set<Component> =>
  new Set(pagesOf(schema).flatMap((page) => page.components));

/** Où va un nouveau champ quand rien n'est sélectionné : avant le bouton d'envoi qui clôt la liste. */
export function endIndex(list: Component[]): number {
  let index = list.length;
  while (index > 0 && kindOf(list[index - 1]) === 'submit') index -= 1;
  return index;
}

/** Vrai si le formulaire peut être envoyé : Formio ajoute son propre bouton à un assistant. */
export function canBeSubmitted(schema: Schema): boolean {
  let submit = schema.display === 'wizard';
  eachComponent(schema, (component) => {
    if (kindOf(component) === 'submit') submit = true;
  });
  return submit;
}

// --- État ---

export function initEditor(schema: unknown): EditorState {
  const usable: Schema = isRecord(schema) ? (schema as Schema) : EMPTY_SCHEMA;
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

export const isDirty = (state: EditorState): boolean => state.schema !== state.saved;

export function selectedComponent(state: Snapshot): Component | null {
  const index = state.selected === null ? -1 : (state.uids[state.page]?.indexOf(state.selected) ?? -1);
  return index === -1 ? null : currentList(state)[index];
}

const snapshot = ({ schema, uids, page, selected, fresh }: Snapshot): Snapshot => ({ schema, uids, page, selected, fresh });

/**
 * Applique un changement à la liste courante et mémorise l'état précédent.
 * Les changements qui partagent un `tag` (frappe dans un champ) font une
 * seule étape d'annulation.
 */
function commit(state: EditorState, change: Partial<Snapshot>, tag: string | null = null): EditorState {
  const merged = tag !== null && tag === state.tag;
  return {
    ...state,
    ...change,
    past: merged ? state.past : [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
    future: [],
    tag,
  };
}

const listChange = (state: EditorState, list: Component[], uids: string[]) => ({
  schema: replaceList(state.schema, state.page, list),
  uids: state.uids.map((page, i) => (i === state.page ? uids : page)),
});

const insertAt = <T,>(array: T[], index: number, item: T): T[] => [...array.slice(0, index), item, ...array.slice(index)];

/** Patche chaque composant modifiable du schéma ; les intacts restent le même objet. */
function mapEditable(schema: Schema, patch: (component: Component) => Component): Schema {
  return pagesOf(schema).reduce((result, page, i) => {
    const list = page.components.map(patch);
    return list.some((component, j) => component !== page.components[j]) ? replaceList(result, i, list) : result;
  }, schema);
}

/** Fait suivre les conditions simples basées sur `from` (`to` null : condition supprimée). */
function rewriteConditions(schema: Schema, from: { when: string; eq?: string }, to: { when?: string; eq?: string } | null): Schema {
  return mapEditable(schema, (component) => {
    const state = readCondition(component);
    if (state.kind !== 'simple' || state.condition.when !== from.when) return component;
    if (from.eq !== undefined && state.condition.eq !== from.eq) return component;
    return writeCondition(component, to === null ? null : { ...state.condition, ...to });
  });
}

/** Clés qui disparaissent avec un composant : la sienne, et celles des champs qu'une mise en page porte. */
const blockKeys = (component: Component): string[] => [...schemaKeys(component)];

/** Réponse qui disparaît avec une option, ou null quand une autre option la donne encore. */
function lostValue(options: Option[], index: number): string | null {
  const value = String(options[index]?.value ?? '');
  return value === '' || options.some((option, i) => i !== index && String(option.value) === value) ? null : value;
}

export type EditorAction =
  | { type: 'add'; component: Component; uid: string; index?: number }
  | { type: 'move'; uid: string; before: number }
  | { type: 'moveBy'; uid: string; delta: -1 | 1 }
  | { type: 'duplicate'; uid: string; newUid: string; label: string }
  | { type: 'remove'; uid: string }
  | { type: 'patch'; uid: string; patch: (component: Component) => Component; tag?: string }
  | { type: 'label'; uid: string; label: string }
  | { type: 'addOption'; uid: string; label: string }
  | { type: 'optionLabel'; uid: string; index: number; label: string }
  | { type: 'moveOption'; uid: string; index: number; delta: -1 | 1 }
  | { type: 'removeOption'; uid: string; index: number }
  | { type: 'select'; uid: string | null }
  | { type: 'page'; page: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; sent: Schema; stored?: Schema }
  | { type: 'load'; state: EditorState };

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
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
      // Borné à `end` et non à list.length : un dépôt qui vise la fin de liste (zone de dépôt,
      // index list.length) se place AVANT le bouton d'envoi qui la clôt, jamais après.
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
      // `before` est un index de la liste telle qu'affichée, le champ déplacé inclus.
      let target = action.before > at ? action.before - 1 : action.before;
      if (target < 0 || target >= list.length) return state;
      // Un dépôt qui vise la fin de liste ne passe pas après le bouton d'envoi qui la clôt :
      // la cible est bornée à la fin des champs (bouton d'envoi exclu), sauf si c'est le
      // bouton d'envoi lui-même qu'on déplace.
      if (kindOf(list[at]) !== 'submit') {
        target = Math.min(target, endIndex(list.filter((_, i) => i !== at)));
      }
      if (target === at) return state;
      const without = <T,>(array: T[]) => array.filter((_, i) => i !== at);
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
      // `id` et le numéro de question Jotform identifient l'original seul.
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
      let component: Component = { ...previous, label: action.label };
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
      // Le serveur peut ajuster le schéma (libellé du bouton d'envoi) : adopter sa
      // version quand rien n'a changé entre-temps et que les champs correspondent un à un.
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

/** Options d'un champ à choix. Les valeurs déjà enregistrées ne changent jamais : les réponses les utilisent. */
function editOptions(
  state: EditorState,
  action: Extract<EditorAction, { type: 'addOption' | 'optionLabel' | 'moveOption' | 'removeOption' }>,
  list: Component[],
  uids: string[],
  at: number,
): EditorState {
  const component = list[at];
  const options = optionsOf(component);
  if (options === null) return state;
  const { uid } = action;
  const fresh = new Set(state.fresh);
  let { schema } = state;
  let next = options;
  let tag: string | null = null;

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

// --- Questions posées par l'interface ---

/**
 * Qui dépend de ce composant, ou d'un champ qu'il porte : décide s'il peut
 * être supprimé, et quoi dire. Ce qui disparaît avec lui ne compte pas.
 */
export function removalImpact(state: EditorState, uid: string): { simple: Component[]; locked: Component[] } {
  const component = currentList(state)[state.uids[state.page].indexOf(uid)];
  const removed = new Set<Component>();
  eachComponent(component, (item) => removed.add(item));
  const editable = editableComponents(state.schema);
  const impact = new Map<Component, 'simple' | 'locked'>();
  for (const key of blockKeys(component)) {
    const found = dependents(state.schema, key, editable);
    for (const item of found.simple) if (!impact.has(item)) impact.set(item, 'simple');
    for (const item of found.locked) impact.set(item, 'locked');
  }
  // Ordre du schéma : l'ordre d'apparition des champs, comme la confirmation les liste.
  const simple: Component[] = [];
  const locked: Component[] = [];
  eachComponent(state.schema, (item) => {
    if (removed.has(item)) return;
    const kind = impact.get(item);
    if (kind === 'simple') simple.push(item);
    else if (kind === 'locked') locked.push(item);
  });
  return { simple, locked };
}

/** Qui dépend de cette option d'un champ à choix. */
export function optionRemovalImpact(state: EditorState, uid: string, index: number): { simple: Component[]; locked: Component[] } {
  const component = currentList(state)[state.uids[state.page].indexOf(uid)];
  const value = component ? lostValue(optionsOf(component) ?? [], index) : null;
  if (value === null || typeof component.key !== 'string') return { simple: [], locked: [] };
  return dependents(state.schema, component.key, editableComponents(state.schema), value);
}

/**
 * Champs sur lesquels la condition de `component` peut porter : les
 * comparables, sauf lui-même et ceux qui dépendent déjà de lui (ils se
 * cacheraient l'un l'autre).
 */
export function conditionSources(schema: Schema, component: Component): Component[] {
  const all = [...editableComponents(schema)].filter(isRecord);
  const dependsOn = new Map(
    all.map((item) => {
      const state = readCondition(item);
      return [item.key, state.kind === 'simple' ? state.condition.when : null] as const;
    }),
  );
  const reaches = (key: string): boolean => {
    const seen = new Set<string>();
    for (let k: string | null | undefined = key; k && !seen.has(k); k = dependsOn.get(k)) {
      if (k === component.key) return true;
      seen.add(k);
    }
    return false;
  };
  return all.filter((item) => typeof item.key === 'string' && isComparable(item) && !reaches(item.key));
}

/** Pose ou retire `validate.required` sans toucher aux autres règles. */
export const withRequired = (component: Component, required: boolean): Component =>
  capabilities(component).required ? { ...component, validate: { ...component.validate, required } } : component;
