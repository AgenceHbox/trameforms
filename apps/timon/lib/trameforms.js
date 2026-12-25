/**
 * Trameforms API v1 client — pure functions, testable without network.
 *
 * Every function takes a `fetch` implementation and a configuration
 * ({ baseUrl, apiKey }), so tests can inject a fake fetch backed by an
 * in-memory Trameforms. The API key stays server-side: it is only ever
 * placed in the Authorization header of the outgoing request.
 *
 * API reference: docs/api-v1.md
 */

/** @typedef {{ baseUrl: string, apiKey: string }} TrameformsConfig */
/** @typedef {typeof fetch} FetchFn */

export class TrameformsError extends Error {
  /**
   * @param {string} code - Stable error code (from the API or the client).
   * @param {string} message - Human-readable message (French, from the server).
   * @param {number} status - HTTP status code.
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'TrameformsError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Loopback hosts allowed over plain http (local development only): anywhere
 * else, the Bearer API key would travel in cleartext.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Normalize the base URL: trim trailing slashes, require an http(s) URL and
 * refuse plain http outside loopback hosts — the API key is a Bearer token
 * and must never travel in cleartext (http stays allowed on
 * localhost/127.0.0.1/::1 for local development).
 *
 * @param {string} url
 * @returns {string}
 * @throws {TrameformsError} `invalid_url` (unparseable or non-http(s) URL,
 *   status 400) or `insecure_url` (plain http on a remote host, status 400).
 */
export function normalizeBaseUrl(url) {
  const trimmed = url.trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new TrameformsError(
      'invalid_url',
      `Invalid instance URL "${url}": expected a full URL such as https://forms.example.com.`,
      400,
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new TrameformsError(
      'invalid_url',
      `Unsupported protocol "${parsed.protocol}": the instance URL must use https.`,
      400,
    );
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new TrameformsError(
      'insecure_url',
      `Refusing plain http for "${parsed.hostname}": the API key would travel in cleartext. ` +
        'Use https (http is accepted only on localhost/127.0.0.1 for local development).',
      400,
    );
  }
  return trimmed;
}

/**
 * Build the Authorization header value.
 * @param {string} apiKey
 * @returns {string}
 */
function authHeader(apiKey) {
  return `Bearer ${apiKey}`;
}

/**
 * Perform a JSON request against the Trameforms API v1.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} method
 * @param {string} path - Path under /api/v1, e.g. "/forms".
 * @param {unknown} [body]
 * @returns {Promise<{ status: number, body: any }>}
 */
async function request(fetchFn, config, method, path, body) {
  const url = `${normalizeBaseUrl(config.baseUrl)}/api/v1${path}`;
  /** @type {RequestInit} */
  const init = {
    method,
    headers: {
      Authorization: authHeader(config.apiKey),
      'Content-Type': 'application/json',
    },
  };
  if (body !== undefined) init.body = JSON.stringify(body);

  let response;
  try {
    response = await fetchFn(url, init);
  } catch (cause) {
    throw new TrameformsError('network_error', `Cannot reach Trameforms at ${config.baseUrl}`, 0);
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const code = payload && typeof payload.code === 'string' ? payload.code : `http_${response.status}`;
    const message =
      payload && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`;
    throw new TrameformsError(code, message, response.status);
  }

  return { status: response.status, body: payload };
}

/**
 * List the widgets of the instance (enabled extra modules included) and of the
 * workspace's library, disabled ones too: a form may still hold them. An older
 * instance ignores the filter and lists its own widgets only (scope forms:read).
 *
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 */
export async function listWidgets(fetchFn, config) {
  const { body } = await request(fetchFn, config, 'GET', '/widgets?status=all');
  return body;
}

/**
 * List forms. Without a status filter, only published forms are returned
 * (scope forms:read). With a status filter, scope forms:write is required.
 *
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {{ status?: string, page?: number, limit?: number }} [options]
 */
export async function listForms(fetchFn, config, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set('status', options.status);
  if (options.page) params.set('page', String(options.page));
  if (options.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  const { body } = await request(fetchFn, config, 'GET', `/forms${qs ? `?${qs}` : ''}`);
  return body;
}

/**
 * Get a published form by slug (scope forms:read).
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 */
export async function getForm(fetchFn, config, slug) {
  const { body } = await request(fetchFn, config, 'GET', `/forms/${encodeURIComponent(slug)}`);
  return body;
}

/**
 * Create a form as a draft (scope forms:write). Always responds 201.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {{ title: string, slug?: string, schema?: unknown }} input
 */
export async function createForm(fetchFn, config, input) {
  const { body } = await request(fetchFn, config, 'POST', '/forms', input);
  return body;
}

/**
 * Read the draft of a form (scope forms:write).
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 */
export async function getDraft(fetchFn, config, slug) {
  const { body } = await request(fetchFn, config, 'GET', `/forms/${encodeURIComponent(slug)}/draft`);
  return body;
}

/**
 * Save the draft of a form (scope forms:write).
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 * @param {{ schema: unknown, draftId?: string }} input
 */
export async function saveDraft(fetchFn, config, slug, input) {
  const { body } = await request(
    fetchFn,
    config,
    'PUT',
    `/forms/${encodeURIComponent(slug)}/draft`,
    input,
  );
  return body;
}

/**
 * Publish a draft (scope forms:publish). Explicit action.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 * @param {string} draftId
 */
export async function publishForm(fetchFn, config, slug, draftId) {
  const { body } = await request(fetchFn, config, 'POST', `/forms/${encodeURIComponent(slug)}/publish`, {
    draftId,
  });
  return body;
}

/**
 * Unpublish a form (scope forms:publish). Explicit action.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 */
export async function unpublishForm(fetchFn, config, slug) {
  const { body } = await request(fetchFn, config, 'POST', `/forms/${encodeURIComponent(slug)}/unpublish`);
  return body;
}

/**
 * List submissions of a form (scope submissions:read).
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} slug
 * @param {{ page?: number, limit?: number }} [options]
 */
export async function listSubmissions(fetchFn, config, slug, options = {}) {
  const params = new URLSearchParams();
  if (options.page) params.set('page', String(options.page));
  if (options.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  const { body } = await request(
    fetchFn,
    config,
    'GET',
    `/forms/${encodeURIComponent(slug)}/submissions${qs ? `?${qs}` : ''}`,
  );
  return body;
}
