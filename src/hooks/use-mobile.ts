// Adapted from https://github.com/shadcn-ui/ui/blob/b37b8de86abf8da35698ac8a0249118959330ed6/apps/v4/registry/bases/base/hooks/use-mobile.ts
// MIT License, Copyright (c) 2023 shadcn (texte complet : THIRD-PARTY-NOTICES.md). Copie manuelle, sans CLI.
// Modifications Trameforms : useSyncExternalStore à la place de useState + useEffect (même
// comportement, mais sans setState synchrone dans l'effet, refusé par react-hooks/set-state-in-effect).
import * as React from "react"

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  )
}
