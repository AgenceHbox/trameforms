"use client";

import { useActionState, useTransition } from "react";
import { frenchDateFormat } from "@/lib/date-format";
import { API_SCOPE_LABELS, API_SCOPES } from "@/lib/api-scopes";
import { createApiKey, revokeApiKey, type WorkspaceState } from "../../actions";

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

export default function ApiKeysPanel({
  workspaceSlug,
  keys,
}: {
  workspaceSlug: string;
  keys: {
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    lastUsedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
  }[];
}) {
  const [state, action, pending] = useActionState<WorkspaceState, FormData>(createApiKey.bind(null, workspaceSlug), undefined);
  const [revokePending, startRevoke] = useTransition();

  return (
    <>
      <div className="tf-card-admin">
        <h2>Créer une clé</h2>
        <form action={action}>
          {state?.error && (
            <p className="tf-alert" role="alert">
              {state.error}
            </p>
          )}
          {state?.secret && (
            <p className="tf-alert tf-alert-ok" role="status">
              Clé créée — copiez-la maintenant, elle ne sera plus jamais affichée :{" "}
              <code className="tf-mono">{state.secret}</code>
            </p>
          )}
          {state?.message && !state.secret && (
            <p className="tf-alert tf-alert-ok" role="status">
              {state.message}
            </p>
          )}
          <div className="tf-field">
            <label htmlFor="apikey-name">Nom</label>
            <input className="tf-input" id="apikey-name" name="name" required maxLength={80} />
          </div>
          <fieldset className="tf-checks">
            <legend>Portées (ce que la clé a le droit de faire)</legend>
            {API_SCOPES.map((scope) => (
              <label key={scope}>
                <input type="checkbox" name={`scope:${scope}`} />{" "}
                <span>
                  <span className="tf-mono">{scope}</span> : {API_SCOPE_LABELS[scope]}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="tf-field">
            <label htmlFor="apikey-expires">Expiration</label>
            <select className="tf-input" id="apikey-expires" name="expiresInDays" defaultValue="0">
              <option value="0">Jamais</option>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="365">365 jours</option>
            </select>
          </div>
          <button className="tf-btn" type="submit" disabled={pending}>
            {pending ? "Création…" : "Créer la clé"}
          </button>
        </form>
      </div>

      <div className="tf-card-admin">
        <h2>Clés existantes</h2>
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Nom</th>
                <th scope="col">Préfixe</th>
                <th scope="col">Portées</th>
                <th scope="col">Dernière utilisation</th>
                <th scope="col">Expire</th>
                <th scope="col">État</th>
                <th scope="col">
                  <span className="tf-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id}>
                  <td>{key.name}</td>
                  <td>
                    <span className="tf-mono">tfk_{key.prefix}_…</span>
                  </td>
                  <td>
                    <span className="tf-mono">{key.scopes.join(", ")}</span>
                  </td>
                  <td>{key.lastUsedAt ? dateFormat.format(key.lastUsedAt) : "—"}</td>
                  <td>{key.expiresAt ? dateFormat.format(key.expiresAt) : "—"}</td>
                  <td>
                    {key.revokedAt ? (
                      <span className="tf-badge tf-badge-failed">révoquée</span>
                    ) : (
                      <span className="tf-badge tf-badge-published">active</span>
                    )}
                  </td>
                  <td>
                    {!key.revokedAt && (
                      <button
                        type="button"
                        className="tf-btn tf-btn-danger"
                        disabled={revokePending}
                        onClick={() => startRevoke(() => revokeApiKey(workspaceSlug, key.id))}
                      >
                        Révoquer<span className="tf-sr-only"> la clé {key.name}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {keys.length === 0 && (
                <tr>
                  <td colSpan={7} className="tf-muted">
                    Aucune clé pour le moment. Une clé permet à un autre outil de lire vos formulaires ou vos réponses.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
