/**
 * Trameforms plugin — host half.
 *
 * Runs inside the Timon daemon. Each account connects its own Trameforms
 * instance (address + API key) in Settings → Secrets → Connections: the plugin
 * declares that connection type, and inside every request reads the connection
 * of the account behind the call — never a cached one, never another account's.
 * The API key never leaves this half: it comes from the vault and goes only
 * into the Authorization header of outgoing requests to the Trameforms API v1.
 */

import {
  listForms,
  listWidgets,
  getForm,
  createForm,
  getDraft,
  saveDraft,
  publishForm,
  unpublishForm,
  listSubmissions,
  TrameformsError,
  normalizeBaseUrl,
} from './trameforms.js';
import { handleMcpMessage } from './mcp.js';

export const name = 'trameforms';
export const inject = ['settings'];

/** Qualified id of the connection type this plugin declares: <plugin>:<name>@<version>. */
const CONNECTION_TYPE = 'trameforms:instance@1';
/** Name of the vault secret that holds the Trameforms API key. */
const KEY_SECRET = 'apiKey';

/**
 * The connection holds no configuration beyond its address: a handwritten
 * parser (PluginIntegrationSchema) that accepts an empty object only.
 */
const configSchema = {
  parse(value) {
    if (value === undefined || value === null) return {};
    if (typeof value !== 'object' || Array.isArray(value)) throw new Error('config must be an object');
    const keys = Object.keys(value);
    if (keys.length > 0) throw new Error(`unknown config keys: ${keys.join(', ')}`);
    return {};
  },
};

/**
 * Address of the connection settings for this plugin's type. With
 * `newConnection`, the form opens to add one; without, the list of the
 * account's connections of this type (approve, enable, re-enter the key).
 * @param {boolean} newConnection
 * @returns {string}
 */
function connectionsUrl(newConnection) {
  const type = encodeURIComponent(CONNECTION_TYPE);
  return `/settings/connections?type=${type}${newConnection ? '&new=1' : ''}`;
}

/**
 * Old instance-wide settings (0.2.0): still read to say so on an upgrade,
 * never to authenticate a call — one key shared by every account would hand
 * one account the key of another.
 * @param {import('@timon-ai/sdk').PluginContext} ctx
 * @returns {boolean}
 */
function hasLegacySettings(ctx) {
  try {
    return ['instanceUrl', 'apiKey'].some((key) => {
      const value = ctx.settings.get(key);
      return typeof value === 'string' && value.trim() !== '';
    });
  } catch {
    return false;
  }
}

/**
 * Resolve the Trameforms configuration of the account behind the current
 * request. Read inside the request, never cached: `forUser` only accepts the
 * caller's own account inside a request, and `userSecret` answers only for an
 * approved, enabled connection. Another account's key is never read; a refusal
 * is reported, never worked around.
 *
 * @param {import('@timon-ai/sdk').PluginContext} ctx
 * @returns {Promise<{ baseUrl: string, apiKey: string } | { error: string, message?: string, connectUrl?: string, legacy?: boolean }>}
 */
async function readCallerConfig(ctx) {
  const user = typeof ctx.user === 'function' ? ctx.user() : undefined;
  if (!user || typeof user.id !== 'string') return { error: 'no_session' };
  if (!ctx.connections) return { error: 'connections_unavailable' };
  let connections;
  try {
    connections = await ctx.connections.forUser(user.id);
  } catch (error) {
    return { error: 'connection_read_refused', message: error instanceof Error ? error.message : String(error) };
  }
  const mine = connections.filter((connection) => connection.type === CONNECTION_TYPE);
  // Several connections of this type: the first approved and enabled one wins.
  const usable = mine.find((connection) => connection.approval === 'approved' && connection.enabled);
  const legacy = hasLegacySettings(ctx);
  if (!usable) {
    const first = mine[0];
    let error = 'no_connection';
    if (first) {
      if (first.approval === 'pending') error = 'connection_pending';
      else if (first.approval === 'rejected') error = 'connection_rejected';
      else if (!first.enabled) error = 'connection_disabled';
    }
    return { error, connectUrl: connectionsUrl(!first), legacy };
  }
  let apiKey;
  try {
    apiKey = await ctx.connections.userSecret(user.id, usable.id, KEY_SECRET);
  } catch (error) {
    return { error: 'connection_read_refused', message: error instanceof Error ? error.message : String(error) };
  }
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    // A connection with no key: say so rather than send an empty credential.
    return { error: 'connection_no_key', connectUrl: connectionsUrl(false), legacy };
  }
  try {
    return { baseUrl: normalizeBaseUrl(usable.url), apiKey: apiKey.trim() };
  } catch (error) {
    if (error instanceof TrameformsError) {
      // Refused URL (insecure_url, invalid_url): report it like a missing connection.
      return { error: error.code, message: error.message, connectUrl: connectionsUrl(false), legacy };
    }
    throw error;
  }
}

