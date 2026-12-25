// Widget « Carte » (hbox.carte) : logique sans DOM, partagée par le composant Formio
// (navigateur, src/app/f/[slug]/carte-component.ts) et les tests. Contrat : ADR 0002,
// manifeste widgets/hbox.carte/1.0.0/widget.json.
//
// Décision produit (2026-12-02) : OpenStreetMap par défaut (tuiles tile.openstreetmap.org,
// géocodage inverse nominatim.openstreetmap.org), Google Maps en option avec la clé du client
// portée par les réglages du composant — clé publique de navigateur, jamais dans le registre.
//
// Décision RGPD (2026-12-03, avis h-box.rgpd) : le mode le plus sobre vient toujours en premier.
// L'état initial est la SAISIE MANUELLE, sans aucune requête tierce. Une carte ne se charge qu'après
// une activation explicite (OpenStreetMap : bouton après information ; Google : consentement libre,
// refusable et retirable). L'adresse d'un point n'est jamais demandée automatiquement : elle vient
// d'une saisie manuelle ou du bouton « Rechercher l'adresse ». Aucun stockage, aucune géolocalisation
// du navigateur. Destinataires et transferts : docs/rgpd/widget-carte-destinataires.md.

export const CARTE_TYPE = "carte";

export type CarteValue = { lat: number; lng: number; adresse?: string };

export type CarteProvider = "osm" | "google";

// Modes d'affichage du widget (exclusifs) : manuel = saisie des coordonnées, aucune requête tierce.
export type CarteMode = "manuel" | CarteProvider;

export type CarteSettings = {
  provider: CarteProvider;
  googleMapsKey: string;
  zoom: number;
  cliquable: boolean;
  // Nombre de décimales retenues pour les coordonnées ENREGISTRÉES (minimisation, art. 5.1.c RGPD).
  precision: number;
  // Lien vers la politique de confidentialité du site qui publie le formulaire (https uniquement).
  politiqueConfidentialiteUrl: string;
};

export const CARTE_DEFAULTS: CarteSettings = {
  provider: "osm",
  googleMapsKey: "",
  zoom: 12,
  cliquable: true,
  precision: 5,
  politiqueConfidentialiteUrl: "",
};

// Précision des coordonnées enregistrées, choisie par le client selon sa finalité (avis h-box.rgpd
// P2-1) : de 2 décimales (~1 km, un secteur) à 6 (~10 cm, un point précis). Défaut 5 (~1 m) : un
// point de domicile n'a pas besoin de plus, et moins de décimales l'identifie moins précisément.
export const PRECISION_MIN = 2;
export const PRECISION_MAX = 6;

// Centre de la France métropolitaine : vue initiale tant qu'aucun point n'est choisi.
export const CARTE_CENTRE_DEFAUT = { lat: 46.6, lng: 2.4 };

export const ZOOM_MIN = 2;
export const ZOOM_MAX = 19;

const clampNumber = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Seule une URL https absolue est retenue comme lien de politique de confidentialité : le lien est
// écrit par l'administrateur du formulaire, il ne peut pas porter d'autre schéma (javascript:…).
const POLITIQUE_URL_PATTERN = /^https:\/\/[^\s]+$/i;

// Réglages du composant (posés par le builder dans le schéma publié), avec les défauts du
// manifeste. Une valeur hors bornes ne casse pas le rendu : elle est ramenée dans la plage.
export function carteSettings(component: Record<string, unknown>): CarteSettings {
  const provider = component.provider === "google" ? "google" : CARTE_DEFAULTS.provider;
  const googleMapsKey = typeof component.googleMapsKey === "string" ? component.googleMapsKey.trim() : "";
  const zoom =
    typeof component.zoom === "number" && Number.isFinite(component.zoom)
      ? clampNumber(Math.round(component.zoom), ZOOM_MIN, ZOOM_MAX)
      : CARTE_DEFAULTS.zoom;
  const cliquable = typeof component.cliquable === "boolean" ? component.cliquable : CARTE_DEFAULTS.cliquable;
  const precision =
    typeof component.precision === "number" && Number.isFinite(component.precision)
      ? clampNumber(Math.round(component.precision), PRECISION_MIN, PRECISION_MAX)
      : CARTE_DEFAULTS.precision;
  const politique = typeof component.politiqueConfidentialiteUrl === "string" ? component.politiqueConfidentialiteUrl.trim() : "";
  return {
    provider,
    googleMapsKey,
    zoom,
    cliquable,
    precision,
    politiqueConfidentialiteUrl: POLITIQUE_URL_PATTERN.test(politique) ? politique : "",
  };
}

