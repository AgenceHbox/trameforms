"use client";

import { useActionState, useState, useTransition } from "react";
import { checkFormSlug, createForm, type FormState } from "../../actions";
import { slugFromTitle } from "@/lib/form-slug";

export default function NewForm({ workspaceSlug }: { workspaceSlug?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createForm.bind(null, workspaceSlug), undefined);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [availability, setAvailability] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, startChecking] = useTransition();

  const verifySlug = (nextTitle = title, nextSlug = slug) => {
    if (nextTitle.trim().length < 2 && !nextSlug) return;
    startChecking(async () => {
      const result = await checkFormSlug(workspaceSlug, nextTitle, nextSlug);
      setSlug(result.slug);
      setAvailability({ ok: result.ok, text: result.ok ? result.message : result.error });
    });
  };

  return (
    <form action={action}>
      {state?.error && (
        <p className="tf-alert" role="alert">
          {state.error}
        </p>
      )}
      <div className="tf-field">
        <label htmlFor="title">Titre</label>
        <input
          className="tf-input"
          id="title"
          name="title"
          required
          maxLength={120}
          value={title}
          aria-invalid={state?.field === "title" || undefined}
          onChange={(event) => {
            const value = event.target.value;
            setTitle(value);
            if (!slugEdited) setSlug(slugFromTitle(value));
            setAvailability(null);
          }}
          onBlur={() => verifySlug(title, slugEdited ? slug : "")}
        />
      </div>
      <div className="tf-field">
        <label htmlFor="slug">Lien public</label>
        <input
          className="tf-input"
          id="slug"
          name="slug"
          required
          maxLength={80}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          aria-describedby="slug-help"
          aria-invalid={(state?.field === "slug" || availability?.ok === false) || undefined}
          value={slug}
          onChange={(event) => {
            setSlugEdited(true);
            setSlug(event.target.value);
            setAvailability(null);
          }}
          onBlur={() => verifySlug()}
        />
        <p className="tf-help" id="slug-help">
          Proposé automatiquement depuis le titre. Vous pouvez le modifier avant de créer le formulaire.
        </p>
        <p className={availability?.ok === false ? "tf-field-error" : "tf-help"} role={availability?.ok === false ? "alert" : "status"}>
          {checking ? "Vérification du lien…" : (availability?.text ?? "")}
        </p>
      </div>
      <button className="tf-btn" type="submit" disabled={pending || checking || availability?.ok === false}>
        {pending ? "Création…" : "Créer le formulaire"}
      </button>
      <p className="tf-help">
        Le formulaire est créé en brouillon ; il ne sera visible publiquement qu&rsquo;après publication.
        La présentation (une seule page, plusieurs étapes ou une question par écran) se choisit ensuite
        dans le builder.
      </p>
    </form>
  );
}
