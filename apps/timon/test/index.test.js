import { describe, it, expect, beforeEach } from 'vitest';
import { apply } from '../lib/index.js';
import { createFakeTrameforms, addSubmission } from './fake-trameforms.js';

const KEY_A = 'tfk_test1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_B = 'tfk_test5678_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const TYPE = 'trameforms:instance@1';

/**
 * Minimal PluginContext: captures the routes and the connection type
 * registered by apply(), and serves one signed-in account at a time (the
 * session holder is mutable, like a browser session that changes account).
 * forUser/userSecret refuse any account but the caller's, like Timon does
 * inside a request.
 */
function createHost({ session, connections = {}, secrets = {}, settings = {}, fetchFn }) {
  const routes = new Map();
  const router = {
    get: (path, handler) => routes.set(`GET ${path}`, handler),
    post: (path, handler) => routes.set(`POST ${path}`, handler),
    put: (path, handler) => routes.set(`PUT ${path}`, handler),
  };
  const registered = [];
  const ctx = {
    id: 'trameforms',
    settings: { get: (key) => settings[key] },
    user: () => session.user,
    connections: {
      registerType: (definition) => registered.push(definition),
      forUser: async (userId) => {
        if (userId !== session.user?.id) throw new Error('forUser refused: not the caller');
        return connections[userId] ?? [];
      },
      userSecret: async (userId, connectionId, name) => {
        if (userId !== session.user?.id) throw new Error('userSecret refused: not the caller');
        return secrets[`${userId}:${connectionId}:${name}`];
      },
    },
    router: () => router,
    fetch: fetchFn,
    log: { info() {}, warn() {} },
    mcpServers: { put: async () => {} },
  };
  return { ctx, routes, registered };
}

/** An approved, enabled connection of the plugin's type. */
function connection(overrides = {}) {
  return {
    id: 'conn-1',
    type: TYPE,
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
    ...overrides,
  };
}

function createRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
}

async function call(routes, method, path, { query = {}, params = {}, body } = {}) {
  const handler = routes.get(`${method} ${path}`);
  if (!handler) throw new Error(`No route ${method} ${path}`);
  const res = createRes();
  await handler({ query, params, body }, res);
  return res;
}

/** A fake Trameforms that records the Authorization header of each call. */
function recordingFake(apiKey) {
  const fake = createFakeTrameforms({ apiKey });
  const authorizations = [];
  const fetch = async (url, init = {}) => {
    authorizations.push(init.headers?.Authorization ?? null);
    return fake.fetch(url, init);
  };
  return { ...fake, fetch, authorizations };
}

