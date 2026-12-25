import type { NextRequest } from "next/server";
import { widgetPreviewResponse } from "@/lib/widgets/frame";

// Page d'accueil de l'aperçu de l'éditeur de widgets (src/lib/widgets/frame.ts). Vide et isolée : elle ne lit
// ni session ni base, et n'est affichable que dans une page de l'instance.

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  return widgetPreviewResponse(req.nextUrl.searchParams.get("hosts"));
}
