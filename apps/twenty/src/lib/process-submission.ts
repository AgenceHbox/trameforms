import { randomUUID } from 'node:crypto';

import type { TwentyGateway, TwentyRecord } from './gateway';
import { computeValues, type EntityMapping, getPath, type Mapping, resolveMapping, planUpdate, toRecordBody } from './mapping';
import type { SubmissionPayloadV1 } from './payload';

// Traitement idempotent d'une soumission vérifiée :
//   1. la clé d'idempotence retrouve une soumission déjà réglée → réponse « doublon », rien n'est réécrit.
//      SYNCED est définitif ; PARTIAL n'est un doublon que pour la même livraison (retry réseau) :
//      une reprise explicite (nouvelle livraison, autre `deliveryId`) retraite la soumission ;
//   2. prise de traitement atomique : création d'une fiche Traitement dont la clé de verrou,
//      unique, est la clé d'idempotence. Une livraison concurrente bute sur l'unicité et reçoit 409
//      pendant que l'autre traite ; la clé est libérée en fin de traitement ;
//   3. la fiche Formulaire est créée ou mise à jour (champs Trameforms uniquement, jamais le mapping) ;
//   4. la fiche Soumission est créée (statut RECEIVED) avant toute écriture CRM ;
//   5. Personne puis Entreprise selon le mapping, note rattachée (une seule, retrouvée par sa clé
//      unique, même après un échec ou une reprise) ;
//   6. statut final et rapport (chemins de champs uniquement, aucune valeur saisie).

export const COLLECTIONS = {
  form: 'trameformsForms',
  submission: 'trameformsSubmissions',
  processingRun: 'trameformsProcessingRuns',
  person: 'people',
  company: 'companies',
  note: 'notes',
  noteTarget: 'noteTargets',
} as const;

// Clés uniques qui rendent les créations atomiques côté Twenty (contraintes d'unicité) : la note
// d'une soumission porte la clé d'idempotence (champ ajouté à l'objet Note), le verrou de traitement
// aussi (champ `claimKey` de l'objet Traitement).
export const NOTE_KEY_FIELD = 'trameformsKey';
export const CLAIM_KEY_FIELD = 'claimKey';

export type SubmissionStatus = 'RECEIVED' | 'SYNCED' | 'PARTIAL' | 'ERROR';

// Statut HTTP d'un mapping invalide : non-2xx pour que l'outbox Trameforms garde la livraison en
// échec (reprises automatiques, puis FAILED rejouable) au lieu de la marquer livrée.
export const INVALID_MAPPING_STATUS = 422;

// Au-delà de ce délai, une prise de traitement non libérée est abandonnée (fonction tuée avant sa
// fin : le runtime Twenty coupe la route à 30 s) et une autre livraison peut la reprendre. Une
// soumission RECEIVED plus récente que ce délai est, elle, considérée encore en cours de traitement.
export const CLAIM_LEASE_MS = 2 * 60_000;

export type ClaimOutcome =
  | 'SYNCED'
  | 'PARTIAL'
  | 'ERROR'
  | 'INVALID_MAPPING'
  | 'DUPLICATE'
  | 'REFUSED'
  | 'ABANDONED';

export type EntityReport =
  | { action: 'created'; id: string; fields: string[] }
  | { action: 'updated'; id: string; fields: string[]; kept: string[] }
  | { action: 'unchanged'; id: string; kept: string[] }
  | { action: 'skipped'; reason: 'not_mapped' | 'missing_key' | 'ambiguous_match' | 'unsearchable_key' };

export type SyncReport = {
  person: EntityReport;
  company: EntityReport;
  companyLink?: 'linked' | 'kept_existing' | 'not_applicable';
  note: { action: 'created' | 'existing' | 'skipped'; id?: string; reason?: string };
  mappingErrors?: string[];
  mappingSource?: 'payload' | 'form' | 'default' | 'none';
  error?: string;
};

