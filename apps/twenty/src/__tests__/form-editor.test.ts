import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  canBeSubmitted, conditionSources, currentList, editorReducer, endIndex, initEditor, isDirty, newUid,
  optionRemovalImpact, pagesOf, removalImpact, withRequired, type EditorAction, type EditorState,
} from 'src/lib/form-editor/editor';
import { capabilities, contentText, createField, kindOf, optionsOf, PALETTE, titleOf, withContentText } from 'src/lib/form-editor/fields';
import {
  camelKey, conditionMet, hasAdvancedSettings, headingText, initialValues, paragraphHtml, paragraphText,
  readCondition, writeCondition, type Component, type Schema, type Translate,
} from 'src/lib/form-editor/schema';

// Modèle de l'éditeur visuel, porté depuis le plugin Timon (ca047e80) : logique pure, sans DOM
// ni réseau. Ces tests garantissent la règle « aucune perte » : un schéma intact est renvoyé à
// l'identique, les composants et propriétés inconnus sont conservés par référence, et chaque
// action a un équivalent clavier (les actions du reducer sont celles des boutons de l'interface).

/** Traducteur d'essai : descripteur source + interpolation {param}. */
const t: Translate = (descriptor, values = {}) => descriptor.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));

/** Un formulaire tel que l'éditeur Trameforms peut le laisser (données ZZTEST) : mises en page,
 *  composant inconnu, code, les deux notations de condition simple, propriétés inconnues. */
type RootSchema = Schema & { components: Component[] };
const SAMPLE_SCHEMA: RootSchema = {
  display: 'form',
  presentation: 'une-question',
  futureProperty: { kept: [1, null, { deep: true }] },
  components: [
    { key: 'head1', type: 'htmlelement', input: false, tag: 'h2', content: 'Votre inscription &amp; vos choix' },
    { key: 'intro', type: 'content', input: false, html: '<p>Lisez le <a href="https://example.com/zztest">règlement</a> <strong>avant</strong>.</p>' },
    {
      key: 'nom',
      type: 'textfield',
      input: true,
      label: 'Nom',
      id: 'e1abc',
      unknownSetting: 'zz',
      validate: { required: true, maxLength: 80, custom: "valid = input !== 'x' ? true : 'Non';" },
      properties: { jotformQid: '3', jotformType: 'control_textbox' },
    },
    { key: 'accord', type: 'checkbox', input: true, label: 'J’accepte le règlement', defaultValue: false },
    {
      key: 'jours',
      type: 'selectboxes',
      input: true,
      label: 'Jours de présence',
      values: [
        { label: 'Lundi', value: 'lundi', shortcut: 'l' },
        { label: 'Mardi', value: 'mardi', shortcut: '' },
      ],
      conditional: { show: true, conjunction: 'all', conditions: [{ component: 'accord', operator: 'isEqual', value: 'true' }] },
    },
    {
      key: 'coordonnees',
      type: 'panel',
      input: false,
      title: 'Coordonnées',
      collapsible: true,
      components: [
        { key: 'ville', type: 'textfield', input: true, label: 'Ville' },
        {
          key: 'cols',
          type: 'columns',
          input: false,
          columns: [
            { width: 6, components: [{ key: 'tel', type: 'phoneNumber', input: true, label: 'Téléphone' }] },
            { width: 6, components: [{ key: 'mail', type: 'email', input: true, label: 'E-mail' }] },
          ],
        },
      ],
    },
    { key: 'note', type: 'zzFutureWidget', input: true, label: 'Note', scale: { min: 0, max: 10 } },
    {
      key: 'total',
      type: 'number',
      input: true,
      label: 'Total',
      calculateValue: 'value = data.nom ? 1 : 0;',
      logic: [{ name: 'zz', trigger: { type: 'javascript', javascript: 'result = data.accord' }, actions: [] }],
    },
    {
      key: 'motif',
      type: 'textarea',
      input: true,
      label: 'Motif',
      conditional: { show: 'true', when: 'accord', eq: 'false', json: '' },
      customConditional: '',
    },
    { key: 'submit', type: 'button', action: 'submit', label: 'Envoyer', input: true, disableOnInvalid: true },
  ],
};

