"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { downloadZip } from "../../../download";
import { eraseSelection, exportSelection, exportWorkspace } from "./actions";

type Result = { id: string; formTitle: string; externalId: string | null; createdAt: string };
type Retention = {
  retentionDays: number | "unlimited";
  ipHash: number;
  delivered: number;
  failed: number;
  invitations: number;
  audit: number;
};

function formatDays(days: number | "unlimited"): string {
  return days === "unlimited" ? "illimitée" : `${days} jours`;
}

export default function DataPanel({
  workspaceSlug,
  isOwner,
  retention,
  query,
  results,
}: {
  workspaceSlug: string;
  isOwner: boolean;
  retention: Retention;
  query: string;
  results: Result[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"export" | "erase" | "workspace" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  function toggle(id: string): void {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleExport(): Promise<void> {
    setBusy("export");
    setError(undefined);
    const result = await exportSelection(workspaceSlug, [...selected]);
    setBusy(null);
    if (result.ok) downloadZip(result.contentBase64, result.fileName);
    else setError(result.error);
  }

  async function handleErase(): Promise<void> {
    const confirmed = window.confirm(
      `Effacer définitivement ${selected.size} réponse(s) sélectionnée(s) ?\n\nLes données déjà transmises ` +
        "à n8n ou au CRM restent sous la responsabilité du client : leur effacement ici ne les retire pas " +
        "de ces destinations. Cette action est irréversible.",
    );
    if (!confirmed) return;
    setBusy("erase");
    setError(undefined);
    const result = await eraseSelection(workspaceSlug, [...selected]);
    setBusy(null);
    if (result.ok) {
      setMessage(result.message);
      setSelected(new Set());
      router.refresh();
    } else {
      setError(result.error);
    }
  }

  async function handleWorkspaceExport(): Promise<void> {
    setBusy("workspace");
    setError(undefined);
    const result = await exportWorkspace(workspaceSlug);
    setBusy(null);
    if (result.ok) downloadZip(result.contentBase64, result.fileName);
    else setError(result.error);
  }

  return (
    <>
      <div className="tf-card-admin">
        <h2>Durées de conservation</h2>
        <dl className="tf-deflist">
          <dt>Réponses</dt>
          <dd>{formatDays(retention.retentionDays)}</dd>
          <dt>Adresse IP / navigateur (anti-abus)</dt>
          <dd>{retention.ipHash} jours, puis anonymisés</dd>
          <dt>Livraisons réussies</dt>
          <dd>{retention.delivered} jours</dd>
          <dt>Livraisons en échec</dt>
          <dd>{retention.failed} jours</dd>
          <dt>Invitations</dt>
          <dd>{retention.invitations} jours après expiration ou acceptation</dd>
          <dt>Journal d&rsquo;audit</dt>
          <dd>{retention.audit} jours (les notices encore citées sont épargnées)</dd>
        </dl>
      </div>

      <div className="tf-card-admin">
        <h2>Rechercher des réponses</h2>
        <form method="get" role="search" className="tf-search-row">
          <label className="tf-sr-only" htmlFor="data-search">
            Rechercher une valeur dans les réponses
          </label>
          <input
            className="tf-input"
            id="data-search"
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Valeur de champ (ex. e-mail)"
          />
          <button className="tf-btn" type="submit">
            Rechercher
          </button>
        </form>

        {error && (
          <p className="tf-alert" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="tf-alert tf-alert-ok" role="status">
            {message}
          </p>
        )}

        {query && results.length === 0 && <p className="tf-muted">Aucune réponse ne contient « {query} ».</p>}
        {results.length > 0 && (
          <>
            <div className="tf-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Sélection</th>
                    <th scope="col">Formulaire</th>
                    <th scope="col">Référence</th>
                    <th scope="col">Reçue le</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((result) => (
                    <tr key={result.id}>
                      <td>
                        <input type="checkbox" checked={selected.has(result.id)} onChange={() => toggle(result.id)} aria-label={`Sélectionner la réponse ${result.externalId ?? result.id}`} />
                      </td>
                      <td>{result.formTitle}</td>
                      <td>
                        <span className="tf-mono">{result.externalId ?? result.id}</span>
                      </td>
                      <td>{result.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tf-row-actions tf-card-foot">
              <button className="tf-btn" type="button" onClick={handleExport} disabled={selected.size === 0 || busy !== null}>
                {busy === "export" ? "Préparation…" : "Exporter la sélection (ZIP)"}
              </button>
              <button className="tf-btn tf-btn-danger" type="button" onClick={handleErase} disabled={selected.size === 0 || busy !== null}>
                {busy === "erase" ? "Effacement…" : "Effacer la sélection"}
              </button>
            </div>
          </>
        )}

        {isOwner && (
          <>
            <h2>Export de l&rsquo;espace</h2>
            <p className="tf-muted">Formulaires, versions, réponses et pièces jointes, au format JSON + fichiers (archive ZIP).</p>
            <button className="tf-btn" type="button" onClick={handleWorkspaceExport} disabled={busy !== null}>
              {busy === "workspace" ? "Préparation…" : "Exporter l'espace complet (ZIP)"}
            </button>
          </>
        )}
      </div>
    </>
  );
}
