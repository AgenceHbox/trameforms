import type { NextRequest } from "next/server";
import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { WidgetCommandError } from "@/lib/widgets/library-commands";
import { exportWidget } from "@/lib/widgets/library-exchange";
import { WidgetFileError } from "@/lib/widgets/widget-file";

// Export d'un widget de l'espace dans un fichier (docs/widgets/fichier-de-widget.md). `?version=` : une
// version précise ; sinon la version active, à défaut le brouillon.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ key: string; slug?: string }> }) {
  const { key, slug } = await ctx.params;
  const session = await requireAction("widgets:read", slug);
  const common = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const { fileName, text } = await exportWidget(adminTenantContext(session), key, req.nextUrl.searchParams.get("version") ?? undefined);
    return new Response(text, {
      headers: { ...common, "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${fileName}"` },
    });
  } catch (error) {
    if (!(error instanceof WidgetCommandError || error instanceof WidgetFileError)) throw error;
    const status = error instanceof WidgetFileError ? 422 : 404;
    return new Response(error.message, { status, headers: { ...common, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