// Valeur soumise : objet { lat, lng, adresse? } (le value.schema du manifeste fait foi).
// Accepte aussi la forme chaîne JSON (relecture défensive d'une soumission), borne les
// coordonnées au domaine du contrat et refuse tout le reste.
export function parseCarteValue(raw: unknown): CarteValue | null {
  let candidate = raw;
  if (typeof candidate === "string") {
    if (candidate.trim() === "") return null;
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return null;
  const { lat, lng, adresse } = candidate as Record<string, unknown>;
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  const value: CarteValue = { lat, lng };
  if (typeof adresse === "string" && adresse.trim() !== "") value.adresse = adresse.slice(0, 500);
  return value;
}

// Forme enregistrée : clés ordonnées, coordonnées arrondies à la précision choisie (réglage
// `precision`, 5 décimales par défaut ≈ 1 m), adresse absente plutôt que vide — un seul format dans
// les soumissions et les exports. La précision sert la minimisation (art. 5.1.c RGPD) : elle est
// bornée à PRECISION_MIN..PRECISION_MAX, jamais plus fine que ce que la finalité exige.
export function serializeCarteValue(value: CarteValue, precision: number = CARTE_DEFAULTS.precision): CarteValue {
  const factor = 10 ** precision;
  const round = (coordinate: number) => Math.round(coordinate * factor) / factor;
  const serialized: CarteValue = { lat: round(value.lat), lng: round(value.lng) };
  if (value.adresse && value.adresse.trim() !== "") serialized.adresse = value.adresse.trim().slice(0, 500);
  return serialized;
}

// Projection Web Mercator (tuiles 256 px), celle d'OSM comme de Google Maps.
export const TILE_SIZE = 256;

// La projection Web Mercator diverge aux pôles : l'affichage est borné à ±85,05° (valeur
// soumise, elle, bornée à ±90° par le contrat).
export const MERCATOR_LAT_MAX = 85.05112878;

export const clampMercatorLat = (lat: number) => clampNumber(lat, -MERCATOR_LAT_MAX, MERCATOR_LAT_MAX);

export const wrapLon = (lng: number) => {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
};

export function lonToTileX(lng: number, zoom: number): number {
  return ((wrapLon(lng) + 180) / 360) * 2 ** zoom;
}

export function latToTileY(lat: number, zoom: number): number {
  const rad = (clampMercatorLat(lat) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

export function tileToLon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}

export function tileToLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

// Position (fractionnelle, en pixels) d'un point sur la carte au zoom donné.
export function projectToPixels(lat: number, lng: number, zoom: number): { x: number; y: number } {
  return { x: lonToTileX(lng, zoom) * TILE_SIZE, y: latToTileY(lat, zoom) * TILE_SIZE };
}

export function unprojectPixels(x: number, y: number, zoom: number): { lat: number; lng: number } {
  return { lat: tileToLat(y / TILE_SIZE, zoom), lng: tileToLon(x / TILE_SIZE, zoom) };
}

// Tuiles OSM : x boucle autour de la carte, y est borné (pas de tuile au-delà des pôles).
export function osmTileUrl(zoom: number, x: number, y: number): string | null {
  const tiles = 2 ** zoom;
  if (y < 0 || y >= tiles) return null;
  const wrappedX = ((x % tiles) + tiles) % tiles;
  return `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`;
}

export const OSM_ATTRIBUTION = "© les contributeurs d'OpenStreetMap";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

// Géocodage inverse OSM, au mieux : l'adresse est un confort, son échec ne bloque pas le point.
// N'est appelé QUE par le bouton « Rechercher l'adresse » (action explicite du répondant), jamais
// automatiquement : la politique OSMF demande de ne pas soumettre de données personnelles.
export function nominatimReverseUrl(lat: number, lng: number): string {
  return `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&accept-language=fr`;
}

// Politique d'usage Nominatim : un maximum absolu d'une requête par seconde, toutes les visites
// du site confondues. Le widget espace donc ses appels ; un clic répété attend son tour.
export const NOMINATIM_INTERVALLE_MS = 1000;

// Retourne le délai d'attente (ms) avant la prochaine requête. `maintenant` est injectable (tests).
export function creerLimiteurNominatim(maintenant: () => number = () => Date.now()) {
  let prochaine = 0;
  return () => {
    const instant = maintenant();
    const delai = Math.max(0, prochaine - instant);
    prochaine = Math.max(prochaine, instant) + NOMINATIM_INTERVALLE_MS;
    return delai;
  };
}

export function googleMapsScriptUrl(key: string): string {
  return `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&language=fr&region=FR`;
}

// --- Clavier ----------------------------------------------------------------------------------

// Pas de déplacement au clavier, en pixels.
export const PAS_CLAVIER = 64;

export type CarteKeyAction = { pan: [number, number] } | { zoom: 1 | -1 } | { choose: true };

// Action d'une touche sur la carte OpenStreetMap : flèches = déplacer, +/- = zoomer, Entrée/Espace =
// placer le point au centre (viseur) quand le réglage le permet. Sur la Google Map, les flèches et
// le zoom sont gérés par Google ; Entrée/Espace placent le point au centre réel de la carte
// (`centreGoogle`, ci-dessous). Le parcours au clavier pose donc un point comme le clic (WCAG 2.1.1).
export function carteKeyAction(key: string, cliquable: boolean): CarteKeyAction | null {
  switch (key) {
    case "ArrowUp":
      return { pan: [0, -PAS_CLAVIER] };
    case "ArrowDown":
      return { pan: [0, PAS_CLAVIER] };
    case "ArrowLeft":
      return { pan: [-PAS_CLAVIER, 0] };
    case "ArrowRight":
      return { pan: [PAS_CLAVIER, 0] };
    case "+":
    case "=":
      return { zoom: 1 };
    case "-":
      return { zoom: -1 };
    case "Enter":
    case " ":
    case "Spacebar":
      return cliquable ? { choose: true } : null;
    default:
      return null;
  }
}

// Touche qui pose le point au centre (viseur), commune aux deux cartes.
export const estTouchePlacement = (key: string) => key === "Enter" || key === " " || key === "Spacebar";

export const CARTE_AIDE_CLAVIER =
  "Carte : cliquez pour choisir un point, ou déplacez la carte avec les flèches et appuyez sur Entrée ou Espace pour placer le point au centre (viseur). + et - pour zoomer.";

// --- Information des répondants, activation et consentement ------------------------------------
//
// Destinataires et transferts : docs/rgpd/widget-carte-destinataires.md. Le mode initial est la
// saisie manuelle, sans requête tierce. Une carte ne se charge qu'après une activation explicite :
// OpenStreetMap par un bouton précédé d'une information visible, Google Maps par un consentement
// libre (deux boutons de même poids) ; refuser est aussi simple qu'accepter et n'empêche pas de
// répondre. Le choix vaut pour la page affichée, il n'est ni mémorisé (ni cookie ni stockage local)
// ni réutilisé, et il se retire à tout moment.

// Choix du répondant pour Google Maps sur la page affichée. undefined = pas encore choisi.
export type GoogleMapsChoix = "accepte" | "refus" | "retire";

export type GoogleMapsDecision = "demander" | "charger" | "manuel";

// Après un refus ou un retrait, plus AUCUN appel Google sur cette page : l'offre n'est pas
// montrée à nouveau (un refus ne se redemande pas à chaque étape) et rien n'est chargé.
export function googleMapsDecision(choix: GoogleMapsChoix | undefined): GoogleMapsDecision {
  if (choix === "accepte") return "charger";
  if (choix === undefined) return "demander";
  return "manuel";
}

// L'offre Google Maps ne se présente qu'avant tout choix.
export const googleMapsEstPropose = (choix: GoogleMapsChoix | undefined): boolean => choix === undefined;

export const OSM_ACTIVATION_BOUTON = "Afficher la carte OpenStreetMap";
export const CARTE_RETOUR_MANUEL = "Revenir à la saisie manuelle";
export const CARTE_RECHERCHER_ADRESSE = "Rechercher l'adresse du point";
export const CARTE_RETRAIT_GOOGLE = "Retirer mon accord Google et revenir à la saisie manuelle";
export const CARTE_POLITIQUE_LIBELLE = "Politique de confidentialité";

export const GOOGLE_CONSENTEMENT = {
  texte:
    "Ce formulaire propose une carte Google Maps. L'activer transmet à Google (Google LLC, États-Unis) votre adresse IP et des informations techniques sur votre navigateur, puis la zone de carte que vous consultez. Google peut aussi déposer ou lire des identifiants (cookies ou équivalents) sur votre appareil. L'adresse d'un point n'est recherchée que si vous le demandez : ses coordonnées sont alors envoyées à Google. Vous pouvez continuer sans Google : la saisie manuelle et la carte OpenStreetMap restent disponibles, et votre réponse n'en dépend pas. Votre choix vaut pour cette page seulement. Vous pouvez le retirer à tout moment, mais les identifiants déjà déposés par Google restent sur votre appareil jusqu'à ce que vous les supprimiez dans votre navigateur.",
  accepter: "Activer la carte Google",
  refuser: "Continuer sans Google",
} as const;

// Information affichée SOUS le mode actif. Celle d'OpenStreetMap est aussi affichée AVANT
// activation, au-dessus du bouton : aucune requête vers un tiers ne la précède.
export function carteInformation(mode: CarteMode): string {
  switch (mode) {
    case "google":
      return "Carte Google Maps : votre adresse IP, des informations techniques sur votre navigateur et la zone consultée sont transmises à Google (Google LLC, États-Unis), qui peut aussi déposer ou lire des identifiants sur votre appareil. « Rechercher l'adresse » envoie les coordonnées du point à Google.";
    case "osm":
      return "Carte OpenStreetMap : afficher la carte transmet votre adresse IP à la Fondation OpenStreetMap (Royaume-Uni), qui diffuse ses tuiles par le réseau Fastly. « Rechercher l'adresse » envoie les coordonnées du point à OpenStreetMap (service Nominatim).";
    default:
      return "Saisie manuelle : aucune donnée n'est transmise à un tiers.";
  }
}
