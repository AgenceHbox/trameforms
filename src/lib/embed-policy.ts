// Origines autorisées à intégrer les formulaires dans leurs pages (route /embed/[slug],
// docs/embed.md). Module sans dépendance : il est importé par le proxy, qui doit rester léger.

// Valeur de la directive `frame-ancestors` pour la variable EMBED_ALLOWED_ORIGINS (origines
// séparées par des virgules) :
// - absente ou vide : `*` (toute page peut intégrer les formulaires) ;
// - liste : les origines valides, normalisées (minuscules, port par défaut retiré, IDN en punycode) ;
//   les entrées invalides sont ignorées et signalées dans les journaux du serveur ;
// - liste dont aucune entrée n'est valide : `'none'` (échec fermé : une configuration erronée
//   n'ouvre pas l'intégration à tout le monde).
//
// Seule une origine est acceptée (schéma + hôte + port), jamais une adresse : `https://site.fr`,
// `http://localhost:3000`. Une origine sans schéma (`site.fr`) est refusée, car la CSP
// l'interpréterait comme « n'importe quel schéma ».
const ANY_ORIGIN = "*";

export type EmbedOrigins = string[] | typeof ANY_ORIGIN;

export function allowedEmbedOrigins(raw: string | undefined): EmbedOrigins {
  const entries = (raw ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.length === 0 || entries.includes(ANY_ORIGIN)) return ANY_ORIGIN;

  const origins: string[] = [];
  const ignored: string[] = [];
  for (const entry of entries) {
    const origin = parseOrigin(entry);
    if (origin === null) ignored.push(entry);
    else if (!origins.includes(origin)) origins.push(origin);
  }
  reportIgnored(raw ?? "", ignored);
  return origins;
}

function parseOrigin(entry: string): string | null {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return null;
  }
  const isOrigin =
    (url.protocol === "https:" || url.protocol === "http:") &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  return isOrigin ? url.origin : null;
}

// Un même réglage erroné n'est signalé qu'une fois par processus (le proxy le relit à chaque requête).
let lastReported: string | undefined;

function reportIgnored(raw: string, ignored: string[]): void {
  if (ignored.length === 0 || lastReported === raw) return;
  lastReported = raw;
  console.error(
    `EMBED_ALLOWED_ORIGINS : origine(s) ignorée(s) [${ignored.join(", ")}] — attendu des origines de la forme https://site.exemple.fr (docs/embed.md).`,
  );
}

// Directive `frame-ancestors` de la route d'intégration. Liste valide vide = échec fermé.
export function embedFrameAncestors(raw: string | undefined): string {
  const origins = allowedEmbedOrigins(raw);
  if (origins === ANY_ORIGIN) return ANY_ORIGIN;
  return origins.length > 0 ? origins.join(" ") : "'none'";
}

// En-tête Content-Security-Policy de /embed/[slug] : réduit à `frame-ancestors`, pour ne rien
// changer d'autre au fonctionnement du formulaire (scripts, styles, widgets). Toute valeur
// insérée vient de `new URL(...).origin` : aucun séparateur de directive ni caractère de contrôle.
export function embedContentSecurityPolicy(raw: string | undefined): string {
  return `frame-ancestors ${embedFrameAncestors(raw)}`;
}
