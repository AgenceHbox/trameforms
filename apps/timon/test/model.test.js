import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundleClient } from '../scripts/build.mjs';
import en from '../src/locales/en.json';
import fr from '../src/locales/fr.json';
import { dropIndex, scrollStep } from '../src/model/drag.js';
import {
  canBeSubmitted, conditionSources, currentList, editorReducer, initEditor, isDirty, optionRemovalImpact, pagesOf, removalImpact, withRequired,
} from '../src/model/editor.js';
import { capabilities, contentText, createField, kindOf, optionsOf, PALETTE, titleOf, withContentText } from '../src/model/fields.js';
import { createLibraryField, isExhausted, libraryKind, readLibrary, settingValues, shownSettings, widgetOf, withSetting } from '../src/model/library.js';
import {
  camelKey, conditionMet, eachComponent, hasAdvancedSettings, headingText, initialValues, paragraphHtml, paragraphText, readCondition, schemaKeys, writeCondition,
} from '../src/model/schema.js';
import { SAMPLE_LIBRARY } from './sample-library.js';
import { SAMPLE_SCHEMA, WIZARD_SCHEMA } from './sample-schema.js';

/** Translator over the French file, like the real one. */
const t = (key, params = {}) =>
  key.split('.').reduce((node, part) => node[part], fr).replace(/\{(\w+)\}/g, (_, name) => params[name]);

const run = (state, ...actions) => actions.reduce(editorReducer, state);
const keys = (state) => currentList(state).map((component) => component.key);
const uidOf = (state, key) => state.uids[state.page][keys(state).indexOf(key)];
const get = (state, key) => currentList(state).find((component) => component.key === key);
const add = (kind, uid, index) => ({ type: 'add', component: createField(kind, t), uid, index });
const empty = () => initEditor({ display: 'form', components: [createField('submit', t)] });

describe('round trip', () => {
  it('sends back the very same schema when nothing was edited', () => {
    for (const schema of [SAMPLE_SCHEMA, WIZARD_SCHEMA]) {
      const before = JSON.stringify(schema);
      const state = run(initEditor(schema), { type: 'select', uid: 'c1' }, { type: 'select', uid: null });
      expect(state.schema).toBe(schema);
      expect(JSON.stringify(state.schema)).toBe(before);
      expect(isDirty(state)).toBe(false);
    }
  });

  it('changes one property and keeps everything else, unknown parts included', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const state = run(start, { type: 'label', uid: uidOf(start, 'nom'), label: 'Nom de famille' });
    const expected = structuredClone(SAMPLE_SCHEMA);
    expected.components[2].label = 'Nom de famille';
    expect(state.schema).toEqual(expected);
    // Untouched components are not even copied.
    state.schema.components.forEach((component, i) => {
      if (i !== 2) expect(component).toBe(SAMPLE_SCHEMA.components[i]);
    });
  });

  it('keeps every original component through moves, additions, deletions and undo', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const steps = [
      { type: 'move', uid: uidOf(start, 'coordonnees'), before: 0 },
      add('email', 'new1', 3),
      { type: 'moveBy', uid: uidOf(start, 'note'), delta: -1 },
      { type: 'remove', uid: 'new1' },
      { type: 'moveBy', uid: uidOf(start, 'total'), delta: 1 },
    ];
    const edited = run(start, ...steps);
    expect(new Set(edited.schema.components)).toEqual(new Set(SAMPLE_SCHEMA.components));
    for (const component of SAMPLE_SCHEMA.components) expect(edited.schema.components).toContain(component);
    expect(edited.schema.futureProperty).toBe(SAMPLE_SCHEMA.futureProperty);
    const undone = run(edited, ...steps.map(() => ({ type: 'undo' })));
    expect(undone.schema).toBe(SAMPLE_SCHEMA);
    expect(isDirty(undone)).toBe(false);
  });

  it('never mutates the schema it received', () => {
    const frozen = structuredClone(SAMPLE_SCHEMA);
    const freeze = (node) => {
      if (node && typeof node === 'object') Object.values(Object.freeze(node)).forEach(freeze);
    };
    freeze(frozen);
    const start = initEditor(frozen);
    const uid = uidOf(start, 'jours');
    expect(() =>
      run(
        start,
        { type: 'optionLabel', uid, index: 0, label: 'Lundi matin' },
        { type: 'addOption', uid, label: 'Mercredi' },
        { type: 'duplicate', uid, newUid: 'copy', label: 'Copie' },
        { type: 'patch', uid, patch: (component) => writeCondition(component, null) },
        { type: 'remove', uid: uidOf(start, 'accord') },
      ),
    ).not.toThrow();
  });

  it('tolerates malformed components', () => {
    const schema = { display: 'form', components: [null, 'x', { type: 'select', key: 's', data: 'oops' }, { key: 'k' }] };
    const state = initEditor(schema);
    expect(currentList(state).map(kindOf)).toEqual([null, null, 'select', null]);
    expect(run(state, { type: 'moveBy', uid: state.uids[0][0], delta: 1 }).schema.components).toEqual([
      'x', null, schema.components[2], schema.components[3],
    ]);
  });
});

