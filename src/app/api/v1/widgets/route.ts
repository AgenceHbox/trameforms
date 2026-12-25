import type { NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/tenant/api-auth";
import { availableWidgets } from "@/lib/widgets/extras";
import { paletteWidgets } from "@/lib/widgets/library-commands";
import { apiJson } from "../lib";
import { apiError } from "../write";

// Widgets à proposer dans un éditeur : ceux de l'instance, modules extra compris s'ils sont activés, puis
// ceux de la bibliothèque de l'espace de la clé. `?status=all` ajoute les widgets désactivés, pour régler
// ceux qu'un formulaire contient déjà. Le code d'un widget n'est jamais rendu.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await authenticateApiKey(req.headers, { requiredScope: "forms:read" });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);
  const status = req.nextUrl.searchParams.get("status") ?? "active";
  if (status !== "active" && status !== "all") {
    return apiError("invalid_field", "« status » doit valoir active ou all.", 400);
  }
  const library = await paletteWidgets(auth.ctx, { includeDisabled: status === "all" });
  return apiJson({ data: [...availableWidgets(), ...library] });
}
