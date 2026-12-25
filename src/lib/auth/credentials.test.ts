import { describe, expect, it } from "vitest";
import { EMAIL_PATTERN, MAX_PASSWORD_LENGTH, normalizeEmail, passwordChangeError } from "./credentials";

const valid = { current: "ancien-mot-de-passe", next: "nouveau-mot-de-passe", confirmation: "nouveau-mot-de-passe" };

describe("passwordChangeError", () => {
  it("accepte une saisie valide", () => {
    expect(passwordChangeError(valid)).toBeNull();
  });

  it("exige le mot de passe actuel", () => {
    expect(passwordChangeError({ ...valid, current: "" })).toContain("mot de passe actuel");
  });

  it("borne la longueur du nouveau mot de passe (12 à 256 caractères)", () => {
    expect(passwordChangeError({ ...valid, next: "x".repeat(11), confirmation: "x".repeat(11) })).toContain("au moins 12");
    expect(passwordChangeError({ ...valid, next: "x".repeat(12), confirmation: "x".repeat(12) })).toBeNull();
    const tooLong = "x".repeat(MAX_PASSWORD_LENGTH + 1);
    expect(passwordChangeError({ ...valid, next: tooLong, confirmation: tooLong })).toContain("au plus 256");
  });

  it("refuse une confirmation différente ou un mot de passe inchangé", () => {
    expect(passwordChangeError({ ...valid, confirmation: "autre-mot-de-passe" })).toContain("confirmation");
    expect(passwordChangeError({ current: valid.next, next: valid.next, confirmation: valid.next })).toContain("différent");
  });
});

describe("e-mail", () => {
  it("normalise puis reconnaît une adresse", () => {
    expect(normalizeEmail("  Alice@Example.FR ")).toBe("alice@example.fr");
    expect(EMAIL_PATTERN.test("alice@example.fr")).toBe(true);
    expect(EMAIL_PATTERN.test("alice@example")).toBe(false);
  });
});