describe('new fields', () => {
  it('creates a valid Formio component for every palette entry, in both languages', () => {
    for (const messages of [fr, en]) {
      const translate = (key, params = {}) =>
        key.split('.').reduce((node, part) => node[part], messages).replace(/\{(\w+)\}/g, (_, name) => params[name]);
      for (const { kind } of PALETTE) {
        const field = createField(kind, translate);
        expect(kindOf(field), kind).toBe(kind);
        expect(field.key, kind).toMatch(/^[a-z][A-Za-z0-9]*$/);
        expect(hasAdvancedSettings(field), kind).toBe(false);
        expect(Object.values(capabilities(field)).some(Boolean), kind).toBe(true);
      }
    }
  });

  it('inserts before the send button, or below the selected field', () => {
    let state = run(empty(), add('textfield', 'a'), { type: 'select', uid: null }, add('email', 'b'));
    expect(keys(state)).toEqual(['texteCourt', 'eMail', 'submit']);
    state = run(state, { type: 'select', uid: 'a' }, add('number', 'c'));
    expect(keys(state)).toEqual(['texteCourt', 'nombre', 'eMail', 'submit']);
    expect(state.selected).toBe('c');
    state = run(state, { type: 'select', uid: state.uids[0][3] }, add('date', 'd'));
    expect(keys(state).at(-1)).toBe('submit');
  });

  it('gives unique keys, following the label until the first save only', () => {
    let state = run(empty(), add('textfield', 'a'), add('textfield', 'b'));
    expect(keys(state)).toEqual(['texteCourt', 'texteCourt2', 'submit']);
    state = run(state, { type: 'label', uid: 'a', label: 'Prénom d’usage' });
    expect(get(state, 'prenomDUsage').label).toBe('Prénom d’usage');
    state = run(state, { type: 'saved', sent: state.schema }, { type: 'label', uid: 'a', label: 'Autre' });
    expect(get(state, 'prenomDUsage').label).toBe('Autre');
  });

  it('avoids keys used deep inside layouts', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const state = run(start, add('textfield', 'a'), { type: 'label', uid: 'a', label: 'Ville' });
    expect(schemaKeys(SAMPLE_SCHEMA).has('ville')).toBe(true);
    expect(keys(state)).toContain('ville2');
  });

  it('builds keys from any label', () => {
    expect(camelKey('Date d’arrivée')).toBe('dateDArrivee');
    expect(camelKey('2e choix')).toBe('n2eChoix');
    expect(camelKey('日本', 'textfield')).toBe('textfield');
  });
});