/** Le même contenu, en deux étapes. */
const WIZARD_SCHEMA: RootSchema = {
  display: 'wizard',
  components: [
    { key: 'page1', type: 'panel', title: 'Vous', input: false, breadcrumb: 'default', components: SAMPLE_SCHEMA.components.slice(0, 5) },
    { key: 'orphan', type: 'textfield', input: true, label: 'Hors étape' },
    { key: 'page2', type: 'panel', title: 'Votre demande', input: false, components: SAMPLE_SCHEMA.components.slice(5, 9) },
  ],
};

const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, state);
const keys = (state: EditorState) => currentList(state).map((component) => component.key);
const uidOf = (state: EditorState, key: string) => state.uids[state.page][keys(state).indexOf(key)];
const get = (state: EditorState, key: string) => currentList(state).find((component) => component.key === key);
const add = (kind: string, uid: string, index?: number): EditorAction => ({ type: 'add', component: createField(kind, t), uid, index });
const empty = () => initEditor({ display: 'form', components: [createField('submit', t)] });

describe('aller-retour (aucune perte)', () => {
  it("renvoie le même schéma à l'identique quand rien n'a été modifié", () => {
    for (const schema of [SAMPLE_SCHEMA, WIZARD_SCHEMA]) {
      const before = JSON.stringify(schema);
      const state = run(initEditor(schema), { type: 'select', uid: 'c1' }, { type: 'select', uid: null });
      expect(state.schema).toBe(schema);
      expect(JSON.stringify(state.schema)).toBe(before);
      expect(isDirty(state)).toBe(false);
    }
  });

  it("change une propriété et garde tout le reste, parts inconnues incluses", () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const state = run(start, { type: 'label', uid: uidOf(start, 'nom'), label: 'Nom de famille' });
    const expected = structuredClone(SAMPLE_SCHEMA);
    expected.components[2].label = 'Nom de famille';
    expect(state.schema).toEqual(expected);
    // Les composants intacts ne sont même pas copiés.
    state.schema.components!.forEach((component, i) => {
      if (i !== 2) expect(component).toBe(SAMPLE_SCHEMA.components[i]);
    });
  });

  it("garde chaque composant d'origine à travers déplacements, ajouts, suppressions et annulations", () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const steps: EditorAction[] = [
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
    const undone = run(edited, ...steps.map(() => ({ type: 'undo' }) as EditorAction));
    expect(undone.schema).toBe(SAMPLE_SCHEMA);
    expect(isDirty(undone)).toBe(false);
  });

  it('ne mute jamais le schéma reçu', () => {
    const frozen = structuredClone(SAMPLE_SCHEMA);
    const freeze = (node: unknown): void => {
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

  it('tolère des composants malformés', () => {
    const schema = { display: 'form', components: [null, 'x', { type: 'select', key: 's', data: 'oops' }, { key: 'k' }] } as unknown as RootSchema;
    const state = initEditor(schema);
    expect(currentList(state).map(kindOf)).toEqual([null, null, 'select', null]);
    expect(run(state, { type: 'moveBy', uid: state.uids[0][0], delta: 1 }).schema.components).toEqual([
      'x', null, schema.components[2], schema.components[3],
    ]);
  });

  it("signale les composants inconnus sans les modifier (kindOf null, conservés par référence)", () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const unknown = get(start, 'note')!;
    expect(kindOf(unknown)).toBeNull();
    const state = run(start, { type: 'label', uid: uidOf(start, 'nom'), label: 'Nom' });
    expect(get(state, 'note')).toBe(unknown);
    // Le panneau de réglages ne propose rien sur un inconnu : tout part à Trameforms.
    expect(Object.values(capabilities(unknown)).some(Boolean)).toBe(false);
  });
});

describe('nouveaux champs', () => {
  it('crée un composant Formio valide pour chaque entrée de palette', () => {
    for (const { kind } of PALETTE) {
      const field = createField(kind, t);
      expect(kindOf(field), kind).toBe(kind);
      expect(field.key, kind).toMatch(/^[a-z][A-Za-z0-9]*$/);
      expect(hasAdvancedSettings(field), kind).toBe(false);
      expect(Object.values(capabilities(field)).some(Boolean), kind).toBe(true);
    }
  });

  it("insère avant le bouton d'envoi, ou sous le champ choisi", () => {
    let state = run(empty(), add('textfield', 'a'), { type: 'select', uid: null }, add('email', 'b'));
    expect(keys(state)).toEqual(['shortText', 'email', 'submit']);
    state = run(state, { type: 'select', uid: 'a' }, add('number', 'c'));
    expect(keys(state)).toEqual(['shortText', 'number', 'email', 'submit']);
    expect(state.selected).toBe('c');
    state = run(state, { type: 'select', uid: state.uids[0][3] }, add('date', 'd'));
    expect(keys(state).at(-1)).toBe('submit');
  });

  it('donne des clés uniques, qui suivent le libellé jusqu’au premier enregistrement seulement', () => {
    let state = run(empty(), add('textfield', 'a'), add('textfield', 'b'));
    expect(keys(state)).toEqual(['shortText', 'shortText2', 'submit']);
    state = run(state, { type: 'label', uid: 'a', label: 'Prénom d’usage' });
    expect(get(state, 'prenomDUsage')?.label).toBe('Prénom d’usage');
    state = run(state, { type: 'saved', sent: state.schema }, { type: 'label', uid: 'a', label: 'Autre' });
    expect(get(state, 'prenomDUsage')?.label).toBe('Autre');
    expect(keys(state)).toContain('prenomDUsage');
  });

  it('duplique sans id ni repère Jotform, avec une clé unique', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const state = run(start, { type: 'duplicate', uid: uidOf(start, 'nom'), newUid: 'copy1', label: 'Nom (copie)' });
    const copy = currentList(state)[3];
    expect(copy.key).not.toBe('nom');
    expect(copy.id).toBeUndefined();
    expect(copy.properties?.jotformQid).toBeUndefined();
    expect(copy.label).toBe('Nom (copie)');
    expect(copy.unknownSetting).toBe('zz');
  });
});

