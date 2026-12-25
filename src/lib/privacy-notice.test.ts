import { describe, expect, it } from "vitest";
import { isNoticeComplete, privacyNoticeHash, validatePrivacyNotice } from "./privacy-notice";

const notice = {
  controllerName: "Acme ZZTEST",
  privacyNotice: "Vos données servent à traiter votre demande.",
  privacyPolicyUrl: "https://acme.example/confidentialite",
};

describe("validatePrivacyNotice", () => {
  it("accepte une notice valide", () => {
    expect(validatePrivacyNotice(notice).ok).toBe(true);
    expect(validatePrivacyNotice({ controllerName: null, privacyNotice: null, privacyPolicyUrl: null }).ok).toBe(true);
  });

  it("refuse un lien http: ou javascript:", () => {
    expect(validatePrivacyNotice({ ...notice, privacyPolicyUrl: "http://acme.example/x" }).ok).toBe(false);
    expect(validatePrivacyNotice({ ...notice, privacyPolicyUrl: "javascript:alert(1)" }).ok).toBe(false);
  });

  it("refuse une notice trop longue (1000 caractères)", () => {
    const long = { ...notice, privacyNotice: "x".repeat(1001) };
    const result = validatePrivacyNotice(long);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join()).toMatch(/1000/);
  });
});

describe("privacyNoticeHash et complétude", () => {
  it("empreinte déterministe, change quand la notice change", () => {
    const a = privacyNoticeHash(notice);
    expect(privacyNoticeHash(notice)).toBe(a);
    expect(privacyNoticeHash({ ...notice, privacyNotice: "autre" })).not.toBe(a);
  });

  it("complétude : responsable + (texte ou lien)", () => {
    expect(isNoticeComplete(notice)).toBe(true);
    expect(isNoticeComplete({ controllerName: "A", privacyNotice: "x", privacyPolicyUrl: null })).toBe(true);
    expect(isNoticeComplete({ controllerName: null, privacyNotice: "x", privacyPolicyUrl: null })).toBe(false);
    expect(isNoticeComplete({ controllerName: "A", privacyNotice: null, privacyPolicyUrl: null })).toBe(false);
  });
});
