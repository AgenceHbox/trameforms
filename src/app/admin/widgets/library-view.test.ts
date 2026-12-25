import { describe, expect, it } from "vitest";
import { shippedWidgets } from "@/lib/widgets/shipped";
import { filterLibrary, libraryRows, type LibraryQuery } from "./library-view";

const stored = (key: string, over: object = {}) => ({
  key,
  name: `ZZTEST ${key}`,
  summary: "",
  author: "ZZTEST",
  category: "calculation",
  icon: "calculator",
  origin: "CREATED" as const,
  status: "ACTIVE" as const,
  ...over,
});
const shipped = shippedWidgets({});
const rows = libraryRows(
  [
    stored("zztest.compteur", { summary: "Compte les élèves" }),
    stored("zztest.copie", { status: "DRAFT" }),
    stored("zztest.recu", { origin: "IMPORTED", status: "DRAFT", category: "catégorie inconnue" }),
    stored("zztest.vieux", { origin: "IMPORTED", status: "DISABLED" }),
  ],
  shipped,
);
const view = (over: Partial<LibraryQuery> = {}) => filterLibrary(rows, { q: "", tab: "all", category: null, ...over });
const keys = (over: Partial<LibraryQuery>) => view(over).visible.map((row) => row.key);

describe("bibliothèque de widgets", () => {
  it("dit l'origine et l'état de chaque widget", () => {
    const states = Object.fromEntries(rows.map((row) => [row.key, `${row.origin} ${row.state} ${row.category}`]));
    expect(states).toMatchObject({
      "zztest.compteur": "mine active calculation",
      "zztest.copie": "mine draft calculation",
      "zztest.recu": "imported pending other",
      "zztest.vieux": "imported disabled calculation",
      "hbox.carte": "shipped shipped location",
    });
  });

  it("filtre par onglet, recherche sans accents et catégorie", () => {
    expect(keys({ tab: "imported" })).toEqual(["zztest.recu", "zztest.vieux"]);
    expect(keys({ tab: "shipped" })).toHaveLength(shipped.length);
    expect(keys({ q: "  ELEVES compte " })).toEqual(["zztest.compteur"]);
    expect(keys({ q: "(" })).not.toContain("zztest.compteur");
    expect(keys({ tab: "imported", category: "calculation" })).toEqual(["zztest.vieux"]);
  });

  it("compte ce que montrerait chaque choix, et garde la catégorie choisie à zéro", () => {
    const { tabs, categories, total } = view({ tab: "imported", q: "zztest", category: "text" });
    expect(tabs).toEqual([
      { key: "all", count: 4 },
      { key: "mine", count: 2 },
      { key: "shipped", count: 0 },
      { key: "imported", count: 2 },
    ]);
    expect(total).toBe(2);
    expect(categories).toEqual([
      { key: "text", count: 0 },
      { key: "calculation", count: 1 },
      { key: "other", count: 1 },
    ]);
  });
});

describe("widgets fournis", () => {
  it("ne montre un module extra que si l'instance l'active", () => {
    const registry = [
      { id: "zztest.a", version: "1.0.0", type: "zztestA", manifeste: "", manifest: { label: "A", description: "", author: "ZZTEST", permissions: [] } },
      { id: "zztest.b", version: "1.0.0", type: "zztestB", manifeste: "", extra: true, manifest: { label: "B", description: "", author: "ZZTEST", permissions: [] } },
    ] as unknown as Parameters<typeof shippedWidgets>[1];
    const list = (value: string) => shippedWidgets({ TRAMEFORMS_EXTRA_WIDGETS: value }, registry).map((widget) => widget.key);
    expect(list("")).toEqual(["zztest.a"]);
    expect(list("zztest.b")).toEqual(["zztest.a", "zztest.b"]);
  });

  it("donne une catégorie et une icône à chaque widget livré", () => {
    for (const widget of shipped) expect(widget.icon, widget.key).not.toBe("puzzle");
  });
});
