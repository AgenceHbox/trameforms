import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Garde C7 (rapport « Trameforms Phase 2a — licences », 19/12/2026, condition C7) :
// tant que le dépôt n'est pas public, les supports publics ne doivent revendiquer
// aucune ouverture du code ; seule la mention « code sous licence AGPL-3.0 » est
// autorisée (validée du projet le 18/12/2026). Le test balaie les sources de la
// landing pour qu'une réintroduction de la phrase interdite fasse échouer la suite.
const here = fileURLToPath(new URL(".", import.meta.url));
const landing = ["page.tsx", "SiteHeader.tsx", "PricingSection.tsx", "landing.css"]
  .map((file) => readFileSync(join(here, file), "utf8"))
  .join("\n");

describe("landing « / » — mention de licence (C7)", () => {
  it("ne revendique aucune ouverture du code", () => {
    expect(landing).not.toMatch(/open[\s-]?source/i);
    expect(landing).not.toMatch(/code\s+ouvert/i);
    expect(landing).not.toMatch(/code\s+est\s+ouvert/i);
    expect(landing).not.toMatch(/librement\s+accessible/i);
  });

  it("porte la mention autorisée « code sous licence AGPL-3.0 »", () => {
    expect(landing).toContain("Code sous licence AGPL-3.0");
    expect(landing).toContain("Licence AGPL-3.0");
  });

  it("ne contient pas de lorem ipsum", () => {
    expect(landing).not.toMatch(/lorem ipsum/i);
  });
});

// Demande du projet (23/12/2026) : rien n'est annoncé avant d'être décidé ou codé. À assouplir avec la
// décision correspondante (docs/saas-ouverture-etat.md, partie C), jamais avant. Les montants du
// formulaire d'exemple du héros (« dès 1 290€ ») ne sont pas des prix de Trameforms.
describe("landing « / » — aucune annonce non décidée", () => {
  it("n'annonce aucun prix ni période d'essai", () => {
    expect(landing).not.toMatch(/\bHT\b|par mois|par an\b|2 mois offerts/i);
    expect(landing).not.toMatch(/jours d.essai|essayer \d+ jours|sans carte/i);
    const offers = readFileSync(join(here, "PricingSection.tsx"), "utf8");
    expect(offers).not.toMatch(/€|\beuros?\b/i);
  });

  it("n'annonce aucun lieu d'hébergement", () => {
    expect(landing).not.toMatch(/\bParis\b/);
    expect(landing).not.toMatch(/héberg[^.\n]*\ben France\b/i);
  });

  it("n'annonce pas de connexion SSO, absente du code", () => {
    expect(landing).not.toMatch(/\bSSO\b|\bSAML\b/i);
  });
});
