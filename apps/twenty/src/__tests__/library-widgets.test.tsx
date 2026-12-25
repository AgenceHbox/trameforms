// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { ConsoleView, type ConsoleApi } from 'src/console/ConsoleView';
import { ConsoleError } from 'src/lib/console-error';
import { eachComponent } from 'src/lib/form-editor/schema';
import en from '../../locales/en.json';
import fr from '../../locales/fr-FR.json';
import { buttonByText, changeSelect, click, flush, render, t, typeInput, type Rendered } from './harness';

// Widgets de la bibliothèque dans l'éditeur de Twenty, depuis la réponse de GET /api/v1/widgets
// jusqu'au brouillon enregistré. Données ZZTEST.

type Entry = Record<string, unknown> & { id: string };

const entry = (id: string, label: string, over: Record<string, unknown> = {}): Entry => ({
  type: 'widgetBibliotheque', id, version: '1.2.0', label, extra: false, status: 'active', kind: 'field', description: '', category: 'other',
  icon: 'puzzle', defaultLabel: label, hideLabel: false, required: false, multiplePerForm: true, settings: [], ...over,
});

const LIBRARY = [
  entry('zztest.compteur', 'ZZTEST Compteur', {
    description: 'Compte des points.',
    icon: 'calculator',
    defaultLabel: 'Votre score',
    required: true,
    hosts: ['api.zztest.example'],
    settings: [
      { key: 'mode', type: 'select', label: 'Mode', options: ['simple', 'double'], default: 'simple', help: 'Aide du mode' },
      { key: 'bonus', type: 'number', label: 'Bonus', default: 2, showIf: { key: 'mode', equals: 'double' } },
      { key: 'titre', type: 'string', label: 'Titre', default: 'Points' },
      { key: 'note', type: 'text', label: 'Note' },
      { key: 'son', type: 'boolean', label: 'Jouer un son', default: false },
      { key: 'teinte', type: 'color', label: 'Teinte', default: '#336699' },
      { key: 'fige', type: 'string', label: 'Figé', default: 'oui', disabled: true },
    ],
  }),
  entry('zztest.accord', 'ZZTEST Accord unique', { multiplePerForm: false }),
  entry('zztest.banniere', 'ZZTEST Bannière', { kind: 'display', hideLabel: true }),
  entry('zztest.ancien', 'ZZTEST Ancien', { status: 'disabled', settings: [{ key: 'max', type: 'number', label: 'Maximum', default: 10 }] }),
];

const placed = (id: string, over: Record<string, unknown> = {}) => ({
  type: 'widgetBibliotheque', key: id.replace(/\W/g, ''), label: `Champ ${id}`, input: true, trameformsWidget: { id }, widgetSettings: {}, ...over,
});

let view: Rendered;
let saved: any;

/** Ouvre un formulaire ZZTEST. `widgets` : réponse de l'instance, null si elle n'a pas cette route. */
async function open(components: unknown[], widgets: unknown[] | null = [{ type: 'adresse', extra: false }, ...LIBRARY]): Promise<HTMLElement> {
  const submit = { key: 'send', type: 'button', action: 'submit', label: 'Send' };
  const detail = {
    slug: 'zztest', title: 'ZZTEST', status: 'draft', publicPath: null, published: null,
    draft: { id: 'draft-1', version: 1, schema: { display: 'form', components: [...components, submit] } },
  };
  saved = null;
  const page = { data: [], pagination: { page: 1, limit: 100, total: 0, hasMore: false } };
  const callApi: ConsoleApi = async (action, params = {}) => {
    if (action === 'widgets.list') {
      if (widgets === null) throw new ConsoleError('not_found', 404);
      return { data: widgets };
    }
    if (action === 'forms.list') return { ...page, data: [detail] };
    if (action === 'draft.get') return { data: detail };
    if (action === 'mapping.get') return { data: { mapping: null, revision: 0 } };
    if (action === 'draft.save') {
      saved = params.schema;
      return { data: { ...detail, draft: { ...detail.draft, schema: saved } } };
    }
    if (action === 'forms.publish') throw new ConsoleError('widget_not_available', 422);
    return page;
  };
  view = render(<ConsoleView t={t} callApi={callApi} />);
  await flush();
  click(buttonByText(view.container, 'Open'));
  await flush();
  return view.container;
}

