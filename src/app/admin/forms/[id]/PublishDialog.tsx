"use client";

// Dialogue de publication (B3) : remplace window.confirm. Résume ce qui va être figé (version, nombre
// de questions, bouton d'envoi) et dit la conséquence (une version publiée ne se modifie plus). Le
// focus piégé, Échap et le retour du focus sont portés par AccessibleDialog.

import AccessibleDialog from "../../AccessibleDialog";

export default function PublishDialog({
  open,
  onClose,
  onConfirm,
  draftVersion,
  fieldCount,
  hasSubmitButton,
  pending,
  dirty = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  draftVersion: number;
  fieldCount: number;
  hasSubmitButton: boolean;
  pending: boolean;
  /** Modifications non enregistrées : elles seront enregistrées avant la publication. */
  dirty?: boolean;
}) {
  return (
    <AccessibleDialog
      open={open}
      onClose={onClose}
      labelledBy="publish-dialog-title"
      describedBy="publish-dialog-desc"
      title={`Publier la version ${draftVersion}`}
      actions={
        <>
          <button type="button" className="tf-btn tf-btn-secondary" onClick={onClose} disabled={pending}>
            Annuler
          </button>
          <button type="button" className="tf-btn" onClick={onConfirm} disabled={pending}>
            {pending ? "…" : `Publier la version ${draftVersion}`}
          </button>
        </>
      }
    >
      <p>
        Une version publiée ne se modifie plus. Pour la changer, vous créerez un nouveau brouillon.
      </p>
      <dl className="tf-deflist">
        <dt>Version</dt>
        <dd>v{draftVersion}</dd>
        <dt>Questions</dt>
        <dd>{fieldCount}</dd>
        <dt>Bouton « Envoyer »</dt>
        <dd>{hasSubmitButton ? "Présent" : "Absent"}</dd>
      </dl>
      {dirty && (
        <p className="tf-muted">
          Des modifications ne sont pas encore enregistrées : elles seront enregistrées dans le
          brouillon avant la publication. En cas d&rsquo;échec de l&rsquo;enregistrement, la
          publication est annulée.
        </p>
      )}
      <p className="tf-muted">
        Avant de publier, vérifiez ce que verra le répondant avec « Voir l&rsquo;aperçu du brouillon ».
      </p>
    </AccessibleDialog>
  );
}
