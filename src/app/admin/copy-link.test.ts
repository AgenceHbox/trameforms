import { describe, expect, it } from "vitest";
import { copyPublicLink } from "./copy-link";

describe("copie du lien public", () => {
  it("copie l'URL absolue", async () => {
    let copied = "";
    const url = await copyPublicLink("/f/contact", "https://forms.example", { writeText: async (t) => { copied = t; } });
    expect(url).toBe("https://forms.example/f/contact");
    expect(copied).toBe(url);
  });

  it("propage le refus du presse-papiers (repli manuel côté composant)", async () => {
    await expect(
      copyPublicLink("/f/x", "https://forms.example", { writeText: async () => { throw new Error("refusé"); } }),
    ).rejects.toThrow("refusé");
  });
});
