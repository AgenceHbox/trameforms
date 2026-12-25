"use client";

// Panneau droit de l'éditeur piste C (Phase 3 lot 4) : onglets Champ / Formulaire / Apparence
// (maquette piste-c-gazette/editeur.html, structure.md §3).
//
// - Champ : réglages rapides du composant sélectionné (libellé, exemple, aide, obligatoire),
//   appliqués au schéma du brouillon par FormBuilder via les internes du builder ; « Tous les
//   réglages… » ouvre le dialogue d'édition natif Form.io. Monter/Descendre est l'alternative
//   clavier au glisser-déposer (WCAG 2.5.7).
// - Formulaire / Apparence : portes d'entrée vers les écrans existants (réglages, thème de
//   l'espace, tableau de bord, réponses) — aucune logique métier dupliquée ici (écart assumé
//   avec la maquette, qui simulait l'édition complète).

import { useRef, useState } from "react";
import Link from "next/link";
import { LAYOUT_HELP, LAYOUT_OPTIONS, type Layout } from "@/lib/presentation";
import { WIDGET_EDITOR_MESSAGES } from "@/lib/widgets/library-messages";

export type EditorTab = "champ" | "formulaire" | "apparence";

export type SelectedField = {
  key: string;
  type: string;
  label: string;
  placeholder: string;
  description: string;
  required: boolean;
  /** Nom du type de champ ou du widget. */
  title: string;
  /** Widget de bibliothèque : statique (sans réponse) ou non, et ce qui empêchera la publication. */
  library: { isStatic: boolean; warning: string | null } | null;
};

export type QuickEditPatch = {
  label?: string;
  placeholder?: string;
  description?: string;
  required?: boolean;
};

export type FormInfo = {
  settingsHref: string;
  appearanceHref: string;
  dashboardHref: string;
  submissionsHref: string;
  submissionsCount: number;
  publicHref: string | null;
  canManageTheme: boolean;
  workspaceName: string;
  stateLabel: string | null;
  crmConfigured: boolean;
};

const TABS: { key: EditorTab; label: string }[] = [
  { key: "champ", label: "Champ" },
  { key: "formulaire", label: "Formulaire" },
  { key: "apparence", label: "Apparence" },
];

// Champ texte appliqué à la sortie (blur ou Entrée) : la frappe ne reconstruit pas le canevas.
function QuickTextField({
  id,
  label,
  value,
  hint,
  onApply,
}: {
  id: string;
  label: string;
  value: string;
  hint?: string;
  onApply: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const lastApplied = useRef(value);
  const apply = () => {
    if (draft === lastApplied.current) return;
    lastApplied.current = draft;
    onApply(draft);
  };
  return (
    <div className="tf-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="tf-input"
        type="text"
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            apply();
          }
        }}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <p className="tf-help" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