afterEach(() => view.unmount());

const palette = (label: string) =>
  Array.from(view.container.querySelectorAll<HTMLButtonElement>('.trameforms-palette')).find((item) => item.title === `Add: ${label}`);
const rows = () => Array.from(view.container.querySelectorAll('.trameforms-field-row'));
const rowButton = (index: number, text: string) =>
  Array.from(rows()[index].querySelectorAll('button')).find((item) => item.textContent === text) as HTMLButtonElement;
const settings = () => view.container.querySelector('section[aria-labelledby="trameforms-settings-title"]') as HTMLElement;
const control = (label: string) => {
  const found = Array.from(settings().querySelectorAll('label')).find((item) => item.querySelector('span')?.textContent === label);
  return (found?.querySelector('input, select, textarea') ?? null) as HTMLInputElement | null;
};
const save = async () => {
  click(buttonByText(view.container, 'Save draft'));
  await flush();
};

describe('widgets de la bibliothèque', () => {
  it('propose les widgets actifs, avec leur nom, leur description et leur icône', async () => {
    await open([]);
    expect(palette('ZZTEST Compteur')?.textContent).toBe('ZZTEST CompteurCompte des points.');
    expect(palette('ZZTEST Compteur')?.querySelector('svg path')?.getAttribute('d')).not.toBe(palette('ZZTEST Bannière')?.querySelector('svg path')?.getAttribute('d'));
    expect(palette('ZZTEST Ancien')).toBeUndefined();
    expect(view.container.textContent).toContain('Widget library');
  });

  it('se glisse dans le formulaire et se règle dans des champs visuels', async () => {
    await open([]);
    act(() => void palette('ZZTEST Compteur')?.dispatchEvent(new Event('dragstart', { bubbles: true })));
    act(() => {
      rows()[0].dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
      rows()[0].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    });
    expect(rows()[0].textContent).toContain('Votre score');
    expect(rows()[0].textContent).toContain('ZZTEST Compteur');
    expect(settings().querySelector('h3')?.textContent).toBe('Settings: ZZTEST Compteur');
    expect(settings().textContent).toContain('Works on the public page');
    expect(settings().textContent).not.toMatch(/widgetBibliotheque|zztest\.compteur|\{/);

    expect(control('Bonus')).toBeNull();
    expect(control('Figé')).toBeNull();
    changeSelect(control('Mode') as unknown as HTMLSelectElement, 'double');
    expect(control('Bonus')?.value).toBe('2');
    typeInput(control('Bonus')!, '4.5');
    typeInput(control('Titre')!, 'Total');
    typeInput(control('Note')!, 'Deux\nlignes');
    typeInput(control('Teinte')!, '#ff0000');
    act(() => control('Jouer un son')?.click());
    await save();
    expect(saved.components[0]).toMatchObject({
      type: 'widgetBibliotheque', key: 'votreScore', validate: { required: true }, trameformsWidget: { id: 'zztest.compteur' },
      widgetSettings: { mode: 'double', bonus: 4.5, titre: 'Total', note: 'Deux\nlignes', teinte: '#ff0000', son: true, fige: 'oui' },
    });
  });

  it('dit quels services externes un widget joint, et rien quand l’instance n’en donne pas', async () => {
    await open([]);
    click(palette('ZZTEST Compteur')!);
    expect(settings().textContent).toContain('This widget contacts: api.zztest.example.');
    click(palette('ZZTEST Bannière')!);
    expect(settings().textContent).toContain('Settings: ZZTEST Bannière');
    expect(settings().textContent).not.toContain('This widget contacts');
  });

  it('ne laisse poser qu’une fois un widget prévu pour l’être', async () => {
    await open([]);
    click(palette('ZZTEST Accord unique')!);
    expect(rows()).toHaveLength(2);
    expect(palette('ZZTEST Accord unique')?.disabled).toBe(true);
    expect(palette('ZZTEST Accord unique')?.textContent).toContain('Already in the form');
    expect(rowButton(0, 'Duplicate').disabled).toBe(true);
    expect(rowButton(0, 'Duplicate').title).toBe('This widget can only appear once in a form.');
    // Un glisser qui aurait commencé quand même n'ajoute rien.
    act(() => void palette('ZZTEST Accord unique')?.dispatchEvent(new Event('dragstart', { bubbles: true })));
    act(() => void rows()[0].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true })));
    expect(rows()).toHaveLength(2);
    click(buttonByText(view.container, 'Undo'));
    expect(palette('ZZTEST Accord unique')?.disabled).toBe(false);
  });

  it('garde modifiable un widget désactivé, et dit ce qui empêche de publier', async () => {
    const unknown = placed('zztest.parti', { widgetSettings: { a: 1 } });
    await open([placed('zztest.ancien', { widgetSettings: { max: 3 } }), unknown]);
    expect(rows()[0].textContent).toContain('Disabled in the library');
    expect(rows()[1].textContent).toContain('Not in the library');
    click(rowButton(1, 'Champ zztest.parti'));
    expect(settings().textContent).toContain('This widget is no longer in the library');
    click(rowButton(0, 'Champ zztest.ancien'));
    expect(settings().textContent).toContain('This widget is disabled in the library.');
    typeInput(control('Maximum')!, '7');
    await save();
    expect(saved.components[0].widgetSettings).toEqual({ max: 7 });
    expect(saved.components[1]).toEqual(unknown);

    click(buttonByText(view.container, 'Publish'));
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();
    expect(view.container.textContent).toContain('A library widget prevents publishing');
  });

  it('ne traite pas un contenu affiché comme une question', async () => {
    await open([]);
    click(palette('ZZTEST Bannière')!);
    expect(control('Required field')).toBeNull();
    expect(control('Hide the label on the public page')?.checked).toBe(true);
    expect(settings().textContent).toContain('This widget has nothing to set.');
    expect(settings().textContent).toContain('no answer is recorded');
    expect(view.container.querySelector('iframe, script')).toBeNull();
  });

  it.each([
    ['sans la route', null, 0],
    ['sans bibliothèque', [{ type: 'adresse', extra: false }], 1],
  ])('fonctionne avec une instance plus ancienne (%s)', async (_, widgets, warnings) => {
    await open([placed('zztest.compteur', { widgetSettings: { mode: 'double' } })], widgets);
    expect(palette('Short text')).toBeDefined();
    expect(view.container.textContent).not.toContain('Widget library');
    // Sans la liste, rien n'est affirmé sur le widget.
    expect(rows().filter((row) => row.textContent?.includes('Not in the library'))).toHaveLength(warnings);
    click(rowButton(0, 'Champ zztest.compteur'));
    typeInput(control('Label')!, 'Renommé');
    await save();
    expect(saved.components[0]).toMatchObject({ label: 'Renommé', widgetSettings: { mode: 'double' } });
  });

  it('ne prend jamais les paramètres d’un widget pour des champs', () => {
    const seen: unknown[] = [];
    eachComponent({ components: [placed('zztest.compteur', { widgetSettings: { liste: { type: 'textfield', key: 'faux' } } })] }, (component) => seen.push(component.key));
    expect(seen).toEqual(['zztestcompteur']);
  });
});

describe('textes de la console', () => {
  it('existent en français et en anglais, avec les mêmes paramètres', () => {
    const texts: Record<string, unknown> = en;
    const french: Record<string, unknown> = fr;
    const folder = resolve(process.cwd(), 'src/console');
    const sources = readdirSync(folder).map((file) => readFileSync(resolve(folder, file), 'utf8')).join('\n');
    const used = [...sources.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)+)'/g)].map((match) => match[1]);
    expect(used.length).toBeGreaterThan(50);
    const params = (text: unknown) => (String(text).match(/\{\w+\}/g) ?? []).sort().join();
    for (const text of used) {
      expect(texts[text], text).toBe(text);
      expect(typeof french[text], text).toBe('string');
      expect(params(french[text]), text).toBe(params(text));
    }
  });
});
