import { describe, expect, it } from "vitest";
import { computeSignature, parseSignatureHeader, signatureHeader, verifySignatureHeader } from "./signature";

// Vecteur commun avec l'app Twenty (apps/twenty/src/lib/signature.test.ts, docs/twenty-connecteur.md).
const VECTOR = {
  secret: "zztest-secret-trameforms-vecteur-commun",
  timestamp: 1796256000,
  body: '{"schema":"trameforms.submission.v1","idempotencyKey":"zztest-0001"}',
  v1: "ebae4009d117938ace4d01d859309c8dfac0672d4a00088aabca5245e9ad6fbb",
};
const NOW = new Date(VECTOR.timestamp * 1000);

describe("signature horodatée des connecteurs", () => {
  it("reproduit le vecteur de test commun", () => {
    expect(computeSignature(VECTOR.secret, VECTOR.timestamp, VECTOR.body)).toBe(VECTOR.v1);
    expect(signatureHeader([VECTOR.secret], VECTOR.body, NOW)).toBe(`t=${VECTOR.timestamp},v1=${VECTOR.v1}`);
  });

  it("accepte une signature valide dans la fenêtre", () => {
    const header = signatureHeader([VECTOR.secret], VECTOR.body, NOW);
    const later = new Date(NOW.getTime() + 299_000);
    expect(verifySignatureHeader({ header, rawBody: VECTOR.body, secrets: [VECTOR.secret], now: later })).toEqual({
      ok: true,
      timestamp: VECTOR.timestamp,
    });
  });

  it("refuse une requête rejouée hors fenêtre (passé ou futur)", () => {
    const header = signatureHeader([VECTOR.secret], VECTOR.body, NOW);
    for (const offset of [301_000, -301_000]) {
      const now = new Date(NOW.getTime() + offset);
      expect(verifySignatureHeader({ header, rawBody: VECTOR.body, secrets: [VECTOR.secret], now })).toEqual({
        ok: false,
        reason: "expired",
      });
    }
  });

  it("refuse un corps modifié, un mauvais secret ou un horodatage modifié", () => {
    const header = signatureHeader([VECTOR.secret], VECTOR.body, NOW);
    const verify = (h: string, body = VECTOR.body, secrets = [VECTOR.secret]) =>
      verifySignatureHeader({ header: h, rawBody: body, secrets, now: NOW });
    expect(verify(header, VECTOR.body.replace("0001", "0002"))).toEqual({ ok: false, reason: "mismatch" });
    expect(verify(header, VECTOR.body, ["autre-secret"])).toEqual({ ok: false, reason: "mismatch" });
    expect(verify(header.replace(`t=${VECTOR.timestamp}`, `t=${VECTOR.timestamp + 1}`))).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("refuse une en-tête absente, malformée ou un récepteur sans secret", () => {
    const base = { rawBody: VECTOR.body, secrets: [VECTOR.secret], now: NOW };
    expect(verifySignatureHeader({ ...base, header: null })).toEqual({ ok: false, reason: "missing" });
    for (const header of ["v1=abc", `t=${VECTOR.timestamp}`, `t=abc,v1=${VECTOR.v1}`, `t=${VECTOR.timestamp},v1=${VECTOR.v1.toUpperCase()}`, "nimportequoi"]) {
      expect(verifySignatureHeader({ ...base, header })).toEqual({ ok: false, reason: "malformed" });
    }
    expect(verifySignatureHeader({ ...base, header: `t=${VECTOR.timestamp},v1=${VECTOR.v1}`, secrets: [""] })).toEqual({
      ok: false,
      reason: "no_secret",
    });
  });

  it("rotation : deux signatures émises, l'un ou l'autre secret du récepteur suffit", () => {
    const header = signatureHeader(["nouveau-secret-zztest", "ancien-secret-zztest"], VECTOR.body, NOW);
    expect(parseSignatureHeader(header)?.signatures).toHaveLength(2);
    for (const secrets of [["nouveau-secret-zztest"], ["ancien-secret-zztest"], ["autre", "ancien-secret-zztest"]]) {
      expect(verifySignatureHeader({ header, rawBody: VECTOR.body, secrets, now: NOW }).ok).toBe(true);
    }
  });

  it("refuse de signer sans secret", () => {
    expect(() => signatureHeader(["", ""], VECTOR.body, NOW)).toThrow(/secret/);
  });
});
