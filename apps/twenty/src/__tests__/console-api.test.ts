import { describe, expect, it } from 'vitest';

import { consoleApiSecrets, handleConsoleApi, type FetchLike } from 'src/lib/console-api';

// Relais de la console vers l'API v1 : allowlist stricte, clé attachée côté serveur, paramètres
// validés avant interpolation d'URL, aucun secret dans les journaux ni les réponses.

const ENV = {
  TRAMEFORMS_API_URL: 'https://forms.zztest.example',
  TRAMEFORMS_API_KEY: 'tfk_zztest01_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
};

type Call = { url: string; init: { method: string; headers: Record<string, string>; body?: string } };

function fakeFetch(handler: (call: Call) => { status: number; body: unknown }): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return handler({ url, init });
  };
  return { fetchImpl, calls };
}

const OK = { status: 200, body: { data: [] } };

describe('réglages de la console', () => {
  it('exige URL et clé, https (ou http local), sans chemin', () => {
    expect(consoleApiSecrets(ENV)).toEqual({ baseUrl: 'https://forms.zztest.example', apiKey: ENV.TRAMEFORMS_API_KEY });
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_URL: 'http://localhost:3000' })?.baseUrl).toBe('http://localhost:3000');
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_URL: 'http://forms.zztest.example' })).toBeNull();
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_URL: 'https://forms.zztest.example/api' })).toBeNull();
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_URL: 'not-a-url' })).toBeNull();
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_KEY: '' })).toBeNull();
    expect(consoleApiSecrets({ ...ENV, TRAMEFORMS_API_KEY: '[REDACTED]' })).toBeNull();
    expect(consoleApiSecrets({ TRAMEFORMS_API_URL: ENV.TRAMEFORMS_API_URL })).toBeNull();
  });

  it('répond 503 sans configuration, sans appeler Trameforms', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    const result = await handleConsoleApi({ body: { action: 'forms.list' }, env: {}, fetchImpl });
    expect(result.status).toBe(503);
    expect(result.body).toEqual({ ok: false, error: 'console_not_configured' });
    expect(calls).toHaveLength(0);
  });
});

describe('allowlist des actions', () => {
  it('rejette une action inconnue et un corps invalide', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    expect((await handleConsoleApi({ body: { action: 'forms.delete' }, env: ENV, fetchImpl })).status).toBe(400);
    expect((await handleConsoleApi({ body: { action: 42 }, env: ENV, fetchImpl })).status).toBe(400);
    expect((await handleConsoleApi({ body: null, env: ENV, fetchImpl })).status).toBe(400);
    expect((await handleConsoleApi({ body: 'forms.list', env: ENV, fetchImpl })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('forms.list interroge les formulaires de tous états', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    const result = await handleConsoleApi({ body: { action: 'forms.list' }, env: ENV, fetchImpl });
    expect(result.status).toBe(200);
    expect(calls[0].url).toBe('https://forms.zztest.example/api/v1/forms?status=all');
    expect(calls[0].init.method).toBe('GET');
  });

  it('widgets.list lit les widgets proposés par l’instance, désactivés compris', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    await handleConsoleApi({ body: { action: 'widgets.list' }, env: ENV, fetchImpl });
    expect(calls[0]).toMatchObject({ url: 'https://forms.zztest.example/api/v1/widgets?status=all', init: { method: 'GET' } });
  });

  it('attache la clé en en-tête Authorization, jamais dans l’URL ni le corps', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    await handleConsoleApi({ body: { action: 'forms.list' }, env: ENV, fetchImpl });
    expect(calls[0].init.headers.authorization).toBe(`Bearer ${ENV.TRAMEFORMS_API_KEY}`);
    expect(calls[0].url).not.toContain(ENV.TRAMEFORMS_API_KEY);
    expect(calls[0].init.body).toBeUndefined();
  });
});

describe('validation des paramètres', () => {
  it('refuse un slug qui sortirait du chemin (injection)', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    for (const slug of ['../admin', 'a/b', 'a?b', 'a#b', 'A', '-abc', 'abc-', 'a'.repeat(81), ''] ) {
      const result = await handleConsoleApi({ body: { action: 'draft.get', slug }, env: ENV, fetchImpl });
      expect(result.status).toBe(400);
      expect(result.body).toEqual({ ok: false, error: 'invalid_slug' });
    }
    expect(calls).toHaveLength(0);
  });

  it('accepte un slug valide et l’interpole dans le chemin', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    const result = await handleConsoleApi({ body: { action: 'draft.get', slug: 'zztest-contact-2' }, env: ENV, fetchImpl });
    expect(result.status).toBe(200);
    expect(calls[0].url).toBe('https://forms.zztest.example/api/v1/forms/zztest-contact-2/draft');
  });

  it('valide titre, schéma, draftId, mapping et identifiant de transmission', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    const cases: [unknown, string][] = [
      [{ action: 'forms.create', title: 'x' }, 'invalid_title'],
      [{ action: 'forms.create', title: 'Ok', slug: 'BAD SLUG' }, 'invalid_slug'],
      [{ action: 'forms.create', title: 'Ok', schema: 'not-an-object' }, 'invalid_schema'],
      [{ action: 'draft.save', slug: 'zztest', schema: {} , draftId: '../x' }, 'invalid_draft_id'],
      [{ action: 'forms.publish', slug: 'zztest' }, 'invalid_draft_id'],
      [{ action: 'mapping.set', slug: 'zztest', mapping: 'text' }, 'invalid_mapping'],
      [{ action: 'deliveries.retry', id: '../x' }, 'invalid_delivery_id'],
      [{ action: 'deliveries.list', form: 'BAD' }, 'invalid_slug'],
    ];
    for (const [body, code] of cases) {
      const result = await handleConsoleApi({ body, env: ENV, fetchImpl });
      expect(result.status).toBe(400);
      expect(result.body).toEqual({ ok: false, error: code });
    }
    expect(calls).toHaveLength(0);
  });

  it('plafonne le corps sortant (1 Mo côté API v1)', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    const big = 'x'.repeat(901_000);
    const result = await handleConsoleApi(
      { body: { action: 'draft.save', slug: 'zztest', schema: { display: 'form', components: [{ key: big }] } }, env: ENV, fetchImpl },
    );
    expect(result.status).toBe(413);
    expect(result.body).toEqual({ ok: false, error: 'params_too_large' });
    expect(calls).toHaveLength(0);
  });
});

