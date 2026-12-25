import { describe, expect, it } from "vitest";
import { pageNumbers } from "./pagination";

describe("pageNumbers", () => {
  it("renvoie une seule page pour un total ≤ 1", () => {
    expect(pageNumbers(1, 0)).toEqual([1]);
    expect(pageNumbers(1, 1)).toEqual([1]);
  });

  it("liste toutes les pages quand elles tiennent", () => {
    expect(pageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("borne la page courante à l'intervalle", () => {
    expect(pageNumbers(99, 3)).toEqual([1, 2, 3]);
  });

  it("ajoute des ellipses et garde les bornes pour un grand total", () => {
    const tokens = pageNumbers(5, 9);
    expect(tokens[0]).toBe(1);
    expect(tokens[tokens.length - 1]).toBe(9);
    expect(tokens).toContain(5);
    expect(tokens).toContain("…");
    // Pas de doublon de borne.
    expect(tokens.filter((t) => t === 1)).toHaveLength(1);
  });

  it("ne place jamais deux ellipses côte à côte", () => {
    for (const cur of [1, 2, 3, 50, 98, 99, 100]) {
      const tokens = pageNumbers(cur, 100);
      for (let i = 1; i < tokens.length; i++) {
        expect(tokens[i] === "…" && tokens[i - 1] === "…").toBe(false);
      }
    }
  });
});