export type ProcessResult = {
  status: number;
  body: { ok: boolean; duplicate?: boolean; status?: SubmissionStatus; submissionRecordId?: string; error?: string };
};

export type ProcessOptions = {
  payload: SubmissionPayloadV1;
  gateway: TwentyGateway;
  defaultMapping?: unknown;
  acceptPayloadMapping?: boolean;
  now?: Date;
  log?: (message: string) => void;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const inProgress = (): ProcessResult => ({ status: 409, body: { ok: false, error: 'in_progress' } });
const crmUnavailable = (): ProcessResult => ({ status: 502, body: { ok: false, error: 'crm_write_failed' } });

// Doublon définitif : SYNCED toujours ; PARTIAL seulement pour la livraison qui l'a produite.
function isSettledDuplicate(record: TwentyRecord, deliveryId: string): boolean {
  if (record.status === 'SYNCED') return true;
  return record.status === 'PARTIAL' && record.deliveryId === deliveryId;
}

const duplicateResult = (record: TwentyRecord): ProcessResult => ({
  status: 200,
  body: { ok: true, duplicate: true, status: record.status as SubmissionStatus, submissionRecordId: record.id },
});

function claimOutcomeOf(result: ProcessResult): ClaimOutcome {
  if (result.status === 409) return 'REFUSED';
  if (result.body.duplicate) return 'DUPLICATE';
  if (result.status === INVALID_MAPPING_STATUS) return 'INVALID_MAPPING';
  if (result.status !== 200) return 'ERROR';
  return result.body.status === 'PARTIAL' ? 'PARTIAL' : 'SYNCED';
}

const submissionName = (payload: SubmissionPayloadV1) =>
  `${payload.form.title} — ${payload.submission.submittedAt.slice(0, 16).replace('T', ' ')}`.slice(0, 300);

async function findSubmission(gateway: TwentyGateway, idempotencyKey: string) {
  const [found] = await gateway.findBy(COLLECTIONS.submission, 'idempotencyKey', idempotencyKey, 1);
  return found;
}

async function upsertForm(gateway: TwentyGateway, payload: SubmissionPayloadV1, now: Date): Promise<TwentyRecord> {
  const { form } = payload;
  const data = {
    name: form.title, slug: form.slug, lastVersion: form.version, lastSubmissionAt: now.toISOString(),
    ...(payload.crm ? { receivedMapping: payload.crm.mapping, receivedMappingRevision: payload.crm.revision } : {}),
  };
  const [existing] = await gateway.findBy(COLLECTIONS.form, 'formKey', form.id, 1);
  if (existing) {
    // Une livraison en retard ne fait pas reculer la version affichée.
    const lastVersion = typeof existing.lastVersion === 'number' ? Math.max(existing.lastVersion, form.version) : form.version;
    return gateway.update(COLLECTIONS.form, existing.id, { ...data, lastVersion });
  }
  try {
    return await gateway.create(COLLECTIONS.form, { ...data, formKey: form.id });
  } catch (error) {
    // Création concurrente du même formulaire : on relit la fiche gagnante.
    const [created] = await gateway.findBy(COLLECTIONS.form, 'formKey', form.id, 1);
    if (created) return created;
    throw error;
  }
}

async function syncEntity(
  gateway: TwentyGateway,
  collection: string,
  entity: EntityMapping | undefined,
  data: Record<string, unknown>,
): Promise<{ report: EntityReport; record?: TwentyRecord }> {
  if (!entity) return { report: { action: 'skipped', reason: 'not_mapped' } };
  const values = computeValues(entity, data);
  const key = values[entity.matchBy];
  if (!key) return { report: { action: 'skipped', reason: 'missing_key' } };
  if (/["\\]/.test(key)) return { report: { action: 'skipped', reason: 'unsearchable_key' } };

  const matches = await gateway.findBy(collection, entity.matchBy, key, 2);
  if (matches.length > 1) return { report: { action: 'skipped', reason: 'ambiguous_match' } };
  if (matches.length === 0) {
    const record = await gateway.create(collection, toRecordBody(values));
    return { record, report: { action: 'created', id: record.id, fields: Object.keys(values) } };
  }
  const existing = matches[0];
  const plan = planUpdate(entity, existing, values);
  if (Object.keys(plan.patch).length === 0) {
    return { record: existing, report: { action: 'unchanged', id: existing.id, kept: plan.kept } };
  }
  const record = await gateway.update(collection, existing.id, toRecordBody(plan.patch, existing));
  return { record, report: { action: 'updated', id: existing.id, fields: Object.keys(plan.patch), kept: plan.kept } };
}

function displayValue(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'oui' : 'non';
  if (Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number')) return value.join(', ');
  const json = JSON.stringify(value);
  return json.length > 500 ? `${json.slice(0, 500)}…` : json;
}

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]#<>|])/g, '\\$1').replace(/\r?\n/g, ' ');

export function renderNoteMarkdown(payload: SubmissionPayloadV1): string {
  const { data } = payload.submission;
  const lines: string[] = [];
  const done = new Set<string>();
  for (const field of payload.fields) {
    done.add(field.key);
    const value = displayValue(getPath(data, field.key));
    if (value !== null) lines.push(`- **${escapeMarkdown(field.label)}** : ${escapeMarkdown(value)}`);
  }
  for (const [key, raw] of Object.entries(data)) {
    if (done.has(key)) continue;
    const value = displayValue(raw);
    if (value !== null) lines.push(`- **${escapeMarkdown(key)}** : ${escapeMarkdown(value)}`);
  }
  lines.push('', `_Trameforms — formulaire ${escapeMarkdown(payload.form.slug)} v${payload.form.version}, soumission ${payload.submission.id}_`);
  return lines.join('\n');
}

export function renderNoteTitle(template: string | undefined, payload: SubmissionPayloadV1): string {
  const replacements: Record<string, string> = {
    '{form.title}': payload.form.title,
    '{form.slug}': payload.form.slug,
    '{submission.id}': payload.submission.id,
    '{submission.submittedAt}': payload.submission.submittedAt,
  };
  let title = template ?? 'Formulaire « {form.title} »';
  for (const [token, value] of Object.entries(replacements)) title = title.split(token).join(value);
  return title.slice(0, 300);
}

// Note rattachée à la Personne et à l'Entreprise. Elle porte la clé d'idempotence de la soumission
// (champ unique de l'objet Note) : une reprise la retrouve par cette clé, même quand la fiche
// Soumission n'a pas pu enregistrer son identifiant, et l'unicité interdit deux notes pour la même
// soumission. Une note existante n'est jamais réécrite ; seuls les rattachements manquants sont ajoutés.
async function findNote(gateway: TwentyGateway, payload: SubmissionPayloadV1): Promise<TwentyRecord | undefined> {
  const [note] = await gateway.findBy(COLLECTIONS.note, NOTE_KEY_FIELD, payload.idempotencyKey, 1);
  return note;
}

async function ensureNote(
  gateway: TwentyGateway,
  mapping: Mapping,
  payload: SubmissionPayloadV1,
): Promise<{ note: TwentyRecord; created: boolean }> {
  const found = await findNote(gateway, payload);
  if (found) return { note: found, created: false };
  try {
    const note = await gateway.create(COLLECTIONS.note, {
      title: renderNoteTitle(mapping.note?.title, payload),
      bodyV2: { markdown: renderNoteMarkdown(payload) },
      [NOTE_KEY_FIELD]: payload.idempotencyKey,
    });
    return { note, created: true };
  } catch (error) {
    // Réponse perdue (note créée mais non reçue) : la clé étant unique, la note retrouvée est la bonne.
    const existing = await findNote(gateway, payload);
    if (!existing) throw error;
    return { note: existing, created: false };
  }
}

async function syncNote(
  gateway: TwentyGateway,
  mapping: Mapping,
  payload: SubmissionPayloadV1,
  submissionId: string,
  targets: { personId?: string; companyId?: string },
): Promise<SyncReport['note']> {
  const { note, created } = await ensureNote(gateway, mapping, payload);
  const noteId = note.id;
  // Repère affiché sur la soumission (procédure d'effacement) ; la note, elle, se retrouve par sa clé.
  await gateway.update(COLLECTIONS.submission, submissionId, { noteId });
  const links = await gateway.findBy(COLLECTIONS.noteTarget, 'noteId', noteId, 20);
  if (targets.personId && !links.some((link) => link.targetPersonId === targets.personId)) {
    await gateway.create(COLLECTIONS.noteTarget, { noteId, targetPersonId: targets.personId });
  }
  if (targets.companyId && !links.some((link) => link.targetCompanyId === targets.companyId)) {
    await gateway.create(COLLECTIONS.noteTarget, { noteId, targetCompanyId: targets.companyId });
  }
  return { action: created ? 'created' : 'existing', id: noteId };
}

// Prise de traitement. Le verrou est une fiche Traitement dont `claimKey` vaut la clé d'idempotence :
// ce champ est unique dans Twenty, donc une seule création réussit et les autres reçoivent 409.
// Libérer = suffixer la clé (l'app n'a pas le droit de supprimer) : la clé redevient libre et la
// fiche reste comme journal. Une prise non libérée depuis CLAIM_LEASE_MS est abandonnée : on la
// suffixe, puis on retente la création (un seul repreneur gagne, par la même unicité).
const RELEASED_MARK = '#';
const releasedClaimKey = (idempotencyKey: string) => `${idempotencyKey}${RELEASED_MARK}${randomUUID()}`;

type ClaimResult = { ok: true; run: TwentyRecord } | { ok: false; result: ProcessResult };

function isAbandoned(claimedAt: unknown, now: Date): boolean {
  if (typeof claimedAt !== 'string') return true;
  const time = Date.parse(claimedAt);
  return Number.isNaN(time) || now.getTime() - time >= CLAIM_LEASE_MS;
}

async function acquireClaim(gateway: TwentyGateway, payload: SubmissionPayloadV1, now: Date): Promise<ClaimResult> {
  const key = payload.idempotencyKey;
  const data = {
    name: submissionName(payload),
    idempotencyKey: key,
    [CLAIM_KEY_FIELD]: key,
    deliveryId: payload.deliveryId,
    claimedAt: now.toISOString(),
  };
  let lastError: unknown = new Error('prise de traitement impossible');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return { ok: true, run: await gateway.create(COLLECTIONS.processingRun, data) };
    } catch (error) {
      lastError = error;
      const [held] = await gateway.findBy(COLLECTIONS.processingRun, CLAIM_KEY_FIELD, key, 1);
      if (held) {
        if (!isAbandoned(held.claimedAt, now)) return { ok: false, result: inProgress() };
        await gateway.update(COLLECTIONS.processingRun, held.id, {
          [CLAIM_KEY_FIELD]: releasedClaimKey(key),
          releasedAt: now.toISOString(),
          outcome: 'ABANDONED',
        });
      }
      // Sinon la prise concurrente vient d'être libérée, ou Twenty a refusé l'écriture : on retente
      // (trois fois au plus) avant de déclarer Twenty indisponible.
    }
  }
  throw lastError;
}

export async function processSubmission({
  payload,
  gateway,
  defaultMapping,
  acceptPayloadMapping = true,
  now = new Date(),
  log = () => undefined,
}: ProcessOptions): Promise<ProcessResult> {
  // 1. Déjà réglée ? Lecture seule : un doublon ne prend aucun verrou et n'écrit rien.
  const settled = await findSubmission(gateway, payload.idempotencyKey);
  if (settled && isSettledDuplicate(settled, payload.deliveryId)) return duplicateResult(settled);

  // 2. Prise de traitement atomique.
  let run: TwentyRecord;
  try {
    const claim = await acquireClaim(gateway, payload, now);
    if (!claim.ok) return claim.result;
    run = claim.run;
  } catch (error) {
    log(`trameforms: prise de traitement impossible (${describeError(error)})`);
    return crmUnavailable();
  }

  let outcome: ClaimOutcome = 'ERROR';
  try {
    const result = await processClaimed(gateway, payload, defaultMapping, acceptPayloadMapping, now);
    outcome = claimOutcomeOf(result);
    return result;
  } catch (error) {
    // Twenty indisponible avant que la soumission ne soit enregistrée : rien à marquer, réponse 502
    // pour que Trameforms rejoue.
    log(`trameforms: traitement interrompu (${describeError(error)})`);
    return crmUnavailable();
  } finally {
    try {
      await gateway.update(COLLECTIONS.processingRun, run.id, {
        [CLAIM_KEY_FIELD]: releasedClaimKey(payload.idempotencyKey),
        releasedAt: now.toISOString(),
        outcome,
      });
    } catch (error) {
      // La clé reste verrouillée jusqu'à expiration du bail : d'ici là les livraisons reçoivent 409.
      log(`trameforms: prise de traitement non libérée (${describeError(error)})`);
    }
  }
}

// Traitement sous prise : une seule livraison à la fois passe ici pour une clé d'idempotence donnée.
async function processClaimed(
  gateway: TwentyGateway,
  payload: SubmissionPayloadV1,
  defaultMapping: unknown,
  acceptPayloadMapping: boolean,
  now: Date,
): Promise<ProcessResult> {
  // 3. Relecture sous prise : l'état a pu changer entre la première lecture et le verrou.
  let submission = await findSubmission(gateway, payload.idempotencyKey);
  if (submission && isSettledDuplicate(submission, payload.deliveryId)) return duplicateResult(submission);
  // Garde de cohérence : une soumission RECEIVED récente est en cours de traitement (sauf si sa
  // fiche de traitement a été supprimée pendant ce temps) ; on ne réécrit rien.
  if (submission?.status === 'RECEIVED' && isWithinLease(submission.receivedAt, now)) return inProgress();

  // 4. Formulaire.
  const form = await upsertForm(gateway, payload, now);

  // 5. Soumission (avant toute écriture CRM).
  if (!submission) {
    try {
      submission = await gateway.create(COLLECTIONS.submission, {
        name: submissionName(payload),
        idempotencyKey: payload.idempotencyKey,
        submissionKey: payload.submission.id,
        deliveryId: payload.deliveryId,
        status: 'RECEIVED',
        submittedAt: payload.submission.submittedAt,
        receivedAt: now.toISOString(),
        formVersion: payload.form.version,
        payloadSchema: payload.schema,
        data: payload.submission.data,
        formId: form.id,
      });
    } catch (error) {
      const concurrent = await findSubmission(gateway, payload.idempotencyKey);
      if (!concurrent) throw error;
      return isSettledDuplicate(concurrent, payload.deliveryId) ? duplicateResult(concurrent) : inProgress();
    }
  } else {
    // Reprise (ERROR, RECEIVED ancien, ou PARTIAL rejoué par une nouvelle livraison) : marquée en
    // cours ; la fiche, la note et les rattachements déjà créés sont réutilisés.
    await gateway.update(COLLECTIONS.submission, submission.id, {
      status: 'RECEIVED',
      receivedAt: now.toISOString(),
      deliveryId: payload.deliveryId,
    });
  }
  const submissionId = submission.id;

  // 6. Mapping : celui du formulaire, sinon celui par défaut de l'app.
  const resolved = resolveMapping(payload.crm?.mapping, form.mapping, defaultMapping, acceptPayloadMapping);
  const parsed = resolved.parsed;
  if (parsed.errors.length > 0) {
    // Erreur de configuration : la soumission est conservée, rien n'est écrit dans le CRM. Réponse
    // non-2xx : Trameforms garde la livraison en échec et la rejoue (automatiquement, puis par
    // POST /api/connectors/twenty une fois FAILED) ; corriger le mapping suffit pour qu'elle passe.
    const report: SyncReport = {
      person: { action: 'skipped', reason: 'not_mapped' },
      company: { action: 'skipped', reason: 'not_mapped' },
      note: { action: 'skipped', reason: 'invalid_mapping' },
      mappingErrors: parsed.errors,
      mappingSource: resolved.source,
    };
    await gateway.update(COLLECTIONS.submission, submissionId, { status: 'ERROR', syncReport: report });
    return {
      status: INVALID_MAPPING_STATUS,
      body: { ok: false, status: 'ERROR', submissionRecordId: submissionId, error: 'invalid_mapping' },
    };
  }
  const mapping = parsed.mapping;

  try {
    const data = payload.submission.data;
    const person = await syncEntity(gateway, COLLECTIONS.person, mapping?.person, data);
    const company = await syncEntity(gateway, COLLECTIONS.company, mapping?.company, data);

    let companyLink: SyncReport['companyLink'] = 'not_applicable';
    if (mapping?.company?.linkPerson && person.record && company.record) {
      const current = person.record.companyId;
      if (!current) {
        await gateway.update(COLLECTIONS.person, person.record.id, { companyId: company.record.id });
        companyLink = 'linked';
      } else companyLink = current === company.record.id ? 'linked' : 'kept_existing';
    }

    // Lors d'une reprise, les rattachements obtenus au premier passage restent liés à la note.
    const targets = {
      personId: person.record?.id ?? stringOrUndefined(submission.personId),
      companyId: company.record?.id ?? stringOrUndefined(submission.companyId),
    };
    const noteEnabled = mapping !== null && mapping.note?.enabled !== false;
    let note: SyncReport['note'];
    if (noteEnabled && (targets.personId || targets.companyId)) {
      note = await syncNote(gateway, mapping as Mapping, payload, submissionId, targets);
    } else {
      // Note désactivée ou sans cible : une note déjà créée (reprise) reste, on n'en crée pas.
      const existing = await findNote(gateway, payload);
      note = existing ? { action: 'existing', id: existing.id } : { action: 'skipped', reason: noteEnabled ? 'no_target' : 'disabled' };
    }

    const report: SyncReport = { person: person.report, company: company.report, companyLink, note, mappingSource: resolved.source };
    const configured = [mapping?.person ? person.report : null, mapping?.company ? company.report : null].filter(Boolean);
    const status: SubmissionStatus = configured.some((entry) => entry?.action === 'skipped') ? 'PARTIAL' : 'SYNCED';
    await gateway.update(COLLECTIONS.submission, submissionId, {
      status,
      syncReport: report,
      ...(person.record ? { personId: person.record.id } : {}),
      ...(company.record ? { companyId: company.record.id } : {}),
    });
    return { status: 200, body: { ok: true, status, submissionRecordId: submissionId } };
  } catch (error) {
    // Erreur Twenty (souvent passagère) : statut ERROR, réponse 502 pour que Trameforms rejoue ;
    // la reprise retrouve la soumission et la note par leurs clés et reprend sans doublon.
    const message = describeError(error);
    await gateway
      .update(COLLECTIONS.submission, submissionId, {
        status: 'ERROR',
        syncReport: { error: message } satisfies Partial<SyncReport>,
      })
      .catch(() => undefined);
    return { status: 502, body: { ok: false, status: 'ERROR', submissionRecordId: submissionId, error: 'crm_write_failed' } };
  }
}

const stringOrUndefined = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

// Diagnostic sans données : code HTTP de Twenty si disponible, jamais le corps de la réponse.
export function describeError(error: unknown): string {
  if (isObject(error) && typeof error.status === 'number') return `Twenty HTTP ${error.status}`;
  if (error instanceof Error && error.name === 'TimeoutError') return 'Twenty : délai dépassé';
  return "Twenty : erreur d'écriture";
}

function isWithinLease(value: unknown, now: Date): boolean {
  if (typeof value !== 'string') return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && now.getTime() - time < CLAIM_LEASE_MS;
}