describe('conditions simples', () => {
  it('lit les deux notations et réécrit dans la notation présente', () => {
    const [jour] = [get(initEditor(SAMPLE_SCHEMA), 'jours')!];
    expect(readCondition(jour)).toEqual({ kind: 'simple', condition: { when: 'accord', eq: 'true', negate: false } });
    const rewritten = writeCondition(jour, { when: 'accord', eq: 'false', negate: true });
    expect(rewritten.conditional.conditions[0]).toMatchObject({ component: 'accord', operator: 'isNotEqual', value: 'false' });
    const [motif] = [get(initEditor(SAMPLE_SCHEMA), 'motif')!];
    expect(readCondition(motif)).toEqual({ kind: 'simple', condition: { when: 'accord', eq: 'false', negate: false } });
    expect(writeCondition(motif, null).conditional).toBeUndefined();
  });

  it('laisse les conditions avancées (code, plusieurs règles) intactes et les signale', () => {
    const coded = { key: 'a', type: 'textfield', input: true, customConditional: 'show = true;' };
    expect(readCondition(coded).kind).toBe('advanced');
    expect(hasAdvancedSettings(coded)).toBe(true);
    const multi = { key: 'b', type: 'textfield', input: true, conditional: { show: true, conjunction: 'all', conditions: [{ component: 'x', operator: 'isEqual', value: '1' }, { component: 'y', operator: 'isEqual', value: '2' }] } };
    expect(readCondition(multi).kind).toBe('advanced');
    expect(writeCondition(multi, null)).toEqual(multi);
  });

  it("supprime une field en réécrivant les conditions simples qui en dépendent, sans casser les verrouillées", () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const impact = removalImpact(start, uidOf(start, 'accord'));
    expect(impact.simple.map((component) => component.key).sort()).toEqual(['jours', 'motif']);
    expect(impact.locked.map((component) => component.key)).toEqual(['total']);
    const state = run(start, { type: 'remove', uid: uidOf(start, 'accord') });
    expect(readCondition(get(state, 'jours')!).kind).toBe('none');
    expect(readCondition(get(state, 'motif')!).kind).toBe('none');
    // Le code de `total` (calculateValue, logic) n'est pas touché.
    expect(get(state, 'total')?.calculateValue).toBe('value = data.nom ? 1 : 0;');
  });

  it('propose comme sources de condition les champs comparables qui ne dépendent pas de lui', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const motif = get(start, 'motif')!;
    const sources = conditionSources(start.schema, motif).map((component) => component.key);
    expect(sources).toContain('nom');
    expect(sources).toContain('accord');
    expect(sources).toContain('jours');
    expect(sources).toContain('total');
    expect(sources).not.toContain('motif'); // soi-même
    expect(sources).not.toContain('note'); // inconnu, non comparable
    expect(sources).not.toContain('submit'); // bouton
    // Un champ qui dépend de motif serait exclu (ils se cacheraient l'un l'autre).
    const dependent = { key: 'depend', type: 'textfield', input: true, label: 'Dépend', conditional: { show: true, when: 'motif', eq: 'x' } };
    const schema = { display: 'form', components: [...SAMPLE_SCHEMA.components, dependent] };
    expect(conditionSources(schema, get(initEditor(schema), 'motif')!).map((component) => component.key)).not.toContain('depend');
  });

  it('évalue une condition simple comme le serveur, sans exécuter le schéma', () => {
    expect(conditionMet({ when: 'accord', eq: 'true', negate: false }, { accord: true })).toBe(true);
    expect(conditionMet({ when: 'accord', eq: 'true', negate: false }, { accord: false })).toBe(false);
    expect(conditionMet({ when: 'jours', eq: 'lundi', negate: false }, { jours: ['lundi', 'mardi'] })).toBe(true);
    expect(conditionMet({ when: 'choix', eq: 'a', negate: true }, { choix: { a: true } })).toBe(false);
  });
});

