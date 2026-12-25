"use client";

// Actions d'une ligne de la liste des formulaires : « Copier le lien », « Réponses » (action principale)
// et le menu « Plus ». Ouverture au clavier, flèches, Échap et retour du focus : Menu de Base UI. Le menu
// et le dialogue sont en portail dans <body>, donc hors de .tf-admin et du défilement du tableau.

import Link from "next/link";
import { useRef, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { ChevronDownIcon } from "lucide-react";
import CopyPublicLink from "./CopyPublicLink";
import type { DashboardFormRow } from "./dashboard-data";
import { DuplicateDialog } from "./DuplicateForm";

export default function FormRowActions({
  form,
  formPath,
  workspaceSlug,
}: {
  form: DashboardFormRow;
  formPath: string;
  workspaceSlug?: string;
}) {
  const [duplicating, setDuplicating] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const published = form.status === "PUBLISHED";

  return (
    <div className="tf-form-actions">
      {published && <CopyPublicLink slug={form.slug} title={form.title} />}
      <Link className="tf-btn tf-btn-secondary" href={`${formPath}/submissions`}>
        Réponses<span className="tf-sr-only"> de {form.title}</span>
      </Link>
      <Menu.Root modal={false}>
        <Menu.Trigger ref={moreRef} className="tf-btn tf-btn-quiet">
          Plus<span className="tf-sr-only"> d’actions pour {form.title}</span>
          <ChevronDownIcon size={16} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="tf-menu-positioner" align="end" sideOffset={4}>
            <Menu.Popup className="tf-menu">
              {published && (
                <Menu.LinkItem className="tf-menu-item" closeOnClick render={<Link href={`/f/${form.slug}`} />}>
                  Voir la page publique
                </Menu.LinkItem>
              )}
              <Menu.LinkItem className="tf-menu-item" closeOnClick render={<Link href={`${formPath}/dashboard`} />}>
                Tableau de bord
              </Menu.LinkItem>
              <Menu.Item className="tf-menu-item" onClick={() => setDuplicating(true)}>
                Dupliquer…
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <DuplicateDialog
        open={duplicating}
        onOpenChange={setDuplicating}
        returnFocus={moreRef}
        workspaceSlug={workspaceSlug}
        formId={form.id}
        title={form.title}
      />
    </div>
  );
}