describe('order, copy, deletion, history', () => {
  const three = () => run(empty(), add('textfield', 'a'), add('email', 'b'), add('number', 'c'));

  it('moves by drop index, counted with the moved field still in place', () => {
    const state = three();
    expect(run(state, { type: 'move', uid: 'a', before: 3 }).uids[0].slice(0, 3)).toEqual(['b', 'c', 'a']);
    expect(run(state, { type: 'move', uid: 'c', before: 0 }).uids[0].slice(0, 3)).toEqual(['c', 'a', 'b']);
    // Dropped next to itself: nothing changes, nothing to undo.
    expect(run(state, { type: 'move', uid: 'b', before: 1 })).toBe(state);
    expect(run(state, { type: 'move', uid: 'b', before: 2 })).toBe(state);
  });

  it('keeps the send button last when a field is dropped at the very end', () => {
    const state = three();
    const end = state.uids[0].length;
    expect(keys(run(state, { type: 'move', uid: 'a', before: end }))).toEqual(['eMail', 'nombre', 'texteCourt', 'submit']);
    expect(run(state, { type: 'move', uid: 'c', before: end })).toBe(state);
    expect(run(state, { type: 'moveBy', uid: 'c', delta: 1 })).toBe(state);
    expect(keys(run(state, { ...add('date', 'd'), index: end })).at(-1)).toBe('submit');
    // The send button itself still moves freely.
    expect(keys(run(state, { type: 'move', uid: state.uids[0][3], before: 0 }))[0]).toBe('submit');
  });

  it('moves with the keyboard one step at a time, within bounds', () => {
    const state = three();
    expect(run(state, { type: 'moveBy', uid: 'b', delta: -1 }).uids[0].slice(0, 2)).toEqual(['b', 'a']);
    expect(run(state, { type: 'moveBy', uid: 'a', delta: -1 })).toBe(state);
    expect(run(state, { type: 'moveBy', uid: state.uids[0][3], delta: 1 })).toBe(state);
  });

  it('duplicates with its own key and without the identity of the original', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const state = run(start, { type: 'duplicate', uid: uidOf(start, 'nom'), newUid: 'copy', label: 'Nom (copie)' });
    const copy = get(state, 'nom2');
    expect(copy).toMatchObject({ label: 'Nom (copie)', unknownSetting: 'zz', properties: {} });
    expect(copy).not.toHaveProperty('id');
    expect(keys(state).indexOf('nom2')).toBe(keys(state).indexOf('nom') + 1);
    // A layout holds keys and logic this editor cannot rename: not duplicated.
    expect(run(start, { type: 'duplicate', uid: uidOf(start, 'coordonnees'), newUid: 'x', label: '' })).toBe(start);
  });

  it('undoes and redoes, typing in one field being a single step', () => {
    const start = three();
    const typed = run(start, { type: 'label', uid: 'a', label: 'N' }, { type: 'label', uid: 'a', label: 'No' }, { type: 'label', uid: 'a', label: 'Nom' });
    const undone = run(typed, { type: 'undo' });
    expect(undone.schema).toBe(start.schema);
    expect(run(undone, { type: 'redo' }).schema).toBe(typed.schema);
    expect(run(undone, add('date', 'd')).future).toEqual([]);
  });

  it('adopts the schema stored by the server, unless edited meanwhile', () => {
    const state = three();
    const stored = structuredClone(state.schema);
    stored.components[3].label = 'Envoyer';
    const saved = run(state, { type: 'saved', sent: state.schema, stored });
    expect(saved.schema).toBe(stored);
    expect(isDirty(saved)).toBe(false);
    const edited = run(state, { type: 'label', uid: 'a', label: 'Nom' });
    const late = run(edited, { type: 'saved', sent: state.schema, stored });
    expect(late.schema).toBe(edited.schema);
    expect(isDirty(late)).toBe(true);
  });
});