describe('options des champs à choix', () => {
  it('ajoute, renomme, déplace et retire une option', () => {
    const start = run(empty(), add('select', 's'));
    const uid = 's';
    const labels = (state: EditorState) => optionsOf(currentList(state)[0])?.map((option) => option.label);
    expect(labels(start)).toEqual(['Option 1', 'Option 2']);
    let state = run(start, { type: 'addOption', uid, label: 'Troisième' });
    expect(labels(state)).toEqual(['Option 1', 'Option 2', 'Troisième']);
    // Champ jamais enregistré : la valeur suit le libellé.
    state = run(state, { type: 'optionLabel', uid, index: 0, label: 'Première' });
    expect(optionsOf(currentList(state)[0])?.[0]).toMatchObject({ label: 'Première', value: 'premiere' });
    state = run(state, { type: 'moveOption', uid, index: 2, delta: -1 });
    expect(labels(state)).toEqual(['Première', 'Troisième', 'Option 2']);
    state = run(state, { type: 'removeOption', uid, index: 1 });
    expect(labels(state)).toEqual(['Première', 'Option 2']);
  });

  it('ne change jamais la valeur d’une option déjà enregistrée', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const uid = uidOf(start, 'jours');
    const state = run(start, { type: 'saved', sent: start.schema }, { type: 'optionLabel', uid, index: 0, label: 'Lundi matin' });
    const options = optionsOf(get(state, 'jours')!)!;
    expect(options[0]).toMatchObject({ label: 'Lundi matin', value: 'lundi' });
    expect(options[0].shortcut).toBe('l');
  });

  it("signale qui dépend d'une option avant sa suppression", () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const impact = optionRemovalImpact(start, uidOf(start, 'jours'), 0);
    expect(impact.locked.length + impact.simple.length).toBe(0);
  });

  it('laisse les options qui viennent du code à Trameforms (optionsOf null)', () => {
    const fromCode = { key: 's', type: 'select', input: true, dataSrc: 'url', data: { url: 'https://example.com/zztest' } };
    expect(optionsOf(fromCode)).toBeNull();
    expect(capabilities(fromCode).options).toBe(false);
  });
});

