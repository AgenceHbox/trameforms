// Extrait d'intégration copié depuis l'administration (docs/embed.md) : un iframe responsive
// (pleine largeur, hauteur initiale, title lisible) et le script qui ajuste cette hauteur aux
// messages de la route /embed/<slug>. Fonctions pures : le composant EmbedSnippet les affiche.

import { RESIZE_MAX_HEIGHT, RESIZE_MESSAGE_TYPE } from "@/app/embed/[slug]/resizer";

// Hauteur du cadre avant le premier message de la route /embed/<slug> (en pixels).
export const EMBED_INITIAL_HEIGHT = 600;

// Adresse publique de la route d'intégration : l'identifiant est encodé comme segment d'URL.
export function embedUrl(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, "")}/embed/${encodeURIComponent(slug)}`;
}

const ATTRIBUTE_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

// Échappement d'une valeur d'attribut entre guillemets doubles.
function escapeAttribute(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ATTRIBUTE_ENTITIES[char] ?? char);
}

// Chaîne littérale JavaScript sûre dans un élément <script> : du JSON où « < » ne peut pas fermer
// la balise (et « & » reste littéral même dans un document XHTML).
function scriptString(value: string): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function buildEmbedSnippet(input: { origin: string; slug: string; title: string }): string {
  const url = escapeAttribute(embedUrl(input.origin, input.slug));
  const title = escapeAttribute(input.title.trim() || "Formulaire en ligne");
  return [
    // color-scheme:light : le formulaire n'existe qu'en clair. Sans lui, un site hôte en mode sombre
    // ferait peindre au navigateur un fond opaque derrière le cadre, au lieu de le laisser transparent.
    `<iframe src="${url}" title="${title}" style="width:100%;max-width:100%;height:${EMBED_INITIAL_HEIGHT}px;border:0;display:block;color-scheme:light"></iframe>`,
    "<script>",
    "(function () {",
    "  // Ajuste la hauteur du cadre à celle du formulaire (messages de la route /embed).",
    `  var origin = ${scriptString(input.origin)};`,
    '  window.addEventListener("message", function (event) {',
    "    var data = event.data;",
    `    if (event.origin !== origin || !data || data.type !== ${scriptString(RESIZE_MESSAGE_TYPE)}) return;`,
    "    var height = Number(data.height);",
    `    if (!(height > 0) || height > ${RESIZE_MAX_HEIGHT}) return;`,
    "    // Une fenêtre cross-origin (le cas normal d'une intégration dans le site d'un client)",
    "    // ne renseigne pas son élément <iframe> : retrouve le cadre en comparant sa fenêtre.",
    "    var frame = null;",
    "    if (event.source) {",
    '      var frames = document.querySelectorAll("iframe");',
    "      for (var i = 0; i < frames.length; i++) {",
    "        if (frames[i].contentWindow === event.source) { frame = frames[i]; break; }",
    "      }",
    "    }",
    '    if (frame) frame.style.height = Math.ceil(height) + "px";',
    "  });",
    "})();",
    // Balise fermante découpée : elle ne peut pas fermer un éventuel script contenant ce module.
    "</scr",
    "ipt>",
  ].join("\n");
}