describe('options', () => {
  it('never changes the value of an option already saved', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const uid = uidOf(start, 'jours');
    const state = run(
      start,
      { type: 'optionLabel', uid, index: 0, label: 'Lundi matin' },
      { type: 'addOption', uid, label: 'Option 3' },
      { type: 'optionLabel', uid, index: 2, label: 'Mercredi' },
      { type: 'moveOption', uid, index: 2, delta: -1 },
    );
    expect(optionsOf(get(state, 'jours'))).toEqual([
      { label: 'Lundi matin', value: 'lundi', shortcut: 'l' },
      { label: 'Mercredi', value: 'mercredi' },
      { label: 'Mardi', value: 'mardi', shortcut: '' },
    ]);
  });

  it('edits the options of a list, a single choice and a ranking', () => {
    for (const kind of ['select', 'radio', 'listeClassable']) {
      const state = run(empty(), add(kind, 'a'), { type: 'optionLabel', uid: 'a', index: 0, label: 'Paris' }, { type: 'removeOption', uid: 'a', index: 1 });
      expect(optionsOf(currentList(state)[0]).map((option) => option.label), kind).toEqual(['Paris']);
    }
  });

  it('leaves options coming from elsewhere alone', () => {
    const remote = { type: 'select', key: 's', input: true, dataSrc: 'url', data: { url: 'https://example.com/zztest' } };
    const start = initEditor({ display: 'form', components: [remote] });
    expect(optionsOf(remote)).toBeNull();
    expect(run(start, { type: 'addOption', uid: start.uids[0][0], label: 'x' })).toBe(start);
  });
});

