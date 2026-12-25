import { describe, expect, it } from 'vitest';

import { DESCRIBE_EVENT, handleDescribe } from 'src/lib/describe';
import { isAllowedTargetPath } from 'src/lib/mapping';
import { describeTargetCatalog } from 'src/lib/mapping-editor';
import { signatureHeader } from 'src/lib/signature';

const SECRET = 'zztest-secret-recepteur-twenty-0123456789';
const NOW = new Date('2026-12-02T22:00:30Z');
const ENV = { TRAMEFORMS_WEBHOOK_SECRET: SECRET };

const BODY = JSON.stringify({ schema: 'trameforms.submission.v1', event: DESCRIBE_EVENT });

function signed(options: { secrets?: string[]; signedAt?: Date } = {}) {
  return {
    rawBody: BODY,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-trameforms-event': DESCRIBE_EVENT,
      'x-trameforms-signature': signatureHeader(options.secrets ?? [SECRET], BODY, options.signedAt ?? NOW),
    },
  };
}

type Catalog = { person: { path: string; label: string; type: string }[]; company: { path: string; label: string; type: string }[] };

describe('requête signée crm.describe (lot M5)', () => {
  it('signature valide : 200 avec le catalogue autorisé (chemin, libellé, type)', () => {
    const result = handleDescribe({ request: signed(), env: ENV, now: NOW });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      ok: true,
      appVersion: '2.54.0',
      capabilities: ['crm-mapping-in-payload', 'describe'],
    });
    const catalog = result.body.catalog as Catalog;
    // Les libellés voyagent en codes de traduction : chaque côté les résout à l'affichage.
    expect(catalog.person).toContainEqual({ path: 'emails.primaryEmail', label: 'mapping.target.person.email', type: 'email' });
    expect(catalog.company).toContainEqual({ path: 'name', label: 'mapping.target.company.name', type: 'text' });
    expect(catalog.company).toContainEqual({ path: 'domainName.primaryLinkUrl', label: 'mapping.target.company.website', type: 'url' });
  });

  it('ne renvoie jamais un champ système ni une relation : id, createdAt, companyId absents', () => {
    const result = handleDescribe({ request: signed(), env: ENV, now: NOW });
    const catalog = result.body.catalog as Catalog;
    const paths = [...catalog.person, ...catalog.company].map((field) => field.path);
    const reserved = ['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position', 'searchVector', 'companyId', 'accountOwnerId'];
    for (const path of reserved) {
      expect(paths).not.toContain(path);
      expect(isAllowedTargetPath(path)).toBe(false);
    }
    // La liste renvoyée est exactement celle du catalogue canonique filtré : aucune entrée réservée.
    expect(describeTargetCatalog()).toEqual(catalog);
  });

  it('signature erronée : 401, aucun catalogue', () => {
    const result = handleDescribe({ request: signed({ secrets: ['mauvais-secret-zztest'] }), env: ENV, now: NOW });
    expect(result).toEqual({ status: 401, body: { ok: false, error: 'signature_mismatch' } });
  });

  it('horodatage hors fenêtre : 401', () => {
    const result = handleDescribe({ request: signed({ signedAt: new Date(NOW.getTime() - 10 * 60_000) }), env: ENV, now: NOW });
    expect(result).toEqual({ status: 401, body: { ok: false, error: 'signature_expired' } });
  });

  it('secret non configuré : 503', () => {
    expect(handleDescribe({ request: signed(), env: {}, now: NOW })).toEqual({
      status: 503,
      body: { ok: false, error: 'receiver_not_configured' },
    });
  });

  it('événement du corps incohérent avec l\'en-tête : 400', () => {
    const rawBody = JSON.stringify({ schema: 'trameforms.submission.v1', event: 'submission.created' });
    const request = {
      rawBody,
      headers: { 'x-trameforms-event': DESCRIBE_EVENT, 'x-trameforms-signature': signatureHeader([SECRET], rawBody, NOW) },
    };
    expect(handleDescribe({ request, env: ENV, now: NOW }).body.error).toBe('invalid_describe');
  });
});
