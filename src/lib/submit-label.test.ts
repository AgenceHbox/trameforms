import { describe, expect, it } from "vitest";
import { isDefaultEnglishSubmitLabel, normalizeSubmitLabels, SUBMIT_LABEL, submitLabelOf } from "./submit-label";

type Node = { label?: string; components?: Node[]; columns?: { components?: Node[] }[] };

describe("isDefaultEnglishSubmitLabel", () => {
  it("reconnaît les libellés anglais par défaut", () => {
    for (const label of ["Submit", " submit ", "SUBMIT", "Submit form", "Send"]) {
      expect(isDefaultEnglishSubmitLabel(label)).toBe(true);
    }
  });

  it("ne touche pas aux libellés choisis", () => {
    for (const label of ["Envoyer", "Envoyer ma demande", "S'inscrire", "", null, undefined]) {
      expect(isDefaultEnglishSubmitLabel(label)).toBe(false);
    }
  });
});

describe("normalizeSubmitLabels", () => {
  it("remplace le libellé anglais par défaut d'un bouton d'envoi", () => {
    const schema = { display: "form", components: [{ type: "button", action: "submit", label: "Submit", key: "submit" }] };
    const out = normalizeSubmitLabels(schema);
    expect(out.components[0].label).toBe(SUBMIT_LABEL);
    expect(schema.components[0].label).toBe("Submit");
  });

  it("normalise les boutons d'envoi dans un wizard et les conteneurs", () => {
    const schema = {
      display: "wizard",
      components: [
        { type: "panel", key: "p1", components: [{ type: "button", action: "submit", label: "Submit form", key: "s1" }] },
        { type: "panel", key: "p2", components: [{ type: "columns", columns: [{ components: [{ type: "button", action: "submit", label: "Send", key: "s2" }] }] }] },
      ],
    };
    const out = normalizeSubmitLabels(schema) as unknown as { components: Node[] };
    expect(out.components[0].components![0].label).toBe(SUBMIT_LABEL);
    expect(out.components[1].components![0].columns![0].components![0].label).toBe(SUBMIT_LABEL);
  });

  it("préserve un libellé personnalisé et les autres boutons", () => {
    const schema = {
      display: "form",
      components: [
        { type: "button", action: "submit", label: "Envoyer ma demande", key: "s1" },
        { type: "button", action: "reset", label: "Reset", key: "r1" },
        { type: "button", action: "submit", label: "Envoyer", key: "s2" },
      ],
    };
    const out = normalizeSubmitLabels(schema) as unknown as { components: Node[] };
    expect(out.components[0].label).toBe("Envoyer ma demande");
    expect(out.components[1].label).toBe("Reset");
    expect(out.components[2].label).toBe("Envoyer");
  });
});

describe("submitLabelOf (bouton du mode une question par écran)", () => {
  it("reprend le libellé choisi, « Envoyer » sinon", () => {
    const withLabel = (label?: string) => ({ display: "form", components: [{ type: "panel", components: [{ type: "button", action: "submit", label }] }] });
    expect(submitLabelOf(withLabel("Envoyer ma demande"))).toBe("Envoyer ma demande");
    expect(submitLabelOf(withLabel("Submit"))).toBe(SUBMIT_LABEL);
    expect(submitLabelOf(withLabel("  "))).toBe(SUBMIT_LABEL);
    expect(submitLabelOf({ display: "wizard", components: [] })).toBe(SUBMIT_LABEL);
    expect(submitLabelOf(null)).toBe(SUBMIT_LABEL);
  });
});
