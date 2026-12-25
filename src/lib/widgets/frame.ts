// Document servi dans le cadre isolé d'un widget de bibliothèque (ADR 0003).
//
// Deux niveaux. La « coque » répond à l'adresse du cadre avec une Content-Security-Policy stricte ; elle
// ne contient que notre relais de messages et un second cadre, qui porte le code du widget en `srcdoc`.
// Le second cadre hérite de la politique de la coque, et le `frame-src 'none'` de celle-ci l'empêche en
// plus de changer d'adresse : sans cela, un widget pourrait faire sortir une réponse en se redirigeant
// vers `https://ailleurs/?reponse=…`, ce qu'aucune directive CSP n'interdit à un cadre pour lui-même.
//
// Les deux niveaux sont `sandbox allow-scripts` sans `allow-same-origin` : origine opaque, donc ni
// cookie, ni stockage, ni accès à la page du formulaire.

import { embedFrameAncestors } from "../embed-policy";
import { SHELL_PROBE_SCRIPT, widgetProbeScript } from "./frame-diagnostics";
import { WIDGET_CLIENT_SCRIPT } from "./frame-client";
import { WIDGET_SANDBOX, type WidgetSource } from "./library";
import type { WidgetManifest } from "./manifest";

const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

// Hôtes déclarés par le manifeste, sous forme de sources CSP. Tout autre texte est écarté : rien de
// ce que contient un manifeste ne peut ajouter une directive.
function declaredSources(manifest: Pick<WidgetManifest, "permissions">): string[] {
  const hosts = manifest.permissions.filter(({ id }) => id === "network:fetch").flatMap((permission) => permission.hosts ?? []);
  return [...new Set(hosts.filter((host) => HOST.test(host)))].map((host) => `https://${host}`);
}

// Ce que le widget peut charger et joindre : même liste pour le cadre servi et pour l'aperçu de l'éditeur.
function resourcePolicy(manifest: Pick<WidgetManifest, "permissions">): string[] {
  const sources = declaredSources(manifest);
  const list = (...own: string[]) => [...own, ...sources].join(" ") || "'none'";
  return [
    "default-src 'none'",
    `script-src ${list("'unsafe-inline'")}`,
    `style-src ${list("'unsafe-inline'")}`,
    `img-src ${list("data:", "blob:")}`,
    `font-src ${list("data:")}`,
    `media-src ${list("data:", "blob:")}`,
    `connect-src ${list()}`,
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ];
}

export function widgetFrameCsp(manifest: Pick<WidgetManifest, "permissions">, frameAncestors: string): string {
  return [`sandbox ${WIDGET_SANDBOX}`, ...resourcePolicy(manifest), `frame-ancestors ${frameAncestors}`].join("; ");
}

// Pages autorisées à contenir le cadre public : celles de l'instance (/f, /embed) et, pour un formulaire
// intégré, les sites qui l'intègrent (EMBED_ALLOWED_ORIGINS) — `frame-ancestors` vaut pour toute la chaîne.
export function publicFrameAncestors(raw: string | undefined): string {
  const embed = embedFrameAncestors(raw);
  if (embed === "*") return "*";
  return embed === "'none'" ? "'self'" : `'self' ${embed}`;
}

const attribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
// Un `</script` écrit dans le code (dans une chaîne, par exemple) ne ferme pas la balise ; un `<!--` ne
// change pas la façon dont la suite est lue.
const inlineScript = (code: string) => code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\x21--");
const inlineStyle = (code: string) => code.replace(/<\/(style)/gi, "<\\/$1");

const BASE_STYLE = "body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}";

type InlineSource = Extract<WidgetSource, { type: "inline" }>;

