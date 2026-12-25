import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedEmbedOrigins, embedContentSecurityPolicy, embedFrameAncestors } from "./embed-policy";

// Les origines invalides sont signalées dans les journaux : on les capte pour ne pas polluer la
// sortie des tests (et vérifier qu'elles sont bien ignorées, pas seulement absentes du résultat).
afterEach(() => vi.restoreAllMocks());

describe("allowedEmbedOrigins", () => {
  it("absente ou vide → toute page peut intégrer (*)", () => {
    expect(allowedEmbedOrigins(undefined)).toBe("*");
    expect(allowedEmbedOrigins("")).toBe("*");
    expect(allowedEmbedOrigins("  , , ")).toBe("*");
  });

  it("liste → origines valides, normalisées (minuscules, port par défaut retiré) et dédupliquées", () => {
    expect(allowedEmbedOrigins("https://A.fr, https://b.fr,https://a.fr:443")).toEqual([
      "https://a.fr",
      "https://b.fr",
    ]);
  });

  it("accepte http pour un hôte local (développement)", () => {
    expect(allowedEmbedOrigins("http://localhost:3000")).toEqual(["http://localhost:3000"]);
  });

  it("une entrée « * » ouvre à tout le monde, quel que soit le reste", () => {
    expect(allowedEmbedOrigins("https://a.fr, *")).toBe("*");
  });

  it("ignore les entrées invalides (sans schéma, avec chemin, avec identifiants) en les signalant", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(allowedEmbedOrigins("site.fr, https://a.fr/path, https://u:p@a.fr, https://ok.fr")).toEqual([
      "https://ok.fr",
    ]);
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("embedFrameAncestors", () => {
  it("vide → *", () => {
    expect(embedFrameAncestors("")).toBe("*");
  });

  it("liste valide → les origines séparées par des espaces", () => {
    expect(embedFrameAncestors("https://a.fr, https://b.fr")).toBe("https://a.fr https://b.fr");
  });

  it("liste sans aucune origine valide → 'none' (échec fermé, n'ouvre pas à tout le monde)", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(embedFrameAncestors("pas une origine")).toBe("'none'");
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("embedContentSecurityPolicy", () => {
  it("CSP réduite à frame-ancestors, réglée par la variable", () => {
    expect(embedContentSecurityPolicy(undefined)).toBe("frame-ancestors *");
    expect(embedContentSecurityPolicy("https://a.fr,https://b.fr")).toBe("frame-ancestors https://a.fr https://b.fr");
  });
});
