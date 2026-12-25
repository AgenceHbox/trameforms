// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { setConfirm, setLocale } from '@timon/ui';
import { apply as applyHost } from '../lib/index.js';
import { forgetUnsaved } from '../src/ui/EditorView.jsx';
import { FormsPage } from '../src/ui/FormsPage.jsx';
import { createFakeTrameforms } from './fake-trameforms.js';
import { SAMPLE_LIBRARY } from './sample-library.js';
import { SAMPLE_SCHEMA } from './sample-schema.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
/** jsdom has no PointerEvent: the few fields the drag reads. */
class PointerEvent extends MouseEvent {
  constructor(name, { pointerId, isPrimary, pointerType, ...options }) {
    super(name, options);
    Object.assign(this, { pointerId, isPrimary, pointerType });
  }
}
const API_KEY = 'tfk_zztest_page';

/** Page → plugin routes → fake Trameforms: the whole path, without network. */
async function createCtx(fake, { connections, secrets, settings = {} } = {}) {
  const routes = [];
  const register = (method) => (path, handler) =>
    routes.push({ method, handler, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) });
  const user = { id: 'user-1', email: 'zztest@example.com', name: 'ZZTEST', is_superadmin: false };
  await applyHost({
    id: 'trameforms',
    settings: { get: (key) => settings[key] },
    user: () => user,
    connections: {
      registerType: () => {},
      forUser: async () =>
        connections ?? [
          {
            id: 'conn-1',
            type: 'trameforms:instance@1',
            url: 'https://forms.example.com',
            label: 'ZZTEST',
            approval: 'approved',
            enabled: true,
            secrets: ['apiKey'],
            config: {},
            allowPrivateNetwork: false,
            pluginId: 'trameforms',
            revision: 1,
            identity: {},
          },
        ],
      userSecret: async (userId, connectionId, name) => (secrets ?? { 'user-1:conn-1:apiKey': API_KEY })[`${userId}:${connectionId}:${name}`],
    },
    router: () => ({ get: register('GET'), post: register('POST'), put: register('PUT') }),
    fetch: fake.fetch,
    log: { info() {}, warn() {} },
  });
  return {
    navigate: vi.fn(),
    api: async (path, init = {}) => {
      const url = new URL(`/${path}`, 'http://plugin');
      const route = routes.find((item) => item.method === (init.method ?? 'GET') && item.pattern.test(url.pathname));
      let status = 200;
      let body = null;
      const res = { status: (code) => ((status = code), res), json: (value) => ((body = value), res), end: () => res };
      await route.handler(
        { params: route.pattern.exec(url.pathname).groups ?? {}, query: Object.fromEntries(url.searchParams), body: init.body ? JSON.parse(init.body) : undefined },
        res,
      );
      return new Response(JSON.stringify(body), { status });
    },
  };
}

let fake;
let ctx;
let root;
let asked;

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));
const all = (selector) => [...document.querySelectorAll(selector)];
const button = (name) => {
  const found = all('button, a').find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name);
  if (!found) throw new Error(`No button "${name}" among: ${all('button, a').map((item) => item.getAttribute('aria-label') ?? item.textContent).join(' | ')}`);
  return found;
};
const click = async (target) => {
  await act(async () => (typeof target === 'string' ? button(target) : target).click());
  await settle();
};
const control = (label) => {
  const tied = all('label').find((item) => item.textContent.trim() === label);
  return tied ? (document.getElementById(tied.htmlFor) ?? tied.querySelector('input')) : document.querySelector(`[aria-label="${label}"]`);
};
const type = async (element, value) => {
  const prototype = Object.getPrototypeOf(element);
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const press = (element, key, options = {}) =>
  act(async () => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })));
const pointer = (target, name, x, y, options = {}) =>
  act(async () =>
    target.dispatchEvent(new PointerEvent(name, { clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true, pointerType: 'mouse', bubbles: true, cancelable: true, ...options })),
  );

const cards = () => all('.tfx-card-name').map((item) => item.getAttribute('aria-label').replace(/^Réglages de « (.*) »$/, '$1'));
const paletteItem = (kind) => document.querySelector(`.tfx-palette-item[data-kind="${kind}"]`);
const stored = (slug) => fake.state.forms.get(slug);