export default function EditorPanel({
  activeTab,
  onTabChange,
  drawerOpen,
  onCloseDrawer,
  selected,
  canMoveUp,
  canMoveDown,
  onQuickEdit,
  onMove,
  onOpenEdit,
  layout,
  onLayoutChange,
  formInfo,
}: {
  activeTab: EditorTab;
  onTabChange: (tab: EditorTab) => void;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  selected: SelectedField | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onQuickEdit: (patch: QuickEditPatch) => void;
  onMove: (direction: "up" | "down") => void;
  onOpenEdit: () => void;
  layout: Layout;
  onLayoutChange: (layout: Layout) => void;
  formInfo: FormInfo;
}) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [whyOpen, setWhyOpen] = useState(false);

  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    onTabChange(TABS[next].key);
    tabRefs.current[next]?.focus();
  };

  return (
    <aside
      id="tf-editor-panel"
      className="tf-editor-panel"
      aria-label="Réglages"
      data-open={drawerOpen ? "true" : "false"}
    >
      <button type="button" className="tf-btn tf-btn-secondary tf-editor-drawer-close" onClick={onCloseDrawer}>
        Fermer les réglages
      </button>
      <div className="tf-editor-tabs" role="tablist" aria-label="Réglages du formulaire">
        {TABS.map((tab, index) => (
          <button
            key={tab.key}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            role="tab"
            id={`tf-editor-tab-${tab.key}`}
            aria-controls={`tf-editor-pan-${tab.key}`}
            aria-selected={activeTab === tab.key}
            tabIndex={activeTab === tab.key ? 0 : -1}
            type="button"
            className="tf-editor-tab"
            onClick={() => onTabChange(tab.key)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section
        role="tabpanel"
        id="tf-editor-pan-champ"
        aria-labelledby="tf-editor-tab-champ"
        tabIndex={0}
        hidden={activeTab !== "champ"}
        className="tf-editor-pan"
      >
        {selected === null ? (
          <div className="tf-editor-pan-empty">
            <h2>Aucun champ sélectionné</h2>
            <p>Cliquez sur une question dans le formulaire pour régler son libellé, son aide et son caractère obligatoire.</p>
          </div>
        ) : (
          // Remonté à chaque changement de sélection : les brouillons locaux repartent des valeurs du schéma.
          <div key={selected.key}>
            <h2>{selected.title}</h2>
            {selected.library?.warning && (
              <p className="tf-alert" role="note">
                {selected.library.warning}
              </p>
            )}
            <QuickTextField
              id="tf-editor-champ-label"
              label="Libellé"
              value={selected.label}
              onApply={(label) => onQuickEdit({ label })}
            />
            {!selected.library && (
              <QuickTextField
                id="tf-editor-champ-placeholder"
                label="Exemple de saisie"
                value={selected.placeholder}
                hint="Montre le format attendu avant que la personne se trompe."
                onApply={(placeholder) => onQuickEdit({ placeholder })}
              />
            )}
            <QuickTextField
              id="tf-editor-champ-description"
              label="Aide sous le champ"
              value={selected.description}
              onApply={(description) => onQuickEdit({ description })}
            />
            {selected.library?.isStatic ? (
              <p className="tf-help">{WIDGET_EDITOR_MESSAGES.static}</p>
            ) : (
              <>
                <div className="tf-field tf-checkbox-label">
                  <input
                    id="tf-editor-champ-required"
                    type="checkbox"
                    checked={selected.required}
                    onChange={(event) => onQuickEdit({ required: event.target.checked })}
                  />
                  <label htmlFor="tf-editor-champ-required">Réponse obligatoire</label>
                </div>
                <button
                  type="button"
                  className="tf-editor-linklike"
                  aria-expanded={whyOpen}
                  aria-controls="tf-editor-champ-why"
                  onClick={() => setWhyOpen((open) => !open)}
                >
                  Pourquoi rendre un champ obligatoire ?
                </button>
                <p className="tf-help" id="tf-editor-champ-why" hidden={!whyOpen}>
                  Un champ obligatoire fait abandonner une partie des personnes. Gardez-le seulement si vous ne
                  pouvez pas traiter la demande sans lui ; sinon laissez-le facultatif ou retirez-le.
                </p>
              </>
            )}
            <div className="tf-field">
              <label htmlFor="tf-editor-champ-key">Nom technique (clé)</label>
              <input id="tf-editor-champ-key" className="tf-input" type="text" readOnly value={selected.key} aria-describedby="tf-editor-champ-key-hint" />
              <p className="tf-help" id="tf-editor-champ-key-hint">
                Utilisé dans les envois vers vos outils. Ne change pas quand vous renommez le libellé.
              </p>
            </div>
            <div className="tf-editor-pan-actions">
              <button type="button" className="tf-btn tf-btn-secondary" onClick={() => onMove("up")} disabled={!canMoveUp}>
                Monter
              </button>
              <button type="button" className="tf-btn tf-btn-secondary" onClick={() => onMove("down")} disabled={!canMoveDown}>
                Descendre
              </button>
            </div>
            <button type="button" className="tf-btn tf-btn-secondary" onClick={onOpenEdit}>
              {selected.library ? WIDGET_EDITOR_MESSAGES.settingsButton : "Tous les réglages…"}
            </button>
          </div>
        )}
      </section>

      <section
        role="tabpanel"
        id="tf-editor-pan-formulaire"
        aria-labelledby="tf-editor-tab-formulaire"
        tabIndex={0}
        hidden={activeTab !== "formulaire"}
        className="tf-editor-pan"
      >
        <h2>Formulaire</h2>
        <div className="tf-field">
          <label htmlFor="tf-editor-layout">Présentation</label>
          <select
            className="tf-input"
            id="tf-editor-layout"
            value={layout}
            onChange={(event) => onLayoutChange(event.target.value as Layout)}
            aria-describedby="tf-editor-layout-help"
          >
            {LAYOUT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="tf-help" id="tf-editor-layout-help">
            {LAYOUT_HELP[layout]}
          </p>
        </div>
        <dl className="tf-deflist">
          <dt>État</dt>
          <dd>{formInfo.stateLabel ?? "Brouillon"}</dd>
          <dt>Destination des réponses</dt>
          <dd>{formInfo.crmConfigured ? "Twenty CRM relié" : "Boîte de réception Trameforms"}</dd>
        </dl>
        <ul className="tf-editor-pan-links">
          <li>
            <Link className="tf-btn tf-btn-secondary" href={formInfo.settingsHref}>
              Réglages du formulaire
            </Link>
          </li>
          <li>
            <Link className="tf-btn tf-btn-secondary" href={formInfo.dashboardHref}>
              Tableau de bord
            </Link>
          </li>
          <li>
            <Link className="tf-btn tf-btn-secondary" href={formInfo.submissionsHref}>
              Réponses ({formInfo.submissionsCount})
            </Link>
          </li>
          {formInfo.publicHref && (
            <li>
              <Link className="tf-btn tf-btn-secondary" href={formInfo.publicHref}>
                Voir la page publique
              </Link>
            </li>
          )}
        </ul>
      </section>

      <section
        role="tabpanel"
        id="tf-editor-pan-apparence"
        aria-labelledby="tf-editor-tab-apparence"
        tabIndex={0}
        hidden={activeTab !== "apparence"}
        className="tf-editor-pan"
      >
        <h2>Apparence</h2>
        <p className="tf-help">
          Réglée une fois pour tout l&rsquo;espace « {formInfo.workspaceName} » : tous vos formulaires
          publiés la reprennent.
        </p>
        {formInfo.canManageTheme ? (
          <Link className="tf-btn tf-btn-secondary" href={formInfo.appearanceHref}>
            Ouvrir l&rsquo;apparence de l&rsquo;espace
          </Link>
        ) : (
          <p className="tf-muted">Vous n&rsquo;avez pas le droit de modifier l&rsquo;apparence de cet espace.</p>
        )}
      </section>
    </aside>
  );
}