describe('pages et envoi', () => {
  it('liste les étapes d’un assistant et ignore les champs hors étape', () => {
    const pages = pagesOf(WIZARD_SCHEMA);
    expect(pages).toHaveLength(2);
    expect(pages.map((page) => page.title)).toEqual(['Vous', 'Votre demande']);
    const start = initEditor(WIZARD_SCHEMA);
    expect(currentList(start).map((component) => component.key)).not.toContain('orphan');
    const state = run(start, { type: 'page', page: 1 }, add('email', 'a'));
    expect(currentList(state).map((component) => component.key)).toContain('email');
    expect(pagesOf(state.schema)[0].components.map((component) => component.key)).not.toContain('email');
  });

  it("n'ajoute rien à un assistant sans étape", () => {
    const start = initEditor({ display: 'wizard', components: [] });
    expect(run(start, add('email', 'a'))).toBe(start);
  });

  it('sait si le formulaire peut être envoyé', () => {
    expect(canBeSubmitted(SAMPLE_SCHEMA)).toBe(true);
    expect(canBeSubmitted(WIZARD_SCHEMA)).toBe(true);
    expect(canBeSubmitted({ display: 'form', components: [] })).toBe(false);
  });

  it("place la fin de liste avant le bouton d'envoi", () => {
    const list = currentList(initEditor(SAMPLE_SCHEMA));
    expect(endIndex(list)).toBe(list.length - 1);
    expect(kindOf(list[endIndex(list)])).toBe('submit');
  });
});

describe('texte brut ↔ HTML', () => {
  it('fait l’aller-retour titre et paragraphe, et refuse la mise en forme riche', () => {
    expect(headingText('Titre &amp; choix')).toBe('Titre & choix');
    expect(headingText('<h2>Titre</h2>')).toBeNull();
    expect(paragraphText(paragraphHtml('Ligne 1\nLigne 2\n\nParagraphe 2'))).toBe('Ligne 1\nLigne 2\n\nParagraphe 2');
    expect(paragraphText('<p>Lisez le <a href="https://example.com">règlement</a>.</p>')).toBeNull();
    const heading = { type: 'htmlelement', tag: 'h2', content: 'Titre' };
    expect(contentText(heading)).toBe('Titre');
    expect(withContentText(heading, 'Nouveau').content).toBe('Nouveau');
  });

  it('camelKey suit la convention de l’éditeur Trameforms', () => {
    expect(camelKey('Date d’arrivée')).toBe('dateDArrivee');
    expect(camelKey('')).toBe('field');
    expect(camelKey('123 rue')).toBe('n123Rue');
  });

  it('initialValues lit les valeurs par défaut sans exécuter le schéma', () => {
    expect(initialValues(SAMPLE_SCHEMA)).toMatchObject({ accord: false });
  });

  it('titleOf donne toujours du texte brut', () => {
    expect(titleOf(get(initEditor(SAMPLE_SCHEMA), 'intro'))).not.toMatch(/<[^>]+>/);
    expect(titleOf(get(initEditor(SAMPLE_SCHEMA), 'note'))).toBe('Note');
    expect(titleOf(null)).toBe('');
  });
});

