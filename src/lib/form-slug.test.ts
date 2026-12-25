import { describe, expect, it } from "vitest";
import { availableFormSlug, slugFromTitle } from "./form-slug";

describe("slug de formulaire", () => {
  it("propose un lien simple sans accent", () => {
    expect(slugFromTitle("Demande de devis !")).toBe("demande-de-devis");
    expect(slugFromTitle("  Événement été 2027  ")).toBe("evenement-ete-2027");
  });

  it("ajoute un suffixe quand le lien est pris", async () => {
    const taken = new Set(["contact", "contact-2"]);
    await expect(availableFormSlug("Contact", async (slug) => taken.has(slug))).resolves.toBe("contact-3");
  });
});
