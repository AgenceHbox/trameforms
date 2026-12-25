/**
 * In-memory fake Trameforms server for tests.
 * Implements the subset of the API v1 used by the plugin, with the same
 * response shapes and error codes as the real server (docs/api-v1.md).
 */

/**
 * Create a fake fetch function backed by an in-memory Trameforms.
 * @param {{ apiKey?: string, scopes?: string[] }} [options] - `scopes` defaults
 *   to every scope; restrict it (or edit `state.scopes`) to test 403 refusals.
 * @returns {{ fetch: typeof fetch, state: FakeState }}
 */
export function createFakeTrameforms(options = {}) {
  const validApiKey = options.apiKey ?? 'tfk_test1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

  /** @type {FakeState} */
  const state = {
    forms: new Map(),
    submissions: new Map(),
    scopes: new Set(
      options.scopes ?? ['forms:read', 'forms:write', 'forms:publish', 'submissions:read', 'deliveries:retry'],
    ),
    extraWidgets: [],
    library: [],
    nextDraftId: 1,
    nextSubmissionId: 1,
  };

  /** 403 when the key lacks the scope, like the real API (no stable code). */
  const requireScope = (scope) =>
    state.scopes.has(scope) ? null : jsonResponse({ error: 'Portée insuffisante.' }, 403);

  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api\/v1/, '');
    const method = (init.method ?? 'GET').toUpperCase();
    const auth = /** @type {Record<string, string>} */ (init.headers ?? {})['Authorization'] ?? '';

    // Auth check
    if (auth !== `Bearer ${validApiKey}`) {
      return jsonResponse({ error: 'Clé API absente, mal formée, inconnue, révoquée ou expirée.' }, 401);
    }

    let body = null;
    if (init.body) {
      try {
        body = JSON.parse(/** @type {string} */ (init.body));
      } catch {
        return jsonResponse({ error: 'Corps JSON invalide.', code: 'invalid_json' }, 400);
      }
    }

    // Route matching
    const segments = path.split('/').filter(Boolean);

    // GET /widgets
    if (method === 'GET' && path === '/widgets') {
      const denied = requireScope('forms:read');
      if (denied) return denied;
      if (state.library === null) return new Response('<!doctype html>', { status: 404 });
      const all = u.searchParams.get('status') === 'all';
      return jsonResponse({
        data: [
          ...['adresse', 'carte', 'signatureDessin', 'listeClassable', ...state.extraWidgets].map((type) => ({ type, extra: state.extraWidgets.includes(type) })),
          ...state.library.filter((widget) => all || widget.status === 'active'),
        ],
      });
    }

    // GET /forms
    if (method === 'GET' && path === '/forms') {
      const status = u.searchParams.get('status') ?? 'published';
      // A status filter shows non-public forms: forms:write (docs/api-v1.md).
      const denied = requireScope(status !== 'published' ? 'forms:write' : 'forms:read');
      if (denied) return denied;
      let list = [...state.forms.values()];
      if (status === 'published') list = list.filter((f) => f.status === 'published');
      else if (status === 'draft') list = list.filter((f) => f.status === 'draft');
      else if (status === 'archived') list = list.filter((f) => f.status === 'archived');
      // 'all' → no filter
      return jsonResponse({
        data: list.map((f) => ({
          slug: f.slug,
          title: f.title,
          status: f.status,
          publicPath: f.status === 'published' ? `/f/${f.slug}` : null,
          updatedAt: f.updatedAt,
        })),
        pagination: { page: 1, limit: 100, total: list.length, hasMore: false },
      });
    }

    // POST /forms
    if (method === 'POST' && path === '/forms') {
      const denied = requireScope('forms:write');
      if (denied) return denied;
      const title = body?.title;
      if (typeof title !== 'string' || title.length < 2 || title.length > 120) {
        return jsonResponse({ error: 'Titre invalide.', code: 'invalid_title' }, 422);
      }
      let slug = body?.slug;
      if (!slug) {
        slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
        let n = 2;
        let candidate = slug;
        while (state.forms.has(candidate)) candidate = `${slug}-${n++}`;
        slug = candidate;
      }
      if (state.forms.has(slug)) {
        return jsonResponse({ error: 'Ce slug est déjà pris.', code: 'slug_taken' }, 409);
      }
      const draftId = `draft-${state.nextDraftId++}`;
      const form = {
        slug,
        title,
        status: 'draft',
        updatedAt: new Date().toISOString(),
        draft: { id: draftId, version: 1, schema: body?.schema ?? { display: 'form', components: [] } },
        published: null,
      };
      state.forms.set(slug, form);
      return jsonResponse(
        {
          data: {
            slug: form.slug,
            title: form.title,
            updatedAt: form.updatedAt,
            status: form.status,
            publicPath: null,
            draft: form.draft,
          },
        },
        201,
      );
    }

    // /forms/:slug
    if (segments[0] === 'forms' && segments.length >= 2) {
      const slug = decodeURIComponent(segments[1]);
      const form = state.forms.get(slug);

      // GET /forms/:slug
      if (method === 'GET' && segments.length === 2) {
        const denied = requireScope('forms:read');
        if (denied) return denied;
        if (!form || form.status !== 'published') {
          return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        }
        return jsonResponse({
          data: {
            slug: form.slug,
            title: form.title,
            version: form.published?.version ?? 1,
            schema: form.published?.schema ?? { display: 'form', components: [] },
            updatedAt: form.updatedAt,
          },
        });
      }

      // GET /forms/:slug/draft
      if (method === 'GET' && segments[2] === 'draft') {
        const denied = requireScope('forms:write');
        if (denied) return denied;
        if (!form) return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        return jsonResponse({
          data: {
            slug: form.slug,
            title: form.title,
            updatedAt: form.updatedAt,
            status: form.status,
            publicPath: form.status === 'published' ? `/f/${form.slug}` : null,
            draft: form.draft,
            published: form.published,
          },
        });
      }

      // PUT /forms/:slug/draft
      if (method === 'PUT' && segments[2] === 'draft') {
        const denied = requireScope('forms:write');
        if (denied) return denied;
        if (!form) return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        if (form.draft && body?.draftId !== form.draft.id) {
          return jsonResponse(
            { error: 'draftId requis.', code: 'draft_id_required' },
            409,
          );
        }
        const draftId = form.draft?.id ?? `draft-${state.nextDraftId++}`;
        form.draft = {
          id: draftId,
          version: (form.draft?.version ?? 0) + 1,
          schema: body?.schema ?? { display: 'form', components: [] },
        };
        form.updatedAt = new Date().toISOString();
        return jsonResponse({
          data: {
            slug: form.slug,
            title: form.title,
            updatedAt: form.updatedAt,
            status: form.status,
            publicPath: form.status === 'published' ? `/f/${form.slug}` : null,
            draft: form.draft,
            published: form.published,
          },
        });
      }

      // POST /forms/:slug/publish
      if (method === 'POST' && segments[2] === 'publish') {
        const denied = requireScope('forms:publish');
        if (denied) return denied;
        if (!form) return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        if (!form.draft) {
          return jsonResponse({ error: 'Aucun brouillon ouvert.', code: 'no_draft' }, 409);
        }
        if (body?.draftId !== form.draft.id) {
          return jsonResponse({ error: 'Brouillon périmé.', code: 'stale_draft' }, 409);
        }
        const components = form.draft.schema?.components ?? [];
        if (components.length === 0) {
          return jsonResponse({ error: 'Formulaire vide.', code: 'empty_form' }, 422);
        }
        const placed = (form.draft.schema.components ?? []).filter((component) => component.type === 'widgetBibliotheque').map((component) => component.trameformsWidget?.id);
        const refused = placed.find((id, i) => {
          const widget = (state.library ?? []).find((item) => item.id === id && item.status === 'active');
          return !widget || (!widget.multiplePerForm && placed.indexOf(id) !== i);
        });
        if (refused) return jsonResponse({ error: `« ${refused} » : widget de bibliothèque refusé.`, code: 'widget_not_available' }, 422);
        form.published = { version: (form.published?.version ?? 0) + 1, schema: form.draft.schema };
        form.draft = null;
        form.status = 'published';
        form.updatedAt = new Date().toISOString();
        return jsonResponse({
          data: {
            slug: form.slug,
            title: form.title,
            updatedAt: form.updatedAt,
            status: form.status,
            publicPath: `/f/${form.slug}`,
            version: form.published.version,
            draft: null,
            published: form.published,
          },
        });
      }

      // POST /forms/:slug/unpublish
      if (method === 'POST' && segments[2] === 'unpublish') {
        const denied = requireScope('forms:publish');
        if (denied) return denied;
        if (!form) return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        if (form.status !== 'published') {
          return jsonResponse({ error: 'Formulaire jamais publié.', code: 'not_published' }, 409);
        }
        form.status = 'archived';
        form.updatedAt = new Date().toISOString();
        return jsonResponse({
          data: {
            slug: form.slug,
            title: form.title,
            updatedAt: form.updatedAt,
            status: form.status,
            publicPath: null,
            draft: form.draft,
            published: form.published,
          },
        });
      }

      // GET /forms/:slug/submissions
      if (method === 'GET' && segments[2] === 'submissions') {
        const denied = requireScope('submissions:read');
        if (denied) return denied;
        if (!form) return jsonResponse({ error: 'Formulaire introuvable.' }, 404);
        const list = [...state.submissions.values()]
          .filter((s) => s.formSlug === slug)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return jsonResponse({
          data: list,
          pagination: { page: 1, limit: 100, total: list.length, hasMore: false },
        });
      }
    }

    // GET /submissions/:id
    if (method === 'GET' && segments[0] === 'submissions' && segments.length === 2) {
      const denied = requireScope('submissions:read');
      if (denied) return denied;
      const sub = state.submissions.get(decodeURIComponent(segments[1]));
      if (!sub) return jsonResponse({ error: 'Soumission introuvable.' }, 404);
      return jsonResponse({ data: sub });
    }

    return jsonResponse({ error: 'Route introuvable.' }, 404);
  };

  return { fetch: /** @type {typeof fetch} */ (fetch), state };
}

/**
 * Add a submission to the fake server (helper for tests).
 * @param {FakeState} state
 * @param {string} formSlug
 * @param {Record<string, unknown>} data
 */
export function addSubmission(state, formSlug, data) {
  const id = `sub-${state.nextSubmissionId++}`;
  const submission = {
    id,
    formSlug,
    createdAt: new Date().toISOString(),
    data,
    attachments: [],
  };
  state.submissions.set(id, submission);
  return submission;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * @typedef {object} FakeState
 * @property {Map<string, any>} forms
 * @property {Map<string, any>} submissions
 * @property {Set<string>} scopes
 * @property {string[]} extraWidgets - Types of the enabled extra modules.
 * @property {Record<string, any>[] | null} library - Widgets of the workspace's
 *   library, disabled ones included. `null`: an older instance, without `GET /widgets`.
 * @property {number} nextDraftId
 * @property {number} nextSubmissionId
 */
