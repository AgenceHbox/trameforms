"use client";

import { useActionState, useState } from "react";
import { downloadZip } from "../../../download";
import { cancelDeletion, exportBeforeDeletion, requestDeletion, type DeletionState } from "./actions";

function ErrorMessage({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <p className="tf-alert" role="alert">
      {text}
    </p>
  );
}

// Espace actif : demande de suppression, confirmée en recopiant l'identifiant de l'espace.
export function RequestDeletionForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState<DeletionState, FormData>(requestDeletion.bind(null, workspaceSlug), undefined);
  const [typed, setTyped] = useState("");

  return (
    <form action={action}>
      <ErrorMessage text={state?.error} />
      <div className="tf-field">
        <label htmlFor="deletion-confirmation">
          Pour confirmer, recopiez l&rsquo;identifiant de l&rsquo;espace : <span className="tf-mono">{workspaceSlug}</span>
        </label>
        <input
          className="tf-input"
          id="deletion-confirmation"
          name="confirmation"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </div>
      <button className="tf-btn tf-btn-danger" type="submit" disabled={pending || typed.trim() !== workspaceSlug}>
        {pending ? "Demande en cours…" : "Supprimer l'espace"}
      </button>
    </form>
  );
}

// Espace en cours de suppression, avant la purge : export et annulation.
export function PendingDeletionPanel({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState<DeletionState, FormData>(cancelDeletion.bind(null, workspaceSlug), undefined);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  async function handleExport(): Promise<void> {
    setExporting(true);
    setError(undefined);
    setMessage(undefined);
    try {
      const result = await exportBeforeDeletion(workspaceSlug);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      downloadZip(result.contentBase64, result.fileName);
      if (result.missingFiles > 0) {
        setError(
          `Archive téléchargée, mais ${result.missingFiles} pièce(s) jointe(s) n'ont pas pu être lues. ` +
            "Leur liste est dans espace.json (missingFiles).",
        );
      } else {
        setMessage("Archive téléchargée. Ouvrez-la pour vérifier son contenu avant la date d'effacement.");
      }
    } catch {
      setError("L'export a échoué. Réessayez.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <ErrorMessage text={error ?? state?.error} />
      {message && (
        <p className="tf-alert tf-alert-ok" role="status">
          {message}
        </p>
      )}
      <h2>Exporter les données</h2>
      <p className="tf-muted">Formulaires, versions, réponses et pièces jointes, au format JSON + fichiers (archive ZIP).</p>
      <button className="tf-btn" type="button" onClick={handleExport} disabled={exporting || pending}>
        {exporting ? "Préparation…" : "Exporter l'espace (ZIP)"}
      </button>

      <h2>Garder l&rsquo;espace</h2>
      <p className="tf-muted">L&rsquo;espace rouvre aussitôt, avec ses formulaires, ses réponses et ses membres.</p>
      <form action={action}>
        <button className="tf-btn tf-btn-secondary" type="submit" disabled={exporting || pending}>
          {pending ? "Annulation…" : "Annuler la suppression"}
        </button>
      </form>
    </>
  );
}
