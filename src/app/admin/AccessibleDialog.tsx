"use client";

// Dialogue modal accessible (remplace window.confirm, A1) : focus piégé (Tab/Shift+Tab), fermeture par
// Échap, retour du focus au déclencheur à la fermeture, `role="dialog"` + `aria-modal`. La pièce est
// générique : le résumé et les actions sont fournis par l'appelant (dialogue de publication, etc.).

import { useEffect, useRef } from "react";

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function AccessibleDialog({
  open,
  onClose,
  labelledBy,
  describedBy,
  title,
  children,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  describedBy: string;
  title: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  // Dernière version de `onClose` sans redéclencher l'effet de dialogue : mise à jour après le rendu
  // (jamais pendant, règle react-hooks/refs).
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;

    const focusables = () =>
      Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    (focusables()[0] ?? dialog)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="tf-dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className="tf-dialog"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={labelledBy} className="tf-dialog-title">
          {title}
        </h2>
        <div id={describedBy} className="tf-dialog-body">
          {children}
        </div>
        <div className="tf-dialog-actions">{actions}</div>
      </div>
    </div>
  );
}
