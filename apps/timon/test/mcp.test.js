import { describe, it, expect, beforeEach } from 'vitest';
import { handleMcpMessage, TOOLS } from '../lib/mcp.js';
import { createFakeTrameforms, addSubmission } from './fake-trameforms.js';

const API_KEY = 'tfk_test1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BASE_URL = 'https://forms.example.com';

describe('MCP protocol handler', () => {
  let fake;
  let config;

  beforeEach(() => {
    fake = createFakeTrameforms({ apiKey: API_KEY });
    config = { baseUrl: BASE_URL, apiKey: API_KEY };
  });

  describe('tools/list', () => {
    it('returns the tool definitions', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });
      expect(response.jsonrpc).toBe('2.0');
      expect(response.id).toBe(1);
      expect(response.result.tools).toHaveLength(TOOLS.length);
      expect(response.result.tools.map((t) => t.name)).toContain('trameforms_list_forms');
      expect(response.result.tools.map((t) => t.name)).toContain('trameforms_create_form');
      expect(response.result.tools.map((t) => t.name)).toContain('trameforms_publish_form');
      expect(response.result.tools.map((t) => t.name)).toContain('trameforms_list_submissions');
    });

    it('does not leak the API key in tool definitions', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });
      const serialized = JSON.stringify(response);
      expect(serialized).not.toContain(API_KEY);
      expect(serialized).not.toContain('tfk_');
    });
  });

  describe('initialize', () => {
    it('returns server info and capabilities', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      });
      expect(response.result.serverInfo.name).toBe('trameforms');
      expect(response.result.capabilities.tools).toBeDefined();
    });
  });

  describe('tools/call', () => {
    it('lists forms via trameforms_list_forms', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'trameforms_list_forms', arguments: { status: 'all' } },
      });
      expect(response.result.isError).toBeUndefined();
      const payload = JSON.parse(response.result.content[0].text);
      expect(payload.data).toEqual([]);
    });

    it('creates a form via trameforms_create_form', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'trameforms_create_form',
          arguments: { title: 'ZZTEST MCP', slug: 'zztest-mcp' },
        },
      });
      const payload = JSON.parse(response.result.content[0].text);
      expect(payload.data.slug).toBe('zztest-mcp');
      expect(payload.data.status).toBe('draft');
      expect(payload.data.draft.id).toBeDefined();
    });

    it('publishes a form via trameforms_publish_form', async () => {
      // Create with a schema that can be published
      const createRes = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'trameforms_create_form',
          arguments: {
            title: 'Publish Me',
            slug: 'publish-me',
            schema: {
              display: 'form',
              components: [
                { type: 'textfield', key: 'nom', label: 'Nom', input: true },
                { type: 'button', key: 'submit', action: 'submit', label: 'Envoyer', input: true },
              ],
            },
          },
        },
      });
      const created = JSON.parse(createRes.result.content[0].text);
      const draftId = created.data.draft.id;

      const pubRes = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'trameforms_publish_form',
          arguments: { slug: 'publish-me', draftId },
        },
      });
      const published = JSON.parse(pubRes.result.content[0].text);
      expect(published.data.status).toBe('published');
      expect(published.data.publicPath).toBe('/f/publish-me');
    });

    it('lists submissions via trameforms_list_submissions', async () => {
      await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'trameforms_create_form',
          arguments: { title: 'With Subs', slug: 'with-subs' },
        },
      });
      addSubmission(fake.state, 'with-subs', { email: 'a@b.c' });

      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'trameforms_list_submissions',
          arguments: { slug: 'with-subs' },
        },
      });
      const payload = JSON.parse(response.result.content[0].text);
      expect(payload.data).toHaveLength(1);
      expect(payload.data[0].data.email).toBe('a@b.c');
    });

    it('returns isError for a Trameforms API error', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'trameforms_get_form',
          arguments: { slug: 'does-not-exist' },
        },
      });
      expect(response.result.isError).toBe(true);
      const payload = JSON.parse(response.result.content[0].text);
      expect(payload.error).toBeDefined();
    });

    it('returns isError for an unknown tool', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'trameforms_nonexistent', arguments: {} },
      });
      expect(response.result.isError).toBe(true);
    });

    it('answers a clear tool error when no connection was resolved', async () => {
      const response = await handleMcpMessage(fake.fetch, null, {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'trameforms_list_forms', arguments: {} },
      });
      expect(response.result.isError).toBe(true);
      const payload = JSON.parse(response.result.content[0].text);
      expect(payload.code).toBe('not_configured');
    });

    it('does not leak the API key in tool responses', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'trameforms_create_form',
          arguments: { title: 'No Leak', slug: 'no-leak' },
        },
      });
      const serialized = JSON.stringify(response);
      expect(serialized).not.toContain(API_KEY);
      expect(serialized).not.toContain('tfk_');
    });
  });

  describe('protocol errors', () => {
    it('returns -32600 for an invalid request', async () => {
      const response = await handleMcpMessage(fake.fetch, config, 'not an object');
      expect(response.error.code).toBe(-32600);
    });

    it('returns -32601 for an unknown method', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        id: 11,
        method: 'resources/list',
      });
      expect(response.error.code).toBe(-32601);
    });

    it('returns null for notifications', async () => {
      const response = await handleMcpMessage(fake.fetch, config, {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      });
      expect(response).toBeNull();
    });
  });
});
