import { describe, expect, it } from "vitest";
import { resolveNav, type NavModel } from "./nav-model";

const model: NavModel = {
  home: "/admin",
  submissionsHome: "/admin/submissions",
  widgetsHome: "/admin/widgets",
  showSubmissions: true,
  showAppearance: true,
  integrations: [{ href: "/admin/connexions", label: "Connexions" }],
  settings: [{ href: "/admin/w/default/members", label: "Membres" }],
};

function entry(pathname: string, key: string) {
  return resolveNav(pathname, model).entries.find((e) => e.key === key);
}

describe("resolveNav — vue transverse des réponses (lot 3)", () => {
  it("Réponses pointe vers la vue transverse hors formulaire ouvert", () => {
    const submissions = entry("/admin", "submissions");
    expect(submissions?.href).toBe("/admin/submissions");
    expect(submissions?.hint).toBeUndefined();
  });

  it("Réponses est courant sur la vue transverse", () => {
    expect(entry("/admin/submissions", "submissions")?.current).toBe("page");
  });

  it("Réponses reste lié au formulaire quand un formulaire est ouvert", () => {
    const submissions = entry("/admin/forms/abc123/submissions", "submissions");
    expect(submissions?.href).toBe("/admin/forms/abc123/submissions");
    expect(submissions?.current).toBe("page");
  });

  it("Analytique reste inerte hors formulaire ouvert", () => {
    const analytics = entry("/admin", "analytics");
    expect(analytics?.href).toBeUndefined();
    expect(analytics?.hint).toBe("Ouvrez d'abord un formulaire");
  });

  it("Formulaires n'est pas courant sur la vue transverse", () => {
    expect(entry("/admin/submissions", "forms")?.current).toBeUndefined();
  });
});

describe("resolveNav — Apparence (lot 3b)", () => {
  it("Apparence mène à l'étape Réglages, seule à monter l'éditeur de thème (#apparence)", () => {
    expect(entry("/admin/forms/abc123", "appearance")?.href).toBe("/admin/forms/abc123?step=settings#apparence");
  });

  it("Apparence reste inerte hors formulaire ouvert", () => {
    expect(entry("/admin", "appearance")?.hint).toBe("Ouvrez d'abord un formulaire");
  });
});

describe("resolveNav — Widgets", () => {
  it("est courant sur la bibliothèque et sur ses pages", () => {
    expect(entry("/admin", "widgets")).toMatchObject({ href: "/admin/widgets", current: undefined });
    expect(entry("/admin/widgets", "widgets")?.current).toBe("page");
    expect(entry("/admin/widgets/fiche/zztest.compteur", "widgets")?.current).toBe("true");
    expect(entry("/admin/widgets", "forms")?.current).toBeUndefined();
  });
});
