import { describe, expect, it } from "vitest";
import {
  buildDuplicateData,
  buildDuplicateVersion,
  DUPLICATE_INITIAL_VERSION,
  slugTakenError,
  slugTakenMessage,
  validateDuplicateInput,
} from "./form-duplicate";

describe("duplication d'un formulaire (logique pure)", () => {
  it("accepte un titre et un lien valides et retire les blancs", () => {
    const result = validateDuplicateInput({ title: "  Contact  ", slug: " contact " });
    expect(result).toEqual({ ok: true, title: "Contact", slug: "contact" });
  });

  it("refuse un titre trop court ou trop long", () => {
    expect(validateDuplicateInput({ title: "x", slug: "contact" })).toMatchObject({ ok: false, field: "title" });
    expect(validateDuplicateInput({ title: "a".repeat(121), slug: "contact" })).toMatchObject({ ok: false, field: "title" });
  });

  it("refuse un lien vide, invalide ou trop long", () => {
    expect(validateDuplicateInput({ title: "Contact", slug: "" })).toMatchObject({ ok: false, field: "slug" });
    expect(validateDuplicateInput({ title: "Contact", slug: "Contact!" })).toMatchObject({ ok: false, field: "slug" });
    expect(validateDuplicateInput({ title: "Contact", slug: "a".repeat(81) })).toMatchObject({ ok: false, field: "slug" });
  });

  it("annonce un message clair, relié au champ lien, quand le lien est déjà utilisé", () => {
    expect(slugTakenMessage("contact")).toBe("Le lien « contact » est déjà utilisé. Choisissez-en un autre.");
    expect(slugTakenError("contact")).toEqual({
      error: "Le lien « contact » est déjà utilisé. Choisissez-en un autre.",
      field: "slug",
    });
  });

  it("recopie les réglages réutilisables mais ni destination, ni secret, ni identifiant Jotform", () => {
    const closeAt = new Date("2027-01-01T00:00:00Z");
    const source = {
      thankYouUrl: "https://exemple.fr/merci",
      thankYouMessage: "Merci ZZTEST.",
      thankYouDelay: "Sous 48 heures.",
      emailSettings: { adminNotification: { address: "admin@zztest.invalid", subject: "S", body: "B" } },
      payloadFormat: "JOTFORM_COMPAT" as const,
      closeAt,
      maxSubmissions: 42,
      closedMessage: "Fermé.",
    };
    const data = buildDuplicateData(source, "ws-1", { title: "Contact copie", slug: "contact-copie" });

    expect(data).toEqual({
      workspaceId: "ws-1",
      slug: "contact-copie",
      title: "Contact copie",
      status: "DRAFT",
      thankYouUrl: "https://exemple.fr/merci",
      thankYouMessage: "Merci ZZTEST.",
      thankYouDelay: "Sous 48 heures.",
      payloadFormat: "JOTFORM_COMPAT",
      legacyFormId: null,
      closeAt,
      maxSubmissions: 42,
      closedMessage: "Fermé.",
      webhookUrl: null,
      webhookEndpointId: null,
    });
  });

  it("n'emporte aucune soumission ni référence de webhook (secret)", () => {
    const data = buildDuplicateData(
      { thankYouUrl: null, thankYouMessage: null, thankYouDelay: null, payloadFormat: "NATIVE" as const, closeAt: null, maxSubmissions: null, closedMessage: null },
      "ws-1",
      { title: "Copie", slug: "copie" },
    );
    expect(Object.keys(data)).not.toContain("submissions");
    expect(Object.keys(data)).not.toContain("versions");
    expect(Object.keys(data)).not.toContain("webhookEndpoint");
  });

  it("démarre la copie en version 1, sans rattacher de soumission", () => {
    expect(DUPLICATE_INITIAL_VERSION).toBe(1);
    const schema = { display: "form", components: [] };
    expect(buildDuplicateVersion("ws-1", "form-1", schema)).toEqual({
      workspaceId: "ws-1",
      formId: "form-1",
      version: 1,
      schema,
    });
  });
});
