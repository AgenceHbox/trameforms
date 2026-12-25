"use client";

import { useState } from "react";
import { deleteAccount, exportAccount } from "./actions";

function downloadText(content: string, fileName: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function AccountPanel() {
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  async function handleExport(): Promise<void> {
    setBusy("export");
    setError(undefined);
    const result = await exportAccount();
    setBusy(null);
    if (result.ok) downloadText(result.content, result.fileName, "application/json;charset=utf-8");
    else setError(result.error);
  }

  async function handleDelete(): Promise<void> {
    const confirmed = window.confirm(
      "Supprimer définitivement votre compte ?\n\nCette action est irréversible : vos appartenances, " +
        "sessions et clés API sont révoquées, et vos traces dans le journal d'audit sont pseudonymisées. " +
        "Les formulaires et les réponses de vos espaces restent en place.",
    );
    if (!confirmed) return;
    setBusy("delete");
    setError(undefined);
    const result = await deleteAccount();
    setBusy(null);
    if (result.ok) {
      setMessage(result.message);
      window.location.replace("/admin/login");
    } else {
      setError(result.error);
    }
  }

  return (
    <div className="tf-card-admin">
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

      <h3>Export de vos données</h3>
      <p className="tf-muted">
        Télécharge un fichier JSON contenant votre compte (sans mot de passe), vos appartenances et les
        entrées du journal d&rsquo;audit dont vous êtes l&rsquo;acteur, limitées aux espaces dont vous
        êtes membre.
      </p>
      <button type="button" className="tf-btn" onClick={handleExport} disabled={busy !== null}>
        {busy === "export" ? "Préparation…" : "Exporter mes données (JSON)"}
      </button>

      <h3>Suppression du compte</h3>
      <p className="tf-muted">
        Refusée tant que vous êtes le dernier propriétaire d&rsquo;un espace. Sinon, vos appartenances,
        invitations en attente, sessions et clés API (révoquées) sont retirées, et vos traces dans le
        journal d&rsquo;audit sont pseudonymisées.
      </p>
      <button type="button" className="tf-btn tf-btn-danger" onClick={handleDelete} disabled={busy !== null}>
        {busy === "delete" ? "Suppression…" : "Supprimer mon compte"}
      </button>
    </div>
  );
}
