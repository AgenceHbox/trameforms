"use client";

// Liste de la bibliothèque : onglets par origine, recherche à chaque frappe, catégories avec leur nombre,
// cartes. Filtrage et compteurs : library-view.ts.

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { WidgetIcon } from "@/components/widget-icon";
import type { WidgetCategory } from "@/lib/widgets/library";
import { WIDGET_CATEGORY_LABELS } from "@/lib/widgets/library-messages";
import { LIBRARY_TEXTS, STATE_LABELS, TAB_LABELS } from "./library-texts";
import { filterLibrary, LIBRARY_TABS, type LibraryRow, type LibraryTab } from "./library-view";
import StateBadge from "./StateBadge";

export default function WidgetLibrary({ rows, home, canWrite }: { rows: LibraryRow[]; home: string; canWrite: boolean }) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<LibraryTab>("all");
  const [category, setCategory] = useState<WidgetCategory | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { visible, total, tabs, categories } = useMemo(() => filterLibrary(rows, { q, tab, category }), [rows, q, tab, category]);
  const filtering = q.trim() !== "" || category !== null;

  const selectTab = (next: LibraryTab) => {
    setTab(next);
    setCategory(null);
  };
  const onTabKeyDown = (event: KeyboardEvent, index: number) => {
    const last = LIBRARY_TABS.length - 1;
    const moves: Record<string, number> = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(LIBRARY_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  return (
    <section aria-label={LIBRARY_TEXTS.title}>
      <div className="tf-widget-tabs" role="tablist" aria-label={LIBRARY_TEXTS.tabs}>
        {tabs.map(({ key, count }, index) => (
          <button
            key={key}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`tf-widget-tab-${key}`}
            aria-controls="tf-widget-panel"
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className="tf-editor-tab"
            onClick={() => selectTab(key)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {TAB_LABELS[key]} <span className="tf-widget-tab-count">{count}</span>
          </button>
        ))}
      </div>

      <div id="tf-widget-panel" role="tabpanel" aria-labelledby={`tf-widget-tab-${tab}`}>
        <div className="tf-widget-filters" role="search" aria-label={LIBRARY_TEXTS.filters}>
          <div className="tf-field">
            <label htmlFor="tf-widget-q">{LIBRARY_TEXTS.search}</label>
            <input
              id="tf-widget-q"
              type="search"
              className="tf-input"
              autoComplete="off"
              placeholder={LIBRARY_TEXTS.searchPlaceholder}
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </div>
          <p className="tf-count" role="status">
            {LIBRARY_TEXTS.count(visible.length)}
          </p>
        </div>

        {categories.length > 0 && (
          <div className="tf-widget-categories" role="group" aria-label={LIBRARY_TEXTS.categories}>
            {[{ key: null, count: total }, ...categories].map(({ key, count }) => (
              <button key={key ?? "all"} type="button" className="tf-widget-category" aria-pressed={category === key} onClick={() => setCategory(key)}>
                {key ? WIDGET_CATEGORY_LABELS[key] : LIBRARY_TEXTS.allCategories} <span>{count}</span>
              </button>
            ))}
          </div>
        )}

        {visible.length > 0 ? (
          <ul className="tf-widget-grid">
            {visible.map((row) => (
              <li key={row.key} className="tf-widget-card">
                <span className="tf-widget-icon">
                  <WidgetIcon name={row.icon} size={22} />
                </span>
                <h2>
                  <Link href={`${home}/fiche/${encodeURIComponent(row.key)}`}>
                    <bdi>{row.name}</bdi>
                  </Link>
                </h2>
                <p className="tf-widget-summary">
                  <bdi>{row.summary}</bdi>
                </p>
                <p className="tf-widget-card-foot">
                  <span className="tf-muted">
                    {LIBRARY_TEXTS.by} <bdi>{row.author}</bdi>
                  </span>
                  <StateBadge state={row.state} label={STATE_LABELS[row.state]} />
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            {...(filtering ? LIBRARY_TEXTS.noMatch : tab === "mine" ? LIBRARY_TEXTS.noMine : tab === "imported" ? LIBRARY_TEXTS.noImported : LIBRARY_TEXTS.noShipped)}
          >
            {filtering ? (
              <button
                type="button"
                className="tf-btn tf-btn-secondary"
                onClick={() => {
                  setQ("");
                  setCategory(null);
                }}
              >
                {LIBRARY_TEXTS.noMatch.action}
              </button>
            ) : canWrite && tab === "mine" ? (
              <Link className="tf-btn" href={`${home}/new`}>
                {LIBRARY_TEXTS.create}
              </Link>
            ) : canWrite && tab === "imported" ? (
              // Un seul dialogue d'import, celui de l'en-tête : ouvert d'ici, il disparaîtrait avec l'état
              // vide dès le widget installé.
              <p>{LIBRARY_TEXTS.importAbove}</p>
            ) : null}
          </EmptyState>
        )}
      </div>
    </section>
  );
}

function EmptyState({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="tf-state">
      <h2>{title}</h2>
      <p>{body}</p>
      {children && <div className="tf-state-actions">{children}</div>}
    </div>
  );
}
