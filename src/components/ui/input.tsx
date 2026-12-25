// Adapted from https://github.com/shadcn-ui/ui/blob/b37b8de86abf8da35698ac8a0249118959330ed6/apps/v4/registry/bases/base/ui/input.tsx
// MIT License, Copyright (c) 2023 shadcn (texte complet : THIRD-PARTY-NOTICES.md). Copie manuelle, sans CLI.
// Classes « cn-* » : src/components/ui/gazette.css (adapté de apps/v4/registry/styles/style-vega.css, même commit).
// Modifications Trameforms : chemins d'import.
import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "cn-input w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Input }
