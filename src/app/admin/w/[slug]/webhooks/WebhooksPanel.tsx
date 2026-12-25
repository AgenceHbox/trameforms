"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEnabled,
  type WorkspaceState,
} from "../../actions";
import { testWebhookSend, type TestSendState } from "./actions";

export default function WebhooksPanel({
  workspaceSlug,
  endpoints,
}: {
  workspaceSlug: string;
  endpoints: { id: string; url: string; enabled: boolean; deliveries: number }[];
}) {
  const [state, action, pending] = useActionState<WorkspaceState, FormData>(
    createWebhookEndpoint.bind(null, workspaceSlug),
    undefined,
  );
  const [busy, startTransition] = useTransition();
  // État local pour le résultat du test d'envoi
  const [testStates, setTestStates] = useState<Record<string, TestSendState | null>>({});

  // Exécute un test d'envoi pour un point de terminaison
  const handleTestSend = (endpointId: string) => {
    startTransition(async () => {
      setTestStates((prev) => ({ ...prev, [endpointId]: { ok: undefined } }));
      const result = await testWebhookSend(workspaceSlug, endpointId);
      setTestStates((prev) => ({ ...prev, [endpointId]: result }));
    });
  };

  // Libellés français des raisons d'échec renvoyées par le serveur (ensemble fermé).
  const REASON_LABELS: Record<NonNullable<TestSendState["reason"]>, string> = {
    invalid_url: "URL invalide",
    https_required: "HTTPS requis",
    port_refused: "port refusé",
    host_not_found: "hôte introuvable",
    ssrf_private: "adresse privée refusée",
    timeout: "délai dépassé",
    network: "erreur réseau",
    redirect: "redirection refusée",
    http: "réponse HTTP en erreur",
  };

  // Formate le résultat du test pour affichage
  const formatTestResult = (result: TestSendState | null | undefined) => {
    if (!result) return null;
    if (result.ok === undefined) return "Test en cours…";
    if (result.ok === false) {
      if (result.error) return <span className="tf-alert">✗ {result.error}</span>;
      // Le code HTTP est montré dès qu'il existe (500, redirection, etc.).
      if (result.status != null) return <span className="tf-alert">✗ HTTP {result.status}</span>;
      if (result.reason) return <span className="tf-alert">✗ {REASON_LABELS[result.reason]}</span>;
      return <span className="tf-alert">✗ Échec</span>;
    }
    return <span className="tf-alert tf-alert-ok">✓ HTTP {result.status} ({result.latencyMs} ms)</span>;
  };

  return (
    <>
      <div className="tf-card-admin">
        <h2>Nouvelle adresse de réception</h2>
        <form action={action}>
          {state?.error && (
            <p className="tf-alert" role="alert">
              {state.error}
            </p>
          )}
          {state?.message && (
            <p className="tf-alert tf-alert-ok" role="status">
              {state.message}
            </p>
          )}
          <div className="tf-field">
            <label htmlFor="webhook-url">Adresse de réception (https)</label>
            <input className="tf-input" id="webhook-url" name="url" type="url" required placeholder="https://…" aria-describedby="webhook-url-help" />
            <p className="tf-help" id="webhook-url-help">
              Le contenu de chaque réponse est envoyé à cette adresse, signé. En saas, les adresses privées
              (réseau interne, boucle locale, métadonnées cloud) sont refusées.
            </p>
          </div>
          <div className="tf-field">
            <label htmlFor="webhook-secret">Secret de signature (≥ 16 caractères)</label>
            <input className="tf-input" id="webhook-secret" name="secret" type="password" required minLength={16} autoComplete="new-password" />
          </div>
          <button className="tf-btn" type="submit" disabled={pending}>
            {pending ? "Création…" : "Créer l'adresse de réception"}
          </button>
        </form>
      </div>

      <div className="tf-card-admin">
        <h2>Adresses de réception</h2>
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Adresse</th>
                <th scope="col">État</th>
                <th scope="col">Livraisons</th>
                <th scope="col">Test</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((endpoint) => (
                <tr key={endpoint.id}>
                  <td>
                    <span className="tf-mono">{endpoint.url}</span>
                  </td>
                  <td>
                    {endpoint.enabled ? (
                      <span className="tf-badge tf-badge-published">activé</span>
                    ) : (
                      <span className="tf-badge tf-badge-archived">désactivé</span>
                    )}
                  </td>
                  <td>{endpoint.deliveries}</td>
                  <td>
                    <button
                      type="button"
                      className="tf-btn tf-btn-secondary"
                      disabled={busy || !endpoint.enabled}
                      onClick={() => handleTestSend(endpoint.id)}
                      title={!endpoint.enabled ? "Activez l'adresse pour la tester" : "Envoyer un événement de test"}
                    >
                      Tester<span className="tf-sr-only"> {endpoint.url}</span>
                    </button>
                    {testStates[endpoint.id] && (
                      <div className="tf-test-result">{formatTestResult(testStates[endpoint.id])}</div>
                    )}
                  </td>
                  <td>
                    <div className="tf-row-actions">
                      <button
                        type="button"
                        className="tf-btn tf-btn-secondary"
                        disabled={busy}
                        onClick={() => startTransition(() => setWebhookEnabled(workspaceSlug, endpoint.id, !endpoint.enabled))}
                      >
                        {endpoint.enabled ? "Désactiver" : "Activer"}
                      </button>
                      <button
                        type="button"
                        className="tf-btn tf-btn-secondary"
                        disabled={busy}
                        onClick={() => {
                          const secret = window.prompt("Nouveau secret de signature (≥ 16 caractères) :");
                          if (secret && secret.length >= 16) startTransition(() => { void rotateWebhookSecret(workspaceSlug, endpoint.id, secret); });
                        }}
                      >
                        Rotation du secret
                      </button>
                      <button
                        type="button"
                        className="tf-btn tf-btn-danger"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("Supprimer cette adresse de réception ? Refusé si des livraisons y sont rattachées.")) {
                            startTransition(() => { void deleteWebhookEndpoint(workspaceSlug, endpoint.id); });
                          }
                        }}
                      >
                        Supprimer<span className="tf-sr-only"> {endpoint.url}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {endpoints.length === 0 && (
                <tr>
                  <td colSpan={5} className="tf-muted">
                    Aucune adresse de réception pour le moment. Créez-en une ci-dessus pour transmettre les réponses à un autre outil.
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
