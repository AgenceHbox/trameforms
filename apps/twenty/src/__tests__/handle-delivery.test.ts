import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

import { handleDelivery } from 'src/lib/handle-delivery';
import { CLAIM_KEY_FIELD, CLAIM_LEASE_MS, COLLECTIONS, NOTE_KEY_FIELD, renderNoteMarkdown } from 'src/lib/process-submission';
import type { SubmissionPayloadV1 } from 'src/lib/payload';
import { signatureHeader } from 'src/lib/signature';

import { FakeTwenty } from './fake-twenty';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8');
const PAYLOAD: SubmissionPayloadV1 = JSON.parse(fixture('submission-v1.zztest.json'));
const MAPPING = fixture('mapping.zztest.json');

const SECRET = 'zztest-secret-recepteur-twenty-0123456789';
const NOW = new Date('2026-12-02T22:00:30Z');
const ENV = { TRAMEFORMS_WEBHOOK_SECRET: SECRET, TRAMEFORMS_DEFAULT_MAPPING: MAPPING };

function signed(payload: unknown = PAYLOAD, options: { secrets?: string[]; signedAt?: Date } = {}) {
  const rawBody = JSON.stringify(payload);
  const key = (payload as { idempotencyKey?: string }).idempotencyKey;
  return {
    rawBody,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'idempotency-key': key,
      'x-trameforms-delivery': (payload as { deliveryId?: string }).deliveryId,
      'x-trameforms-signature': signatureHeader(options.secrets ?? [SECRET], rawBody, options.signedAt ?? NOW),
    },
  };
}

let twenty: FakeTwenty;
let logs: string[];
const run = (request: Parameters<typeof handleDelivery>[0]['request'], env: Record<string, string | undefined> = ENV, now = NOW) =>
  handleDelivery({ request, env, gateway: twenty, now, log: (line) => logs.push(line) });

// Livraison signée et reçue `millis` après NOW : l'horloge du récepteur avance d'autant.
const runLater = (millis: number, payload: unknown = PAYLOAD, env: Record<string, string | undefined> = ENV) => {
  const at = new Date(NOW.getTime() + millis);
  return run(signed(payload, { signedAt: at }), env, at);
};

// Clé de verrou libérée : la clé d'idempotence suivie d'un suffixe aléatoire.
const releasedClaimKey = (key: string) => expect.stringMatching(new RegExp(`^${key}#`));
const runs = () => twenty.list(COLLECTIONS.processingRun);

beforeEach(() => {
  twenty = new FakeTwenty();
  logs = [];
});

