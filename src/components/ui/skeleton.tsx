// Adapted from https://github.com/shadcn-ui/ui/blob/b37b8de86abf8da35698ac8a0249118959330ed6/apps/v4/registry/bases/base/ui/skeleton.tsx
// MIT License, Copyright (c) 2023 shadcn (texte complet : THIRD-PARTY-NOTICES.md). Copie manuelle, sans CLI.
// Classes « cn-* » : src/components/ui/gazette.css (adapté de apps/v4/registry/styles/style-vega.css, même commit).
// Modifications Trameforms : chemins d'import.
import { cn } from "cn"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("cn-skeleton animate-pulse", className)}
      {...props}
    />
  )
}

export { Skeleton }
