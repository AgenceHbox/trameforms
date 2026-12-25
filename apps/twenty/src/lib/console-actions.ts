// Allowlist des actions que la console Twenty peut demander à l'API v1 de Trameforms. Chaque
// action déclare ses paramètres (validés ici, avant tout appel) et la requête sortante qu'elle
// produit. Rien d'autre n'est relayé : la route ne devient jamais un proxy ouvert.

export type ConsoleAction =
  | 'widgets.list'
  | 'forms.list'
  | 'forms.create'
  | 'forms.rename'
  | 'draft.get'
  | 'draft.save'
  | 'forms.publish'
  | 'forms.unpublish'
  | 'forms.restore'
  | 'mapping.get'
  | 'mapping.set'
  | 'submissions.list'
  | 'deliveries.list'
  | 'deliveries.retry';

export type ConsoleActionParams = Record<string, unknown>;

type CheckedParams = Record<string, unknown>;

type OutgoingRequest = { method: string; path: string; body?: unknown };

export type ActionTarget = {
  // Rend les paramètres validés, ou un code d'erreur stable (string) à renvoyer en 400.
  check: (params: Record<string, unknown>) => CheckedParams | string;
  build: (params: CheckedParams) => OutgoingRequest;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Slug v1 : minuscules, chiffres, tirets, 80 caractères au plus, pas de tiret en bout. Ce motif
// exclut tout caractère de chemin (« / », « ? », « % ») avant interpolation dans l'URL.
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
// Identifiants v1 (brouillon, transmission) : cuid-like, sans caractère de chemin.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function checkSlug(value: unknown): string | null {
  return typeof value === 'string' && SLUG_PATTERN.test(value) ? null : 'invalid_slug';
}

function checkTitle(value: unknown): string | null {
  if (typeof value !== 'string') return 'invalid_title';
  const length = value.trim().length;
  return length >= 2 && length <= 120 ? null : 'invalid_title';
}

function checkId(value: unknown): string | null {
  return typeof value === 'string' && ID_PATTERN.test(value) ? null : 'invalid_id';
}

function checkSchema(value: unknown): string | null {
  return isObject(value) ? null : 'invalid_schema';
}

const withSlug =
  (build: (slug: string, params: CheckedParams) => OutgoingRequest, extra: (params: Record<string, unknown>) => CheckedParams | string = () => ({})): ActionTarget => ({
    check: (params) => {
      const slugError = checkSlug(params.slug);
      if (slugError) return slugError;
      const rest = extra(params);
      return typeof rest === 'string' ? rest : { slug: params.slug, ...rest };
    },
    build: (params) => build(params.slug as string, params),
  });

export const CONSOLE_ACTIONS: Record<ConsoleAction, ActionTarget> = {
  'widgets.list': {
    check: () => ({}),
    // Widgets désactivés compris : un formulaire peut en contenir. Une instance plus ancienne ignore ce filtre.
    build: () => ({ method: 'GET', path: '/api/v1/widgets?status=all' }),
  },
  'forms.list': {
    check: () => ({}),
    build: () => ({ method: 'GET', path: '/api/v1/forms?status=all' }),
  },
  'forms.create': {
    check: (params) => {
      const titleError = checkTitle(params.title);
      if (titleError) return titleError;
      if (params.slug !== undefined && params.slug !== null && params.slug !== '') {
        const slugError = checkSlug(params.slug);
        if (slugError) return slugError;
      }
      if (params.schema !== undefined && params.schema !== null) {
        const schemaError = checkSchema(params.schema);
        if (schemaError) return schemaError;
      }
      return {
        title: (params.title as string).trim(),
        ...(typeof params.slug === 'string' && params.slug !== '' ? { slug: params.slug } : {}),
        ...(isObject(params.schema) ? { schema: params.schema } : {}),
      };
    },
    build: (params) => ({ method: 'POST', path: '/api/v1/forms', body: params }),
  },
  'forms.rename': withSlug(
    (slug, params) => ({ method: 'PATCH', path: `/api/v1/forms/${slug}`, body: { title: params.title } }),
    (params) => {
      const titleError = checkTitle(params.title);
      return titleError ?? { title: (params.title as string).trim() };
    },
  ),
  'draft.get': withSlug((slug) => ({ method: 'GET', path: `/api/v1/forms/${slug}/draft` })),
  'draft.save': withSlug(
    (slug, params) => ({
      method: 'PUT',
      path: `/api/v1/forms/${slug}/draft`,
      body: { schema: params.schema, ...(typeof params.draftId === 'string' ? { draftId: params.draftId } : {}) },
    }),
    (params) => {
      const schemaError = checkSchema(params.schema);
      if (schemaError) return schemaError;
      if (params.draftId !== undefined && params.draftId !== null) {
        const idError = checkId(params.draftId);
        if (idError) return 'invalid_draft_id';
      }
      return { schema: params.schema, ...(typeof params.draftId === 'string' ? { draftId: params.draftId } : {}) };
    },
  ),
  'forms.publish': withSlug(
    (slug, params) => ({ method: 'POST', path: `/api/v1/forms/${slug}/publish`, body: { draftId: params.draftId } }),
    (params) => {
      const idError = checkId(params.draftId);
      return idError ? 'invalid_draft_id' : { draftId: params.draftId };
    },
  ),
  'forms.unpublish': withSlug((slug) => ({ method: 'POST', path: `/api/v1/forms/${slug}/unpublish` })),
  'forms.restore': withSlug((slug) => ({ method: 'POST', path: `/api/v1/forms/${slug}/restore` })),
  'mapping.get': withSlug((slug) => ({ method: 'GET', path: `/api/v1/forms/${slug}/mapping` })),
  'mapping.set': withSlug(
    (slug, params) => ({ method: 'PUT', path: `/api/v1/forms/${slug}/mapping`, body: { mapping: params.mapping } }),
    (params) => {
      if (params.mapping !== null && !isObject(params.mapping)) return 'invalid_mapping';
      return { mapping: params.mapping };
    },
  ),
  'submissions.list': withSlug((slug) => ({ method: 'GET', path: `/api/v1/forms/${slug}/submissions` })),
  'deliveries.list': {
    check: (params) => {
      if (params.form !== undefined && params.form !== null && params.form !== '') {
        const slugError = checkSlug(params.form);
        if (slugError) return slugError;
        return { form: params.form };
      }
      return {};
    },
    build: (params) => ({
      method: 'GET',
      path: `/api/v1/deliveries?status=failed${typeof params.form === 'string' ? `&form=${params.form}` : ''}`,
    }),
  },
  'deliveries.retry': {
    check: (params) => {
      const idError = checkId(params.id);
      return idError ? 'invalid_delivery_id' : { id: params.id };
    },
    build: (params) => ({ method: 'POST', path: `/api/v1/deliveries/${params.id}/retry` }),
  },
};

export function resolveAction(action: string): ActionTarget | null {
  return Object.prototype.hasOwnProperty.call(CONSOLE_ACTIONS, action)
    ? CONSOLE_ACTIONS[action as ConsoleAction]
    : null;
}