describe('authenticité de la livraison', () => {
  it('signature erronée : 401, aucune écriture', async () => {
    const result = await run(signed(PAYLOAD, { secrets: ['mauvais-secret-zztest'] }));
    expect(result).toEqual({ status: 401, body: { ok: false, error: 'signature_mismatch' } });
    expect(twenty.writes).toHaveLength(0);
  });

  it('corps modifié après signature : 401', async () => {
    const request = signed();
    const result = await run({ ...request, rawBody: request.rawBody.replace('ZZTEST SARL', 'ZZTEST SAS') });
    expect(result.status).toBe(401);
    expect(twenty.writes).toHaveLength(0);
  });

  it('requête rejouée hors fenêtre : 401 expired, aucune écriture', async () => {
    const request = signed(PAYLOAD, { signedAt: new Date(NOW.getTime() - 10 * 60_000) });
    expect(await run(request)).toEqual({ status: 401, body: { ok: false, error: 'signature_expired' } });
    expect(twenty.writes).toHaveLength(0);
  });

  it('fenêtre réglable mais bornée (60 à 900 s)', async () => {
    const request = signed(PAYLOAD, { signedAt: new Date(NOW.getTime() - 120_000) });
    expect((await run(request, { ...ENV, TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS: '60' })).status).toBe(401);
    expect((await run(request, { ...ENV, TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS: '5' })).status).toBe(401);
    expect((await run(request, { ...ENV, TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS: '900' })).status).toBe(200);
  });

  it('en-tête de signature absent : 401', async () => {
    const request = signed();
    const { 'x-trameforms-signature': _removed, ...headers } = request.headers;
    expect((await run({ ...request, headers })).body.error).toBe('signature_missing');
  });

  it('corps brut indisponible : refus, jamais de repli sur le corps analysé', async () => {
    const request = signed();
    expect(await run({ headers: request.headers })).toEqual({ status: 400, body: { ok: false, error: 'raw_body_unavailable' } });
  });

  it('secret non configuré (ou masqué) : 503 sans traitement', async () => {
    expect((await run(signed(), { TRAMEFORMS_WEBHOOK_SECRET: '' })).status).toBe(503);
    expect((await run(signed(), { TRAMEFORMS_WEBHOOK_SECRET: '[REDACTED]' })).status).toBe(503);
  });

  it('corps base64 accepté', async () => {
    const request = signed();
    const result = await run({ ...request, rawBody: Buffer.from(request.rawBody).toString('base64'), isBase64Encoded: true });
    expect(result.status).toBe(200);
  });

  it('rotation : le secret précédent reste accepté', async () => {
    const env = { ...ENV, TRAMEFORMS_WEBHOOK_SECRET: 'nouveau-secret-zztest-0123456789', TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS: SECRET };
    expect((await run(signed(), env)).status).toBe(200);
  });

  it('contrat inconnu : 422 ; clé d\'idempotence incohérente : 400', async () => {
    expect((await run(signed({ ...PAYLOAD, schema: 'trameforms.submission.v2' }))).status).toBe(422);
    const request = signed();
    expect((await run({ ...request, headers: { ...request.headers, 'idempotency-key': 'autre-cle' } })).body.error).toBe(
      'idempotency_key_mismatch',
    );
  });

  it('journaux sans secret ni donnée saisie', async () => {
    await run(signed(PAYLOAD, { secrets: ['mauvais-secret-zztest'] }));
    await run(signed());
    const joined = logs.join('\n');
    expect(joined).not.toContain(SECRET);
    expect(joined).not.toContain('Camille');
    expect(joined).not.toContain('example.org');
  });
});