/** jsdom has no layout: fields are 100 px high, stacked in a zone at x 300–700. */
function fakeLayout() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    const items = all('[data-tfx-item]');
    const at = items.indexOf(this);
    const [top, bottom] = at === -1 ? [0, Math.max(200, items.length * 100)] : [at * 100, at * 100 + 90];
    return /** @type {DOMRect} */ ({ left: 300, right: 700, top, bottom, width: 400, height: bottom - top, x: 300, y: top });
  });
}

async function dragTo(source, y, { x = 500, release = true } = {}) {
  await pointer(source, 'pointerdown', 50, 50);
  await pointer(window, 'pointermove', 60, 60);
  await pointer(window, 'pointermove', x, y);
  if (release) await pointer(window, 'pointerup', x, y);
}

async function createForm(title) {
  await type(control('Titre du formulaire'), title);
  await click('Créer et ajouter des champs');
}

const openSample = async () => {
  fake.state.forms.set('zztest', {
    slug: 'zztest', title: 'ZZTEST', status: 'published', updatedAt: '2026-12-23T10:00:00Z', draft: null, published: { version: 1, schema: SAMPLE_SCHEMA },
  });
  await mount();
  await click('Modifier');
};

async function mount() {
  root = createRoot(document.getElementById('app'));
  await act(async () => root.render(<FormsPage ctx={ctx} />));
  await settle();
}

beforeEach(async () => {
  document.body.innerHTML = '<a id="other" href="/kanban">Kanban</a><div id="app"></div>';
  setLocale('fr');
  asked = [];
  setConfirm(async (request) => {
    asked.push(request);
    return true;
  });
  fake = createFakeTrameforms({ apiKey: API_KEY });
  ctx = await createCtx(fake);
  fakeLayout();
});

afterEach(async () => {
  await act(async () => root.unmount());
  forgetUnsaved();
  vi.restoreAllMocks();
});

