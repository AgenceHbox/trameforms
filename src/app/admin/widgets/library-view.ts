// Liste de la bibliothèque de widgets : lignes affichées, onglets, recherche et compteurs. Fonctions pures.

import type { WidgetCategory } from "@/lib/widgets/library";
import { WIDGET_CATEGORIES } from "@/lib/widgets/library";
import type { ShippedWidget } from "@/lib/widgets/shipped";
import { normalizeSearch } from "../dashboard-data";

export type LibraryOrigin = "mine" | "shipped" | "imported";
export const LIBRARY_TABS = ["all", "mine", "shipped", "imported"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];
// « pending » : importé, jamais activé. « draft » : créé ici, jamais activé.
export type LibraryState = "shipped" | "active" | "disabled" | "draft" | "pending";

export type LibraryRow = {
  key: string;
  name: string;
  summary: string;
  author: string;
  category: WidgetCategory;
  icon: string;
  origin: LibraryOrigin;
  state: LibraryState;
};

type StoredWidget = {
  key: string;
  name: string;
  summary: string;
  author: string;
  category: string;
  icon: string;
  origin: "CREATED" | "IMPORTED";
  status: "DRAFT" | "ACTIVE" | "DISABLED";
};

export function widgetState({ origin, status }: Pick<StoredWidget, "origin" | "status">): LibraryState {
  if (status === "DRAFT") return origin === "IMPORTED" ? "pending" : "draft";
  return status === "ACTIVE" ? "active" : "disabled";
}

export const widgetCategory = (category: string): WidgetCategory => WIDGET_CATEGORIES.find((known) => known === category) ?? "other";

export function libraryRows(stored: StoredWidget[], shipped: ShippedWidget[]): LibraryRow[] {
  const rows: LibraryRow[] = [
    ...stored.map((widget) => ({
      key: widget.key,
      name: widget.name,
      summary: widget.summary,
      author: widget.author,
      category: widgetCategory(widget.category),
      icon: widget.icon,
      origin: widget.origin === "IMPORTED" ? ("imported" as const) : ("mine" as const),
      state: widgetState(widget),
    })),
    ...shipped.map(({ key, name, summary, author, category, icon }) => ({
      key, name, summary, author, category, icon, origin: "shipped" as const, state: "shipped" as const,
    })),
  ];
  return rows.sort((a, b) => a.name.localeCompare(b.name, "fr") || a.key.localeCompare(b.key));
}

export type LibraryQuery = { q: string; tab: LibraryTab; category: WidgetCategory | null };

// Lignes visibles et compteurs. Chaque compteur dit ce qu'on verrait en choisissant l'onglet ou la
// catégorie, la recherche en cours comprise. La catégorie choisie reste listée même à zéro.
export function filterLibrary(rows: LibraryRow[], { q, tab, category }: LibraryQuery) {
  const words = normalizeSearch(q).split(/\s+/).filter(Boolean);
  const found = rows.filter((row) => {
    const text = normalizeSearch(`${row.name} ${row.summary} ${row.author} ${row.key}`);
    return words.every((word) => text.includes(word));
  });
  const inTab = (row: LibraryRow, wanted: LibraryTab) => wanted === "all" || row.origin === wanted;
  const listed = found.filter((row) => inTab(row, tab));
  return {
    visible: listed.filter((row) => category === null || row.category === category),
    total: listed.length,
    tabs: LIBRARY_TABS.map((key) => ({ key, count: found.filter((row) => inTab(row, key)).length })),
    categories: WIDGET_CATEGORIES.map((key) => ({ key, count: listed.filter((row) => row.category === key).length })).filter(
      ({ key, count }) => count > 0 || key === category,
    ),
  };
}
