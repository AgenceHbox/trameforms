// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { ConsoleView, type ConsoleApi } from 'src/console/ConsoleView';
import type { FormDetail } from 'src/console/types';
import { ConsoleError } from 'src/lib/console-error';
import { buttonByText, changeSelect, click, flush, render, tabByRole, t, type Rendered } from './harness';

// Tests COMPOSANT de la console (vue injectée, API factice en mémoire) : accusé d'enregistrement,
// publication qui enregistre d'abord, survie aux changements d'onglet et confirmation nommant
// la perte avant toute action qui jetterait du travail non enregistré.

const SCHEMA = {
  display: 'form',
  components: [
    { key: 'name', type: 'textfield', input: true, label: 'Your name' },
    { key: 'send', type: 'button', action: 'submit', label: 'Send' },
  ],
};

const DETAIL: FormDetail = {
  slug: 'zztest-form',
  title: 'ZZTEST form',
  status: 'published',
  publicPath: '/f/zztest-form',
  draft: { id: 'draft-1', version: 3, schema: SCHEMA },
  published: { version: 2, schema: SCHEMA },
};

type Call = { action: string; params: Record<string, unknown> };

const PAGINATION = { page: 1, limit: 100, total: 1, hasMore: false };

/** API v1 factice en mémoire : mêmes réponses que src/app/api/v1 (`{ data: [...], pagination }`). */
function makeFakeApi(detail: FormDetail, deliveries: unknown[] = []) {
  const state = {
    detail,
    mapping: { mapping: null as unknown, revision: 0 },
    deliveries,
  };
  const calls: Call[] = [];
  let failNextSave: string | null = null;

  const callApi: ConsoleApi = async (action, params = {}) => {
    calls.push({ action, params });
    switch (action) {
      case 'forms.list':
        return { data: [{ slug: state.detail.slug, title: state.detail.title, status: state.detail.status }], pagination: PAGINATION };
      case 'draft.get':
        return { data: state.detail };
      case 'mapping.get':
        return { data: state.mapping };
      case 'submissions.list':
        return { data: [], pagination: PAGINATION };
      case 'deliveries.list':
        return { data: state.deliveries, pagination: PAGINATION };
      case 'widgets.list':
        return { data: [{ type: 'adresse', extra: false }] };
      case 'draft.save': {
        if (failNextSave) {
          const code = failNextSave;
          failNextSave = null;
          throw new ConsoleError(code, 409);
        }
        const current = state.detail.draft;
        const draft = current
          ? { id: current.id, version: current.version, schema: params.schema }
          : { id: 'draft-42', version: (state.detail.published?.version ?? 0) + 1, schema: params.schema };
        state.detail = { ...state.detail, draft };
        return { data: { ...state.detail, draft } };
      }
      case 'forms.publish': {
        const draft = state.detail.draft;
        if (!draft || draft.id !== params.draftId) throw new ConsoleError('stale_draft', 409);
        state.detail = { ...state.detail, draft: null, published: { version: draft.version, schema: draft.schema } };
        return { data: {} };
      }
      case 'forms.rename':
        state.detail = { ...state.detail, title: String(params.title) };
        return { data: {} };
      case 'forms.unpublish':
        state.detail = { ...state.detail, status: 'archived', publicPath: null };
        return { data: {} };
      case 'forms.restore':
        state.detail = { ...state.detail, status: 'published', publicPath: `/f/${state.detail.slug}` };
        return { data: {} };
      case 'mapping.set':
        state.mapping = { mapping: params.mapping, revision: state.mapping.revision + 1 };
        return { data: { slug: state.detail.slug, ...state.mapping } };
      case 'deliveries.retry':
        return { data: {} };
      default:
        throw new Error(`Action inattendue: ${action}`);
    }
  };

  return {
    callApi,
    calls,
    state,
    failNextSave: (code: string) => {
      failNextSave = code;
    },
  };
}

async function openForm(view: Rendered): Promise<void> {
  click(buttonByText(view.container, 'Open'));
  await flush();
}

const fieldRows = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll('.trameforms-field-row')).map((row) => row.textContent ?? '');

const mappingSection = (container: HTMLElement): HTMLElement => {
  const section = container.querySelector('section[aria-labelledby="trameforms-mapping-title"]');
  if (!section) throw new Error('Mapping section not found');
  return section as HTMLElement;
};

/** Change la destination de la première question dans l'onglet Correspondances. */
function changeMappingTarget(container: HTMLElement): string {
  const section = mappingSection(container);
  const select = section.querySelector('select') as HTMLSelectElement;
  const before = select.value;
  const option = Array.from(select.options).map((o) => o.value).find((value) => value && value !== before);
  if (!option) throw new Error('No other mapping target available');
  changeSelect(select, option);
  return option;
}

describe('ConsoleView — accusé d’enregistrement (défaut 1)', () => {
  let view: Rendered | null = null;
  afterEach(() => {
    view?.unmount();
    view = null;
  });

  it('après « Save draft » réussi, l’éditeur ne dit plus « Unsaved changes »', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    expect(view.container.textContent).toContain('Unsaved changes');

    click(buttonByText(view.container, 'Save draft'));
    await flush();

    const save = api.calls.find((call) => call.action === 'draft.save');
    expect(save).toBeDefined();
    expect(view.container.textContent).toContain('Draft saved.');
    expect(view.container.textContent).toContain('No unsaved change');
  });

  it('un échec affiche l’erreur et garde les changements à l’écran', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    api.failNextSave('stale_draft');
    click(buttonByText(view.container, 'Save draft'));
    await flush();

    expect(view.container.textContent).toContain('This draft is stale: reload it before saving.');
    expect(view.container.textContent).toContain('Unsaved changes');
    expect(fieldRows(view.container).length).toBe(3);
  });
});