describe('building a form', () => {
  it('goes from a title to a published form, by drag and drop, without any JSON', async () => {
    await mount();
    await createForm('ZZTEST Contact');
    expect(cards()).toEqual(['Envoyer']);

    await dragTo(paletteItem('textfield'), 10);
    await dragTo(paletteItem('email'), 110);
    await dragTo(paletteItem('select'), 110);
    expect(cards()).toEqual(['Texte court', 'Liste déroulante', 'E-mail', 'Envoyer']);

    // Reorder: the list to the top.
    await dragTo(all('.tfx-card')[1], 5);
    expect(cards()).toEqual(['Liste déroulante', 'Texte court', 'E-mail', 'Envoyer']);

    await type(control('Libellé'), 'Sujet');
    await type(control('Option 1'), 'Devis');
    await click(control('Réponse obligatoire'));
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.body.textContent).not.toMatch(/json|\{|"type"/i);

    await click('Enregistrer le brouillon');
    expect(stored('zztest-contact').draft.schema.components[0]).toEqual({
      type: 'select', widget: 'html5', key: 'sujet', input: true, label: 'Sujet', validate: { required: true },
      data: { values: [{ label: 'Devis', value: 'devis' }, { label: 'Option 2', value: 'option2' }] },
    });
    expect(stored('zztest-contact').status).toBe('draft');

    await click('Publier');
    expect(asked.at(-1).title).toBe('Publier « ZZTEST Contact » ?');
    expect(stored('zztest-contact').status).toBe('published');
    expect(document.body.textContent).toContain('« ZZTEST Contact » est en ligne.');
    expect(button('Ouvrir la page publique').href).toBe('https://forms.example.com/f/zztest-contact');
  });

  it('offers an extra module only when the instance has it enabled', async () => {
    await mount();
    await createForm('ZZTEST Sans module');
    expect(paletteItem('adresse')).not.toBeNull();
    expect(paletteItem('etablissementScolaire')).toBeNull();
    await act(async () => root.unmount());

    fake.state.extraWidgets = ['etablissementScolaire'];
    await mount();
    await createForm('ZZTEST Avec module');
    expect(paletteItem('etablissementScolaire')).not.toBeNull();
  });

  it('never publishes without an explicit yes', async () => {
    await mount();
    await createForm('ZZTEST Non');
    await click(paletteItem('email'));
    setConfirm(async () => false);
    await click('Publier');
    expect(stored('zztest-non').status).toBe('draft');
    expect(stored('zztest-non').draft.schema.components).toHaveLength(1);
  });

  it('cancels a drag with Escape or outside the form, and a click only adds once', async () => {
    await mount();
    await createForm('ZZTEST Annuler');
    await dragTo(paletteItem('email'), 10, { release: false });
    expect(document.querySelector('.tfx-ghost').textContent).toBe('E-mail');
    expect(document.querySelector('[data-drop="before"]')).not.toBeNull();
    await press(document.body, 'Escape');
    await pointer(window, 'pointerup', 500, 10);
    expect(document.querySelector('.tfx-ghost')).toBeNull();
    await dragTo(paletteItem('email'), 10, { x: 20 });
    // The browser sends a click when the button is released where the drag began.
    const mouseClick = () => pointer(paletteItem('email'), 'click', 50, 50, { detail: 1 });
    await mouseClick();
    expect(cards()).toEqual(['Envoyer']);

    // Right after a drag, Enter (a click without a press) still adds.
    await click(paletteItem('email'));
    expect(cards()).toEqual(['E-mail', 'Envoyer']);

    // A press released on the palette without moving is a click.
    await pointer(paletteItem('email'), 'pointerdown', 50, 50);
    await pointer(window, 'pointerup', 51, 50);
    await mouseClick();
    expect(cards()).toEqual(['E-mail', 'E-mail', 'Envoyer']);
  });

  it('adds, moves, deletes and undoes with the keyboard, keeping the focus', async () => {
    await mount();
    await createForm('ZZTEST Clavier');
    // Enter on a focused button is a click for the browser.
    await click(paletteItem('textfield'));
    await click(paletteItem('email'));
    all('.tfx-card-name')[1].focus();
    await press(document.activeElement, 'ArrowUp', { altKey: true });
    expect(cards()).toEqual(['E-mail', 'Texte court', 'Envoyer']);
    expect(document.activeElement.getAttribute('aria-label')).toBe('Réglages de « E-mail »');
    expect(document.querySelector('[aria-live]').textContent).toBe('E-mail déplacé, position 1 sur 3.');

    await press(document.activeElement, 'Delete');
    await settle();
    expect(cards()).toEqual(['Texte court', 'Envoyer']);
    expect(document.activeElement.getAttribute('aria-label')).toBe('Réglages de « Texte court »');
    await press(document.activeElement, 'z', { ctrlKey: true });
    expect(cards()).toEqual(['E-mail', 'Texte court', 'Envoyer']);
    await press(document.activeElement, 's', { ctrlKey: true });
    await settle();
    expect(stored('zztest-clavier').draft.schema.components.map((component) => component.key)).toEqual(['eMail', 'texteCourt', 'submit']);
  });

  it('is in English for an English reader', async () => {
    setLocale('en');
    await mount();
    await type(control('Form title'), 'ZZTEST English');
    await click('Create and add fields');
    await click(paletteItem('date'));
    expect(document.body.textContent).toContain('Unsaved changes');
    expect(document.body.textContent).not.toMatch(/Réglages|Champs|Publier/);
  });
});

