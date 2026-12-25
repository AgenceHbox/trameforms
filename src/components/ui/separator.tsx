// Adapted from https://github.com/shadcn-ui/ui/blob/b37b8de86abf8da35698ac8a0249118959330ed6/apps/v4/registry/bases/base/ui/separator.tsx
// MIT License, Copyright (c) 2023 shadcn (texte complet : THIRD-PARTY-NOTICES.md). Copie manuelle, sans CLI.
// Classes « cn-* » : src/components/ui/gazette.css (adapté de apps/v4/registry/styles/style-vega.css, même commit).
// Modifications Trameforms : chemins d'import.
"use client"

import { Separator as SeparatorPrimitive } from "@base-ui/react/separator"
import { cn } from "cn"

function Separator({
  className,
  orientation = "horizontal",
  ...props
}: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