/**
 * Wrap a route handler: resolve the caller's connection, call the handler,
 * translate errors. The connection is read again on every request.
 * @param {import('@timon-ai/sdk').PluginContext} ctx
 * @param {(config: { baseUrl: string, apiKey: string }, req: any, res: any) => Promise<void>} handler
 */
function route(ctx, handler) {
  return async (req, res) => {
    const config = await readCallerConfig(ctx);
    if ('error' in config) {
      res.status(config.error === 'no_session' ? 401 : 400).json({
        error: config.message ?? 'Trameforms is not connected for this account.',
        code: config.error,
        ...(config.connectUrl ? { connectUrl: config.connectUrl } : {}),
        ...(config.legacy ? { legacy: true } : {}),
      });
      return;
    }
    if (!ctx.fetch) {
      res.status(500).json({ error: 'http:outbound permission is missing.', code: 'permission_missing' });
      return;
    }
    try {
      await handler(config, req, res);
    } catch (error) {
      if (error instanceof TrameformsError) {
        res.status(error.status || 502).json({ error: error.message, code: error.code });
        return;
      }
      throw error;
    }
  };
}

/** @param {import('@timon-ai/sdk').PluginContext} ctx */
export async function apply(ctx) {
  // --- Declare the per-user connection type (Settings → Secrets → Connections) ---

  if (ctx.connections?.registerType) {
    try {
      ctx.connections.registerType({
        name: 'instance',
        version: 1,
        // Timon translates its own form, not these labels: both languages in one.
        label: 'Trameforms',
        description: 'A Trameforms instance and its API key. / Une instance Trameforms et sa clé API.',
        configSchema,
        secrets: [{ name: KEY_SECRET, label: 'API key / Clé API', required: true }],
        // The "Test" button of the connection form: a real API v1 call.
        // `fetch` stays on this connection's origin, through the daemon's SSRF guard.
        async test({ connection, secret, fetch, signal }) {
          const apiKey = await secret(KEY_SECRET);
          if (!apiKey) return { ok: false, message: 'No API key is stored for this connection.' };
          let baseUrl;
          try {
            baseUrl = normalizeBaseUrl(connection.url);
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
          }
          try {
            const response = await fetch(`${baseUrl}/api/v1/forms`, {
              headers: { Authorization: `Bearer ${apiKey}`, accept: 'application/json' },
              signal,
            });
            if (response.ok) return { ok: true, message: 'Trameforms answered: the address and the key work.' };
            return { ok: false, message: `Trameforms answered HTTP ${response.status}: check the key and its scopes.` };
          } catch (error) {
            return { ok: false, message: `Trameforms cannot be reached: ${error instanceof Error ? error.message : String(error)}` };
          }
        },
      });
    } catch (error) {
      ctx.log.warn(`Could not register the connection type: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    ctx.log.warn('This Timon has no connections API: the plugin cannot declare its connection type.');
  }

  const router = ctx.router();

  // --- Page API routes (called by the browser half via ctx.api) ---

  router.get('/status', async (req, res) => {
    const config = await readCallerConfig(ctx);
    if ('error' in config) {
      res.json({
        configured: false,
        code: config.error,
        ...(config.message ? { message: config.message } : {}),
        ...(config.connectUrl ? { connectUrl: config.connectUrl } : {}),
        ...(config.legacy ? { legacy: true } : {}),
      });
      return;
    }
    res.json({ configured: true, instanceUrl: config.baseUrl });
  });

  router.get('/forms', route(ctx, async (config, req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await listForms(ctx.fetch, config, { status, page, limit });
    res.json(result);
  }));

  router.get('/widgets', route(ctx, async (config, req, res) => {
    res.json(await listWidgets(ctx.fetch, config));
  }));

  router.get('/forms/:slug', route(ctx, async (config, req, res) => {
    const result = await getForm(ctx.fetch, config, req.params.slug);
    res.json(result);
  }));

  router.post('/forms', route(ctx, async (config, req, res) => {
    const result = await createForm(ctx.fetch, config, req.body ?? {});
    res.status(201).json(result);
  }));

  router.get('/forms/:slug/draft', route(ctx, async (config, req, res) => {
    const result = await getDraft(ctx.fetch, config, req.params.slug);
    res.json(result);
  }));

  router.put('/forms/:slug/draft', route(ctx, async (config, req, res) => {
    const result = await saveDraft(ctx.fetch, config, req.params.slug, req.body ?? {});
    res.json(result);
  }));

  router.post('/forms/:slug/publish', route(ctx, async (config, req, res) => {
    const { draftId } = req.body ?? {};
    if (typeof draftId !== 'string' || draftId === '') {
      res.status(400).json({ error: 'draftId is required.', code: 'invalid_request' });
      return;
    }
    const result = await publishForm(ctx.fetch, config, req.params.slug, draftId);
    res.json(result);
  }));

  router.post('/forms/:slug/unpublish', route(ctx, async (config, req, res) => {
    const result = await unpublishForm(ctx.fetch, config, req.params.slug);
    res.json(result);
  }));

  router.get('/forms/:slug/submissions', route(ctx, async (config, req, res) => {
    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await listSubmissions(ctx.fetch, config, req.params.slug, { page, limit });
    res.json(result);
  }));

  // --- MCP endpoint (agents reach this through Timon's internal relay) ---

  router.post('/mcp', async (req, res) => {
    const message = req.body;
    // The relay hands the request over with the identity of the conversation:
    // ctx.user() names the account it acts for, read here in the request.
    const isToolCall =
      Boolean(message) && typeof message === 'object' && !Array.isArray(message) && message.method === 'tools/call';
    /** @type {{ baseUrl: string, apiKey: string } | null} */
    let config = null;
    if (isToolCall) {
      const resolved = await readCallerConfig(ctx);
      if ('error' in resolved) {
        // The agent reads a clear tool error; no key of another account is used.
        res.json({
          jsonrpc: '2.0',
          id: message.id ?? null,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: resolved.message ?? 'Trameforms is not connected for the account behind this conversation.',
                  code: resolved.error,
                }),
              },
            ],
            isError: true,
          },
        });
        return;
      }
      config = resolved;
      if (!ctx.fetch) {
        res.status(500).json({ error: 'http:outbound permission is missing.', code: 'permission_missing' });
        return;
      }
    }
    try {
      // tools/list, initialize, ping: no Trameforms call, no key needed.
      const response = await handleMcpMessage(ctx.fetch, config, message);
      if (response === null) {
        // Notification: no response body.
        res.status(202).end();
        return;
      }
      res.json(response);
    } catch (error) {
      if (error instanceof TrameformsError) {
        res.status(error.status || 502).json({ error: error.message, code: error.code });
        return;
      }
      throw error;
    }
  });

  // --- Declare the MCP server so agents can be given Trameforms tools ---

  if (ctx.mcpServers) {
    try {
      await ctx.mcpServers.put('trameforms', {
        name: 'trameforms',
        transport: { type: 'plugin', path: '/mcp' },
      });
      ctx.log.info('MCP server "trameforms" declared (plugin route /mcp).');
    } catch (error) {
      ctx.log.warn(`Could not declare MCP server: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