describe('host half (plugin routes)', () => {
  let fake;
  let session;
  let host;

  beforeEach(async () => {
    fake = recordingFake(KEY_A);
    session = { user: { id: 'user-a', email: 'a@zztest.local', name: 'ZZTEST A', is_superadmin: false } };
    host = createHost({
      session,
      connections: { 'user-a': [connection()] },
      secrets: { 'user-a:conn-1:apiKey': KEY_A },
      fetchFn: fake.fetch,
    });
    await apply(host.ctx);
  });

  it('declares the connection type, with a Test button that calls the API v1', async () => {
    expect(host.registered).toHaveLength(1);
    const definition = host.registered[0];
    expect(definition.name).toBe('instance');
    expect(definition.version).toBe(1);
    expect(definition.secrets).toEqual([{ name: 'apiKey', label: 'API key / Clé API', required: true }]);
    // The config parser accepts an empty config and refuses any key.
    expect(definition.configSchema.parse(undefined)).toEqual({});
    expect(definition.configSchema.parse({})).toEqual({});
    expect(() => definition.configSchema.parse({ workspace: 'x' })).toThrow();

    const context = (key, url = 'https://forms.example.com') => ({
      connection: connection({ url }),
      secret: async () => key,
      fetch: fake.fetch,
      signal: undefined,
    });
    await expect(definition.test(context(KEY_A))).resolves.toEqual({
      ok: true,
      message: 'Trameforms answered: the address and the key work.',
    });
    const wrongKey = await definition.test(context('tfk_wrong'));
    expect(wrongKey.ok).toBe(false);
    expect(wrongKey.message).toContain('401');
    const noKey = await definition.test(context(undefined));
    expect(noKey.ok).toBe(false);
    // Plain http on a remote host stays refused, in the Test button too.
    const insecure = await definition.test(context(KEY_A, 'http://forms.example.com'));
    expect(insecure.ok).toBe(false);
    expect(insecure.message).toContain('cleartext');
  });

  it('reports no_connection with a link when the account has no connection', async () => {
    const empty = createHost({ session, connections: {}, fetchFn: fake.fetch });
    await apply(empty.ctx);
    const status = await call(empty.routes, 'GET', '/status');
    expect(status.body).toEqual({
      configured: false,
      code: 'no_connection',
      connectUrl: `/settings/connections?type=${encodeURIComponent(TYPE)}&new=1`,
    });
    const forms = await call(empty.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(400);
    expect(forms.body.code).toBe('no_connection');
    expect(forms.body.connectUrl).toContain('/settings/connections?type=');
  });

  it('distinguishes pending, rejected, disabled and key-less connections, read on each request', async () => {
    // The connection state changes between calls: nothing is cached.
    const connections = { 'user-a': [connection({ approval: 'pending' })] };
    const host2 = createHost({ session, connections, secrets: {}, fetchFn: fake.fetch });
    await apply(host2.ctx);

    expect((await call(host2.routes, 'GET', '/status')).body.code).toBe('connection_pending');

    connections['user-a'] = [connection({ approval: 'rejected' })];
    expect((await call(host2.routes, 'GET', '/status')).body.code).toBe('connection_rejected');

    connections['user-a'] = [connection({ enabled: false })];
    const disabled = await call(host2.routes, 'GET', '/status');
    expect(disabled.body.code).toBe('connection_disabled');
    expect(disabled.body.connectUrl).toBe(`/settings/connections?type=${encodeURIComponent(TYPE)}`);

    // Approved and enabled, but no key in the vault: say so, send nothing.
    connections['user-a'] = [connection()];
    const noKey = await call(host2.routes, 'GET', '/status');
    expect(noKey.body.code).toBe('connection_no_key');
    const forms = await call(host2.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(400);
    expect(forms.body.code).toBe('connection_no_key');
    expect(fake.authorizations).toEqual([]);
  });

  it('reports a refused connection read, without working around it', async () => {
    const refusing = createHost({ session, connections: {}, fetchFn: fake.fetch });
    refusing.ctx.connections.forUser = async () => {
      throw new Error('connections:users:read is missing');
    };
    await apply(refusing.ctx);
    const status = await call(refusing.routes, 'GET', '/status');
    expect(status.body.configured).toBe(false);
    expect(status.body.code).toBe('connection_read_refused');
    const forms = await call(refusing.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(400);
    expect(forms.body.code).toBe('connection_read_refused');
  });

  it('reports no_session when no account is behind the request', async () => {
    const anonymous = createHost({ session: { user: undefined }, connections: {}, fetchFn: fake.fetch });
    await apply(anonymous.ctx);
    const status = await call(anonymous.routes, 'GET', '/status');
    expect(status.body).toMatchObject({ configured: false, code: 'no_session' });
    const forms = await call(anonymous.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(401);
    expect(forms.body.code).toBe('no_session');
  });

  it('reports the normalized instance URL when connected', async () => {
    const res = await call(host.routes, 'GET', '/status');
    expect(res.body).toEqual({ configured: true, instanceUrl: 'https://forms.example.com' });
  });

  it('refuses a plain-http connection URL (insecure_url)', async () => {
    const insecure = createHost({
      session,
      connections: { 'user-a': [connection({ url: 'http://forms.example.com' })] },
      secrets: { 'user-a:conn-1:apiKey': KEY_A },
      fetchFn: fake.fetch,
    });
    await apply(insecure.ctx);
    const status = await call(insecure.routes, 'GET', '/status');
    expect(status.body).toMatchObject({ configured: false, code: 'insecure_url' });
    const forms = await call(insecure.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(400);
    expect(forms.body.code).toBe('insecure_url');
    expect(fake.authorizations).toEqual([]);
  });

  it('uses the connection of the account behind the call, never another account’s key', async () => {
    const fakeB = recordingFake(KEY_B);
    const both = createHost({
      session,
      connections: {
        'user-a': [connection({ id: 'conn-a', url: 'https://a.example.com' })],
        'user-b': [connection({ id: 'conn-b', url: 'https://b.example.com' })],
      },
      secrets: { 'user-a:conn-a:apiKey': KEY_A, 'user-b:conn-b:apiKey': KEY_B },
      fetchFn: async (url, init) => {
        // Route each call to the fake of the instance it targets.
        const target = String(url).includes('b.example.com') ? fakeB : fake;
        return target.fetch(url, init);
      },
    });
    await apply(both.ctx);

    // Account A creates a form on instance A.
    const created = await call(both.routes, 'POST', '/forms', { body: { title: 'ZZTEST A', slug: 'zztest-a' } });
    expect(created.statusCode).toBe(201);
    expect(fake.authorizations.at(-1)).toBe(`Bearer ${KEY_A}`);

    // Account B signs in: it sees instance B, not A's forms, with B's key.
    session.user = { id: 'user-b', email: 'b@zztest.local', name: 'ZZTEST B', is_superadmin: false };
    const listB = await call(both.routes, 'GET', '/forms', { query: { status: 'all' } });
    expect(listB.statusCode).toBe(200);
    expect(listB.body.data).toEqual([]);
    expect(fakeB.authorizations.at(-1)).toBe(`Bearer ${KEY_B}`);
    expect(fake.authorizations.filter((auth) => auth === `Bearer ${KEY_B}`)).toEqual([]);

    // Back to A: A's form is there again.
    session.user = { id: 'user-a', email: 'a@zztest.local', name: 'ZZTEST A', is_superadmin: false };
    const listA = await call(both.routes, 'GET', '/forms', { query: { status: 'all' } });
    expect(listA.body.data.map((form) => form.slug)).toContain('zztest-a');

    // No response ever carries a key.
    const serialized = JSON.stringify(created.body) + JSON.stringify(listA.body) + JSON.stringify(listB.body);
    expect(serialized).not.toContain(KEY_A);
    expect(serialized).not.toContain(KEY_B);
    expect(serialized).not.toContain('tfk_');
  });

  it('mentions deprecated instance-wide settings without ever using them', async () => {
    const legacy = createHost({
      session,
      connections: {},
      settings: { instanceUrl: 'https://forms.example.com', apiKey: KEY_A },
      fetchFn: fake.fetch,
    });
    await apply(legacy.ctx);
    const status = await call(legacy.routes, 'GET', '/status');
    expect(status.body).toMatchObject({ configured: false, code: 'no_connection', legacy: true });
    const forms = await call(legacy.routes, 'GET', '/forms');
    expect(forms.statusCode).toBe(400);
    expect(forms.body.code).toBe('no_connection');
    expect(forms.body.legacy).toBe(true);
    // The old key is not sent anywhere.
    expect(fake.authorizations).toEqual([]);
  });

  it('runs the create → edit draft → publish loop through the page routes', async () => {
    // Create with a schema (what the page sends when the schema field is filled)
    const created = await call(host.routes, 'POST', '/forms', {
      body: {
        title: 'ZZTEST Host loop',
        slug: 'zztest-host-loop',
        schema: {
          display: 'form',
          components: [
            { type: 'textfield', key: 'nom', label: 'Nom', input: true },
            { type: 'button', key: 'submit', action: 'submit', label: 'Envoyer', input: true },
          ],
        },
      },
    });
    expect(created.statusCode).toBe(201);
    const draftId = created.body.data.draft.id;

    // List with status=all (the page's first request)
    const list = await call(host.routes, 'GET', '/forms', { query: { status: 'all' } });
    expect(list.body.data.map((f) => f.slug)).toContain('zztest-host-loop');

    // Read the draft (the editor's first call)
    const draft = await call(host.routes, 'GET', '/forms/:slug/draft', {
      params: { slug: 'zztest-host-loop' },
    });
    expect(draft.body.data.draft.id).toBe(draftId);

    // Save the draft (the editor's save button)
    const saved = await call(host.routes, 'PUT', '/forms/:slug/draft', {
      params: { slug: 'zztest-host-loop' },
      body: {
        draftId,
        schema: {
          display: 'form',
          components: [
            { type: 'textfield', key: 'email', label: 'Email', input: true },
            { type: 'button', key: 'submit', action: 'submit', label: 'Envoyer', input: true },
          ],
        },
      },
    });
    expect(saved.body.data.draft.schema.components[0].key).toBe('email');

    // Publish (the page's explicit, confirmed action)
    const published = await call(host.routes, 'POST', '/forms/:slug/publish', {
      params: { slug: 'zztest-host-loop' },
      body: { draftId: saved.body.data.draft.id },
    });
    expect(published.body.data.status).toBe('published');
    expect(published.body.data.publicPath).toBe('/f/zztest-host-loop');

    // Read the responses
    addSubmission(fake.state, 'zztest-host-loop', { email: 'a@b.c' });
    const subs = await call(host.routes, 'GET', '/forms/:slug/submissions', {
      params: { slug: 'zztest-host-loop' },
    });
    expect(subs.body.data).toHaveLength(1);
    expect(subs.body.data[0].data.email).toBe('a@b.c');
  });

  it('passes the upstream 403 through (the page falls back on this signal)', async () => {
    fake.state.scopes.delete('forms:write');
    const res = await call(host.routes, 'GET', '/forms', { query: { status: 'all' } });
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('http_403');
    // The unfiltered list still works with forms:read alone.
    const fallback = await call(host.routes, 'GET', '/forms');
    expect(fallback.statusCode).toBe(200);
    expect(fallback.body.data).toEqual([]);
  });

  it('never leaks the API key in route responses', async () => {
    const created = await call(host.routes, 'POST', '/forms', {
      body: { title: 'ZZTEST Leak', slug: 'zztest-leak' },
    });
    const status = await call(host.routes, 'GET', '/status');
    const serialized = JSON.stringify(created.body) + JSON.stringify(status.body);
    expect(serialized).not.toContain(KEY_A);
    expect(serialized).not.toContain('tfk_');
  });

  describe('MCP endpoint', () => {
    it('serves tools/list without any connection', async () => {
      const empty = createHost({ session, connections: {}, fetchFn: fake.fetch });
      await apply(empty.ctx);
      const res = await call(empty.routes, 'POST', '/mcp', {
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(res.body.result.tools.length).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toContain(KEY_A);
    });

    it('answers a clear tool error when the account has no connection', async () => {
      const empty = createHost({ session, connections: {}, fetchFn: fake.fetch });
      await apply(empty.ctx);
      const res = await call(empty.routes, 'POST', '/mcp', {
        body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'trameforms_list_forms', arguments: {} } },
      });
      expect(res.body.result.isError).toBe(true);
      const payload = JSON.parse(res.body.result.content[0].text);
      expect(payload.code).toBe('no_connection');
      expect(fake.authorizations).toEqual([]);
    });

    it('resolves the account behind the call, never another account’s key', async () => {
      const fakeB = recordingFake(KEY_B);
      const both = createHost({
        session,
        connections: {
          'user-a': [connection({ id: 'conn-a', url: 'https://a.example.com' })],
          'user-b': [connection({ id: 'conn-b', url: 'https://b.example.com' })],
        },
        secrets: { 'user-a:conn-a:apiKey': KEY_A, 'user-b:conn-b:apiKey': KEY_B },
        fetchFn: async (url, init) => {
          const target = String(url).includes('b.example.com') ? fakeB : fake;
          return target.fetch(url, init);
        },
      });
      await apply(both.ctx);
      const callTool = (id) =>
        call(both.routes, 'POST', '/mcp', {
          body: { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'trameforms_list_forms', arguments: { status: 'all' } } },
        });

      const asA = await callTool(1);
      expect(asA.body.result.isError).toBeUndefined();
      expect(fake.authorizations.at(-1)).toBe(`Bearer ${KEY_A}`);

      session.user = { id: 'user-b', email: 'b@zztest.local', name: 'ZZTEST B', is_superadmin: false };
      const asB = await callTool(2);
      expect(asB.body.result.isError).toBeUndefined();
      expect(fakeB.authorizations.at(-1)).toBe(`Bearer ${KEY_B}`);
      expect(fake.authorizations.filter((auth) => auth === `Bearer ${KEY_B}`)).toEqual([]);

      const serialized = JSON.stringify(asA.body) + JSON.stringify(asB.body);
      expect(serialized).not.toContain(KEY_A);
      expect(serialized).not.toContain(KEY_B);
      expect(serialized).not.toContain('tfk_');
    });
  });
});