describe('display conditions', () => {
  it('reads both notations and keeps the one in place when writing', () => {
    const legacy = { conditional: { show: 'true', when: 'a', eq: 'x', json: '' } };
    expect(readCondition(legacy)).toEqual({ kind: 'simple', condition: { when: 'a', eq: 'x', negate: false } });
    expect(writeCondition(legacy, { when: 'b', eq: 'y', negate: true }).conditional).toEqual({ show: false, when: 'b', eq: 'y', json: '' });

    const recent = { conditional: { show: true, conjunction: 'all', conditions: [{ component: 'a', operator: 'isNotEqual', value: 'x' }] } };
    expect(readCondition(recent)).toEqual({ kind: 'simple', condition: { when: 'a', eq: 'x', negate: true } });
    expect(writeCondition(recent, { when: 'b', eq: 'y', negate: false }).conditional).toEqual({
      show: true, conjunction: 'all', conditions: [{ component: 'b', operator: 'isEqual', value: 'y' }],
    });
    expect(writeCondition(recent, null)).not.toHaveProperty('conditional');
  });

  it('never reads code or several rules as a simple condition', () => {
    const advanced = [
      { customConditional: 'show = data.a' },
      { conditional: { json: { '==': [1, 1] } } },
      { conditional: { show: true, conjunction: 'any', conditions: [{ component: 'a', operator: 'isEqual', value: 1 }, {}] } },
      { conditional: { show: true, conjunction: 'all', conditions: [{ component: 'a', operator: 'greaterThan', value: 1 }] } },
    ];
    for (const component of advanced) expect(readCondition(component).kind).toBe('advanced');
    for (const component of [{}, { conditional: { show: null, when: null, eq: '', json: '' } }, { conditional: {} }]) {
      expect(readCondition(component).kind).toBe('none');
    }
  });

  it('evaluates like the server', () => {
    const is = (eq, negate = false) => ({ when: 'a', eq, negate });
    expect(conditionMet(is('x'), { a: 'x' })).toBe(true);
    expect(conditionMet(is('x', true), {})).toBe(true);
    expect(conditionMet(is('true'), { a: true })).toBe(true);
    expect(conditionMet(is('lundi'), { a: { lundi: true } })).toBe(true);
    expect(conditionMet(is('lundi'), { a: { lundi: false } })).toBe(false);
  });

  it('follows the renamed key and value of a field not saved yet', () => {
    const condition = { when: 'choixUnique', eq: 'option1', negate: false };
    const state = run(
      empty(), add('radio', 'r'), add('textfield', 'x'),
      { type: 'patch', uid: 'x', patch: (component) => writeCondition(component, condition) },
      { type: 'label', uid: 'r', label: 'Ville' },
      { type: 'optionLabel', uid: 'r', index: 0, label: 'Paris' },
    );
    expect(readCondition(get(state, 'texteCourt')).condition).toEqual({ when: 'ville', eq: 'paris', negate: false });
  });

  it('removes the simple conditions of a deleted field, and reports the locked ones', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const impact = removalImpact(start, uidOf(start, 'accord'));
    expect(impact.simple.map((component) => component.key)).toEqual(['jours', 'motif']);
    expect(impact.locked.map((component) => component.key)).toEqual(['total']);

    const state = run(start, { type: 'remove', uid: uidOf(start, 'accord') });
    expect(readCondition(get(state, 'motif')).kind).toBe('none');
    expect(readCondition(get(state, 'jours')).kind).toBe('none');
    expect(get(state, 'total')).toBe(SAMPLE_SCHEMA.components[7]);
  });

  describe('deleting a layout or an option', () => {
    const choice = {
      key: 'choix', type: 'radio', input: true, label: 'Choix',
      values: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }],
    };
    const inside = { key: 'interne', type: 'textfield', input: true, label: 'Interne', conditional: { show: true, when: 'choix', eq: 'a' } };
    const columns = { key: 'colonnes', type: 'columns', input: false, columns: [{ width: 6, components: [choice, inside] }, { width: 6, components: [] }] };
    const field = (key, extra) => ({ key, type: 'textfield', input: true, label: key, ...extra });
    const shownIf = (eq, show = true) => ({ conditional: { show, when: 'choix', eq } });
    const names = ({ simple, locked }) => [simple, locked].map((items) => items.map((component) => component.key));

    it('counts the fields a layout holds, not the conditions which leave with it', () => {
      const detail = field('detail', { ...shownIf('a'), validate: { required: true } });
      const start = initEditor({ display: 'form', components: [columns, detail] });
      const uid = uidOf(start, 'colonnes');
      expect(names(removalImpact(start, uid))).toEqual([['detail'], []]);
      const state = run(start, { type: 'remove', uid });
      expect(currentList(state)).toEqual([field('detail', { validate: { required: true } })]);
      expect(run(state, { type: 'undo' }).schema).toBe(start.schema);
    });

    it('reports what cannot be fixed here once, whatever reads the fields of the layout', () => {
      const components = [
        columns,
        field('calcul', { calculateValue: 'value = data.choix + data.interne' }),
        field('logique', { logic: [{ trigger: { type: 'simple', simple: { show: true, when: 'choix', eq: 'a' } }, actions: [] }] }),
        // A removable condition does not hide a calculation on the same field.
        field('deux', { ...shownIf('a'), calculateValue: 'value = data.choix' }),
        field('chemin', { conditional: { show: true, when: 'colonnes.choix', eq: 'a' } }),
        { key: 'panneau', type: 'panel', input: false, components: [field('profond', shownIf('a'))] },
      ];
      const start = initEditor({ display: 'form', components });
      expect(names(removalImpact(start, uidOf(start, 'colonnes')))).toEqual([[], ['calcul', 'logique', 'deux', 'chemin', 'profond']]);
    });

    it('removes the conditions on a deleted option, in both directions, and only those', () => {
      const start = initEditor({ display: 'form', components: [choice, field('siA', shownIf('a')), field('saufA', shownIf('a', false)), field('siB', shownIf('b'))] });
      const uid = uidOf(start, 'choix');
      expect(names(optionRemovalImpact(start, uid, 0))).toEqual([['siA', 'saufA'], []]);
      const state = run(start, { type: 'removeOption', uid, index: 0 });
      expect(readCondition(get(state, 'siA')).kind).toBe('none');
      expect(readCondition(get(state, 'saufA')).kind).toBe('none');
      expect(get(state, 'siB')).toBe(start.schema.components[3]);
      expect(run(state, { type: 'undo' }).schema).toBe(start.schema);
      expect(run(start, { type: 'removeOption', uid, index: 9 })).toBe(start);
    });

    it('reports the locked elements which use a deleted option', () => {
      const components = [
        choice,
        field('codeA', { customConditional: "show = data.choix === 'a'" }),
        field('codeB', { customConditional: "show = data.choix === 'b'" }),
        { key: 'panneau', type: 'panel', input: false, components: [field('profondA', shownIf('a')), field('profondB', shownIf('b'))] },
      ];
      const start = initEditor({ display: 'form', components });
      expect(names(optionRemovalImpact(start, uidOf(start, 'choix'), 0))).toEqual([[], ['codeA', 'profondA']]);
    });

    it('keeps the conditions when another option gives the same answer', () => {
      const twice = { ...choice, values: [...choice.values, { label: 'A bis', value: 'a' }] };
      const start = initEditor({ display: 'form', components: [twice, field('siA', shownIf('a'))] });
      const uid = uidOf(start, 'choix');
      expect(names(optionRemovalImpact(start, uid, 0))).toEqual([[], []]);
      expect(get(run(start, { type: 'removeOption', uid, index: 0 }), 'siA')).toBe(start.schema.components[1]);
    });
  });

  it('does not offer a source which would make two fields hide each other', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const sources = (key) => conditionSources(start.schema, get(start, key)).map((component) => component.key);
    expect(sources('accord')).toEqual(['nom', 'total']);
    expect(sources('motif')).toEqual(['nom', 'accord', 'jours', 'total']);
  });
});

