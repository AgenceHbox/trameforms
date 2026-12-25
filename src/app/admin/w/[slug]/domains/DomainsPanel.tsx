"use client";

import { frenchDateFormat } from "@/lib/date-format";
import { useActionState, useTransition } from "react";
import { addDomain, removeDomain, verifyDomain, type WorkspaceState } from "../../actions";

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

export default function DomainsPanel({
  workspaceSlug,
  domains,
}: {
  workspaceSlug: string;
  domains: { id: string; hostname: string; verifiedAt: Date | null; verifyToken: string }[];
}) {
  const [state, action, pending] = useActionState<WorkspaceState, FormData>(addDomain.bind(null, workspaceSlug), undefined);
  const [busy, startTransition] = useTransition();

  return (
    <>
      <div className="tf-card-admin">
        <h2>Ajouter un domaine</h2>
        <form action={action}>
          {state?.error && (
            <p className="tf-alert" role="alert">
              {state.error}
            </p>
          )}
          {state?.secret && (
            <p className="tf-alert tf-alert-ok" role="status">
              {state.message} Posez cet enregistrement DNS puis cliquez « Vérifier » :{" "}
              <code className="tf-mono">{state.secret}</code>
            </p>
          )}
          <div className="tf-field">
            <label htmlFor="domain-hostname">Nom de domaine</label>
            <input className="tf-input" id="domain-hostname" name="hostname" required placeholder="formulaires.exemple.fr" />
          </div>
          <button className="tf-btn" type="submit" disabled={pending}>
            {pending ? "Ajout…" : "Ajouter"}
          </button>
        </form>
      </div>

      <div className="tf-card-admin">
        <h2>Domaines</h2>
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Hôte</th>
                <th scope="col">État</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {domains.map((domain) => (
                <tr key={domain.id}>
                  <td>
                    <span className="tf-mono">{domain.hostname}</span>
                  </td>
                  <td>
                    {domain.verifiedAt ? (
                      <>
                        <span className="tf-badge tf-badge-published">vérifié</span>{" "}
                        <span className="tf-muted">le {dateFormat.format(domain.verifiedAt)}</span>
                      </>
                    ) : (
                      <span className="tf-badge tf-badge-draft">non vérifié</span>
                    )}
                  </td>
                  <td>
                    <div className="tf-row-actions">
                      {!domain.verifiedAt && (
                        <button
                          type="button"
                          className="tf-btn tf-btn-secondary"
                          disabled={busy}
                          onClick={() => startTransition(() => { void verifyDomain(workspaceSlug, domain.id); })}
                        >
                          Vérifier<span className="tf-sr-only"> {domain.hostname}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="tf-btn tf-btn-danger"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Retirer le domaine ${domain.hostname} ?`)) {
                            startTransition(() => { void removeDomain(workspaceSlug, domain.id); });
                          }
                        }}
                      >
                        Retirer<span className="tf-sr-only"> {domain.hostname}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {domains.length === 0 && (
                <tr>
                  <td colSpan={3} className="tf-muted">
                    Aucun domaine personnalisé.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="tf-help tf-card-foot">
          Un domaine non vérifié ne résout jamais d&rsquo;espace (404). La vérification lit
          l&rsquo;enregistrement TXT <span className="tf-mono">_trameforms.&lt;hôte&gt;</span>.
        </p>
      </div>
    </>
  );
}
