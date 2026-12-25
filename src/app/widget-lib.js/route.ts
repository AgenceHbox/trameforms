import { WIDGET_CLIENT_SCRIPT } from "@/lib/widgets/frame-client";

// Bibliothèque des widgets hébergés ailleurs (ADR 0003, docs/widgets/bibliotheque.md) : le même texte que
// celui injecté dans un widget dont le code est en base. Public, sans donnée ni cookie.

export function GET() {
  return new Response(WIDGET_CLIENT_SCRIPT, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
}