// `probe` : script de diagnostic de l'éditeur, exécuté avant tout le reste. Jamais dans un formulaire.
export function widgetInnerDocument(source: InlineSource, probe = ""): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${BASE_STYLE}</style>${probe && `<script>${probe}</script>`}<script>${inlineScript(WIDGET_CLIENT_SCRIPT)}</script><style>${inlineStyle(source.css)}</style></head><body>${source.html}<script>${inlineScript(source.js)}</script></body></html>`;
}

// Relais : ne transmet que ce qui vient du formulaire ou du widget, sans l'interpréter. La forme et la
// taille des messages sont contrôlées à l'arrivée, dans la page du formulaire (frame-protocol.ts).
const RELAY_SCRIPT = `(function () {
  var host = window.parent;
  window.addEventListener("message", function (event) {
    var frame = document.getElementById("widget");
    var inner = frame && frame.contentWindow;
    if (!inner || host === window) return;
    if (event.source === host) inner.postMessage(event.data, "*");
    else if (event.source === inner) host.postMessage(event.data, "*");
  });
})();`;

type ShellPreview = { policy: string; shellProbe: string; widgetProbe: string };

export function widgetShellDocument(title: string, source: InlineSource, preview?: ShellPreview): string {
  const name = attribute(title);
  // La politique précède tout script ; le second cadre en hérite.
  const policy = preview ? `<meta http-equiv="Content-Security-Policy" content="${attribute(preview.policy)}">` : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">${policy}<title>${name}</title><style>html,body{height:100%;margin:0;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style><script>${RELAY_SCRIPT}${preview?.shellProbe ?? ""}</script></head><body><iframe id="widget" title="${name}" sandbox="${WIDGET_SANDBOX}" referrerpolicy="no-referrer" srcdoc="${attribute(widgetInnerDocument(source, preview?.widgetProbe))}"></iframe></body></html>`;
}

// Aperçu d'un widget en cours d'écriture : le même document et la même politique que le cadre servi, écrits
// dans la page d'accueil ci-dessous. La politique y figure aussi en balise <meta>, qui n'admet ni `sandbox`
// ni `frame-ancestors` (portés par l'iframe et par la page d'accueil).
export function widgetPreviewDocument(title: string, source: InlineSource, manifest: Pick<WidgetManifest, "permissions">): string {
  const build = (firstLine: number) =>
    widgetShellDocument(title, source, { policy: resourcePolicy(manifest).join("; "), shellProbe: SHELL_PROBE_SCRIPT, widgetProbe: widgetProbeScript(firstLine) });
  return build(scriptFirstLine(source));
}

// Page d'accueil de l'aperçu (route /admin/widget-frame/preview). Un `srcdoc` hériterait de la politique de
// l'administration, qui bloque les hôtes d'un widget en cours d'écriture : il faut donc une vraie adresse,
// avec la politique du widget. Elle ne contient rien : le document arrive par message depuis l'éditeur, le
// code essayé n'est ni enregistré ni envoyé au serveur. Seuls les hôtes déclarés passent par l'adresse.
export const PREVIEW_READY = "preview-ready";
const PREVIEW_HOST_SCRIPT = `(function () {
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || !event.data || typeof event.data.previewDocument !== "string") return;
    document.open();
    document.write(event.data.previewDocument);
    document.close();
  });
  window.parent.postMessage({ trameforms: 1, type: "${PREVIEW_READY}" }, "*");
})();`;

export const widgetPreviewUrl = (hosts: readonly string[]) => `/admin/widget-frame/preview?hosts=${encodeURIComponent(hosts.join(","))}`;

export function widgetPreviewResponse(hosts: string | null): Response {
  const permissions: WidgetManifest["permissions"] = [{ id: "network:fetch", hosts: (hosts ?? "").split(","), raison: "aperçu" }];
  return new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Aperçu</title><script>${PREVIEW_HOST_SCRIPT}</script></head><body></body></html>`, {
    headers: {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": widgetFrameCsp({ permissions }, "'self'"),
    },
  });
}

// Ligne du document où commence le JavaScript de l'auteur, pour lui parler de ses propres lignes. Le
// numéro passé à la sonde ne change pas le nombre de lignes de celle-ci.
function scriptFirstLine(source: InlineSource): number {
  const code = widgetInnerDocument({ ...source, js: "" }, widgetProbeScript(0));
  return code.split("\n").length;
}

type FrameVersion = { manifest: WidgetManifest; source: WidgetSource };

// Réponse des routes de cadre. Un widget hébergé ailleurs n'en a pas : son iframe pointe directement chez
// son hébergeur.
export function widgetFrameResponse(version: FrameVersion | null, options: { frameAncestors: string; cacheControl: string }): Response {
  const common = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
  if (!version || version.source.type !== "inline") {
    return new Response("Widget introuvable.", {
      status: 404,
      headers: {
        ...common,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": widgetFrameCsp({ permissions: [] }, options.frameAncestors),
      },
    });
  }
  return new Response(widgetShellDocument(version.manifest.label, version.source), {
    headers: {
      ...common,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": options.cacheControl,
      "Content-Security-Policy": widgetFrameCsp(version.manifest, options.frameAncestors),
    },
  });
}