describe('library widgets', () => {
  const COUNTER = 'widget:zztest.compteur';
  const CONSENT = 'widget:zztest.accord';
  const settings = () => document.querySelector('.tfx-settings');
  const placed = (id, over = {}) => ({ type: 'widgetBibliotheque', key: id.replace(/\W/g, ''), label: `Champ ${id}`, input: true, trameformsWidget: { id }, widgetSettings: {}, ...over });
  const open = async (...components) => {
    fake.state.forms.set('zztest', {
      slug: 'zztest', title: 'ZZTEST', status: 'draft', updatedAt: '2026-12-23T10:00:00Z', published: null,
      draft: { id: 'draft-0', version: 1, schema: { display: 'form', components } },
    });
    await mount();
    await click('Modifier');
  };

  beforeEach(() => {
    fake.state.library = SAMPLE_LIBRARY;
  });

  it('offers the active widgets with their name, description and icon', async () => {
    await mount();
    await createForm('ZZTEST Widgets');
    expect(all('.tfx-palette-item[data-kind^="widget:"]').map((item) => item.dataset.kind)).toEqual([COUNTER, CONSENT, 'widget:zztest.banniere']);
    expect(all('.tfx-palette h3').at(-1).textContent).toBe('Bibliothèque de widgets');
    const item = paletteItem(COUNTER);
    expect(item.getAttribute('aria-label')).toBe('Ajouter : ZZTEST Compteur');
    expect(document.getElementById(item.getAttribute('aria-describedby')).textContent).toBe('Compte des points avec deux boutons.');
    expect(item.querySelector('svg path')).not.toBeNull();
    expect(item.querySelector('svg').innerHTML).not.toBe(paletteItem(CONSENT).querySelector('svg').innerHTML);
  });

  it('drags a widget into the form, then sets it with visual controls only', async () => {
    await mount();
    await createForm('ZZTEST Compteur');
    await dragTo(paletteItem(COUNTER), 10);
    expect(cards()).toEqual(['Votre score', 'Envoyer']);
    expect(document.querySelector('.tfx-canvas .tfx-widget').textContent).toBe('ZZTEST CompteurFonctionne sur la page publique');
    expect(settings().querySelector('h2').textContent).toBe('ZZTEST Compteur');
    expect(settings().textContent).not.toMatch(/widgetBibliotheque|zztest\.compteur|\{/);
    expect(settings().textContent).toContain('Ce widget fait appel à : api.zztest.example.');

    // A setting shows up once its condition is met.
    expect(control('Bonus')).toBeNull();
    await type(control('Mode'), 'double');
    expect(control('Bonus').value).toBe('2');
    await type(control('Bonus'), '');
    expect(control('Bonus').value).toBe('');
    await type(control('Bonus'), '4.5');
    await type(control('Titre'), 'Total');
    await type(control('Note'), 'Deux\nlignes');
    await type(control('Teinte'), '#ff0000');
    await click(control('Jouer un son'));
    expect(control('Figé')).toBeNull();
    expect(control('Note').tagName).toBe('TEXTAREA');
    expect(control('Teinte').type).toBe('color');

    await click('Enregistrer le brouillon');
    expect(stored('zztest-compteur').draft.schema.components[0]).toMatchObject({
      type: 'widgetBibliotheque', label: 'Votre score', validate: { required: true }, trameformsWidget: { id: 'zztest.compteur' },
      widgetSettings: { mode: 'double', bonus: 4.5, titre: 'Total', note: 'Deux\nlignes', teinte: '#ff0000', son: true, fige: 'oui' },
    });
    await click('Publier');
    expect(stored('zztest-compteur').status).toBe('published');
  });

  it('allows a widget only once when its author says so', async () => {
    await mount();
    await createForm('ZZTEST Accord');
    await click(paletteItem(CONSENT));
    expect(cards()).toEqual(['ZZTEST Accord unique', 'Envoyer']);
    expect(paletteItem(CONSENT).getAttribute('aria-disabled')).toBe('true');
    expect(paletteItem(CONSENT).textContent).toContain('Déjà dans le formulaire');

    await click(paletteItem(CONSENT));
    await dragTo(paletteItem(CONSENT), 10);
    const copy = button('« ZZTEST Accord unique » ne peut figurer qu’une fois dans un formulaire.');
    expect(copy.getAttribute('aria-disabled')).toBe('true');
    await click(copy);
    expect(cards()).toEqual(['ZZTEST Accord unique', 'Envoyer']);

    // Removed, it can be added again.
    await click('Annuler');
    expect(paletteItem(CONSENT).getAttribute('aria-disabled')).toBeNull();
  });

  it('keeps a disabled widget editable where it is, and says what stops the publication', async () => {
    await open(placed('zztest.ancien', { widgetSettings: { max: 3 } }), placed('zztest.parti', { widgetSettings: { a: 1 } }));
    expect(paletteItem('widget:zztest.ancien')).toBeNull();
    expect(all('.tfx-warn').map((item) => item.textContent)).toEqual(['Désactivé dans la bibliothèque', 'Absent de la bibliothèque']);

    await click(all('.tfx-card')[1]);
    expect(settings().textContent).toContain('Ce widget n’est plus dans la bibliothèque de votre espace Trameforms.');
    await click(all('.tfx-card')[0]);
    expect(settings().textContent).toContain('Ce widget est désactivé dans la bibliothèque.');
    await type(control('Maximum'), '7');
    await click('Enregistrer le brouillon');
    const [disabled, unknown] = stored('zztest').draft.schema.components;
    expect(disabled.widgetSettings).toEqual({ max: 7 });
    expect(unknown).toEqual(placed('zztest.parti', { widgetSettings: { a: 1 } }));

    await click('Publier');
    expect(document.body.textContent).toContain('Un widget de la bibliothèque empêche la publication');
    expect(stored('zztest').status).toBe('draft');
  });

  it('shows a content widget without question settings', async () => {
    await mount();
    await createForm('ZZTEST Bannière');
    await click(paletteItem('widget:zztest.banniere'));
    expect(control('Réponse obligatoire')).toBeNull();
    expect(control('Masquer le libellé sur la page publique').checked).toBe(true);
    expect(settings().textContent).toContain('Ce widget n’a pas de paramètre à régler.');
    expect(settings().textContent).toContain('aucune réponse n’est enregistrée');
  });

  it('previews a widget as a thumbnail: nothing of it runs in Timon', async () => {
    await open(placed('zztest.compteur', { label: 'Votre score' }));
    await click('Aperçu');
    const preview = document.querySelector('[data-testid="tfx-preview"]');
    expect(preview.querySelector('[role="group"]').getAttribute('aria-label')).toBe('Votre score');
    expect(preview.querySelector('.tfx-widget').textContent).toContain('ZZTEST Compteur');
    expect(document.querySelector('iframe, script, object, embed')).toBeNull();
  });

  it('works with an instance without a library, or without this list', async () => {
    for (const library of [[], null]) {
      fake.state.library = library;
      await open(placed('zztest.compteur', { widgetSettings: { mode: 'double' } }));
      expect(paletteItem('textfield')).not.toBeNull();
      expect(all('.tfx-palette-item[data-kind^="widget:"]')).toEqual([]);
      await click(all('.tfx-card')[0]);
      // Without the list, nothing is claimed about the widget.
      expect(all('.tfx-warn')).toHaveLength(library ? 1 : 0);
      expect(settings().textContent).toContain(library ? 'n’est plus dans la bibliothèque' : 'n’a pas donné les paramètres');
      await type(control('Libellé'), 'Renommé');
      await click('Enregistrer le brouillon');
      expect(stored('zztest').draft.schema.components[0]).toMatchObject({ label: 'Renommé', widgetSettings: { mode: 'double' } });
      if (library) await act(async () => root.unmount());
    }
  });

  it('is in English for an English reader, the texts of a widget staying those of its author', async () => {
    setLocale('en');
    await mount();
    await type(control('Form title'), 'ZZTEST English');
    await click('Create and add fields');
    await click(paletteItem(COUNTER));
    expect(all('.tfx-palette h3').at(-1).textContent).toBe('Widget library');
    expect(settings().textContent).toContain('Widget settings');
    expect(control('Jouer un son')).not.toBeNull();
  });
});

describe('a form coming from Trameforms', () => {
  it('shows what it cannot edit, and saves it untouched', async () => {
    await openSample();
    const locked = all('[data-locked="true"]').map((card) => card.textContent);
    expect(locked).toHaveLength(2);
    expect(locked[0]).toContain('À modifier dans Trameforms');
    expect(locked[0]).toContain('Contient : Ville, Téléphone, E-mail');
    expect(button('Publier').disabled).toBe(true);

    await click('Réglages de « Nom »');
    await type(control('Libellé'), 'Nom de famille');
    await click('Enregistrer le brouillon');
    const expected = structuredClone(SAMPLE_SCHEMA);
    expected.components[2].label = 'Nom de famille';
    expect(stored('zztest').draft.schema).toEqual(expected);
    expect(stored('zztest').published.schema).toEqual(SAMPLE_SCHEMA);
  });

  it('refuses to delete a field which locked logic depends on', async () => {
    await openSample();
    await click('Supprimer « J’accepte le règlement »');
    expect(asked.at(-1).title).toContain('ne peut pas être supprimé ici');
    expect(cards()).toContain('J’accepte le règlement');
  });

  it('names the fields which depend on a deleted layout or option, and asks first', async () => {
    const choice = (key) => ({ key, type: 'radio', input: true, label: key, values: [{ label: 'Oui', value: 'oui' }, { label: 'Non', value: 'non' }] });
    const shownIf = (key, when) => ({ key, type: 'textfield', input: true, label: key, conditional: { show: true, when, eq: 'oui' } });
    const schema = {
      display: 'form',
      components: [
        { key: 'bloc', type: 'panel', input: false, title: 'Bloc', components: [choice('interne')] },
        shownIf('selon bloc', 'interne'),
        choice('visible'),
        shownIf('selon option', 'visible'),
      ],
    };
    fake.state.forms.set('zz-dep', { slug: 'zz-dep', title: 'ZZTEST dépendances', status: 'draft', updatedAt: '2026-12-23T10:00:00Z', draft: { id: 'd1', version: 1, schema }, published: null });
    await mount();
    await click('Modifier');

    setConfirm(async (request) => (asked.push(request), false));
    await click('Supprimer « Bloc »');
    expect(asked.at(-1).description).toContain('toujours affichés : selon bloc.');
    expect(cards()).toContain('Bloc');
    await click('Réglages de « visible »');
    await click('Supprimer l’option 1');
    expect(asked.at(-1)).toMatchObject({ title: 'Supprimer « Oui » ?' });
    expect(asked.at(-1).description).toContain('selon option');
    expect(control('Option 1').value).toBe('Oui');

    setConfirm(async () => true);
    await click('Supprimer l’option 1');
    expect(control('Option 1').value).toBe('Non');
    await click('Supprimer « Bloc »');
    await click('Enregistrer le brouillon');
    const saved = stored('zz-dep').draft.schema.components;
    expect(saved.map((component) => component.key)).toEqual(['selon bloc', 'visible', 'selon option']);
    expect(saved.filter((component) => component.conditional)).toEqual([]);
  });

  it('previews as text and data: no HTML, code, image or link of the schema reaches the page', async () => {
    const schema = structuredClone(SAMPLE_SCHEMA);
    schema.components[1].html = '<img src="https://example.com/x.png" onerror="window.zzHacked = 1"><script>window.zzHacked = 1</script>Bonjour';
    schema.components[2].label = '<img src=x onerror="window.zzHacked = 1">Nom';
    schema.components[7].customDefaultValue = 'window.zzHacked = 1';
    fake.state.forms.set('zz-code', { slug: 'zz-code', title: 'ZZTEST code', status: 'draft', updatedAt: '2026-12-23T10:00:00Z', draft: { id: 'd1', version: 1, schema }, published: null });
    await mount();
    await click('Modifier');
    const check = () => {
      expect(all('#app img, #app script, #app iframe')).toEqual([]);
      expect(globalThis.zzHacked).toBeUndefined();
    };
    check();
    await click('Aperçu');
    check();
    const preview = () => document.querySelector('[data-testid="tfx-preview"]').textContent;
    // Simple conditions answer the values typed in the preview.
    // At first, a box left unchecked counts as "no", as on the public page.
    expect(preview()).not.toContain('Jours de présence');
    expect(preview()).toContain('Motif');
    await click(document.querySelector('[data-testid="tfx-preview"] input[type="checkbox"]'));
    expect(preview()).toContain('Jours de présence');
    expect(preview()).not.toContain('Motif');
    check();
  });
});

describe('unsaved changes and refusals', () => {
  const kanban = () => document.getElementById('other');

  it('asks before leaving, by the back button, a Timon link or closing the tab', async () => {
    await openSample();
    await click(paletteItem('email'));
    setConfirm(async (request) => (asked.push(request), false));
    await click('Retour aux formulaires');
    expect(asked.at(-1).title).toBe('Quitter sans enregistrer ?');
    await click(kanban());
    expect(asked).toHaveLength(2);
    expect(ctx.navigate).not.toHaveBeenCalled();
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    setConfirm(async () => true);
    await click(kanban());
    expect(ctx.navigate).toHaveBeenCalledWith('/kanban');
  });

  it('finds the changes again when the page was left without asking', async () => {
    await openSample();
    await click(paletteItem('email'));
    await act(async () => root.unmount());
    await mount();
    await click('Modifier');
    expect(document.body.textContent).toContain('ont été gardés');
    expect(cards()).toContain('E-mail');
    await click('Abandonner les changements');
    expect(cards()).not.toContain('E-mail');
    expect(document.body.textContent).not.toContain('ont été gardés');
  });

  it('explains a refusal, keeps the work, and can reload the latest version', async () => {
    await openSample();
    await click(paletteItem('email'));
    // Someone opens another draft meanwhile.
    stored('zztest').draft = { id: 'other', version: 2, schema: { display: 'form', components: [SAMPLE_SCHEMA.components[2]] } };
    await click('Enregistrer le brouillon');
    expect(document.querySelector('[role="alert"]').textContent).toContain('Rien n’a été écrasé');
    expect(cards()).toContain('E-mail');
    expect(stored('zztest').draft.id).toBe('other');
    await click('Abandonner les changements');
    expect(cards()).toEqual(['Nom']);
  });

  it('translates errors of the instance, and shows published forms to a read-only key', async () => {
    fake.state.scopes.delete('forms:write');
    await openSample();
    expect(document.querySelector('[role="alert"]').textContent).toContain('La clé API ne permet pas cette action');
    await click('Retour aux formulaires');
    expect(document.body.textContent).toContain('forms:write');
    expect(document.querySelector('.tfx-create')).toBeNull();
  });
});

describe('the list', () => {
  it('shows responses as a table of answers, and withdraws after a confirmation', async () => {
    fake.state.submissions.set('s1', { id: 's1', formSlug: 'zztest', createdAt: '2026-12-23T10:00:00Z', data: { nom: 'ZZTEST', accord: true, jours: { lundi: true, mardi: false } }, attachments: [] });
    fake.state.forms.set('zztest', { slug: 'zztest', title: 'ZZTEST', status: 'published', updatedAt: '2026-12-23T10:00:00Z', draft: null, published: { version: 1, schema: SAMPLE_SCHEMA } });
    await mount();
    await click('Réponses');
    expect(all('dd').map((item) => item.textContent)).toEqual(['ZZTEST', 'Oui', 'lundi']);
    await click('Retour aux formulaires');
    await click('Retirer');
    expect(asked).toHaveLength(1);
    expect(stored('zztest').status).toBe('archived');
  });
});

describe('connection states', () => {
  const base = {
    id: 'conn-1',
    type: 'trameforms:instance@1',
    url: 'https://forms.example.com',
    label: 'ZZTEST',
    approval: 'approved',
    enabled: true,
    secrets: ['apiKey'],
    config: {},
    allowPrivateNetwork: false,
    pluginId: 'trameforms',
    revision: 1,
    identity: {},
  };

  it('shows the way to connect, with a link, when the account has no connection', async () => {
    ctx = await createCtx(fake, { connections: [] });
    await mount();
    expect(document.body.textContent).toContain('Trameforms n’est pas encore connecté');
    expect(document.body.textContent).toContain('Aucune connexion Trameforms pour ce compte');
    const link = all('a').find((item) => item.textContent === 'Ouvrir les réglages de connexion');
    expect(link).toBeDefined();
    expect(link.getAttribute('href')).toBe(`/settings/connections?type=${encodeURIComponent('trameforms:instance@1')}&new=1`);
    expect(document.querySelector('.tfx-create')).toBeNull();
  });

  it('says when the connection waits for an administrator', async () => {
    ctx = await createCtx(fake, { connections: [{ ...base, approval: 'pending' }] });
    await mount();
    expect(document.body.textContent).toContain('attend l’approbation d’un administrateur');
  });

  it('says when the connection has no key, and mentions deprecated settings', async () => {
    ctx = await createCtx(fake, {
      connections: [base],
      secrets: {},
      settings: { instanceUrl: 'https://forms.example.com', apiKey: API_KEY },
    });
    await mount();
    expect(document.body.textContent).toContain('n’a pas de clé API');
    expect(document.body.textContent).toContain('dépréciés');
  });
});