describe('texts', () => {
  it('escapes what is typed, so a text never becomes HTML', () => {
    const typed = '<img src=x onerror=alert(1)>\n\nA & B';
    expect(paragraphHtml(typed)).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p><p>A &amp; B</p>');
    expect(paragraphText(paragraphHtml(typed))).toBe(typed);
    const heading = withContentText(createField('heading', t), '<b>x</b>');
    expect(heading.content).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(contentText(heading)).toBe('<b>x</b>');
  });

  it('refuses to edit formatting it would lose', () => {
    expect(headingText('Un <em>mot</em>')).toBeNull();
    expect(contentText(SAMPLE_SCHEMA.components[1])).toBeNull();
    expect(capabilities(SAMPLE_SCHEMA.components[1]).content).toBe(false);
    expect(contentText(SAMPLE_SCHEMA.components[0])).toBe('Votre inscription & vos choix');
    expect(capabilities({ type: 'textfield', key: 'x', label: 'Nom <b>complet</b>' }).label).toBe(false);
  });

  it('shows formatted contents and unknown types as plain text', () => {
    expect(titleOf(SAMPLE_SCHEMA.components[1])).toBe('Lisez le règlement avant.');
    // "heading" is a kind of this editor, not a Formio type: such a component is unknown.
    expect(kindOf({ type: 'heading', key: 'x' })).toBeNull();
  });

  it('starts the preview from the default answers', () => {
    expect(initialValues(SAMPLE_SCHEMA)).toEqual({ accord: false });
    expect(initialValues({ components: [{ type: 'textfield', key: 'a', defaultValue: 'x' }, { type: 'checkbox', key: 'b' }] })).toEqual({ a: 'x', b: false });
  });

  it('sets the required flag without dropping the other rules', () => {
    expect(withRequired(SAMPLE_SCHEMA.components[2], false).validate).toEqual({ ...SAMPLE_SCHEMA.components[2].validate, required: false });
  });
});

describe('steps', () => {
  it('edits one step at a time and keeps what is outside', () => {
    const start = initEditor(WIZARD_SCHEMA);
    expect(pagesOf(WIZARD_SCHEMA).map((page) => page.title)).toEqual(['Vous', 'Votre demande']);
    const state = run(start, { type: 'page', page: 1 }, add('email', 'a'));
    expect(state.schema.components[0]).toBe(WIZARD_SCHEMA.components[0]);
    expect(state.schema.components[1]).toBe(WIZARD_SCHEMA.components[1]);
    expect(state.schema.components[2]).toMatchObject({ key: 'page2', title: 'Votre demande' });
    expect(state.schema.components[2].components).toHaveLength(5);
    expect(canBeSubmitted(WIZARD_SCHEMA)).toBe(true);
    expect(canBeSubmitted({ display: 'form', components: [] })).toBe(false);
  });

  it('adds nothing to a wizard without steps', () => {
    const start = initEditor({ display: 'wizard', components: [] });
    expect(run(start, add('email', 'a'))).toBe(start);
  });
});

