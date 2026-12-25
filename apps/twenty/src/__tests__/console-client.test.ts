import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { callConsoleApi, ConsoleError, errorCodeOf } from 'src/lib/console-client';

// Appel de la console depuis le composant front : l'adresse de la route DOIT être absolue.
// Régression couverte : l'ancien code appelait fetch('/s/trameforms/api') — une adresse relative
// que le bac à sable Twenty refuse (« Failed to parse URL »), ce qui rendait la console
// inutilisable alors que les tests existants restaient verts. Ces tests injectent un fetch
// espion et vérifient l'URL réellement demandée, les en-têtes, le corps et l'adaptation des
// erreurs de RestApiClientError.

const TWENTY_URL = 'https://twenty.zztest.example';
const TOKEN = 'zztest-token';

type Call = { url: string; init: { method?: string; headers?: Headers; body?: string } };

function spyFetch(handler: (call: Call) => { status: number; body?: string } | Response): { fetch: typeof globalThis.fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch = (async (url: unknown, init?: { method?: string; headers?: Headers; body?: string }) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    const result = handler(call);
    if (result instanceof Response) return result;
    return new Response(result.body ?? '', { status: result.status, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = { TWENTY_API_URL: process.env.TWENTY_API_URL, TWENTY_FUNCTIONS_URL: process.env.TWENTY_FUNCTIONS_URL };
  process.env.TWENTY_API_URL = TWENTY_URL;
  delete process.env.TWENTY_FUNCTIONS_URL;
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  delete (globalThis as { frontComponentHostCommunicationApi?: unknown }).frontComponentHostCommunicationApi;
});

describe('adresse de la route console', () => {
  it("demande une URL ABSOLUE résolue depuis TWENTY_API_URL (jamais l'adresse relative qui échoue dans le bac à sable)", async () => {
    const { fetch, calls } = spyFetch(() => ({ status: 200, body: '{"data":[]}' }));
    await callConsoleApi('forms.list', {}, { token: TOKEN, fetch });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${TWENTY_URL}/s/trameforms/api`);
    expect(calls[0].url.startsWith('https://')).toBe(true);
  });

  it('résout aussi via TWENTY_FUNCTIONS_URL quand elle est définie', async () => {
    process.env.TWENTY_FUNCTIONS_URL = 'https://functions.zztest.example';
    const { fetch, calls } = spyFetch(() => ({ status: 200, body: '{"data":[]}' }));
    await callConsoleApi('forms.list', {}, { token: TOKEN, fetch });
    expect(calls[0].url).toBe('https://functions.zztest.example/trameforms/api');
  });

  it('envoie un POST JSON authentifié avec l’action et ses paramètres', async () => {
    const { fetch, calls } = spyFetch(() => ({ status: 200, body: '{"data":[]}' }));
    await callConsoleApi('draft.save', { slug: 'zztest', schema: { display: 'form' } }, { token: TOKEN, fetch });
    const [call] = calls;
    expect(call.init.method).toBe('POST');
    expect(new Headers(call.init.headers).get('content-type')).toBe('application/json');
    expect(new Headers(call.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(call.init.body ?? '')).toEqual({ action: 'draft.save', slug: 'zztest', schema: { display: 'form' } });
  });
});

describe('jeton', () => {
  it('refuse sans jeton (ni option ni hôte)', async () => {
    const { fetch, calls } = spyFetch(() => ({ status: 200, body: '{}' }));
    await expect(callConsoleApi('forms.list', {}, { fetch })).rejects.toMatchObject({ code: 'no_host_token' });
    expect(calls).toHaveLength(0);
  });

  it('renouvelle le jeton sur un 401 via l’hôte et rejoue la requête une fois', async () => {
    (globalThis as { frontComponentHostCommunicationApi?: unknown }).frontComponentHostCommunicationApi = {
      requestAccessTokenRefresh: async () => 'zztest-refreshed',
    };
    let answered = 0;
    const { fetch, calls } = spyFetch(() => {
      answered += 1;
      return answered === 1 ? { status: 401, body: '{"message":"unauthorized"}' } : { status: 200, body: '{"data":[]}' };
    });
    const body = await callConsoleApi('forms.list', {}, { token: TOKEN, fetch });
    expect(body).toEqual({ data: [] });
    expect(calls).toHaveLength(2);
    expect(new Headers(calls[0].init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(new Headers(calls[1].init.headers).get('authorization')).toBe('Bearer zztest-refreshed');
  });
});

describe('adaptation des erreurs (RestApiClientError : status, body)', () => {
  it('lit le code stable dans le corps d’erreur relayé', async () => {
    const { fetch } = spyFetch(() => ({ status: 400, body: '{"ok":false,"error":"invalid_slug"}' }));
    await expect(callConsoleApi('forms.create', { title: 'x' }, { token: TOKEN, fetch })).rejects.toMatchObject({
      code: 'invalid_slug',
      status: 400,
    });
  });

  it('préfère body.code à body.error', async () => {
    const { fetch } = spyFetch(() => ({ status: 502, body: '{"code":"trameforms_unreachable"}' }));
    await expect(callConsoleApi('forms.list', {}, { token: TOKEN, fetch })).rejects.toMatchObject({
      code: 'trameforms_unreachable',
      status: 502,
    });
  });

  it('retombe sur http_<status> quand le corps ne porte pas de code', async () => {
    const { fetch } = spyFetch(() => ({ status: 500, body: 'oops' }));
    await expect(callConsoleApi('forms.list', {}, { token: TOKEN, fetch })).rejects.toMatchObject({ code: 'http_500', status: 500 });
  });

  it('traduit une panne réseau en network_error', async () => {
    const fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof globalThis.fetch;
    await expect(callConsoleApi('forms.list', {}, { token: TOKEN, fetch })).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });

  it('signale une URL Twenty absente comme console_not_configured', async () => {
    delete process.env.TWENTY_API_URL;
    const { fetch, calls } = spyFetch(() => ({ status: 200, body: '{}' }));
    await expect(callConsoleApi('forms.list', {}, { token: TOKEN, fetch })).rejects.toMatchObject({ code: 'console_not_configured' });
    expect(calls).toHaveLength(0);
  });
});

describe('errorCodeOf', () => {
  it('lit code, puis error, puis http_<status>', () => {
    expect(errorCodeOf({ code: 'a' }, 400)).toBe('a');
    expect(errorCodeOf({ error: 'b' }, 400)).toBe('b');
    expect(errorCodeOf(null, 503)).toBe('http_503');
    expect(errorCodeOf('texte', 500)).toBe('http_500');
  });
});

describe('ConsoleError', () => {
  it('est une Error avec code et status', () => {
    const error = new ConsoleError('invalid_json', 0);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('invalid_json');
    expect(error.status).toBe(0);
  });
});
