// Dictionnaire du rendu PUBLIC (formio-fr.ts) : les textes que voit le répondant ne doivent
// jamais dépendre du dictionnaire du builder. Le dépôt de fichier (contrôlé dans les deux modes de
// présentation, I5) affichait sinon « browseFiles », « fileName »… en clair.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formioFr } from "./formio-fr";

const require = createRequire(import.meta.url);

function templateKeys(template: string): string[] {
  const entry = require.resolve("@formio/bootstrap");
  const root = entry.slice(0, entry.lastIndexOf("/lib/") + 5);
  const file = join(root, "cjs/templates/bootstrap5", template, "form.ejs.js");
  const source = readFileSync(file, "utf8");
  return [...new Set([...source.matchAll(/ctx\.t\('([^']+)'\)/g)].map((m) => m[1]))];
}

describe("formioFr (page publique)", () => {
  it("traduit toutes les clés du gabarit de dépôt de fichier", () => {
    const keys = templateKeys("file");
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((key) => !formioFr[key])).toEqual([]);
  });

  it("traduit l'annonce des champs numériques", () => {
    expect(formioFr["numeric only"]).toBe("chiffres uniquement");
  });

  it("vouvoiement, pas de clé laissée en anglais", () => {
    for (const [key, value] of Object.entries(formioFr)) {
      expect(value.trim(), key).not.toBe("");
      expect(value, key).not.toMatch(/\btu\b|\bton\b|\bta\b/i);
    }
  });
});
