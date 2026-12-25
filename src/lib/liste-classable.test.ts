import { describe, expect, it } from "vitest";
import { validateSubmission } from "./validate";
import type { FormioSchema } from "./jotform/import";
import {
  estPermutation,
  listeClassableOptions,
  parseListeClassableOrdre,
  serializeListeClassable,
} from "./liste-classable";

const schema = (): FormioSchema =>
  ({
    display: "form",
    components: [
      { key: "classement", type: "listeClassable", input: true, label: "Classement", options: "Un\nDeux\nTrois" },
    ],
  }) as unknown as FormioSchema;

describe("liste classable : options et valeur", () => {
  it("lit une option par ligne, sans lignes vides", () => {
    expect(listeClassableOptions({ options: " Un \r\n\nDeux\nTrois " })).toEqual(["Un", "Deux", "Trois"]);
    expect(listeClassableOptions({})).toEqual([]);
  });

  it("ordre initial = réglages ; la valeur jointe suit les déplacements", () => {
    const ordre = listeClassableOptions({ options: "A\nB\nC" });
    expect(serializeListeClassable(ordre)).toEqual({ ordre: "A|B|C" });
    [ordre[0], ordre[1]] = [ordre[1], ordre[0]]; // Descendre « A »
    expect(serializeListeClassable(ordre)).toEqual({ ordre: "B|A|C" });
  });

  it("relit une valeur, refuse une forme invalide ou un segment vide", () => {
    expect(parseListeClassableOrdre({ ordre: "A|B" })).toEqual(["A", "B"]);
    expect(parseListeClassableOrdre('{"ordre":"A|B"}')).toEqual(["A", "B"]);
    expect(parseListeClassableOrdre({ ordre: "A||B" })).toBeNull();
    expect(parseListeClassableOrdre({ ordre: 3 })).toBeNull();
    expect(parseListeClassableOrdre([])).toBeNull();
  });

  it("estPermutation refuse inconnue, doublon et manquante", () => {
    expect(estPermutation(["B", "A"], ["A", "B"])).toBe(true);
    expect(estPermutation(["A", "X"], ["A", "B"])).toBe(false);
    expect(estPermutation(["A", "A"], ["A", "B"])).toBe(false);
    expect(estPermutation(["A"], ["A", "B"])).toBe(false);
  });
});

describe("liste classable : validation serveur", () => {
  it("accepte une permutation des options", () => {
    const { data, errors } = validateSubmission(schema(), { classement: { ordre: "Trois|Un|Deux" } });
    expect(errors).toEqual([]);
    expect(data.classement).toEqual({ ordre: "Trois|Un|Deux" });
  });

  it("refuse une option inconnue", () => {
    const { errors } = validateSubmission(schema(), { classement: { ordre: "Un|Deux|Pirate" } });
    expect(errors.some((e) => e.path === "classement")).toBe(true);
  });

  it("refuse une option manquante, et retire toute clé non déclarée", () => {
    expect(validateSubmission(schema(), { classement: { ordre: "Un|Deux" } }).errors.length).toBeGreaterThan(0);
    const { data } = validateSubmission(schema(), { classement: { ordre: "Un|Deux|Trois", autre: 1 } });
    expect(data.classement).toEqual({ ordre: "Un|Deux|Trois" });
  });
});
