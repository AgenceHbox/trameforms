import { NextResponse, type NextRequest } from "next/server";
import { embedContentSecurityPolicy } from "@/lib/embed-policy";
import { pageContentSecurityPolicy } from "@/lib/page-csp";

// Content-Security-Policy des pages, posée par l'app :
// - `/embed/[slug]` (docs/embed.md) : réduite à `frame-ancestors`, réglée par EMBED_ALLOWED_ORIGINS. La
//   variable est lue à chaque requête (règle de déploiement) ; les en-têtes de `next.config.ts`, eux,
//   sont figés à la compilation et ne suivraient pas un réglage de l'instance. Aucun X-Frame-Options ;
// - accueil, `/f/*` et `/admin/*` : politique complète (src/lib/page-csp.ts), jamais intégrables ailleurs.
//   L'accueil en fait partie parce qu'on passe de lui à l'administration sans recharger la page : la
//   politique du premier document reste alors en vigueur.
//
// Les cadres de widgets posent la leur (src/lib/widgets/frame.ts) : rien ici ne doit s'y ajouter, deux
// politiques sur une même réponse s'appliquent toutes les deux.
const WIDGET_FRAME = /^\/admin\/(?:w\/[^/]+\/)?widget-frame\//;

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/embed/")) {
    response.headers.set("Content-Security-Policy", embedContentSecurityPolicy(process.env.EMBED_ALLOWED_ORIGINS));
  } else if (!WIDGET_FRAME.test(pathname)) {
    response.headers.set("Content-Security-Policy", pageContentSecurityPolicy());
  }
  return response;
}

// Un seul segment après `/embed` : `/embed/<slug>`.
export const config = {
  matcher: ["/", "/embed/:slug", "/f/:path*", "/admin/:path*"],
};