describe('requêtes sortantes', () => {
  it('forms.create envoie titre, slug et schéma en POST', async () => {
    const { fetchImpl, calls } = fakeFetch(() => ({ status: 201, body: { data: { slug: 'zztest-contact' } } }));
    const result = await handleConsoleApi(
      { body: { action: 'forms.create', title: '  ZZTEST Contact  ', slug: 'zztest-contact', schema: { display: 'form', components: [] } }, env: ENV, fetchImpl },
    );
    expect(result.status).toBe(201);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].url).toBe('https://forms.zztest.example/api/v1/forms');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      title: 'ZZTEST Contact',
      slug: 'zztest-contact',
      schema: { display: 'form', components: [] },
    });
  });

  it('draft.save omnibus le draftId quand un brouillon est ouvert, et l’omet sinon', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    await handleConsoleApi({ body: { action: 'draft.save', slug: 'zztest', schema: { a: 1 }, draftId: 'draft_1' }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'draft.save', slug: 'zztest', schema: { a: 1 } }, env: ENV, fetchImpl });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ schema: { a: 1 }, draftId: 'draft_1' });
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ schema: { a: 1 } });
    expect(calls[0].init.method).toBe('PUT');
    expect(calls[0].url).toBe('https://forms.zztest.example/api/v1/forms/zztest/draft');
  });

  it('publish, unpublish, restore, mapping et retry ciblent les bonnes routes', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    await handleConsoleApi({ body: { action: 'forms.publish', slug: 'zztest', draftId: 'd1' }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'forms.unpublish', slug: 'zztest' }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'forms.restore', slug: 'zztest' }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'mapping.set', slug: 'zztest', mapping: null }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'deliveries.retry', id: 'dlv_1' }, env: ENV, fetchImpl });
    await handleConsoleApi({ body: { action: 'deliveries.list' }, env: ENV, fetchImpl });
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST https://forms.zztest.example/api/v1/forms/zztest/publish',
      'POST https://forms.zztest.example/api/v1/forms/zztest/unpublish',
      'POST https://forms.zztest.example/api/v1/forms/zztest/restore',
      'PUT https://forms.zztest.example/api/v1/forms/zztest/mapping',
      'POST https://forms.zztest.example/api/v1/deliveries/dlv_1/retry',
      'GET https://forms.zztest.example/api/v1/deliveries?status=failed',
    ]);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ draftId: 'd1' });
    expect(JSON.parse(calls[3].init.body as string)).toEqual({ mapping: null });
  });

  it('deliveries.list filtre par formulaire quand demandé', async () => {
    const { fetchImpl, calls } = fakeFetch(() => OK);
    await handleConsoleApi({ body: { action: 'deliveries.list', form: 'zztest-contact' }, env: ENV, fetchImpl });
    expect(calls[0].url).toBe('https://forms.zztest.example/api/v1/deliveries?status=failed&form=zztest-contact');
  });
});

describe('réponses et erreurs', () => {
  it('relais le statut et le corps JSON de l’API v1 (refus inclus)', async () => {
    const { fetchImpl } = fakeFetch(() => ({ status: 409, body: { error: 'Slug déjà pris.', code: 'slug_taken' } }));
    const result = await handleConsoleApi({ body: { action: 'forms.create', title: 'ZZTEST' }, env: ENV, fetchImpl });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({ error: 'Slug déjà pris.', code: 'slug_taken' });
  });

  it('répond 502 si Trameforms est injoignable ou répond du non-JSON', async () => {
    const down: FetchLike = async () => {
      throw new Error('ECONNREFUSED');
    };
    expect((await handleConsoleApi({ body: { action: 'forms.list' }, env: ENV, fetchImpl: down })).body).toEqual({
      ok: false,
      error: 'trameforms_unreachable',
    });
    const { fetchImpl } = fakeFetch(() => ({ status: 200, body: null }));
    expect((await handleConsoleApi({ body: { action: 'forms.list' }, env: ENV, fetchImpl })).body).toEqual({
      ok: false,
      error: 'invalid_upstream_response',
    });
  });

  it('ne journalise ni la clé ni les données saisies', async () => {
    const logs: string[] = [];
    const down: FetchLike = async () => {
      throw new Error('ECONNREFUSED');
    };
    await handleConsoleApi({
      body: { action: 'forms.create', title: 'ZZTEST Secret Title', slug: 'zztest' },
      env: ENV,
      fetchImpl: down,
      log: (message) => logs.push(message),
    });
    expect(logs.join('\n')).not.toContain(ENV.TRAMEFORMS_API_KEY);
    expect(logs.join('\n')).not.toContain('ZZTEST Secret Title');
  });
});
