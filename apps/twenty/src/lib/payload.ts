// Contrat `trameforms.submission.v1` : validation stricte du corps reçu, après vérification de la
// signature. Toute évolution incompatible change de nom de schéma (v2) ; un schéma inconnu est
// refusé (422) plutôt qu'interprété.

import { MAX_MAPPING_BYTES } from './mapping';

export const SUPPORTED_SCHEMA = 'trameforms.submission.v1';

export type SubmissionPayloadV1 = {
  schema: typeof SUPPORTED_SCHEMA;
  event: 'submission.created';
  deliveryId: string;
  idempotencyKey: string;
  occurredAt: string;
  source: { instance: string | null };
  form: { id: string; slug: string; title: string; version: number };
  submission: { id: string; submittedAt: string; data: Record<string, unknown> };
  fields: { key: string; label: string; type: string }[];
  crm?: { mapping: unknown; revision: number | null; source: string };
};

export type PayloadResult =
  | { ok: true; payload: SubmissionPayloadV1 }
  | { ok: false; status: 400 | 422; error: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));

export function parsePayload(rawBody: string): PayloadResult {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, error: 'invalid_json' };
  }
  if (!isObject(value)) return { ok: false, status: 400, error: 'invalid_payload' };
  if (value.schema !== SUPPORTED_SCHEMA) return { ok: false, status: 422, error: 'unsupported_schema' };
  if (value.event !== 'submission.created') return { ok: false, status: 422, error: 'unsupported_event' };

  const { form, submission, source } = value;
  if (!isId(value.deliveryId) || !isId(value.idempotencyKey) || !isIsoDate(value.occurredAt)) {
    return { ok: false, status: 400, error: 'invalid_envelope' };
  }
  if (
    !isObject(form) ||
    !isId(form.id) ||
    !isText(form.slug, 200) ||
    !isText(form.title, 500) ||
    typeof form.version !== 'number' ||
    !Number.isInteger(form.version) ||
    form.version < 1
  ) {
    return { ok: false, status: 400, error: 'invalid_form' };
  }
  if (!isObject(submission) || !isId(submission.id) || !isIsoDate(submission.submittedAt) || !isObject(submission.data)) {
    return { ok: false, status: 400, error: 'invalid_submission' };
  }
  const instance = isObject(source) && typeof source.instance === 'string' ? source.instance.slice(0, 500) : null;
  const fields = Array.isArray(value.fields)
    ? value.fields
        .filter(
          (field): field is { key: string; label: string; type: string } =>
            isObject(field) && isText(field.key, 200) && typeof field.label === 'string' && typeof field.type === 'string',
        )
        .map((field) => ({ key: field.key, label: field.label.slice(0, 200), type: field.type.slice(0, 50) }))
    : [];
  let crm: SubmissionPayloadV1['crm'];
  if (isObject(value.crm) && 'mapping' in value.crm) {
    const revision = value.crm.revision === null || (Number.isInteger(value.crm.revision) && Number(value.crm.revision) > 0)
      ? (value.crm.revision as number | null) : null;
    const mappingSize = Buffer.byteLength(JSON.stringify(value.crm.mapping), 'utf8');
    // Un `crm` trop gros ou mal formé est ignoré (pas de 400) : le reste de la soumission est valide.
    if (mappingSize <= MAX_MAPPING_BYTES) crm = { mapping: value.crm.mapping, revision, source: typeof value.crm.source === 'string' ? value.crm.source.slice(0, 100) : 'unknown' };
  }

  return {
    ok: true,
    payload: {
      schema: SUPPORTED_SCHEMA,
      event: 'submission.created',
      deliveryId: value.deliveryId,
      idempotencyKey: value.idempotencyKey,
      occurredAt: value.occurredAt,
      source: { instance },
      form: { id: form.id, slug: form.slug, title: form.title, version: form.version },
      submission: { id: submission.id, submittedAt: submission.submittedAt, data: submission.data },
      fields,
      ...(crm ? { crm } : {}),
    },
  };
}