describe('rattachement au CRM', () => {
  it('crée Formulaire, Soumission, Personne, Entreprise, lien et note', async () => {
    const result = await run(signed());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, status: 'SYNCED' });

    const [person] = twenty.list(COLLECTIONS.person);
    expect(person).toMatchObject({
      emails: { primaryEmail: 'zztest.camille@example.org' },
      name: { firstName: 'ZZTEST Camille', lastName: 'Exemple' },
      phones: { primaryPhoneNumber: '+33600000000' },
      jobTitle: 'Responsable ZZTEST',
    });
    const [company] = twenty.list(COLLECTIONS.company);
    expect(company).toMatchObject({ name: 'ZZTEST SARL', domainName: { primaryLinkUrl: 'https://zztest.example' } });
    expect(person.companyId).toBe(company.id);

    const [form] = twenty.list(COLLECTIONS.form);
    expect(form).toMatchObject({ formKey: 'form-zztest-contact', name: 'Contact ZZTEST', slug: 'contact-zztest', lastVersion: 2 });

    const [submission] = twenty.list(COLLECTIONS.submission);
    expect(submission).toMatchObject({
      idempotencyKey: PAYLOAD.idempotencyKey,
      submissionKey: 'sub-zztest-0001',
      deliveryId: PAYLOAD.deliveryId,
      status: 'SYNCED',
      formId: form.id,
      personId: person.id,
      companyId: company.id,
      payloadSchema: 'trameforms.submission.v1',
      formVersion: 2,
    });

    const [note] = twenty.list(COLLECTIONS.note);
    expect(note.title).toBe('Formulaire « Contact ZZTEST »');
    expect((note.bodyV2 as { markdown: string }).markdown).toContain('**Société** : ZZTEST SARL');
    // Une note par soumission : elle porte la clé d'idempotence (champ unique de l'objet Note).
    expect(note[NOTE_KEY_FIELD]).toBe(PAYLOAD.idempotencyKey);
    expect(submission.noteId).toBe(note.id);
    expect(twenty.list(COLLECTIONS.noteTarget)).toEqual([
      expect.objectContaining({ noteId: note.id, targetPersonId: person.id }),
      expect.objectContaining({ noteId: note.id, targetCompanyId: company.id }),
    ]);
    // Rapport : chemins de champs, jamais de valeur saisie.
    expect(JSON.stringify(submission.syncReport)).not.toContain('Camille');
    // Journal : un traitement, verrou libéré à la fin.
    expect(runs()).toHaveLength(1);
    expect(runs()[0]).toMatchObject({
      idempotencyKey: PAYLOAD.idempotencyKey,
      deliveryId: PAYLOAD.deliveryId,
      outcome: 'SYNCED',
      [CLAIM_KEY_FIELD]: releasedClaimKey(PAYLOAD.idempotencyKey),
    });
  });

  it('livraison répétée (retry Trameforms) : doublon reconnu, aucune nouvelle écriture ni prise de traitement', async () => {
    await run(signed());
    const writes = twenty.writes.length;
    const again = await runLater(60_000);
    expect(again).toMatchObject({ status: 200, body: { ok: true, duplicate: true, status: 'SYNCED' } });
    expect(twenty.writes).toHaveLength(writes);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(runs()).toHaveLength(1);
  });

  it('même requête rejouée dans la fenêtre : idempotente', async () => {
    const request = signed();
    await run(request);
    const writes = twenty.writes.length;
    expect((await run(request)).body.duplicate).toBe(true);
    expect(twenty.writes).toHaveLength(writes);
  });

  it('traitement en cours (verrou vivant) : 409, aucune écriture ; Trameforms rejouera plus tard', async () => {
    const inProgress = { claimedAt: new Date(NOW.getTime() - 10_000).toISOString() };
    twenty.seed(COLLECTIONS.submission, { idempotencyKey: PAYLOAD.idempotencyKey, status: 'RECEIVED', receivedAt: inProgress.claimedAt });
    twenty.seed(COLLECTIONS.processingRun, { idempotencyKey: PAYLOAD.idempotencyKey, [CLAIM_KEY_FIELD]: PAYLOAD.idempotencyKey, ...inProgress });
    expect(await run(signed())).toEqual({ status: 409, body: { ok: false, error: 'in_progress' } });
    expect(twenty.writes).toHaveLength(0);
  });

  it('soumission RECEIVED récente sans verrou (fiche de traitement effacée pendant le traitement) : 409, rien de réécrit', async () => {
    twenty.seed(COLLECTIONS.submission, {
      idempotencyKey: PAYLOAD.idempotencyKey,
      status: 'RECEIVED',
      receivedAt: new Date(NOW.getTime() - 10_000).toISOString(),
    });
    expect(await run(signed())).toEqual({ status: 409, body: { ok: false, error: 'in_progress' } });
    // Seule la fiche de traitement est écrite : prise puis libération « REFUSED ».
    expect(twenty.writes.map((write) => write.collection)).toEqual([COLLECTIONS.processingRun, COLLECTIONS.processingRun]);
    expect(runs()).toHaveLength(1);
    expect(runs()[0]).toMatchObject({ outcome: 'REFUSED', [CLAIM_KEY_FIELD]: releasedClaimKey(PAYLOAD.idempotencyKey) });
    expect(logs.join('\n')).toContain('HTTP 409 (in_progress)');
  });

  it('cinq livraisons simultanées d\'une nouvelle soumission : un seul traitement, quatre 409', async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => run(signed({ ...PAYLOAD, deliveryId: `delivery-zztest-simultane-${n}` }))),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(runs()).toHaveLength(1);
  });

  it('deux reprises concurrentes d\'une soumission PARTIAL : un seul traitement passe, une seule Personne, Entreprise et note', async () => {
    // Premier traitement : le mapping pointe vers une réponse absente → PARTIAL, rien n'est créé.
    const broken = {
      ...ENV,
      TRAMEFORMS_DEFAULT_MAPPING: JSON.stringify({
        version: 1,
        person: { matchBy: 'emails.primaryEmail', fields: { 'emails.primaryEmail': { from: 'courriel' } } },
      }),
    };
    expect((await run(signed(), broken)).body.status).toBe('PARTIAL');
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(0);

    // Mapping corrigé : deux reprises ciblées (autre `deliveryId` chacune) arrivent en même temps.
    const results = await Promise.all(
      ['delivery-zztest-reprise-1', 'delivery-zztest-reprise-2'].map((deliveryId) => runLater(600_000, { ...PAYLOAD, deliveryId })),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 200)?.body).toMatchObject({ ok: true, status: 'SYNCED' });
    expect(results.find((result) => result.status === 409)?.body).toEqual({ ok: false, error: 'in_progress' });

    const [person] = twenty.list(COLLECTIONS.person);
    const [company] = twenty.list(COLLECTIONS.company);
    const [note] = twenty.list(COLLECTIONS.note);
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(person.companyId).toBe(company.id);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({ status: 'SYNCED', personId: person.id, companyId: company.id, noteId: note.id });
    expect(twenty.list(COLLECTIONS.noteTarget)).toEqual([
      expect.objectContaining({ noteId: note.id, targetPersonId: person.id }),
      expect.objectContaining({ noteId: note.id, targetCompanyId: company.id }),
    ]);
    // Journal : le traitement PARTIAL puis celui qui a abouti ; la livraison refusée n'a pas pris de verrou.
    expect(runs().map((run) => run.outcome)).toEqual(['PARTIAL', 'SYNCED']);
  });

  it('verrou non libéré (Twenty indisponible à la fin) : 409 pendant le bail, puis reprise et marquage ABANDONED', async () => {
    const broken = { ...ENV, TRAMEFORMS_DEFAULT_MAPPING: JSON.stringify({ version: 1, person: { matchBy: 'id', fields: { id: 'email' } } }) };
    twenty.failNext = (write) => write.op === 'update' && write.collection === COLLECTIONS.processingRun && write.data.outcome === 'INVALID_MAPPING';
    expect((await run(signed(), broken)).status).toBe(422);
    expect(logs.join('\n')).toContain('prise de traitement non libérée (Twenty HTTP 503)');
    // Le verrou de ce traitement n'a pas été libéré : sa clé verrouille encore la soumission.
    expect(runs()).toHaveLength(1);
    expect(runs()[0]).toMatchObject({ [CLAIM_KEY_FIELD]: PAYLOAD.idempotencyKey });
    expect(runs()[0].outcome).toBeUndefined();

    // Pendant le bail, le verrou abandonné refuse toute reprise.
    expect((await runLater(60_000)).status).toBe(409);
    // Bail expiré : la reprise suffixe le verrou abandonné et traite.
    const later = CLAIM_LEASE_MS + 60_000;
    expect((await runLater(later)).body.status).toBe('SYNCED');
    expect(runs()).toHaveLength(2);
    expect(runs()[0]).toMatchObject({ outcome: 'ABANDONED', [CLAIM_KEY_FIELD]: releasedClaimKey(PAYLOAD.idempotencyKey) });
    expect(runs()[1]).toMatchObject({ outcome: 'SYNCED', deliveryId: PAYLOAD.deliveryId });
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
  });

  it('traitement abandonné (fonction coupée avant la fin) : repris après le bail, marqué ABANDONED', async () => {
    const stale = new Date(NOW.getTime() - CLAIM_LEASE_MS - 1).toISOString();
    twenty.seed(COLLECTIONS.submission, { idempotencyKey: PAYLOAD.idempotencyKey, status: 'RECEIVED', receivedAt: stale });
    const abandoned = twenty.seed(COLLECTIONS.processingRun, {
      idempotencyKey: PAYLOAD.idempotencyKey,
      [CLAIM_KEY_FIELD]: PAYLOAD.idempotencyKey,
      claimedAt: stale,
    });
    expect((await run(signed())).body.status).toBe('SYNCED');
    expect(runs()).toHaveLength(2);
    expect(runs().find((item) => item.id === abandoned.id)).toMatchObject({
      outcome: 'ABANDONED',
      [CLAIM_KEY_FIELD]: releasedClaimKey(PAYLOAD.idempotencyKey),
    });
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
  });

  it('fiche existante : ne remplace pas une valeur saisie (ifEmpty), complète les vides, applique "always"', async () => {
    const company = twenty.seed(COLLECTIONS.company, { name: 'ZZTEST SARL', domainName: { primaryLinkUrl: '', primaryLinkLabel: 'garder' } });
    const other = twenty.seed(COLLECTIONS.company, { name: 'ZZTEST Autre' });
    const person = twenty.seed(COLLECTIONS.person, {
      emails: { primaryEmail: 'zztest.camille@example.org', additionalEmails: ['zztest.perso@example.org'] },
      name: { firstName: 'Camille (saisi à la main)', lastName: '' },
      phones: { primaryPhoneNumber: '', primaryPhoneCountryCode: 'FR' },
      jobTitle: 'Ancien poste',
      companyId: other.id,
    });

    expect((await run(signed())).body.status).toBe('SYNCED');
    const updated = twenty.list(COLLECTIONS.person).find((item) => item.id === person.id)!;
    expect(updated.name).toEqual({ firstName: 'Camille (saisi à la main)', lastName: 'Exemple' });
    expect(updated.emails).toEqual({ primaryEmail: 'zztest.camille@example.org', additionalEmails: ['zztest.perso@example.org'] });
    expect(updated.phones).toEqual({ primaryPhoneNumber: '+33600000000', primaryPhoneCountryCode: 'FR' });
    expect(updated.jobTitle).toBe('Responsable ZZTEST');
    // Rattachement existant à une autre entreprise conservé.
    expect(updated.companyId).toBe(other.id);
    // "never" : le site n'est écrit qu'à la création.
    expect(twenty.list(COLLECTIONS.company).find((item) => item.id === company.id)!.domainName).toEqual({
      primaryLinkUrl: '',
      primaryLinkLabel: 'garder',
    });
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    const report = twenty.list(COLLECTIONS.submission)[0].syncReport as Record<string, unknown>;
    expect(report).toMatchObject({
      person: { action: 'updated', fields: ['name.lastName', 'phones.primaryPhoneNumber', 'jobTitle'], kept: ['name.firstName'] },
      companyLink: 'kept_existing',
    });
  });

  it('plusieurs fiches pour la même clé : rien n\'est écrit sur la personne, statut PARTIAL', async () => {
    twenty.seed(COLLECTIONS.person, { emails: { primaryEmail: 'zztest.camille@example.org' }, jobTitle: 'A' });
    twenty.seed(COLLECTIONS.person, { emails: { primaryEmail: 'zztest.camille@example.org' }, jobTitle: 'B' });
    const result = await run(signed());
    expect(result.body.status).toBe('PARTIAL');
    expect(twenty.list(COLLECTIONS.person).map((item) => item.jobTitle)).toEqual(['A', 'B']);
    expect(twenty.writes.filter((write) => write.collection === COLLECTIONS.person)).toHaveLength(0);
  });

  it('clé de rapprochement absente : aucune Personne créée', async () => {
    const data: Record<string, unknown> = { ...PAYLOAD.submission.data };
    delete data.email;
    const result = await run(signed({ ...PAYLOAD, submission: { ...PAYLOAD.submission, data } }));
    expect(result.body.status).toBe('PARTIAL');
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
  });

  it('sans mapping : soumission enregistrée, aucun CRM touché', async () => {
    const result = await run(signed(), { TRAMEFORMS_WEBHOOK_SECRET: SECRET });
    expect(result.body.status).toBe('SYNCED');
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
  });

  it('le mapping de la fiche Formulaire prime sur le mapping par défaut', async () => {
    twenty.seed(COLLECTIONS.form, {
      formKey: 'form-zztest-contact',
      mapping: { version: 1, company: { matchBy: 'name', fields: { name: 'societe' } }, note: { enabled: false } },
    });
    await run(signed());
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(0);
    // Le mapping saisi n'est pas écrasé par la livraison.
    expect(twenty.list(COLLECTIONS.form)[0].mapping).toMatchObject({ version: 1 });
  });

  it('le mapping signé du payload prime sur la fiche et le défaut, et est enregistré sur la fiche (mappingSource: payload)', async () => {
    const crm = {
      mapping: { version: 1, company: { matchBy: 'name', fields: { name: 'societe' } }, note: { enabled: false } },
      revision: 4,
      source: 'trameforms',
    };
    const result = await run(signed({ ...PAYLOAD, crm }));
    expect(result.body.status).toBe('SYNCED');
    // Le défaut (Personne + Entreprise + note) n'est PAS appliqué : seul le mapping du payload compte.
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(0);
    const report = twenty.list(COLLECTIONS.submission)[0].syncReport as Record<string, unknown>;
    expect(report.mappingSource).toBe('payload');
    // La fiche reçoit le mapping et sa révision dans un champ distinct du mapping de secours.
    expect(twenty.list(COLLECTIONS.form)[0]).toMatchObject({ receivedMapping: crm.mapping, receivedMappingRevision: 4 });
  });

  it('TRAMEFORMS_ACCEPT_PAYLOAD_MAPPING=false : la fiche (ou le défaut) prime sur le payload (mappingSource: default)', async () => {
    const payload = {
      ...PAYLOAD,
      crm: { mapping: { version: 1, company: { matchBy: 'name', fields: { name: 'societe' } }, note: { enabled: false } }, revision: 4, source: 'trameforms' },
    };
    const result = await run(signed(payload), { ...ENV, TRAMEFORMS_ACCEPT_PAYLOAD_MAPPING: 'false' });
    expect(result.body.status).toBe('SYNCED');
    // Le défaut (MAPPING) s'applique : Personne, Entreprise et note.
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    const report = twenty.list(COLLECTIONS.submission)[0].syncReport as Record<string, unknown>;
    expect(report.mappingSource).toBe('default');
  });

  it('mapping invalide : soumission conservée en ERROR, aucun CRM touché, réponse 422 (Trameforms rejouera)', async () => {
    const env = { ...ENV, TRAMEFORMS_DEFAULT_MAPPING: JSON.stringify({ version: 1, person: { matchBy: 'id', fields: { id: 'email' } } }) };
    const result = await run(signed(), env);
    expect(result).toMatchObject({ status: 422, body: { ok: false, status: 'ERROR', error: 'invalid_mapping' } });
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(0);
    const report = twenty.list(COLLECTIONS.submission)[0].syncReport as { mappingErrors: string[] };
    expect(report.mappingErrors.join(' ')).toMatch(/non autorisé/);
  });

  it('mapping invalide → correction → reprise : SYNCED sans doublon', async () => {
    const broken = { ...ENV, TRAMEFORMS_DEFAULT_MAPPING: JSON.stringify({ version: 1, person: { matchBy: 'id', fields: { id: 'email' } } }) };
    expect((await run(signed(), broken)).status).toBe(422);

    // Même livraison rejouée par l'outbox une fois le mapping corrigé.
    const retryAt = new Date(NOW.getTime() + 120_000);
    const retry = await run(signed(PAYLOAD, { signedAt: retryAt }), ENV, retryAt);
    expect(retry).toMatchObject({ status: 200, body: { ok: true, status: 'SYNCED' } });
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);

    // Une livraison supplémentaire (rejeu manuel) ne réécrit rien.
    const writes = twenty.writes.length;
    const later = new Date(NOW.getTime() + 240_000);
    const again = await run(signed({ ...PAYLOAD, deliveryId: 'delivery-zztest-reprise' }, { signedAt: later }), ENV, later);
    expect(again.body).toMatchObject({ duplicate: true, status: 'SYNCED' });
    expect(twenty.writes).toHaveLength(writes);
  });

  it("PARTIAL : même livraison = doublon ; reprise explicite après résolution de l'ambiguïté = SYNCED", async () => {
    const first = twenty.seed(COLLECTIONS.person, { emails: { primaryEmail: 'zztest.camille@example.org' }, jobTitle: 'A' });
    const second = twenty.seed(COLLECTIONS.person, { emails: { primaryEmail: 'zztest.camille@example.org' }, jobTitle: 'B' });
    expect((await run(signed())).body.status).toBe('PARTIAL');
    const noteId = twenty.list(COLLECTIONS.submission)[0].noteId;
    expect(noteId).toBeTruthy();

    // Retry réseau de la même livraison : acquitté sans écriture.
    const writes = twenty.writes.length;
    const retryAt = new Date(NOW.getTime() + 60_000);
    expect((await run(signed(PAYLOAD, { signedAt: retryAt }), ENV, retryAt)).body).toMatchObject({ duplicate: true, status: 'PARTIAL' });
    expect(twenty.writes).toHaveLength(writes);

    // L'ambiguïté est résolue dans Twenty (doublon supprimé), puis Trameforms rejoue la soumission
    // par une nouvelle livraison (autre deliveryId).
    twenty.collections.set(COLLECTIONS.person, twenty.list(COLLECTIONS.person).filter((item) => item.id !== second.id));
    const replayAt = new Date(NOW.getTime() + 600_000);
    const replay = await run(signed({ ...PAYLOAD, deliveryId: 'delivery-zztest-reprise' }, { signedAt: replayAt }), ENV, replayAt);
    expect(replay).toMatchObject({ status: 200, body: { ok: true, status: 'SYNCED' } });

    const [submission] = twenty.list(COLLECTIONS.submission);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    expect(submission).toMatchObject({ status: 'SYNCED', personId: first.id, noteId, deliveryId: 'delivery-zztest-reprise' });
    // Note et entreprise réutilisées ; seul le lien note → personne manquant est ajouté.
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    const links = twenty.list(COLLECTIONS.noteTarget);
    expect(links.filter((link) => link.targetPersonId === first.id)).toHaveLength(1);
    expect(links.filter((link) => link.targetCompanyId)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.person).find((item) => item.id === first.id)!.companyId).toBe(submission.companyId);
  });

  it('erreur Twenty pendant l\'écriture : 502, puis la reprise termine sans doublon de note', async () => {
    // La note est créée, puis l'écriture du lien note → entreprise échoue.
    twenty.failNext = (write) => write.collection === COLLECTIONS.noteTarget && 'targetCompanyId' in write.data;
    const first = await run(signed());
    expect(first).toMatchObject({ status: 502, body: { ok: false, status: 'ERROR', error: 'crm_write_failed' } });
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({ status: 'ERROR', syncReport: { error: 'Twenty HTTP 503' } });

    const retryAt = new Date(NOW.getTime() + 60_000);
    const retry = await run(signed(PAYLOAD, { signedAt: retryAt }), ENV, retryAt);
    expect(retry.body.status).toBe('SYNCED');
    expect(twenty.list(COLLECTIONS.person)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.company)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.submission)).toHaveLength(1);
    // La note créée avant l'échec est réutilisée ; seul le lien manquant est ajouté.
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.noteTarget)).toHaveLength(2);
    expect(twenty.list(COLLECTIONS.submission)[0].syncReport).toMatchObject({ note: { action: 'existing' } });
  });

  it('échec de l\'enregistrement de la note sur la soumission, puis reprise : une seule note et ses deux liens', async () => {
    // La note est créée (avec sa clé Trameforms), puis la fiche Soumission ne peut pas enregistrer
    // son identifiant : la note n'est plus retrouvable par `noteId`.
    twenty.failNext = (write) => write.op === 'update' && write.collection === COLLECTIONS.submission && 'noteId' in write.data;
    expect((await run(signed())).status).toBe(502);
    const [note] = twenty.list(COLLECTIONS.note);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(note[NOTE_KEY_FIELD]).toBe(PAYLOAD.idempotencyKey);
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({ status: 'ERROR' });
    expect(twenty.list(COLLECTIONS.submission)[0].noteId).toBeUndefined();
    expect(twenty.list(COLLECTIONS.noteTarget)).toHaveLength(0);

    // La reprise retrouve la note par sa clé : aucune seconde note, la note garde ses deux liens.
    expect((await runLater(60_000)).body.status).toBe('SYNCED');
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    const [person] = twenty.list(COLLECTIONS.person);
    const [company] = twenty.list(COLLECTIONS.company);
    expect(twenty.list(COLLECTIONS.noteTarget)).toEqual([
      expect.objectContaining({ noteId: note.id, targetPersonId: person.id }),
      expect.objectContaining({ noteId: note.id, targetCompanyId: company.id }),
    ]);
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({
      status: 'SYNCED',
      noteId: note.id,
      syncReport: { note: { action: 'existing', id: note.id } },
    });
  });

  it('note créée mais réponse perdue : retrouvée par sa clé dans le même traitement, jamais recréée ni réécrite', async () => {
    // Twenty crée la note mais la réponse se perd : sans la clé unique, une seconde note serait créée.
    twenty.loseResponseNext = (write) => write.op === 'create' && write.collection === COLLECTIONS.note;
    expect((await run(signed())).body.status).toBe('SYNCED');
    const [note] = twenty.list(COLLECTIONS.note);
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(note[NOTE_KEY_FIELD]).toBe(PAYLOAD.idempotencyKey);
    expect(twenty.list(COLLECTIONS.noteTarget)).toEqual([
      expect.objectContaining({ noteId: note.id, targetPersonId: expect.any(String) }),
      expect.objectContaining({ noteId: note.id, targetCompanyId: expect.any(String) }),
    ]);
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({ noteId: note.id, syncReport: { note: { action: 'existing', id: note.id } } });

    // Un rejeu manuel (autre livraison) ne crée toujours pas de seconde note.
    expect((await runLater(60_000, { ...PAYLOAD, deliveryId: 'delivery-zztest-rejeu' })).body).toMatchObject({ duplicate: true });
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.noteTarget)).toHaveLength(2);
  });

  it('note créée entre la recherche et l\'écriture : le conflit d\'unicité réutilise la note existante', async () => {
    let concurrentId = '';
    twenty.beforeWrite = (write) => {
      // Une autre écriture crée la note de la même soumission juste avant la nôtre.
      if (write.op === 'create' && write.collection === COLLECTIONS.note) {
        concurrentId = twenty.seed(COLLECTIONS.note, { title: 'ZZTEST note déjà présente', [NOTE_KEY_FIELD]: PAYLOAD.idempotencyKey }).id;
      }
    };
    expect((await run(signed())).body.status).toBe('SYNCED');
    expect(twenty.list(COLLECTIONS.note)).toHaveLength(1);
    expect(twenty.list(COLLECTIONS.submission)[0]).toMatchObject({
      noteId: concurrentId,
      syncReport: { note: { action: 'existing', id: concurrentId } },
    });
    expect(twenty.list(COLLECTIONS.noteTarget).map((link) => link.noteId)).toEqual([concurrentId, concurrentId]);
  });

  it('note : libellés du formulaire, valeurs échappées', () => {
    const markdown = renderNoteMarkdown({
      ...PAYLOAD,
      submission: { ...PAYLOAD.submission, data: { ...PAYLOAD.submission.data, message: '**gras** <script>' } },
    });
    expect(markdown).toContain('- **Message** : \\*\\*gras\\*\\* \\<script\\>');
    expect(markdown).toContain("- **J'accepte d'être recontacté** : oui");
  });
});
