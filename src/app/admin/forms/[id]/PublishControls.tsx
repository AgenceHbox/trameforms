"use client";

// Cycle brouillon/publication : ouvrir un brouillon (copie de la dernière version), publier (fige la
// version). La publication passe par un dialogue accessible (B3, remplace window.confirm) qui résume ce
// qui va être figé ; l'action principale est unique selon l'état (G5) : publier quand un brouillon
// existe, créer le brouillon sinon.

import { useState, useTransition } from "react";
import { openDraft, publish } from "../../actions";
import CopyPublicLink from "../../CopyPublicLink";
import PublishDialog from "./PublishDialog";

export default function PublishControls({
  workspaceSlug,
  formId,
  draftId,
  draftVersion,
  baseVersion,
  fieldCount,
  hasSubmitButton,
  slug,
  questionCount,
}: {
  workspaceSlug?: string;
  formId: string;
  draftId: string | null;
  draftVersion: number | null;
  baseVersion: number | null;
  fieldCount?: number;
  hasSubmitButton?: boolean;
  slug?: string;
  questionCount?: number;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [published, setPublished] = useState(false);

  const run = (action: () => Promise<{ ok: boolean; message?: string; error?: string }>, markPublished = false) =>
    startTransition(async () => {
      const result = await action();
      setIsError(!result.ok);
      setMessage(result.ok ? (result.message ?? null) : (result.error ?? null));
      if (result.ok && markPublished) setPublished(true);
    });

  const confirmPublish = () => {
    setDialogOpen(false);
    if (draftId === null || draftVersion === null) return;
    run(() => publish(workspaceSlug, formId, draftId), true);
  };

  const noQuestions = questionCount === 0;

  return (
    <div className="tf-builder-bar tf-publish-controls">
      {draftVersion !== null ? (
        <>
          <button type="button" className="tf-btn" onClick={() => setDialogOpen(true)} disabled={pending || noQuestions}>
            {pending ? "Publication…" : `Publier la version ${draftVersion}`}
          </button>
          {noQuestions && <p className="tf-alert" role="alert">Ajoutez au moins une question avant de publier.</p>}
          <PublishDialog
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            onConfirm={confirmPublish}
            draftVersion={draftVersion}
            fieldCount={fieldCount ?? 0}
            hasSubmitButton={hasSubmitButton ?? false}
            pending={pending}
          />
        </>
      ) : (
        <button type="button" className="tf-btn" onClick={() => run(() => openDraft(workspaceSlug, formId))} disabled={pending}>
          {baseVersion === null ? "Créer le brouillon v1" : `Créer un brouillon (copie de la v${baseVersion})`}
        </button>
      )}
      {message && (
        <p className={isError ? "tf-alert" : "tf-builder-status"} role={isError ? "alert" : "status"}>
          {message}
        </p>
      )}
      {published && !isError && slug && (
        <div className="tf-published-success">
          <p><strong>Le formulaire est en ligne.</strong></p>
          <CopyPublicLink slug={slug} />
          <a className="tf-btn tf-btn-secondary" href={`/f/${slug}`} target="_blank" rel="noreferrer">
            Ouvrir dans un nouvel onglet
          </a>
        </div>
      )}
    </div>
  );
}
