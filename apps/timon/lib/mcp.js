/**
 * MCP protocol handler — implements the Model Context Protocol (JSON-RPC)
 * for the plugin's own MCP endpoint. Agents reach this endpoint through
 * Timon's internal MCP relay (no network, no token passed on); the plugin
 * adds the Trameforms API key server-side.
 *
 * Protocol: JSON-RPC 2.0 over HTTP POST, methods "tools/list" and "tools/call".
 * Protocol versions: 2025-06-18, 2025-03-26.
 */

import {
  listForms,
  getForm,
  createForm,
  getDraft,
  saveDraft,
  publishForm,
  unpublishForm,
  listSubmissions,
  TrameformsError,
} from './trameforms.js';

/** @typedef {import('./trameforms.js').TrameformsConfig} TrameformsConfig */
/** @typedef {import('./trameforms.js').FetchFn} FetchFn */

/**
 * Tool definitions exposed to agents. Each tool maps to one or more
 * Trameforms API v1 calls. Descriptions are in English (the language agents
 * read best); the API key is never part of a tool schema or response.
 */
export const TOOLS = [
  {
    name: 'trameforms_list_forms',
    description:
      'List Trameforms forms. Without a status filter, only published forms are returned. ' +
      'With status "draft", "archived" or "all", also non-public forms (requires forms:write scope).',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['published', 'draft', 'archived', 'all'],
          description: 'Filter by form status. Default: published only.',
        },
        page: { type: 'number', description: 'Page number, 1-indexed. Default: 1.' },
        limit: { type: 'number', description: 'Items per page, max 100. Default: 100.' },
      },
    },
  },
  {
    name: 'trameforms_get_form',
    description: 'Get a published Trameforms form by its slug: title, version and Formio schema.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug (public link identifier).' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'trameforms_create_form',
    description:
      'Create a Trameforms form as a DRAFT (never published). Returns the draft id needed to publish. ' +
      'The schema must not contain executable code (the API refuses it). Always pass a slug if the call may be retried.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Form title, 2 to 120 characters.' },
        slug: {
          type: 'string',
          description: 'Public link: lowercase letters, digits and hyphens, 80 chars max. Proposed from the title if absent.',
        },
        schema: {
          type: 'object',
          description: 'Formio schema ({ display: "form", components: [...] }). Omit for an empty form.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'trameforms_get_draft',
    description: 'Read the current draft of a Trameforms form (scope forms:write).',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug.' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'trameforms_save_draft',
    description:
      'Save the draft schema of a Trameforms form. If a draft is already open, its draftId is required ' +
      '(read it first with trameforms_get_draft). The schema must not contain executable code.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug.' },
        schema: { type: 'object', description: 'The complete Formio schema to save.' },
        draftId: { type: 'string', description: 'The current draft id (required if a draft is open).' },
      },
      required: ['slug', 'schema'],
    },
  },
  {
    name: 'trameforms_publish_form',
    description:
      'Publish a Trameforms form draft, putting it online. EXPLICIT ACTION: only call this after the ' +
      'person has explicitly asked to publish. Requires the draftId from trameforms_get_draft or ' +
      'trameforms_create_form.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug.' },
        draftId: { type: 'string', description: 'The draft id to publish.' },
      },
      required: ['slug', 'draftId'],
    },
  },
  {
    name: 'trameforms_unpublish_form',
    description:
      'Remove a Trameforms form from publication (the public page answers 404, versions and responses ' +
      'are kept). EXPLICIT ACTION: only call this after the person has explicitly asked.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug.' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'trameforms_list_submissions',
    description: 'List the responses (submissions) of a Trameforms form, most recent first.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The form slug.' },
        page: { type: 'number', description: 'Page number, 1-indexed. Default: 1.' },
        limit: { type: 'number', description: 'Items per page, max 100. Default: 100.' },
      },
      required: ['slug'],
    },
  },
];

/**
 * Dispatch a tool call to the matching Trameforms API function.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig} config
 * @param {string} name
 * @param {Record<string, unknown>} args
 */
async function callTool(fetchFn, config, name, args) {
  switch (name) {
    case 'trameforms_list_forms':
      return listForms(fetchFn, config, {
        status: /** @type {string|undefined} */ (args.status),
        page: /** @type {number|undefined} */ (args.page),
        limit: /** @type {number|undefined} */ (args.limit),
      });
    case 'trameforms_get_form':
      return getForm(fetchFn, config, /** @type {string} */ (args.slug));
    case 'trameforms_create_form':
      return createForm(fetchFn, config, {
        title: /** @type {string} */ (args.title),
        slug: /** @type {string|undefined} */ (args.slug),
        schema: args.schema,
      });
    case 'trameforms_get_draft':
      return getDraft(fetchFn, config, /** @type {string} */ (args.slug));
    case 'trameforms_save_draft':
      return saveDraft(fetchFn, config, /** @type {string} */ (args.slug), {
        schema: args.schema,
        draftId: /** @type {string|undefined} */ (args.draftId),
      });
    case 'trameforms_publish_form':
      return publishForm(fetchFn, config, /** @type {string} */ (args.slug), /** @type {string} */ (args.draftId));
    case 'trameforms_unpublish_form':
      return unpublishForm(fetchFn, config, /** @type {string} */ (args.slug));
    case 'trameforms_list_submissions':
      return listSubmissions(fetchFn, config, /** @type {string} */ (args.slug), {
        page: /** @type {number|undefined} */ (args.page),
        limit: /** @type {number|undefined} */ (args.limit),
      });
    default:
      throw new TrameformsError('unknown_tool', `Unknown tool: ${name}`, 400);
  }
}

/**
 * Handle one MCP JSON-RPC request body.
 * @param {FetchFn} fetchFn
 * @param {TrameformsConfig | null} config - Null when the caller has no usable
 *   connection: only methods that call Trameforms need it, and they answer a
 *   clear tool error instead.
 * @param {unknown} message - The parsed JSON-RPC request.
 * @returns {Promise<unknown>} The JSON-RPC response.
 */
export async function handleMcpMessage(fetchFn, config, message) {
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const msg = /** @type {Record<string, unknown>} */ (message);
  const id = msg.id ?? null;
  const method = msg.method;

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: TOOLS },
    };
  }

  if (method === 'tools/call') {
    const params = /** @type {Record<string, unknown>} */ (msg.params ?? {});
    const name = /** @type {string} */ (params.name ?? '');
    const args = /** @type {Record<string, unknown>} */ (params.arguments ?? {});
    if (!config) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'Trameforms is not connected for the account behind this conversation.',
                code: 'not_configured',
              }),
            },
          ],
          isError: true,
        },
      };
    }
    try {
      const result = await callTool(fetchFn, config, name, args);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        },
      };
    } catch (error) {
      if (error instanceof TrameformsError) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code }) }],
            isError: true,
          },
        };
      }
      throw error;
    }
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'trameforms', version: '0.3.0' },
      },
    };
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    // Notification: no response expected. For "ping", respond with an empty result.
    return method === 'ping' ? { jsonrpc: '2.0', id, result: {} } : null;
  }

  return rpcError(id, -32601, `Method not found: ${String(method)}`);
}

/**
 * Build a JSON-RPC error response.
 * @param {unknown} id
 * @param {number} code
 * @param {string} message
 */
function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}
