import { describe, expect, it } from "vitest";
import { applyLayout, isQuestionMode, LAYOUT_HELP, LAYOUT_OPTIONS, layoutOf, presentationError, presentationOf } from "./presentation";

describe("presentationOf / isQuestionMode", () => {
  it("lit le mode du schéma, classique par défaut", () => {
    expect(presentationOf({ display: "form", components: [] })).toBe("classique");
    expect(presentationOf({ display: "wizard", components: [], presentation: "une-question" })).toBe("une-question");
    expect(presentationOf({ presentation: "autre" })).toBe("classique");
    expect(presentationOf(null)).toBe("classique");
    expect(isQuestionMode({ presentation: "une-question" })).toBe(true);
    expect(isQuestionMode({ display: "wizard" })).toBe(false);
  });
});

describe("layoutOf / applyLayout (choix du builder)", () => {
  it("relit le choix affiché", () => {
    expect(layoutOf({ display: "form" })).toBe("form");
    expect(layoutOf({ display: "wizard" })).toBe("wizard");
    expect(layoutOf({ display: "wizard", presentation: "une-question" })).toBe("une-question");
  });

  it("« une question par écran » conserve les étapes d'un wizard (elles nomment la progression)", () => {
    const wizard = { display: "wizard", components: [{ type: "panel" }] };
    expect(applyLayout(wizard, "une-question")).toEqual({ ...wizard, presentation: "une-question" });
    expect(applyLayout({ display: "form", components: [] }, "une-question")).toMatchObject({ display: "form", presentation: "une-question" });
  });

  it("revenir à une page ou à des étapes retire le mode, sans muter l'original", () => {
    const mono = { display: "wizard", components: [], presentation: "une-question" };
    expect(applyLayout(mono, "form")).toEqual({ display: "form", components: [] });
    expect(applyLayout(mono, "wizard")).toEqual({ display: "wizard", components: [] });
    expect(mono.presentation).toBe("une-question");
  });

  it("chaque choix a un libellé et une aide en français", () => {
    expect(LAYOUT_OPTIONS.map((o) => o.label)).toEqual(["Une seule page", "Plusieurs étapes", "Une question par écran"]);
    for (const option of LAYOUT_OPTIONS) expect(LAYOUT_HELP[option.value]).toMatch(/\.$/);
  });
});

describe("presentationError", () => {
  it("n'accepte que l'absence, « classique » et « une-question »", () => {
    expect(presentationError({})).toBeNull();
    expect(presentationError({ presentation: "classique" })).toBeNull();
    expect(presentationError({ presentation: "une-question" })).toBeNull();
    expect(presentationError({ presentation: "Une question" })).toMatch(/presentation/);
    expect(presentationError({ presentation: 3 })).toMatch(/presentation/);
  });
});
