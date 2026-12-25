"use client";

// Liste des formulaires du tableau de bord (Phase 3, lot 3, piste C « Gazette »), îlot client :
// recherche à chaque frappe, filtre de statut et tri rejoués côté navigateur sur les lignes
// sérialisées par le serveur (dashboard-data.ts), compteur annoncé en region status (structure UX
// §2). Les actions de ligne sont texte + icône, jamais icône seule (structure UX §2) ; les dates
// sont formatées ici, les calculs (filtre, tri) sont les fonctions pures testées de dashboard-data.

import Link from "next/link";
import { useMemo, useState } from "react";
import { frenchDateFormat } from "@/lib/date-format";
import FormRowActions from "./FormRowActions";
import {
  filterAndSortForms,
  slugAddsInfo,
  statusBadges,
  type DashboardFormRow,
  type SortKey,
  type StatusFilter,
} from "./dashboard-data";

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });
const percent = (rate: number) => rate.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 0 });

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export default function FormsExplorer({
  rows,
  home,
  workspaceSlug,
}: {
  rows: DashboardFormRow[];
  /** Racine de l'espace (`/admin` ou `/admin/w/<slug>`) : préfixe de tous les liens. */
  home: string;
  workspaceSlug?: string;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("tous");
  const [sort, setSort] = useState<SortKey>("activite");

  const visible = useMemo(() => filterAndSortForms(rows, { q, status, sort }), [rows, q, status, sort]);
  const filtering = q.trim() !== "" || status !== "tous";

  return (
    <section aria-labelledby="tf-list-title">
      <h2 id="tf-list-title" className="tf-sr-only">
        Liste des formulaires
      </h2>

      <div className="tf-list-filters" role="search" aria-label="Rechercher et filtrer les formulaires">
        <div className="tf-field tf-field-search">
          <label htmlFor="tf-q">Rechercher un formulaire</label>
          <div className="tf-search-wrap">
            <SearchIcon />
            <input
              id="tf-q"
              type="search"
              className="tf-input"
              autoComplete="off"
              placeholder="Ex. séjour, atelier"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </div>
        </div>
        <div className="tf-field">
          <label htmlFor="tf-statut">Statut</label>
          <select id="tf-statut" className="tf-input" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="tous">Tous</option>
            <option value="publie">Publiés</option>
            <option value="brouillon">Brouillons</option>
            <option value="ferme">Archivés</option>
          </select>
        </div>
        <div className="tf-field">
          <label htmlFor="tf-tri">Trier par</label>
          <select id="tf-tri" className="tf-input" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
            <option value="activite">Dernière activité</option>
            <option value="reponses">Nombre de réponses</option>
            <option value="nom">Nom</option>
          </select>
        </div>
        <p className="tf-count" role="status" aria-live="polite">
          {visible.length} formulaire{visible.length > 1 ? "s" : ""} sur {rows.length}
        </p>
      </div>

      {visible.length === 0 ? (
        <div className="tf-state">
          <h3>Aucun formulaire ne correspond</h3>
          <p>
            {q.trim() !== "" ? (
              <>
                Rien ne correspond à <strong>« {q.trim()} »</strong>. Effacez la recherche ou changez de statut.
              </>
            ) : (
              "Aucun formulaire n’a ce statut. Changez de statut ou effacez les filtres."
            )}
          </p>
          <div className="tf-state-actions">
            <button
              type="button"
              className="tf-btn tf-btn-secondary"
              onClick={() => {
                setQ("");
                setStatus("tous");
                setSort("activite");
              }}
            >
              Effacer les filtres
            </button>
          </div>
        </div>
      ) : (
        <div className="tf-card-admin tf-table-wrap tf-forms-card">
          <table className="tf-forms-table">
            <caption className="tf-sr-only">
              Formulaires de l’espace, avec dernière mise à jour, statut, transmissions en échec, réponses et complétion du mois
            </caption>
            <thead>
              <tr>
                <th scope="col">Formulaire</th>
                <th scope="col">Statut</th>
                <th scope="col">Réponses</th>
                <th scope="col">Complétion du mois</th>
                <th scope="col">
                  <span className="tf-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((form) => {
                const formPath = `${home}/forms/${form.id}`;
                return (
                  <tr key={form.id}>
                    <td className="tf-cell-form">
                      <Link href={formPath}>{form.title}</Link>
                      {slugAddsInfo(form) && <span className="tf-mono tf-row-slug">{form.slug}</span>}
                      <span className="tf-cell-note">Mis à jour le {dateFormat.format(new Date(form.updatedAt))}</span>
                    </td>
                    <td className="tf-cell-status">
                      <div className="tf-badges">
                        {statusBadges(form).map((badge) => (
                          <span key={badge.label} className={`tf-badge tf-badge-${badge.tone}`}>
                            {badge.label}
                          </span>
                        ))}
                        {form.failedDeliveries > 0 && (
                          <Link href={`${formPath}/submissions?transmission=failed`} className="tf-badge tf-badge-failed">
                            {form.failedDeliveries} réponse{form.failedDeliveries > 1 ? "s" : ""} en échec
                            <span className="tf-sr-only"> de transmission</span>
                          </Link>
                        )}
                      </div>
                    </td>
                    <td data-label="Réponses">
                      {form.lastSubmissionAt ? (
                        <>
                          <span className="tf-cell-val">{form.submissionsCount.toLocaleString("fr-FR")}</span>
                          <span className="tf-cell-note">dernière le {dateFormat.format(new Date(form.lastSubmissionAt))}</span>
                        </>
                      ) : (
                        <span className="tf-muted">Aucune</span>
                      )}
                    </td>
                    <td data-label="Complétion du mois">
                      {form.completion && form.completion.rate !== null ? (
                        <>
                          <span className="tf-cell-val">{percent(form.completion.rate)}</span>
                          <span className="tf-cell-note">{form.completion.label}</span>
                        </>
                      ) : (
                        <span className="tf-muted">—</span>
                      )}
                    </td>
                    <td className="tf-cell-actions">
                      <FormRowActions form={form} formPath={formPath} workspaceSlug={workspaceSlug} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtering && (
            <p className="tf-muted tf-legend">
              {visible.length} formulaire{visible.length > 1 ? "s" : ""} affiché{visible.length > 1 ? "s" : ""} sur {rows.length}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