describe('required et patch', () => {
  it('pose validate.required sans toucher aux autres règles', () => {
    const start = initEditor(SAMPLE_SCHEMA);
    const nom = get(start, 'nom')!;
    const patched = withRequired(nom, false);
    expect(patched.validate).toMatchObject({ required: false, maxLength: 80 });
    expect(patched.validate.custom).toBe(nom.validate.custom);
  });

  it('annule et rétablit par étapes (une frappe = une étape)', () => {
    const start = run(empty(), add('textfield', 'a'));
    let state = run(start, { type: 'label', uid: 'a', label: 'Nom' }, { type: 'label', uid: 'a', label: 'Nom de' }, { type: 'label', uid: 'a', label: 'Nom de famille' });
    expect(get(state, 'nomDeFamille')?.label).toBe('Nom de famille');
    state = run(state, { type: 'undo' });
    expect(currentList(state)[0].label).toBe('Short text');
    state = run(state, { type: 'redo' });
    expect(get(state, 'nomDeFamille')?.label).toBe('Nom de famille');
  });

  it('adopte la version du serveur après enregistrement si rien n’a changé', () => {
    const start = run(empty(), add('textfield', 'a'));
    const sent = start.schema;
    const stored = structuredClone(sent) as RootSchema;
    stored.components[0].label = 'Libellé ajusté par le serveur';
    const state = run(start, { type: 'saved', sent, stored });
    expect(state.schema).toBe(stored);
    expect(isDirty(state)).toBe(false);
    expect(state.fresh.size).toBe(0);
  });
});

describe('modèle réutilisable', () => {
  // Ces tests tournent dans Node, sans DOM : le modèle doit rester utilisable par un autre hôte.
  it("n'importe que lui-même", () => {
    const folder = new URL('../lib/form-editor/', import.meta.url);
    for (const file of readdirSync(folder)) {
      const imports = [...readFileSync(new URL(file, folder), 'utf8').matchAll(/^import [^;]*? from '([^']+)';$/gm)].map((match) => match[1]);
      expect(imports.filter((from) => !/^\.\//.test(from)), file).toEqual([]);
    }
  });

  it('newUid produit des identités distinctes, jamais écrites dans le schéma', () => {
    expect(newUid()).not.toBe(newUid());
    const state = initEditor(SAMPLE_SCHEMA);
    for (const uid of state.uids.flat()) expect(JSON.stringify(state.schema)).not.toContain(`"${uid}"`);
  });
});

describe('dépôt en fin de liste (défaut 4)', () => {
  const withSubmit = (keys: string[]) => ({
    display: 'form',
    components: [...keys.map((key) => ({ key, type: 'textfield', input: true, label: key })), { key: 'send', type: 'button', action: 'submit', label: 'Send' }],
  });

  it('un ajout dont l’index vise la fin de liste se place avant le bouton d’envoi', () => {
    const state = run(initEditor(withSubmit(['a'])), add('email', 'c9', 2));
    expect(keys(state)).toEqual(['a', 'email', 'send']);
  });

  it('un déplacement vers la fin de liste ne passe pas après le bouton d’envoi', () => {
    const start = initEditor(withSubmit(['a', 'b']));
    const state = run(start, { type: 'move', uid: uidOf(start, 'a'), before: 3 });
    expect(keys(state)).toEqual(['b', 'a', 'send']);
  });

  it('déplacer le bouton d’envoi lui-même reste possible', () => {
    const start = initEditor(withSubmit(['a']));
    const state = run(start, { type: 'move', uid: uidOf(start, 'send'), before: 0 });
    expect(keys(state)).toEqual(['send', 'a']);
  });

  it('sans bouton d’envoi en fin de liste, la fin reste la fin', () => {
    const start = initEditor({ display: 'form', components: [{ key: 'a', type: 'textfield', input: true, label: 'a' }] });
    const state = run(start, add('email', 'c9', 1));
    expect(keys(state)).toEqual(['a', 'email']);
  });
});
