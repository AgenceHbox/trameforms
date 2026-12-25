"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { CheckIcon } from "lucide-react";

import { copyPublicLink } from "./copy-link";

/** Durée d'affichage de « Lien copié » sur le bouton. */
const COPIED_MS = 2500;

function useOrigin() {
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
}

/**
 * Bouton « Copier le lien », confirmé sur le bouton lui-même. Avec `title` (ligne d'une liste), le
 * champ d'adresse n'apparaît que si la copie échoue : le lien reste alors sélectionnable à la main.
 * Sans `title`, le champ reste affiché à côté du bouton.
 */
export default function CopyPublicLink({ slug, title }: { slug: string; title?: string }) {
  const [state, setState] = useState<{ status: "idle" | "copied" | "failed"; attempt: number }>({ status: "idle", attempt: 0 });
  const fieldRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const origin = useOrigin();
  const path = `/f/${slug}`;
  const url = origin ? new URL(path, origin).toString() : path;
  const { status } = state;

  useEffect(() => {
    if (state.status === "failed") fieldRef.current?.focus();
    if (state.status !== "copied") return;
    const timer = setTimeout(() => setState((current) => ({ ...current, status: "idle" })), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const button = (
    <button
      className={title === undefined ? "tf-btn tf-btn-secondary" : "tf-btn tf-btn-quiet"}
      type="button"
      onClick={async () => {
        let next: "copied" | "failed" = "copied";
        try {
          await copyPublicLink(path, window.location.origin, navigator.clipboard);
        } catch {
          next = "failed";
        }
        setState((current) => ({ status: next, attempt: current.attempt + 1 }));
      }}
    >
      {/* Les deux libellés occupent la même case : le bouton garde sa largeur. */}
      <span className="tf-copy-label">
        <span data-shown={status !== "copied"}>Copier le lien</span>
        <span data-shown={status === "copied"}>
          <CheckIcon size={16} aria-hidden="true" /> Lien copié
        </span>
      </span>
      {title !== undefined && <span className="tf-sr-only"> de {title}</span>}
    </button>
  );
  const field = (
    <input
      ref={fieldRef}
      className="tf-input"
      aria-label="Lien public à copier"
      aria-describedby={status === "failed" ? errorId : undefined}
      readOnly
      value={url}
      onFocus={(event) => event.currentTarget.select()}
    />
  );
  const announcement = (
    <span className="tf-visually-hidden" role="status">
      {status === "copied" ? `Lien copié : ${url}` : ""}
    </span>
  );
  const failure = status === "failed" && (
    <span className="tf-copy-error" id={errorId} role="alert">
      La copie automatique a échoué. Sélectionnez le lien affiché.
    </span>
  );

  if (title === undefined) {
    return (
      <span className="tf-copy-link">
        {button}
        {field}
        {announcement}
        {failure}
      </span>
    );
  }
  return (
    <>
      {button}
      {announcement}
      {status === "failed" && (
        <span className="tf-copy-fallback">
          {failure}
          {field}
        </span>
      )}
    </>
  );
}