describe('drop position', () => {
  const zone = { left: 100, right: 500, top: 0, bottom: 300 };
  const items = [0, 100, 200].map((top) => ({ left: 100, right: 500, top, bottom: top + 90 }));

  it('uses the middle of each field', () => {
    expect(dropIndex({ x: 300, y: 10 }, zone, items)).toBe(0);
    expect(dropIndex({ x: 300, y: 60 }, zone, items)).toBe(1);
    expect(dropIndex({ x: 300, y: 290 }, zone, items)).toBe(3);
    expect(dropIndex({ x: 300, y: 50 }, zone, [])).toBe(0);
  });

  it('cancels outside the form', () => {
    expect(dropIndex({ x: 20, y: 60 }, zone, items)).toBeNull();
    expect(dropIndex({ x: 300, y: 400 }, zone, items)).toBeNull();
  });

  it('scrolls near the edges only', () => {
    const view = { top: 0, bottom: 600 };
    expect(scrollStep(5, view)).toBeLessThan(0);
    expect(scrollStep(300, view)).toBe(0);
    expect(scrollStep(598, view)).toBeGreaterThan(0);
  });
});

describe('library widgets', () => {
  const library = readLibrary(SAMPLE_LIBRARY);
  const [counter, consent, banner, old] = library;

  it('reads what an instance lists, and ignores what an older one gives', () => {
    expect(library.map(({ id, active, isStatic, once }) => [id, active, isStatic, once])).toEqual([
      ['zztest.compteur', true, false, false],
      ['zztest.accord', true, false, true],
      ['zztest.banniere', true, true, false],
      ['zztest.ancien', false, false, false],
    ]);
    for (const list of [undefined, null, {}, 'x', [], [null, 3, { type: 'adresse', extra: false }, { type: 'widgetBibliotheque' }]]) {
      expect(readLibrary(list)).toEqual([]);
    }
  });

  it('completes an entry with missing or unknown properties', () => {
    const [widget] = readLibrary([
      { type: 'widgetBibliotheque', id: 'zztest.nu', settings: [null, { key: 'x', type: 'futur', label: 'X' }, { key: 'y', type: 'select', label: 'Y' }, { key: 'z', type: 'string', label: 'Z' }] },
    ]);
    expect(widget).toMatchObject({ label: 'zztest.nu', defaultLabel: 'zztest.nu', active: true, isStatic: false, required: false, once: false });
    expect(widget.settings.map(({ key }) => key)).toEqual(['z']);
    expect(widget.hosts).toEqual([]);
    expect(readLibrary([{ type: 'widgetBibliotheque', id: 'zztest.nu', hosts: ['api.zztest.example', 3, ''] }])[0].hosts).toEqual(['api.zztest.example']);
  });

  it('creates the field of a widget, without a version', () => {
    expect(createField(libraryKind('zztest.compteur'), t, library)).toEqual({
      type: 'widgetBibliotheque',
      key: 'votreScore',
      label: 'Votre score',
      hideLabel: false,
      input: true,
      validate: { required: true },
      trameformsWidget: { id: 'zztest.compteur' },
      widgetSettings: { mode: 'simple', bonus: 2, titre: 'Points', son: false, teinte: '#336699', fige: 'oui' },
    });
    const display = createLibraryField(banner);
    expect(display).toMatchObject({ input: false, hideLabel: true });
    expect(display).not.toHaveProperty('validate');
    expect(capabilities(display).required).toBe(false);
    expect(capabilities(createLibraryField(counter)).required).toBe(true);
  });

  it('shows a setting when its condition is met, as the server reads the values', () => {
    const field = createLibraryField(counter);
    const shown = (component) => shownSettings(counter, settingValues(counter, component)).map(({ key }) => key);
    expect(shown(field)).toEqual(['mode', 'titre', 'note', 'son', 'teinte']);
    const double = withSetting(field, 'mode', 'double');
    expect(shown(double)).toEqual(['mode', 'bonus', 'titre', 'note', 'son', 'teinte']);
    expect(field.widgetSettings.mode).toBe('simple');
    // A value the server would refuse gives way to the default one; so does a removed one.
    expect(settingValues(counter, withSetting(double, 'mode', 'inconnu')).mode).toBe('simple');
    expect(withSetting(double, 'bonus', undefined).widgetSettings).not.toHaveProperty('bonus');
    expect(settingValues(counter, withSetting(double, 'bonus', undefined)).bonus).toBe(2);
    expect(settingValues(counter, withSetting(field, 'fige', 'non')).fige).toBe('oui');
  });

  it('knows when a widget can no longer be added, at any depth', () => {
    const form = (...components) => ({ display: 'form', components });
    const field = createLibraryField(consent);
    expect(isExhausted(consent, form())).toBe(false);
    expect(isExhausted(consent, form({ type: 'columns', key: 'c', columns: [{ components: [field] }] }))).toBe(true);
    expect(isExhausted(counter, form(createLibraryField(counter)))).toBe(false);
  });

  it('keeps an unknown widget, and a reference it cannot read, as they are', () => {
    const unknown = { type: 'widgetBibliotheque', key: 'w', trameformsWidget: { id: 'zztest.parti', version: '3.0.0' }, widgetSettings: { a: 1 } };
    expect(widgetOf(unknown, library)).toBeUndefined();
    expect(kindOf(unknown)).toBe('widgetBibliotheque');
    expect(kindOf({ type: 'widgetBibliotheque', key: 'w' })).toBeNull();
    expect(widgetOf({ type: 'widgetBibliotheque', key: 'w', trameformsWidget: { id: old.id } }, library)).toBe(old);
  });

  it('never takes the settings of a widget for fields', () => {
    const seen = [];
    eachComponent({ components: [{ type: 'widgetBibliotheque', key: 'w', widgetSettings: { liste: { type: 'textfield', key: 'faux' } } }] }, (component) => seen.push(component.key));
    expect(seen).toEqual(['w']);
  });
});

