// Widget « Adresse » (hbox.adresse) : logique sans DOM, partagée par le composant Formio
// (navigateur, src/app/f/[slug]/adresse-component.ts) et les tests. Contrat : ADR 0002,
// manifestes widgets/hbox.adresse/<version>/widget.json.
//
// Décision produit (2026-12-07) : reproduire le widget Jotform « autocomplétion d'adresse
// (API Adresse data.gouv.fr + OSM) », réduit à l'autocomplétion d'adresse française. La carte
// OSM de l'original n'est PAS reproduite ici (le widget hbox.carte couvre déjà l'affichage de
// carte) : un seul hôte est joint (SERVICES_ADRESSE, selon la version épinglée), et uniquement après
// une activation explicite du répondant.
//
// Décision RGPD (2026-12-07, avis h-box.rgpd, sur le modèle du widget carte) : le mode le plus
// sobre vient en premier. L'état initial est la SAISIE MANUELLE (adresse, code postal, ville),
// sans aucune requête tierce. L'autocomplétion ne se charge qu'après un bouton d'activation
// précédé d'une information visible qui nomme le destinataire (la Base Adresse Nationale). Aucun
// stockage (ni cookie ni stockage local), aucune géolocalisation du navigateur. Le Referer des
// requêtes est réduit à l'origine (minimisation, art. 5.1.c RGPD). Destinataires et transferts :
// docs/rgpd/widget-adresse-destinataires.md.

export const ADRESSE_TYPE = "adresse";

// Valeur soumise : { adresse, codePostal, ville, lat?, lng? } (lat et lng optionnels, remplis
// seulement si le réglage `inclureCoordonnees` le demande ; le value.schema du manifeste fait foi).
export type AdresseValue = { adresse: string; codePostal: string; ville: string; lat?: number; lng?: number };

// Mode d'affichage : manuel = saisie des trois champs, aucune requête tierce.
export type AdresseMode = "manuel" | "autocomplet";

export type AdresseSettings = {
  // Remplir lat/lng depuis la suggestion choisie (les coordonnées sont plus identifiantes : minimisation).
  inclureCoordonnees: boolean;
  // Lien vers la politique de confidentialité du site qui publie le formulaire (https uniquement).
  politiqueConfidentialiteUrl: string;
};

export const ADRESSE_DEFAULTS: AdresseSettings = {
  inclureCoordonnees: false,
  politiqueConfidentialiteUrl: "",
};

// Seule une URL https absolue est retenue comme lien de politique de confidentialité : le lien est
// écrit par l'administrateur du formulaire, il ne peut pas porter d'autre schéma (javascript:…).
const POLITIQUE_URL_PATTERN = /^https:\/\/[^\s]+$/i;

// Réglages du composant (posés par le builder dans le schéma publié), avec les défauts du manifeste.
export function adresseSettings(component: Record<string, unknown>): AdresseSettings {
  const inclureCoordonnees =
    typeof component.inclureCoordonnees === "boolean" ? component.inclureCoordonnees : ADRESSE_DEFAULTS.inclureCoordonnees;
  const politique =
    typeof component.politiqueConfidentialiteUrl === "string" ? component.politiqueConfidentialiteUrl.trim() : "";
  return {
    inclureCoordonnees,
    politiqueConfidentialiteUrl: POLITIQUE_URL_PATTERN.test(politique) ? politique : "",
  };
}

// Valeur soumise : relit un objet ou une chaîne JSON (relecture défensive d'une soumission),
// ramène les trois champs au format chaîne et ne garde des coordonnées que si elles sont valides.
export function parseAdresseValue(raw: unknown): AdresseValue | null {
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
  const source = candidate as Record<string, unknown>;
  const value: AdresseValue = {
    adresse: typeof source.adresse === "string" ? source.adresse : "",
    codePostal: typeof source.codePostal === "string" ? source.codePostal : "",
    ville: typeof source.ville === "string" ? source.ville : "",
  };
  const { lat, lng } = source;
  if (
    typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180
  ) {
    value.lat = lat;
    value.lng = lng;
  }
  return value;
}

// Forme enregistrée : chaînes bornées et nettoyées, coordonnées retenues seulement si le réglage
// le demande. Les coordonnées d'une adresse sont plus identifiantes que les trois champs texte :
// elles ne sont jamais enregistrées sans le consentement de configuration du client (minimisation).
export function serializeAdresseValue(value: AdresseValue, inclureCoordonnees: boolean): AdresseValue {
  const serialized: AdresseValue = {
    adresse: value.adresse.trim().slice(0, 500),
    codePostal: value.codePostal.trim().slice(0, 10),
    ville: value.ville.trim().slice(0, 200),
  };
  if (inclureCoordonnees && typeof value.lat === "number" && typeof value.lng === "number") {
    serialized.lat = value.lat;
    serialized.lng = value.lng;
  }
  return serialized;
}

// --- Service de recherche d'adresses ------------------------------------------------------------
//
// Réponse GeoJSON (FeatureCollection) ; chaque « feature » porte `properties` (label, housenumber,
// street, name, postcode, city…) et `geometry.coordinates` au format [lng, lat].
//
// Une version du widget garde le service qu'annoncent son manifeste et son texte d'information : un
// formulaire publié n'envoie jamais les frappes d'un répondant à un autre destinataire que celui affiché.
//   - 1.0.0 : api-adresse.data.gouv.fr. Adresse retirée le 31/01/2026 (en-têtes `deprecation` et
//     `sunset`), encore servie le 24/12/2026. Si elle s'arrête, la saisie manuelle continue ;
//   - 1.1.0 : data.geopf.fr (Géoplateforme de l'IGN), son remplaçant officiel, même format, 50 requêtes
//     par seconde et par adresse IP. https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
//
// Pour adopter la nouvelle version, publier de nouveau le formulaire suffit.

