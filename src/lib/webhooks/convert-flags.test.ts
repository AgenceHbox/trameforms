import { describe, expect, it } from "vitest";

import { parseConvertFlags } from "./convert-flags";

describe("parseConvertFlags", () => {
  it("accepte la forme DOCUMENTÉE « --form <slug> » (valeur suivante)", () => {
    expect(parseConvertFlags(["--form", "contact"])).toEqual({
      ok: true,
      flags: { form: "contact", reverse: false, apply: false },
    });
  });

  it("accepte aussi la forme « --form=<slug> »", () => {
    expect(parseConvertFlags(["--form=contact"])).toEqual({
      ok: true,
      flags: { form: "contact", reverse: false, apply: false },
    });
  });

  it("accepte --workspace dans les deux formes et les booléens", () => {
    expect(parseConvertFlags(["--form", "contact", "--workspace", "exemple", "--reverse", "--apply"])).toEqual({
      ok: true,
      flags: { form: "contact", workspace: "exemple", reverse: true, apply: true },
    });
    expect(parseConvertFlags(["--form=contact", "--workspace=exemple"])).toEqual({
      ok: true,
      flags: { form: "contact", workspace: "exemple", reverse: false, apply: false },
    });
  });

  it("refuse une valeur manquante (fin d'arguments ou drapeau suivant)", () => {
    expect(parseConvertFlags(["--form"])).toEqual({ ok: false, error: "valeur manquante pour --form" });
    expect(parseConvertFlags(["--form", "--apply"])).toEqual({ ok: false, error: "valeur manquante pour --form" });
  });

  it("refuse une valeur vide", () => {
    expect(parseConvertFlags(["--form="])).toEqual({ ok: false, error: "valeur vide pour --form" });
  });

  it("refuse un drapeau inconnu et un argument positionnel", () => {
    expect(parseConvertFlags(["--form", "contact", "--force"])).toEqual({ ok: false, error: "drapeau inconnu : --force" });
    expect(parseConvertFlags(["contact"])).toEqual({ ok: false, error: "argument inattendu : contact" });
  });

  it("refuse une valeur sur un booléen", () => {
    expect(parseConvertFlags(["--apply=yes"])).toEqual({ ok: false, error: "le drapeau --apply ne prend pas de valeur" });
  });
});
