"use client";

// Avertit avant de quitter une page qui a des changements non enregistrés : fermeture ou rechargement
// (message du navigateur), lien interne, et bouton Précédent quand le navigateur permet de le retenir
// (Navigation API). Rend la fonction qui poursuit le départ, ou null s'il n'y en a pas en attente.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type NavigateEvent = Event & { navigationType: string; destination: { key: string; url: string } };
type NavigationApi = EventTarget & { traverseTo: (key: string) => unknown };

export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const allowed = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    allowed.current = false;
    const hold = (go: () => void) => setLeaving({ go });

    const onUnload = (event: BeforeUnloadEvent) => {
      if (!allowed.current) event.preventDefault();
    };
    // En phase de capture, avant le gestionnaire de <Link>.
    const onClick = (event: MouseEvent) => {
      if (allowed.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || !link.href || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      // Un autre site passe par le message du navigateur ; une ancre ne quitte pas la page.
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      event.preventDefault();
      event.stopPropagation();
      hold(() => router.push(url.pathname + url.search + url.hash));
    };
    const { navigation } = window as unknown as { navigation?: NavigationApi };
    const onNavigate = (raw: Event) => {
      const event = raw as NavigateEvent;
      if (allowed.current || event.navigationType !== "traverse" || !event.cancelable) return;
      if (new URL(event.destination.url).pathname === window.location.pathname) return;
      event.preventDefault();
      const { key } = event.destination;
      hold(() => navigation?.traverseTo(key));
    };

    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [dirty, router]);

  return {
    leaving: leaving !== null,
    stay: () => setLeaving(null),
    leave: () => {
      allowed.current = true;
      setLeaving(null);
      leaving?.go();
    },
  };
}