export type ServiceAdresse = {
  api: string;
  // Information affichée AVANT le bouton d'activation : le destinataire est nommé, aucune requête vers un
  // tiers ne la précède. Reprise dans docs/rgpd/widget-adresse-destinataires.md.
  activation: string;
  // Information affichée SOUS le mode actif.
  actif: string;
};

const SANS_ACTIVER = "Vous pouvez continuer sans : la saisie manuelle reste disponible, et votre réponse n'en dépend pas.";

export const SERVICES_ADRESSE = {
  "1.0.0": {
    api: "https://api-adresse.data.gouv.fr/search/",
    activation: `L'autocomplétion interroge la Base Adresse Nationale (api-adresse.data.gouv.fr), un service public de l'État français (DINUM / DGFiP). L'activer transmet à ce service votre adresse IP et le texte que vous tapez, à chaque recherche. ${SANS_ACTIVER}`,
    actif: "Autocomplétion active : chaque saisie interroge la Base Adresse Nationale (api-adresse.data.gouv.fr), qui reçoit votre adresse IP et le texte recherché.",
  },
  "1.1.0": {
    api: "https://data.geopf.fr/geocodage/search",
    activation: `Les suggestions viennent de la Base Adresse Nationale, interrogée par le service public de l'IGN (Institut national de l'information géographique et forestière, data.geopf.fr). Les activer transmet à l'IGN votre adresse IP et le texte que vous tapez, à chaque recherche. ${SANS_ACTIVER}`,
    actif: "Suggestions actives : chaque recherche est envoyée au service public de l'IGN (data.geopf.fr), qui reçoit votre adresse IP et le texte recherché.",
  },
} as const satisfies Record<string, ServiceAdresse>;

export const SERVICE_ADRESSE: ServiceAdresse = SERVICES_ADRESSE["1.1.0"];

export const ADRESSE_LIMITE_SUGGESTIONS = 5;
export const ADRESSE_SAISIE_MIN = 3;

// Saisie envoyée au service, qui refuse (400) un texte de moins de 3 ou de plus de 200 caractères, ou qui
// ne commence pas par une lettre ou un chiffre. Vide : trop court, rien n'est demandé.
export function requeteAdresse(saisie: string): string {
  const query = saisie.replace(/^[^\p{L}\p{N}]+/u, "").trim().slice(0, 200);
  return query.length < ADRESSE_SAISIE_MIN ? "" : query;
}

export function rechercheAdresseUrl(query: string, service: ServiceAdresse = SERVICE_ADRESSE, limit: number = ADRESSE_LIMITE_SUGGESTIONS): string {
  return `${service.api}?q=${encodeURIComponent(query)}&limit=${limit}`;
}

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));

// Ligne d'adresse (numéro + rue), la plus précise que la suggestion porte ; à défaut, le nom.
function ligneAdresse(properties: Record<string, unknown>): string {
  const numero = text(properties.housenumber);
  const rue = text(properties.street) || text(properties.name);
  return [numero, rue].filter(Boolean).join(" ").trim();
}

export type SuggestionAdresse = {
  // Ligne d'affichage complète (ex. « 8 Boulevard du Port 80000 Amiens »).
  label: string;
  adresse: string;
  codePostal: string;
  ville: string;
  lat?: number;
  lng?: number;
};

// Enregistrement GeoJSON du service → suggestion. Refuse ce qui n'est pas une adresse
// exploitable (label, code postal ou ville absents), borne les coordonnées au domaine du contrat.
export function fromApiAdresse(feature: Record<string, unknown>): SuggestionAdresse | null {
  if (typeof feature !== "object" || feature === null) return null;
  const properties = feature.properties;
  if (typeof properties !== "object" || properties === null) return null;
  const source = properties as Record<string, unknown>;
  const label = text(source.label).trim();
  const codePostal = text(source.postcode).trim();
  const ville = text(source.city).trim();
  if (!label || !codePostal || !ville) return null;
  const adresse = ligneAdresse(source);
  const suggestion: SuggestionAdresse = {
    label,
    adresse: adresse || label,
    codePostal,
    ville,
  };
  const geometry = feature.geometry;
  if (typeof geometry === "object" && geometry !== null) {
    const coordinates = (geometry as Record<string, unknown>).coordinates;
    if (Array.isArray(coordinates)) {
      const [lng, lat] = coordinates;
      if (
        typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
        typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180
      ) {
        suggestion.lat = lat;
        suggestion.lng = lng;
      }
    }
  }
  return suggestion;
}

// --- Information des répondants et activation ---------------------------------------------------

export const ADRESSE_ACTIVATION_BOUTON = "Activer l'autocomplétion";
export const ADRESSE_RETOUR_MANUEL = "Revenir à la saisie manuelle";
export const ADRESSE_POLITIQUE_LIBELLE = "Politique de confidentialité";

// Deux situations à ne pas confondre : le service a répondu sans rien trouver, ou il n'a pas répondu (panne,
// réseau coupé, appel bloqué). Dans le second cas, la saisie de la personne n'est pas en cause.
export const ADRESSE_AUCUN_RESULTAT = "Aucune adresse trouvée. Vérifiez l'orthographe, ou revenez à la saisie manuelle.";
export const ADRESSE_SERVICE_INDISPONIBLE =
  "La recherche d'adresses ne répond pas en ce moment. Votre saisie n'est pas en cause : revenez à la saisie manuelle pour écrire votre adresse.";

export function adresseInformation(mode: AdresseMode, service: ServiceAdresse = SERVICE_ADRESSE): string {
  return mode === "autocomplet" ? service.actif : "Saisie manuelle : aucune donnée n'est transmise à un tiers.";
}
