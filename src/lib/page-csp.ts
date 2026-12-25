// Content-Security-Policy des pages de l'application : accueil, `/f/*` et `/admin/*`.
//
// Elle est posée par l'app (src/proxy.ts), pas par le reverse proxy : les services extérieurs qu'une page
// peut joindre viennent des manifestes du registre, livrés avec le code. Ajouter un hôte à un widget suffit
// donc à l'autoriser, sans toucher à la configuration du serveur. Le proxy ne pose sa propre politique que
// sur les réponses qui n'en ont pas (deploy/Caddyfile.exemple-prod).
//
// Trois familles d'adresses ont une autre politique et ne passent pas ici : `/embed/*` (embed-policy.ts),
// `/uploads/*` et les cadres des widgets de bibliothèque (widgets/frame.ts).

import { loadWidgetRegistry, type RegisteredWidget } from "./widgets/registry";

const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

// Google Maps charge lui-même d'autres scripts, images, polices et styles que l'hôte déclaré par un
// manifeste. Liste reprise de la documentation de Google, section « Allowlist CSP » (relevée le 24/12/2026) :
// https://developers.google.com/maps/documentation/javascript/content-security-policy
// `img-src` et `frame-src` n'y figurent pas : ils admettent déjà tout https (voir plus bas).
const GOOGLE_MAPS_HOST = "maps.googleapis.com";
const GOOGLE_MAPS_SOURCES: Record<string, string[]> = {
  "script-src": ["https://*.googleapis.com", "https://*.gstatic.com", "https://*.google.com", "https://*.ggpht.com", "https://*.googleusercontent.com", "blob:"],
  "style-src": ["https://fonts.googleapis.com"],
  "font-src": ["https://fonts.gstatic.com"],
  "connect-src": ["https://*.googleapis.com", "https://*.google.com", "https://*.gstatic.com", "data:", "blob:"],
};

// Hôtes que déclarent les widgets du registre, toutes versions : un formulaire publié garde la sienne.
export function registryHosts(registry: Pick<RegisteredWidget, "manifest">[]): string[] {
  const hosts = registry.flatMap(({ manifest }) => manifest.permissions).flatMap((permission) => permission.hosts ?? []);
  return [...new Set(hosts)].filter((host) => HOST.test(host)).sort();
}

export function pageContentSecurityPolicy(registry: Pick<RegisteredWidget, "manifest">[] = loadWidgetRegistry()): string {
  const hosts = registryHosts(registry);
  const google = hosts.includes(GOOGLE_MAPS_HOST) ? GOOGLE_MAPS_SOURCES : {};
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline' : hydratation de Next.js. 'unsafe-eval' : calculs et conditions de Form.io.
    "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
    "style-src": ["'self'", "'unsafe-inline'"],
    // https: : tuiles des cartes, logo externe (FORMS_ALLOW_EXTERNAL_LOGO).
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...hosts.map((host) => `https://${host}`)],
    // https: : un widget de bibliothèque hébergé ailleurs s'affiche dans un cadre isolé, à une adresse
    // choisie par l'espace.
    "frame-src": ["'self'", "https:"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...new Set([...sources, ...(google[name] ?? [])])].join(" "))
    .join("; ");
}