describe('reusable model', () => {
  // These tests run in Node, without a DOM: the model must stay usable by another host.
  it('imports nothing but itself', () => {
    const folder = new URL('../src/model/', import.meta.url);
    for (const file of readdirSync(folder)) {
      const imports = [...readFileSync(new URL(file, folder), 'utf8').matchAll(/^import [^;]*? from '([^']+)';$/gm)].map((match) => match[1]);
      expect(imports.filter((from) => !/^\.\/\w+\.js$/.test(from)), file).toEqual([]);
    }
  });
});

describe('languages and bundle', () => {
  const flat = (node, path = '') =>
    Object.entries(node).flatMap(([key, value]) => (typeof value === 'string' ? [[path + key, value]] : flat(value, `${path}${key}.`)));

  it('has the same keys and parameters in English and French', () => {
    const params = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    const french = new Map(flat(fr));
    expect([...french.keys()]).toEqual(flat(en).map(([key]) => key));
    for (const [key, text] of flat(en)) expect(params(french.get(key)), key).toBe(params(text));
  });

  it('uses only keys that exist, and all of them', () => {
    const root = new URL('../src/', import.meta.url);
    const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.jsx?$/.test(file))
      .map((file) => readFileSync(new URL(file, root), 'utf8'))
      .join('\n');
    const known = new Set(flat(en).map(([key]) => key));
    const used = [...sources.matchAll(/'((?:nav|page|editor|palette|fields|defaults|canvas|announce|settings|preview|errors)\.\w+)'/g)].map((m) => m[1]).filter((key) => key !== 'nav.item');
    expect(used.filter((key) => !known.has(key))).toEqual([]);
    const dynamic = /^(errors|fields|palette)\.|^editor\.state|^preview\.(day|month|year)$/;
    expect([...known].filter((key) => !used.includes(key) && !dynamic.test(key))).toEqual([]);
  });

  it('ships an up-to-date bundle, importing only what Timon provides', async () => {
    const shipped = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
    expect(shipped === (await bundleClient()), 'run "npm run build"').toBe(true);
    const imports = [...shipped.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
    expect(new Set(imports)).toEqual(new Set(['react', 'react-dom', '@timon/ui']));
    expect(shipped).not.toMatch(/dangerouslySetInnerHTML|innerHTML|new Function|\beval\(/);
  });
});
