// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FormEditorTab } from 'src/console/FormEditorTab';
import type { FormDetail } from 'src/console/types';
import { buttonByText, click, flush, render, t, typeInput, type Rendered } from './harness';

// Tests COMPOSANT de l'onglet Éditeur (pas seulement du reducer) : accusé d'enregistrement,
// publication qui enregistre d'abord, dépôt en fin de liste avant le bouton d'envoi.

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

type SaveResult = { id: string; schema: unknown } | null;

function setup(overrides: {
  detail?: FormDetail;
  onSaveDraft?: (schema: unknown) => Promise<SaveResult>;
  onPublish?: (draftId: string) => Promise<unknown>;
  widgetTypes?: string[];
} = {}) {
  const onSaveDraft = overrides.onSaveDraft ?? vi.fn(async (schema: unknown) => ({ id: 'draft-1', schema }));
  const onPublish = overrides.onPublish ?? vi.fn(async () => ({}));
  const onDirtyChange = vi.fn();
  const rendered = render(
    <FormEditorTab
      t={t}
      detail={overrides.detail ?? DETAIL}
      busy={false}
      reloadToken={0}
      onSaveDraft={onSaveDraft}
      onPublish={onPublish}
      onDirtyChange={onDirtyChange}
      widgetOffer={overrides.widgetTypes ? { types: overrides.widgetTypes, library: [] } : undefined}
    />,
  );
  return { ...rendered, onSaveDraft, onPublish, onDirtyChange };
}

const rowsText = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll('.trameforms-field-row')).map((row) => row.textContent ?? '');

/** Glisse un élément de la palette jusqu'à la zone de fin de liste (événements natifs). */
function dragPaletteToEnd(container: HTMLElement, paletteLabel: string): void {
  const palette = buttonByText(container, paletteLabel);
  const zone = Array.from(container.querySelectorAll('div')).find((div) => div.textContent?.trim() === 'Drop here to add at the end');
  if (!zone) throw new Error('End drop zone not found');
  act(() => {
    palette.dispatchEvent(new Event('dragstart', { bubbles: true }));
  });
  act(() => {
    zone.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    zone.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
  });
}

describe('FormEditorTab — modules extra', () => {
  const labels = (container: HTMLElement) => Array.from(container.querySelectorAll('.trameforms-palette')).map((item) => item.textContent);

  it('ne propose un module extra que si l’instance l’a activé', () => {
    const without = setup();
    expect(labels(without.container)).toContain('Address (France)');
    expect(labels(without.container)).not.toContain('French school');
    const enabled = setup({ widgetTypes: ['adresse', 'etablissementScolaire'] });
    expect(labels(enabled.container)).toContain('French school');
  });
});

