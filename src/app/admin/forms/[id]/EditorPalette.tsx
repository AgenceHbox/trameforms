"use client";

// Palette de champs de l'éditeur piste C (Phase 3 lot 4) — remplace la barre latérale native
// de Form.io (masquée en CSS, structure.md §7.4). Les entrées portent le même contrat que les
// entrées natives (data-key/data-type/data-group + classe `drag-copy`) : le glisser-déposer
// dragula fonctionne depuis cette palette (conteneurs enregistrés auprès de dragula par
// FormBuilder), et le clic/Entrée ajoute le champ via le dépôt simulé (WCAG 2.5.7).
//
// Glyphes : caractères texte, aucune police d'icônes tierce (contrôle licences C1-C7) ; les widgets de
// bibliothèque montrent l'icône de leur fiche.

import { WidgetIcon } from "@/components/widget-icon";
import type { PaletteEntryData, PaletteGroupData } from "./editor-schema";

const GLYPHS: Record<string, string> = {
  textfield: "T",
  textarea: "¶",
  number: "#",
  checkbox: "☐",
  selectboxes: "☑",
  radio: "◉",
  select: "▾",
  email: "@",
  phoneNumber: "☎",
  datetime: "▦",
  day: "▦",
  time: "◷",
  url: "⌁",
  address: "⌖",
  signature: "✎",
  file: "⇪",
  panel: "▭",
  fieldset: "▭",
  columns: "▥",
  table: "▦",
  tabs: "▤",
  content: "¶",
  htmlelement: "</>",
  hidden: "◌",
  datagrid: "▦",
  editgrid: "▦",
  container: "{}",
  button: "▣",
  password: "••",
  currency: "€",
  tags: "#",
  survey: "◉",
};

function glyphFor(type: string): string {
  return GLYPHS[type] ?? "▪";
}

export default function EditorPalette({
  groups,
  query,
  resultCount,
  ready,
  drawerOpen,
  onQueryChange,
  onAdd,
  onCloseDrawer,
  registerContainer,
}: {
  /** Groupes déjà filtrés par la recherche. */
  groups: PaletteGroupData[];
  query: string;
  resultCount: number;
  ready: boolean;
  drawerOpen: boolean;
  onQueryChange: (query: string) => void;
  onAdd: (entry: PaletteEntryData, groupKey: string) => void;
  onCloseDrawer: () => void;
  /** Enregistre les conteneurs de groupe auprès de dragula (rappelé à chaque rendu). */
  registerContainer: (groupKey: string, element: HTMLUListElement | null) => void;
}) {
  return (
    <aside
      id="tf-editor-palette"
      className="tf-editor-palette"
      aria-label="Palette de champs"
      data-open={drawerOpen ? "true" : "false"}
    >
      <div className="tf-editor-palette-head">
        <button type="button" className="tf-btn tf-btn-secondary tf-editor-drawer-close" onClick={onCloseDrawer}>
          Fermer les champs
        </button>
        <h2>Champs</h2>
        <div className="tf-field">
          <label htmlFor="tf-editor-palette-search">Rechercher un champ</label>
          <input
            id="tf-editor-palette-search"
            className="tf-input"
            type="search"
            autoComplete="off"
            placeholder="Ex. e-mail, date"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </div>
        <p className="tf-editor-palette-count" role="status" aria-live="polite">
          {ready ? `${resultCount} champ${resultCount > 1 ? "s" : ""}` : "Chargement des champs…"}
        </p>
        <p className="tf-help">
          Cliquez sur un champ pour l&rsquo;ajouter sous la sélection, ou glissez-le dans le formulaire.
        </p>
      </div>
      {ready && groups.length === 0 && (
        <p className="tf-muted tf-editor-palette-empty">Aucun champ ne correspond à « {query} ».</p>
      )}
      {groups.map((group) => (
        // Pendant une recherche, un résultat ne reste pas caché dans un groupe replié.
        <details key={group.key} className="tf-editor-palette-group" open={group.default || query.trim() !== ""}>
          <summary>{group.title}</summary>
          <ul className="tf-editor-palette-list no-drop" ref={(element) => registerContainer(group.key, element)}>
            {group.entries.map((entry) => (
              // dragula saisit l'enfant direct du conteneur : c'est lui qui porte le contrat du dépôt.
              <li
                key={entry.key}
                className={entry.blocked ? "no-drag" : "drag-copy"}
                data-key={entry.key}
                data-type={entry.type}
                data-group={group.key}
              >
                <button
                  type="button"
                  className="tf-editor-palette-item"
                  aria-disabled={entry.blocked ? true : undefined}
                  onClick={() => onAdd(entry, group.key)}
                >
                  <span className="tf-editor-palette-glyph" aria-hidden="true">
                    {entry.icon ? <WidgetIcon name={entry.icon} size={14} /> : glyphFor(entry.type)}
                  </span>
                  {entry.description || entry.blocked ? (
                    <span className="tf-editor-palette-text">
                      {entry.title}
                      <small>{entry.blocked ?? entry.description}</small>
                    </span>
                  ) : (
                    entry.title
                  )}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </aside>
  );
}
