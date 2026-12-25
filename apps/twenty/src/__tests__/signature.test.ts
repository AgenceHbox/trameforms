import { describe, expect, it } from 'vitest';

import { computeSignature, signatureHeader, verifySignatureHeader } from 'src/lib/signature';

// Vecteur commun avec Trameforms (src/lib/connectors/signature.test.ts, docs/twenty-connecteur.md) :
// garantit que l'émetteur et le récepteur calculent exactement la même signature.
const VECTOR = {
  secret: 'zztest-secret-trameforms-vecteur-commun',
  timestamp: 1796256000,
  body: '{"schema":"trameforms.submission.v1","idempotencyKey":"zztest-0001"}',
  v1: 'ebae4009d117938ace4d01d859309c8dfac0672d4a00088aabca5245e9ad6fbb',
};

describe('signature (côté Twenty)', () => {
  it('reproduit le vecteur de test commun', () => {
    expect(computeSignature(VECTOR.secret, VECTOR.timestamp, VECTOR.body)).toBe(VECTOR.v1);
    const header = `t=${VECTOR.timestamp},v1=${VECTOR.v1}`;
    expect(signatureHeader([VECTOR.secret], VECTOR.body, new Date(VECTOR.timestamp * 1000))).toBe(header);
    expect(
      verifySignatureHeader({ header, rawBody: VECTOR.body, secrets: [VECTOR.secret], now: new Date(VECTOR.timestamp * 1000) }).ok,
    ).toBe(true);
  });

  it('un octet de différence dans le corps brut suffit à refuser', () => {
    const header = `t=${VECTOR.timestamp},v1=${VECTOR.v1}`;
    const reformatted = JSON.stringify(JSON.parse(VECTOR.body), null, 1);
    expect(
      verifySignatureHeader({ header, rawBody: reformatted, secrets: [VECTOR.secret], now: new Date(VECTOR.timestamp * 1000) }),
    ).toEqual({ ok: false, reason: 'mismatch' });
  });
});
