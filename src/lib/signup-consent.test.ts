import { describe, expect, it } from "vitest";
import {
  MAX_PRIVACY_POLICY_URL_LENGTH,
  parsePrivacyPolicyUrl,
  SIGNUP_PRIVACY_MENTION,
  signupFormAvailable,
  validateSignupConsent,
} from "./signup-consent";

describe("parsePrivacyPolicyUrl (TRAMEFORMS_PRIVACY_POLICY_URL)", () => {
  it("accepte une URL https", () => {
    expect(parsePrivacyPolicyUrl("https://trameforms.fr/confidentialite")).toBe("https://trameforms.fr/confidentialite");
    expect(parsePrivacyPolicyUrl("  https://example.fr/politique  ")).toBe("https://example.fr/politique");
  });

  it("refuse http, javascript:, les identifiants, le vide et les URL invalides (échec fermé)", () => {
    expect(parsePrivacyPolicyUrl("http://example.fr")).toBeNull();
    expect(parsePrivacyPolicyUrl("javascript:alert(1)")).toBeNull();
    expect(parsePrivacyPolicyUrl("https://user:pass@example.fr")).toBeNull();
    expect(parsePrivacyPolicyUrl("")).toBeNull();
    expect(parsePrivacyPolicyUrl("   ")).toBeNull();
    expect(parsePrivacyPolicyUrl(undefined)).toBeNull();
    expect(parsePrivacyPolicyUrl("pas une url")).toBeNull();
    expect(parsePrivacyPolicyUrl(`https://example.fr/${"a".repeat(MAX_PRIVACY_POLICY_URL_LENGTH)}`)).toBeNull();
  });
});

describe("signupFormAvailable", () => {
  it("formulaire ouvert seulement en saas, non désactivé, AVEC une URL de politique valide", () => {
    expect(signupFormAvailable("saas", false, "https://example.fr/politique")).toBe(true);
    expect(signupFormAvailable("self-hosted", false, "https://example.fr/politique")).toBe(false);
    expect(signupFormAvailable("saas", true, "https://example.fr/politique")).toBe(false);
    // Jamais de collecte sans lien de politique de confidentialité (RGPD).
    expect(signupFormAvailable("saas", false, null)).toBe(false);
  });
});

describe("validateSignupConsent (mention obligatoire à l'inscription)", () => {
  it("exige la case cochée", () => {
    expect(validateSignupConsent("on")).toEqual({ ok: true });
    const refuse = validateSignupConsent(null);
    expect(refuse.ok).toBe(false);
    expect(refuse).toHaveProperty("error");
    expect(validateSignupConsent("off").ok).toBe(false);
    expect(validateSignupConsent(undefined).ok).toBe(false);
  });

  it("la mention au point de collecte nomme les données collectées et le compte supprimable", () => {
    expect(SIGNUP_PRIVACY_MENTION).toContain("adresse e-mail");
    expect(SIGNUP_PRIVACY_MENTION).toContain("Mon compte");
  });
});
