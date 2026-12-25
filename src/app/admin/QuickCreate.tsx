"use client";

// Création rapide d'un formulaire depuis le tableau de bord (Phase 3, lot 3, maquette
// piste-c-gazette/dashboard.html, structure UX §2 étape 6) : panneau « Nouveau formulaire » (nom
// seul, adresse /f/… proposée depuis le nom et modifiable) puis « Créer et ouvrir l'éditeur ».
// Réutilise les MÊMES actions serveur que la page /admin/forms/new (createForm, checkFormSlug) :
// aucune logique métier nouvelle. Le dialogue est le composant shadcn/ui du lot 1 (voie Base UI) ;
// injecté dans <body>, hors de .tf-admin, il utilise les composants « cn-* » habillés par
// gazette.css (les classes tf-* de admin.css, préfixées .tf-admin, ne l'atteindraient pas).

import Link from "next/link";
import { useActionState, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { adminPath } from "@/lib/admin-path";
import { slugFromTitle } from "@/lib/form-slug";
import { checkFormSlug, createForm, type FormState } from "./actions";

export default function QuickCreate({
  workspaceSlug,
  label = "Nouveau formulaire",
}: {
  workspaceSlug?: string;
  label?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createForm.bind(null, workspaceSlug), undefined);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [availability, setAvailability] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, startChecking] = useTransition();
  const uid = useId();
  const titleId = `${uid}-titre`;
  const slugId = `${uid}-slug`;
  const slugHelpId = `${uid}-aide-slug`;
  const availabilityId = `${uid}-dispo`;

  const verifySlug = (nextTitle = title, nextSlug = slug) => {
    if (nextTitle.trim().length < 2 && !nextSlug) return;
    startChecking(async () => {
      const result = await checkFormSlug(workspaceSlug, nextTitle, nextSlug);
      setSlug(result.slug);
      setAvailability({ ok: result.ok, text: result.ok ? result.message : result.error });
    });
  };

  return (
    <Dialog>
      <DialogTrigger className="tf-btn">{label}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nouveau formulaire</DialogTitle>
          <DialogDescription>
            Le formulaire est créé en brouillon ; il ne sera visible publiquement qu’après publication.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="tf-quick-create">
          {state?.error && (
            <p className="tf-alert" role="alert">
              {state.error}
            </p>
          )}
          <div className="tf-field">
            <label htmlFor={titleId}>Nom du formulaire</label>
            <Input
              id={titleId}
              name="title"
              required
              maxLength={120}
              autoComplete="off"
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
            <p className="tf-help">Visible dans votre administration. Vous pourrez le changer plus tard.</p>
          </div>
          <div className="tf-field">
            <label htmlFor={slugId}>Adresse publique</label>
            <div className="tf-slug-wrap">
              <span aria-hidden="true">/f/</span>
              <Input
                id={slugId}
                name="slug"
                required
                maxLength={80}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                autoComplete="off"
                spellCheck={false}
                value={slug}
                aria-describedby={`${slugHelpId} ${availabilityId}`}
                aria-invalid={(state?.field === "slug" || availability?.ok === false) || undefined}
                onChange={(event) => {
                  setSlugEdited(true);
                  setSlug(event.target.value);
                  setAvailability(null);
                }}
                onBlur={() => verifySlug()}
              />
            </div>
            <p className="tf-help" id={slugHelpId}>
              Proposée à partir du nom. Modifiable avant la création, elle ne pourra plus changer une fois le
              formulaire publié.
            </p>
            <p
              className={availability?.ok === false ? "tf-field-error" : "tf-help"}
              id={availabilityId}
              role={availability?.ok === false ? "alert" : "status"}
            >
              {checking ? "Vérification de l’adresse…" : (availability?.text ?? "")}
            </p>
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Annuler</DialogClose>
            <Button type="submit" disabled={pending || checking || availability?.ok === false}>
              {pending ? "Création…" : "Créer et ouvrir l’éditeur"}
            </Button>
          </DialogFooter>
        </form>
        <p className="tf-help">
          <Link href={adminPath(workspaceSlug, "/forms/new")}>Ouvrir la page de création complète</Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}
