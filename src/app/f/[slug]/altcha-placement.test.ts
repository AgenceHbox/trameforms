import { describe, expect, it } from "vitest";
import { altchaAnchor, isWizardSchema, stepOf, type FormView } from "./altcha-placement";

// Élément factice : seuls les sélecteurs présents dans `nodes` sont trouvés.
const root = (nodes: Record<string, string>) => ({
  querySelector: (selector: string) => nodes[selector] ?? null,
});

describe("rendu display=form (formulaire simple)", () => {
  // Un Webform simple n'a ni pages ni isLastPage : toute lecture ferait échouer le test.
  const simple = (nodes: Record<string, string>): FormView<string> =>
    new Proxy(
      { element: root(nodes) },
      {
        get(target, key) {
          if (key === "pages" || key === "isLastPage" || key === "page") throw new Error(`${String(key)} lu`);
          return target[key as keyof typeof target];
        },
      },
    );

  it("est reconnu comme non wizard", () => {
    expect(isWizardSchema({ display: "form", components: [] })).toBe(false);
    expect(isWizardSchema({ components: [] })).toBe(false);
  });

  it("n'affiche pas d'indicateur d'étape", () => {
    expect(stepOf(simple({}), false)).toBeNull();
  });

  it("place ALTCHA devant le bouton Envoyer", () => {
    const form = simple({ ".formio-component-submit": "submit", ".formio-wizard-nav-container": "nav" });
    expect(altchaAnchor(form, false)).toBe("submit");
  });

  it("n'affiche pas ALTCHA sans bouton Envoyer ni élément rendu", () => {
    expect(altchaAnchor(simple({}), false)).toBeNull();
    expect(altchaAnchor({ element: null }, false)).toBeNull();
  });
});

describe("rendu wizard", () => {
  const wizard = (page: number, total: number) => ({
    page,
    pages: Array.from({ length: total }),
    isLastPage: () => page === total - 1,
    element: root({ ".formio-wizard-nav-container": "nav", ".formio-component-submit": "submit" }),
  });

  it("est reconnu comme wizard", () => {
    expect(isWizardSchema({ display: "wizard" })).toBe(true);
  });

  it("parcourt les étapes et ne montre ALTCHA qu'à la dernière, devant la navigation", () => {
    const seen = [0, 1, 2].map((page) => ({ step: stepOf(wizard(page, 3), true), anchor: altchaAnchor(wizard(page, 3), true) }));
    expect(seen).toEqual([
      { step: { current: 1, total: 3 }, anchor: null },
      { step: { current: 2, total: 3 }, anchor: null },
      { step: { current: 3, total: 3 }, anchor: "nav" },
    ]);
  });

  it("n'affiche pas d'indicateur pour une seule page", () => {
    expect(stepOf(wizard(0, 1), true)).toBeNull();
    expect(altchaAnchor(wizard(0, 1), true)).toBe("nav");
  });
});
