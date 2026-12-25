"use client";

import { useActionState, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { duplicateForm, type FormState } from "./actions";

type Source = { workspaceSlug?: string; formId: string; title: string };

const COPY_HELP =
  "La copie reste en brouillon. Les réponses, les réglages d’e-mails et les connexions secrètes ne sont pas copiés.";

/** Formulaire de copie, partagé par le dialogue de la liste et la page du formulaire. */
function DuplicateFields({ workspaceSlug, formId, title, cancel }: Source & { cancel?: ReactNode }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    duplicateForm.bind(null, workspaceSlug, formId),
    undefined,
  );
  const titleId = `duplicate-title-${formId}`;
  const slugId = `duplicate-slug-${formId}`;
  const errorId = `duplicate-error-${formId}`;

  return (
    <form action={action}>
      {state?.error && (
        <p className="tf-alert" role="alert" id={errorId}>
          {state.error}
        </p>
      )}
      <div className="tf-field">
        <label htmlFor={titleId}>Nom de la copie</label>
        <Input
          id={titleId}
          name="title"
          defaultValue={`${title} — copie`}
          required
          maxLength={120}
          aria-describedby={state?.field === "title" ? errorId : undefined}
          aria-invalid={state?.field === "title" || undefined}
        />
      </div>
      <div className="tf-field">
        <label htmlFor={slugId}>Nouveau lien public</label>
        <Input
          id={slugId}
          name="slug"
          required
          maxLength={80}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          title="Lettres minuscules, chiffres et tirets"
          aria-describedby={state?.field === "slug" ? errorId : undefined}
          aria-invalid={state?.field === "slug" || undefined}
        />
      </div>
      <DialogFooter>
        {cancel}
        <Button type="submit" disabled={pending}>
          {pending ? "Création…" : "Créer la copie"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Dialogue ouvert depuis le menu « Plus » de la liste ; le focus revient au bouton du menu. */
export function DuplicateDialog({
  open,
  onOpenChange,
  returnFocus,
  ...source
}: Source & { open: boolean; onOpenChange: (open: boolean) => void; returnFocus: RefObject<HTMLButtonElement | null> }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Dupliquer « {source.title} »</DialogTitle>
          <DialogDescription>{COPY_HELP}</DialogDescription>
        </DialogHeader>
        <DuplicateFields {...source} cancel={<DialogClose render={<Button type="button" variant="outline" />}>Annuler</DialogClose>} />
      </DialogContent>
    </Dialog>
  );
}

export default function DuplicateForm(source: Source) {
  return (
    <details className="tf-duplicate">
      <summary>Dupliquer</summary>
      <p className="tf-muted">{COPY_HELP}</p>
      <DuplicateFields {...source} />
    </details>
  );
}