describe('FormEditorTab — accusé d’enregistrement (défaut 1)', () => {
  let rendered: Rendered | null = null;
  afterEach(() => {
    rendered?.unmount();
    rendered = null;
  });

  it('après un enregistrement réussi, léditeur ne dit plus « Unsaved changes »', async () => {
    const view = setup();
    rendered = view;
    expect(view.container.textContent).toContain('No unsaved change');

    click(buttonByText(view.container, 'Short text'));
    expect(view.container.textContent).toContain('Unsaved changes');

    click(buttonByText(view.container, 'Save draft'));
    await flush();

    expect(view.onSaveDraft).toHaveBeenCalledTimes(1);
    expect(view.container.textContent).toContain('No unsaved change');
  });

  it('une modification faite pendant l’enregistrement reste non enregistrée et n’est pas écrasée', async () => {
    let resolveSave: (value: SaveResult) => void = () => {};
    const onSaveDraft = vi.fn(
      (_schema: unknown) =>
        new Promise<SaveResult>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const view = setup({ onSaveDraft });
    rendered = view;

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Save draft'));
    const sent = onSaveDraft.mock.calls[0]?.[0];

    // Frappe pendant que l'appel est en vol : le libellé du champ nouvellement sélectionné.
    const labelInput = Array.from(view.container.querySelectorAll('input')).find((input) => input.value === 'Short text');
    expect(labelInput).toBeDefined();
    typeInput(labelInput as HTMLInputElement, 'Typed while saving');

    resolveSave({ id: 'draft-1', schema: sent });
    await flush();

    expect(view.container.textContent).toContain('Unsaved changes');
    expect((labelInput as HTMLInputElement).value).toBe('Typed while saving');
  });

  it('un échec d’enregistrement laisse tout en l’état', async () => {
    const view = setup({ onSaveDraft: vi.fn(async () => null) });
    rendered = view;

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Save draft'));
    await flush();

    expect(view.container.textContent).toContain('Unsaved changes');
    expect(rowsText(view.container).length).toBe(3);
  });
});

describe('FormEditorTab — publication liée à l’enregistrement (défaut 2)', () => {
  let rendered: Rendered | null = null;
  afterEach(() => {
    rendered?.unmount();
    rendered = null;
  });

  it('publier enregistre d’abord, puis publie le brouillon qui vient d’être enregistré', async () => {
    const order: string[] = [];
    const view = setup({
      onSaveDraft: vi.fn(async (schema: unknown) => {
        order.push('save');
        return { id: 'draft-9', schema };
      }),
      onPublish: vi.fn(async (draftId: string) => {
        order.push(`publish:${draftId}`);
      }),
    });
    rendered = view;

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Publish'));
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();

    expect(order).toEqual(['save', 'publish:draft-9']);
  });

  it('ne publie pas quand l’enregistrement préalable échoue', async () => {
    const onPublish = vi.fn(async () => ({}));
    const view = setup({ onSaveDraft: vi.fn(async () => null), onPublish });
    rendered = view;

    click(buttonByText(view.container, 'Short text'));
    click(buttonByText(view.container, 'Publish'));
    click(buttonByText(view.container, 'Confirm publication'));
    await flush();

    expect(onPublish).not.toHaveBeenCalled();
    expect(view.container.textContent).toContain('Unsaved changes');
  });

  it('sans changement et sans brouillon, le bouton Publier est désactivé', () => {
    const view = setup({
      detail: { ...DETAIL, draft: null },
    });
    rendered = view;
    const publish = buttonByText(view.container, 'Publish');
    expect(publish.disabled).toBe(true);
  });
});

describe('FormEditorTab — dépôt en fin de liste (défaut 4)', () => {
  let rendered: Rendered | null = null;
  afterEach(() => {
    rendered?.unmount();
    rendered = null;
  });

  it('déposer un champ dans la zone de fin le place AVANT le bouton d’envoi', () => {
    const view = setup();
    rendered = view;

    dragPaletteToEnd(view.container, 'Short text');

    const rows = rowsText(view.container);
    expect(rows.length).toBe(3);
    expect(rows[1]).toContain('Short text');
    expect(rows[2]).toContain('Send');
  });

  it('déplacer un champ dans la zone de fin le garde avant le bouton d’envoi', () => {
    const view = setup({
      detail: {
        ...DETAIL,
        draft: {
          id: 'draft-1',
          version: 3,
          schema: {
            display: 'form',
            components: [
              { key: 'a', type: 'textfield', input: true, label: 'Field A' },
              { key: 'b', type: 'textfield', input: true, label: 'Field B' },
              { key: 'send', type: 'button', action: 'submit', label: 'Send' },
            ],
          },
        },
      },
    });
    rendered = view;

    const firstRow = view.container.querySelector('.trameforms-field-row');
    const handle = firstRow?.querySelector('span[draggable="true"]');
    expect(handle).not.toBeNull();
    const zone = Array.from(view.container.querySelectorAll('div')).find((div) => div.textContent?.trim() === 'Drop here to add at the end');
    act(() => {
      handle?.dispatchEvent(new Event('dragstart', { bubbles: true }));
    });
    act(() => {
      zone?.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
      zone?.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    });

    const rows = rowsText(view.container);
    expect(rows.length).toBe(3);
    expect(rows[0]).toContain('Field B');
    expect(rows[1]).toContain('Field A');
    expect(rows[2]).toContain('Send');
  });
});
