"use client";

// Extrait d'intégration du formulaire, affiché dans l'écran de réglages (docs/embed.md). Le texte
// de l'extrait est construit par embed-snippet.ts ; ce composant le montre et le copie.

import { useRef, useState, useSyncExternalStore } from "react";
import { buildEmbedSnippet } from "./embed-snippet";

type CopyState = "idle" | "ok" | "failed";

// L'origine de l'instance ne change jamais pendant la vie de la page : un abonnement vide suffit.
const subscribeToNothing = () => () => {};
// Origine publique de l'instance, lue côté navigateur ; vide pendant le pré-rendu serveur.
const getBrowserOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);
const getServerOrigin = () => "";

export default function EmbedSnippet({ slug, title, archived }: { slug: string; title: string; archived: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  // Origine publique de l'instance : celle de la page d'administration. `useSyncExternalStore`
  // rend la valeur serveur (« », extrait vide) au pré-rendu puis la valeur navigateur à
  // l'hydratation, sans second rendu ni décalage d'hydratation.
  const origin = useSyncExternalStore(subscribeToNothing, getBrowserOrigin, getServerOrigin);
  const [copied, setCopied] = useState<CopyState>("idle");

  const snippet = origin ? buildEmbedSnippet({ origin, slug, title }) : "";

  async function copy() {
    const area = field.current;
    if (!area || !snippet) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(snippet);
        setCopied("ok");
        return;
      }
    } catch {
      // Presse-papiers refusé (contexte non sécurisé, permission) : repli sur la sélection.
    }
    area.focus();
    area.select();
    setCopied(document.execCommand("copy") ? "ok" : "failed");
  }

  return (
    <div className="tf-field">
      <label htmlFor="settings-embed">Intégration dans votre site (iframe)</label>
      <textarea
        ref={field}
        className="tf-input tf-mono"
        id="settings-embed"
        readOnly
        rows={10}
        spellCheck={false}
        value={snippet}
        aria-describedby="settings-embed-help"
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className="tf-btn tf-btn-secondary" onClick={copy} disabled={!snippet}>
        Copier l&rsquo;extrait
      </button>
      <p className={copied !== "idle" ? "tf-help" : "tf-sr-only"} role="status">
        {copied === "ok"
          ? "Extrait copié."
          : copied === "failed"
            ? "Copie impossible : l’extrait est sélectionné, copiez-le avec le raccourci de votre navigateur."
            : ""}
      </p>
      <p className="tf-help" id="settings-embed-help">
        {archived
          ? "Formulaire archivé : l’extrait affiche une page introuvable tant que le formulaire n’est pas réactivé."
          : "Collez cet extrait dans une page de votre site : le formulaire s’y affiche en pleine largeur et sa hauteur s’ajuste automatiquement. Le formulaire doit être publié."}
      </p>
    </div>
  );
}
