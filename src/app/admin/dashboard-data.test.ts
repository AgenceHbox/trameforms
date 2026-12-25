import { describe, expect, it } from "vitest";
import {
  computeDashboardKpis,
  filterAndSortForms,
  normalizeSearch,
  slugAddsInfo,
  startOfMonthUtc,
  statusBadges,
  type DashboardFormRow,
} from "./dashboard-data";

function row(partial: Partial<DashboardFormRow> & Pick<DashboardFormRow, "id" | "title">): DashboardFormRow {
  return {
    slug: partial.id,
    status: "PUBLISHED",
    draftVersion: null,
    submissionsCount: 0,
    lastSubmissionAt: null,
    updatedAt: "2026-12-18T10:00:00.000Z",
    failedDeliveries: 0,
    completion: null,
    ...partial,
  };
}

describe("normalizeSearch", () => {
  it("minuscules et sans accents", () => {
    expect(normalizeSearch("Séjour Linguistique")).toBe("sejour linguistique");
  });
});

describe("startOfMonthUtc", () => {
  it("borne au premier jour du mois UTC", () => {
    expect(startOfMonthUtc(new Date("2026-12-18T14:32:00.000Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(startOfMonthUtc(new Date("2027-01-01T00:00:00.000Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("filterAndSortForms", () => {
  const rows = [
    row({ id: "a", title: "Demande de séjour linguistique", slug: "sejour-linguistique", submissionsCount: 412, updatedAt: "2026-12-18T13:52:00.000Z" }),
    row({ id: "b", title: "Inscription à l'atelier d'écriture", slug: "atelier-ecriture", status: "DRAFT", submissionsCount: 128, updatedAt: "2026-12-18T11:32:00.000Z" }),
    row({ id: "c", title: "Réclamation", slug: "reclamation", status: "ARCHIVED", submissionsCount: 19, updatedAt: "2026-12-04T09:00:00.000Z" }),
  ];

  it("recherche sur le titre, sans accents ni casse", () => {
    const found = filterAndSortForms(rows, { q: "SEJOUR", status: "tous", sort: "activite" });
    expect(found.map((r) => r.id)).toEqual(["a"]);
  });

  it("recherche sur l'identifiant", () => {
    const found = filterAndSortForms(rows, { q: "atelier", status: "tous", sort: "activite" });
    expect(found.map((r) => r.id)).toEqual(["b"]);
  });

  it("filtre par statut", () => {
    expect(filterAndSortForms(rows, { q: "", status: "publie", sort: "activite" }).map((r) => r.id)).toEqual(["a"]);
    expect(filterAndSortForms(rows, { q: "", status: "brouillon", sort: "activite" }).map((r) => r.id)).toEqual(["b"]);
    expect(filterAndSortForms(rows, { q: "", status: "ferme", sort: "activite" }).map((r) => r.id)).toEqual(["c"]);
  });

  it("tri par nombre de réponses puis par nom", () => {
    expect(filterAndSortForms(rows, { q: "", status: "tous", sort: "reponses" }).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(filterAndSortForms(rows, { q: "", status: "tous", sort: "nom" }).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("tri par dernière activité par défaut", () => {
    expect(filterAndSortForms(rows, { q: "", status: "tous", sort: "activite" }).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("ne mute pas la liste d'entrée", () => {
    const before = rows.map((r) => r.id);
    filterAndSortForms(rows, { q: "", status: "tous", sort: "reponses" });
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});

describe("slugAddsInfo", () => {
  it("tait l'identifiant identique au nom, à la casse et aux espaces près", () => {
    expect(slugAddsInfo({ title: "zztest-contact", slug: "zztest-contact" })).toBe(false);
    expect(slugAddsInfo({ title: " Contact ", slug: "contact" })).toBe(false);
    expect(slugAddsInfo({ title: "Demande de contact", slug: "contact" })).toBe(true);
  });
});

describe("statusBadges", () => {
  it("un brouillon jamais publié n'a qu'une pastille, avec sa version", () => {
    expect(statusBadges({ status: "DRAFT", draftVersion: 1 })).toEqual([{ tone: "draft", label: "Brouillon v1" }]);
  });

  it("un formulaire publié ou archivé garde son statut, plus son brouillon en cours", () => {
    expect(statusBadges({ status: "PUBLISHED", draftVersion: null })).toEqual([{ tone: "published", label: "Publié" }]);
    expect(statusBadges({ status: "ARCHIVED", draftVersion: 3 })).toEqual([
      { tone: "archived", label: "Archivé" },
      { tone: "draft", label: "Brouillon v3" },
    ]);
  });
});

describe("computeDashboardKpis", () => {
  it("agrège les indicateurs du mois avec la base des taux", () => {
    const kpis = computeDashboardKpis({
      forms: [{ status: "PUBLISHED" }, { status: "PUBLISHED" }, { status: "DRAFT" }, { status: "ARCHIVED" }],
      monthSubmissions: 1048,
      visitGroups: [
        { formId: "a", submitted: true, count: 30 },
        { formId: "a", submitted: false, count: 10 },
        { formId: "b", submitted: true, count: 41 },
        { formId: "b", submitted: false, count: 9 },
      ],
      failedTotal: 1,
    });
    expect(kpis.monthSubmissions).toBe(1048);
    expect(kpis.published).toBe(2);
    expect(kpis.drafts).toBe(1);
    expect(kpis.archived).toBe(1);
    expect(kpis.total).toBe(4);
    expect(kpis.failedTotal).toBe(1);
    // 71 envois sur 90 démarrages, toutes formes confondues.
    expect(kpis.completion.rate).toBeCloseTo(71 / 90, 10);
    expect(kpis.completion.label).toBe("71 envois sur 90 démarrages");
    expect(kpis.completionByForm.get("a")?.label).toBe("30 envois sur 40 démarrages");
    expect(kpis.completionByForm.get("b")?.rate).toBeCloseTo(41 / 50, 10);
    expect(kpis.completionByForm.has("c")).toBe(false);
  });

  it("taux nul sans démarrages, jamais de taux sans base", () => {
    const kpis = computeDashboardKpis({ forms: [], monthSubmissions: 0, visitGroups: [], failedTotal: 0 });
    expect(kpis.completion.rate).toBeNull();
    expect(kpis.completion.label).toBe("0 envoi sur 0 démarrage");
    expect(kpis.completionByForm.size).toBe(0);
  });
});
