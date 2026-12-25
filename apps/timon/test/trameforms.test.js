import { describe, it, expect, beforeEach } from 'vitest';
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
  normalizeBaseUrl,
} from '../lib/trameforms.js';
import { createFakeTrameforms, addSubmission } from './fake-trameforms.js';

const API_KEY = 'tfk_test1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BASE_URL = 'https://forms.example.com';

describe('normalizeBaseUrl', () => {
  it('trims trailing slashes', () => {
    expect(normalizeBaseUrl('https://x.com/')).toBe('https://x.com');
    expect(normalizeBaseUrl('https://x.com///')).toBe('https://x.com');
    expect(normalizeBaseUrl('https://x.com')).toBe('https://x.com');
  });

  it('accepts plain http on loopback hosts (local development)', () => {
    expect(normalizeBaseUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(normalizeBaseUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
    expect(normalizeBaseUrl('http://[::1]:8080')).toBe('http://[::1]:8080');
  });

  it('refuses plain http on a remote host (insecure_url)', () => {
    let caught;
    try {
      normalizeBaseUrl('http://forms.example.com');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TrameformsError);
    expect(caught.code).toBe('insecure_url');
    expect(caught.status).toBe(400);
  });

  it('refuses an unparseable URL (invalid_url)', () => {
    let caught;
    try {
      normalizeBaseUrl('not a url');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TrameformsError);
    expect(caught.code).toBe('invalid_url');
  });

  it('refuses a non-http protocol (invalid_url)', () => {
    let caught;
    try {
      normalizeBaseUrl('ftp://forms.example.com');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TrameformsError);
    expect(caught.code).toBe('invalid_url');
  });
});

describe('Trameforms API client', () => {
  let fake;
  let config;

  beforeEach(() => {
    fake = createFakeTrameforms({ apiKey: API_KEY });
    config = { baseUrl: BASE_URL, apiKey: API_KEY };
  });

  describe('authentication', () => {
    it('rejects a wrong API key with 401', async () => {
      const badConfig = { baseUrl: BASE_URL, apiKey: 'tfk_wrongWrong_wrongwrongwrongwrongwrongwr' };
      await expect(listForms(fake.fetch, badConfig)).rejects.toMatchObject({
        code: 'http_401',
        status: 401,
      });
    });

    it('rejects a missing API key with 401', async () => {
      const badConfig = { baseUrl: BASE_URL, apiKey: '' };
      await expect(listForms(fake.fetch, badConfig)).rejects.toMatchObject({ status: 401 });
    });
  });

  describe('listForms', () => {
    it('returns an empty list when no form exists', async () => {
      const result = await listForms(fake.fetch, config);
      expect(result.data).toEqual([]);
      expect(result.pagination.total).toBe(0);
    });

    it('lists only published forms by default', async () => {
      await createForm(fake.fetch, config, { title: 'Draft form', slug: 'draft-form' });
      const result = await listForms(fake.fetch, config);
      expect(result.data).toEqual([]);
    });

    it('lists all forms with status=all', async () => {
      await createForm(fake.fetch, config, { title: 'Draft form', slug: 'draft-form' });
      const result = await listForms(fake.fetch, config, { status: 'all' });
      expect(result.data).toHaveLength(1);
      expect(result.data[0].slug).toBe('draft-form');
      expect(result.data[0].status).toBe('draft');
    });
  });

  describe('createForm', () => {
    it('creates a draft and returns the draft id', async () => {
      const result = await createForm(fake.fetch, config, {
        title: 'ZZTEST Contact',
        slug: 'zztest-contact',
        schema: {
          display: 'form',
          components: [
            { type: 'textfield', key: 'nom', label: 'Nom', input: true },
            { type: 'button', key: 'submit', action: 'submit', label: 'Envoyer', input: true },
          ],
        },
      });
      expect(result.data.slug).toBe('zztest-contact');
      expect(result.data.status).toBe('draft');
      expect(result.data.publicPath).toBeNull();
      expect(result.data.draft.id).toMatch(/^draft-/);
    });

    it('proposes a slug from the title when absent', async () => {
      const result = await createForm(fake.fetch, config, { title: 'My Contact Form' });
      expect(result.data.slug).toBe('my-contact-form');
    });

    it('refuses a duplicate slug with 409 slug_taken', async () => {
      await createForm(fake.fetch, config, { title: 'First', slug: 'taken' });
      await expect(
        createForm(fake.fetch, config, { title: 'Second', slug: 'taken' }),
      ).rejects.toMatchObject({ code: 'slug_taken', status: 409 });
    });

    it('refuses an invalid title with 422 invalid_title', async () => {
      await expect(createForm(fake.fetch, config, { title: 'A' })).rejects.toMatchObject({
        code: 'invalid_title',
        status: 422,
      });
    });
  });

  describe('draft workflow', () => {
    it('reads, saves and publishes a draft', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'Workflow',
        slug: 'workflow',
      });
      const draftId = created.data.draft.id;

      // Read the draft
      const draft = await getDraft(fake.fetch, config, 'workflow');
      expect(draft.data.draft.id).toBe(draftId);

      // Save a schema (draftId required since a draft is open)
      const schema = {
        display: 'form',
        components: [
          { type: 'textfield', key: 'email', label: 'Email', input: true },
          { type: 'button', key: 'submit', action: 'submit', label: 'Send', input: true },
        ],
      };
      const saved = await saveDraft(fake.fetch, config, 'workflow', { schema, draftId });
      expect(saved.data.draft.schema).toEqual(schema);

      // Publish
      const published = await publishForm(fake.fetch, config, 'workflow', saved.data.draft.id);
      expect(published.data.status).toBe('published');
      expect(published.data.publicPath).toBe('/f/workflow');
      expect(published.data.version).toBe(1);
    });

    it('refuses to save without draftId when a draft is open', async () => {
      await createForm(fake.fetch, config, { title: 'Workflow', slug: 'workflow' });
      await expect(
        saveDraft(fake.fetch, config, 'workflow', {
          schema: { display: 'form', components: [] },
        }),
      ).rejects.toMatchObject({ code: 'draft_id_required', status: 409 });
    });

    it('refuses to publish an empty form', async () => {
      const created = await createForm(fake.fetch, config, { title: 'Empty', slug: 'empty' });
      await expect(
        publishForm(fake.fetch, config, 'empty', created.data.draft.id),
      ).rejects.toMatchObject({ code: 'empty_form', status: 422 });
    });

    it('refuses to publish with a stale draftId', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'Stale',
        slug: 'stale',
        schema: {
          display: 'form',
          components: [{ type: 'button', key: 'submit', action: 'submit', label: 'Go', input: true }],
        },
      });
      await expect(
        publishForm(fake.fetch, config, 'stale', 'draft-999'),
      ).rejects.toMatchObject({ code: 'stale_draft', status: 409 });
    });
  });

  describe('getForm', () => {
    it('returns a published form', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'Public',
        slug: 'public',
        schema: {
          display: 'form',
          components: [{ type: 'button', key: 'submit', action: 'submit', label: 'Go', input: true }],
        },
      });
      await publishForm(fake.fetch, config, 'public', created.data.draft.id);
      const result = await getForm(fake.fetch, config, 'public');
      expect(result.data.slug).toBe('public');
      expect(result.data.version).toBe(1);
    });

    it('returns 404 for a draft form', async () => {
      await createForm(fake.fetch, config, { title: 'Draft', slug: 'draft-only' });
      await expect(getForm(fake.fetch, config, 'draft-only')).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('unpublishForm', () => {
    it('unpublishes a published form', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'Pub',
        slug: 'pub',
        schema: {
          display: 'form',
          components: [{ type: 'button', key: 'submit', action: 'submit', label: 'Go', input: true }],
        },
      });
      await publishForm(fake.fetch, config, 'pub', created.data.draft.id);
      const result = await unpublishForm(fake.fetch, config, 'pub');
      expect(result.data.status).toBe('archived');
      expect(result.data.publicPath).toBeNull();
    });

    it('refuses to unpublish a never-published form', async () => {
      await createForm(fake.fetch, config, { title: 'Never', slug: 'never' });
      await expect(unpublishForm(fake.fetch, config, 'never')).rejects.toMatchObject({
        code: 'not_published',
        status: 409,
      });
    });
  });

  describe('listSubmissions', () => {
    it('returns submissions of a form, most recent first', async () => {
      await createForm(fake.fetch, config, { title: 'Form', slug: 'form' });
      addSubmission(fake.state, 'form', { name: 'Alice' });
      // Small delay to ensure distinct timestamps
      await new Promise((r) => setTimeout(r, 5));
      addSubmission(fake.state, 'form', { name: 'Bob' });

      const result = await listSubmissions(fake.fetch, config, 'form');
      expect(result.data).toHaveLength(2);
      expect(result.data[0].data.name).toBe('Bob');
      expect(result.data[1].data.name).toBe('Alice');
    });

    it('returns an empty list when no submission exists', async () => {
      await createForm(fake.fetch, config, { title: 'Form', slug: 'form' });
      const result = await listSubmissions(fake.fetch, config, 'form');
      expect(result.data).toEqual([]);
    });
  });

  describe('scopes', () => {
    const publishableSchema = {
      display: 'form',
      components: [{ type: 'button', key: 'submit', action: 'submit', label: 'Go', input: true }],
    };

    it('refuses status=all with 403 when the key lacks forms:write', async () => {
      const readOnly = createFakeTrameforms({ apiKey: API_KEY, scopes: ['forms:read'] });
      const readConfig = { baseUrl: BASE_URL, apiKey: API_KEY };
      await expect(listForms(readOnly.fetch, readConfig, { status: 'all' })).rejects.toMatchObject({
        code: 'http_403',
        status: 403,
      });
    });

    it('lists published forms when the key is reduced to forms:read', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'Pub',
        slug: 'pub',
        schema: publishableSchema,
      });
      await publishForm(fake.fetch, config, 'pub', created.data.draft.id);
      fake.state.scopes.delete('forms:write');
      fake.state.scopes.delete('forms:publish');

      // The page falls back to this unfiltered list on a 403 (forms:read only).
      const result = await listForms(fake.fetch, config);
      expect(result.data.map((f) => f.slug)).toEqual(['pub']);
      await expect(listForms(fake.fetch, config, { status: 'all' })).rejects.toMatchObject({
        status: 403,
      });
    });

    it('refuses to publish when the key lacks forms:publish', async () => {
      const created = await createForm(fake.fetch, config, {
        title: 'NoPub',
        slug: 'nopub',
        schema: publishableSchema,
      });
      fake.state.scopes.delete('forms:publish');
      await expect(
        publishForm(fake.fetch, config, 'nopub', created.data.draft.id),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('refuses to read submissions when the key lacks submissions:read', async () => {
      await createForm(fake.fetch, config, { title: 'Form', slug: 'form' });
      fake.state.scopes.delete('submissions:read');
      await expect(listSubmissions(fake.fetch, config, 'form')).rejects.toMatchObject({
        status: 403,
      });
    });
  });

  describe('network error', () => {
    it('throws network_error when fetch rejects', async () => {
      const failingFetch = async () => {
        throw new Error('ECONNREFUSED');
      };
      await expect(
        listForms(/** @type {typeof fetch} */ (failingFetch), config),
      ).rejects.toMatchObject({ code: 'network_error' });
    });
  });
});