describe('ConsoleView — publication liée à l’enregistrement (défaut 2)', () => {
  let view: Rendered | null = null;
  afterEach(() => {
    view?.unmount();
    view = null;
  });

  it('publier avec des changements non enregistrés enregistre d’abord, puis publie ce brouillon', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Publish'));
    expect(view.container.textContent).toContain('Your unsaved changes will be saved first.');
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();

    const actions = api.calls.map((call) => call.action);
    expect(actions.indexOf('draft.save')).toBeGreaterThanOrEqual(0);
    expect(actions.indexOf('draft.save')).toBeLessThan(actions.indexOf('forms.publish'));
    const publish = api.calls.find((call) => call.action === 'forms.publish');
    expect(publish?.params.draftId).toBe('draft-1');
    expect(view.container.textContent).toContain('Form published.');
  });

  it('sans brouillon ouvert, publier enregistre d’abord (le brouillon est créé) puis publie', async () => {
    const api = makeFakeApi({ ...DETAIL, draft: null });
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    const publish = buttonByText(view.container, 'Publish');
    expect(publish.disabled).toBe(false);
    click(publish);
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();

    const save = api.calls.find((call) => call.action === 'draft.save');
    expect(save).toBeDefined();
    expect(save?.params.draftId).toBeUndefined();
    const published = api.calls.find((call) => call.action === 'forms.publish');
    expect(published?.params.draftId).toBe('draft-42');
    expect(view.container.textContent).toContain('No unsaved change');
  });

  it('ne publie pas quand l’enregistrement préalable échoue', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    api.failNextSave('stale_draft');
    click(buttonByText(view.container, 'Publish'));
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();

    expect(api.calls.find((call) => call.action === 'forms.publish')).toBeUndefined();
    expect(view.container.textContent).toContain('This draft is stale: reload it before saving.');
    expect(view.container.textContent).toContain('Unsaved changes');
  });
});

describe('ConsoleView — perte silencieuse (défaut 3)', () => {
  let view: Rendered | null = null;
  afterEach(() => {
    view?.unmount();
    view = null;
  });

  it('changer d’onglet ne démonte pas l’éditeur : les changements survivent', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(tabByRole(view.container, 'Submissions'));
    click(tabByRole(view.container, 'Editor'));

    expect(fieldRows(view.container).length).toBe(3);
    expect(view.container.textContent).toContain('Unsaved changes');
  });

  it('« Back to forms » avec des changements demande confirmation en nommant la perte', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Back to forms'));

    expect(view.container.textContent).toContain('Discard unsaved changes?');
    expect(view.container.textContent).toContain('The unsaved changes in the form editor will be lost.');

    click(buttonByText(view.container, 'Keep editing'));
    expect(fieldRows(view.container).length).toBe(3);

    click(buttonByText(view.container, 'Back to forms'));
    click(buttonByText(view.container, 'Discard changes'));
    await flush();
    expect(view.container.textContent).toContain('New form');
  });

  it('renommer ne ramène pas à l’onglet Éditeur et ne jette aucun changement', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(tabByRole(view.container, 'Submissions'));
    click(buttonByText(view.container, 'Save title'));
    await flush();

    expect(tabByRole(view.container, 'Submissions').getAttribute('aria-selected')).toBe('true');
    click(tabByRole(view.container, 'Editor'));
    expect(fieldRows(view.container).length).toBe(3);
    expect(view.container.textContent).toContain('Unsaved changes');
  });

  it('relancer une transmission ne ramène pas à l’onglet Éditeur et ne jette aucun changement', async () => {
    const api = makeFakeApi(DETAIL, [
      { id: 'del-1', form: 'zztest-form', status: 'failed', attempts: 1, responseCode: 500, createdAt: '2027-01-05T10:00:00Z' },
    ]);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(tabByRole(view.container, 'Deliveries'));
    click(buttonByText(view.container, 'Retry'));
    await flush();

    expect(api.calls.find((call) => call.action === 'deliveries.retry')).toBeDefined();
    expect(tabByRole(view.container, 'Deliveries').getAttribute('aria-selected')).toBe('true');
    click(tabByRole(view.container, 'Editor'));
    expect(fieldRows(view.container).length).toBe(3);
  });

  it('l’onglet Correspondances survit au changement d’onglet', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(tabByRole(view.container, 'CRM mapping'));
    const chosen = changeMappingTarget(view.container);
    click(tabByRole(view.container, 'Editor'));
    click(tabByRole(view.container, 'CRM mapping'));

    const select = mappingSection(view.container).querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe(chosen);
  });

  it('« Back to forms » avec des correspondances non enregistrées nomme cette perte', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(tabByRole(view.container, 'CRM mapping'));
    changeMappingTarget(view.container);
    click(buttonByText(view.container, 'Back to forms'));

    expect(view.container.textContent).toContain('Discard unsaved changes?');
    expect(view.container.textContent).toContain('The unsaved changes in the CRM mapping will be lost.');
    click(buttonByText(view.container, 'Keep editing'));
    expect(mappingSection(view.container)).toBeDefined();
  });

  it('dépublier avec des changements non enregistrés demande confirmation avant d’agir', async () => {
    const api = makeFakeApi(DETAIL);
    view = render(<ConsoleView t={t} callApi={api.callApi} />);
    await flush();
    await openForm(view);

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Unpublish'));

    expect(view.container.textContent).toContain('Discard unsaved changes?');
    expect(api.calls.find((call) => call.action === 'forms.unpublish')).toBeUndefined();

    click(buttonByText(view.container, 'Keep editing'));
    expect(api.calls.find((call) => call.action === 'forms.unpublish')).toBeUndefined();
    expect(fieldRows(view.container).length).toBe(3);
  });
});
