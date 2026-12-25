"use client";

import { useState, useTransition } from "react";
import { frenchDateFormat } from "@/lib/date-format";
import type { ConnectionActionResult } from "./actions";
import { replaySubmissions, requeueAbandoned, runConnectionTest } from "./actions";
import { failureReason } from "./presentation";

type Failure = {
  id: string;
  submissionId: string;
  status: "PENDING" | "FAILED";
  attempts: number;
  responseCode: number | null;
  lastError: string | null;
  createdAt: string;
  formTitle: string;
};

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

export default function ConnectionsPanel({ abandoned, failures }: { abandoned: number; failures: Failure[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submissionId, setSubmissionId] = useState("");
  const [result, setResult] = useState<ConnectionActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<ConnectionActionResult>) {
    startTransition(async () => setResult(await action()));
  }

  function confirmReplay(ids: string[]) {
    if (ids.length === 0) {
      setResult({ ok: false, message: "Sélectionnez une soumission ou saisissez son identifiant." });
      return;
    }
    if (window.confirm(`Créer une nouvelle livraison Twenty pour ${ids.length} soumission${ids.length > 1 ? "s" : ""} ?`)) {
      run(() => replaySubmissions(ids));
    }
  }

  return (
    <>
      <div className="tf-card-admin">
        <h2>Actions</h2>
        {result && (
          <p className={`tf-alert ${result.ok ? "tf-alert-ok" : ""}`} role={result.ok ? "status" : "alert"} aria-live="polite">
            {result.ok ? "Succès — " : "Échec — "}{result.message}
          </p>
        )}
        <div className="tf-connection-actions">
          <button
            className="tf-btn tf-btn-secondary"
            type="button"
            disabled={pending}
            onClick={() => run(runConnectionTest)}
          >
            {pending ? "Action en cours…" : "Tester la connexion"}
          </button>
          <button
            className="tf-btn tf-btn-secondary"
            type="button"
            disabled={pending || abandoned === 0}
            onClick={() => {
              if (window.confirm(`Remettre en attente les ${abandoned} livraison${abandoned > 1 ? "s" : ""} abandonnée${abandoned > 1 ? "s" : ""} ?`)) {
                run(requeueAbandoned);
              }
            }}
          >
            Reprendre les livraisons abandonnées
          </button>
        </div>
        <p className="tf-help">
          Le test vérifie la configuration, la liste <span className="tf-mono">WEBHOOK_ALLOWED_HOSTS</span> et la réponse HTTP de l’adresse depuis Trameforms. Il n’envoie ni soumission ni secret et ne prouve pas que l’app Twenty, la signature ou le mapping fonctionnent.
        </p>
      </div>

      <div className="tf-card-admin">
        <h2>Rejouer une soumission précise</h2>
        <div className="tf-field">
          <label htmlFor="submission-id">Identifiant de la soumission</label>
          <input
            className="tf-input"
            id="submission-id"
            value={submissionId}
            onChange={(event) => setSubmissionId(event.target.value)}
            maxLength={64}
            autoComplete="off"
          />
          <p className="tf-help">Une nouvelle livraison est créée. Une soumission déjà en attente ou inconnue du connecteur est ignorée.</p>
        </div>
        <button className="tf-btn" type="button" disabled={pending || !submissionId.trim()} onClick={() => confirmReplay([submissionId.trim()])}>
          Rejouer cette soumission
        </button>
      </div>

      <div className="tf-card-admin">
        <div className="tf-page-head tf-page-head-compact">
          <h2>10 derniers échecs</h2>
          <div className="tf-page-actions">
            <button className="tf-btn" type="button" disabled={pending || selected.size === 0} onClick={() => confirmReplay([...selected])}>
              Rejouer la sélection ({selected.size})
            </button>
          </div>
        </div>
        {failures.length === 0 ? (
          <p className="tf-muted">Aucun échec de livraison Twenty.</p>
        ) : (
          <div className="tf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Sélection</th>
                  <th scope="col">Date</th>
                  <th scope="col">Formulaire</th>
                  <th scope="col">État</th>
                  <th scope="col">Motif</th>
                  <th scope="col">Tentatives</th>
                </tr>
              </thead>
              <tbody>
                {failures.map((failure) => (
                  <tr key={failure.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner la soumission ${failure.submissionId}`}
                        checked={selected.has(failure.submissionId)}
                        onChange={(event) => {
                          const next = new Set(selected);
                          if (event.target.checked) next.add(failure.submissionId);
                          else next.delete(failure.submissionId);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td>{dateFormat.format(new Date(failure.createdAt))}</td>
                    <td>{failure.formTitle}</td>
                    <td>{failure.status === "FAILED" ? "Abandonnée" : "Nouvel essai prévu"}</td>
                    <td>{failureReason(failure.responseCode, failure.lastError)}</td>
                    <td>{failure.attempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
