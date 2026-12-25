// Widget « GeoComplete » (hbox.geocomplete) : logique sans DOM, partagée par le composant Formio
// (navigateur, src/app/f/[slug]/geocomplete-component.ts), l'import Jotform et les tests.
// Contrat : ADR 0002, manifestes widgets/hbox.geocomplete/<version>/widget.json.
//
// Portage du widget Jotform « GeoComplete » (cfname `GeoComplete`, /form-widgets/geo-complete),
// utilisé par cinq champs d'adresse des formulaires Exemple. Réglages Jotform repris : `placeholder`,
// `allowedCountry` (US, UK ou Worldwide) et `apiKey` (clé Google Maps du client). La valeur
// soumise reste celle de Jotform : UNE CHAÎNE, l'adresse formatée par Google
// (« 8 Bd du Port, 80000 Amiens, France ») ou le texte tapé par le répondant. Le payload Jotform
// (rawRequest) et les workflows n8n qui la découpent (parseAddress) ne changent donc pas.
//
// La clé Google est une clé PUBLIQUE DE NAVIGATEUR du client, portée par les réglages du composant
// (`googleMapsKey`) dans le schéma du formulaire : elle part au navigateur par construction, jamais
// dans le registre, jamais un secret de serveur. Le client la restreint côté Google (référents HTTP).
//
// Décision RGPD (sur le modèle des widgets carte et adresse) : le mode le plus sobre vient en
// premier. L'état initial est la SAISIE LIBRE de l'adresse, sans aucune requête tierce. Google
// (script Maps JavaScript + Places) ne se charge qu'après un consentement libre (deux boutons de
// même poids), refusable et retirable ; le choix vaut pour la page, n'est jamais mémorisé.
// Destinataires et transferts : docs/rgpd/widget-geocomplete-destinataires.md.

export const GEOCOMPLETE_TYPE = "geocomplete";

// Nom du widget Jotform porté (cfname) et adresse de son iframe.
export const JOTFORM_GEOCOMPLETE_CFNAME = "GeoComplete";
export const JOTFORM_GEOCOMPLETE_SRC = "/form-widgets/geo-complete";

// Valeurs du réglage Jotform « Allow search in US, UK or around WorldWide », gardées telles quelles.
export const GEOCOMPLETE_PAYS = ["Worldwide", "US", "UK"] as const;
export type GeoCompletePays = (typeof GEOCOMPLETE_PAYS)[number];

// Longueur maximale de la valeur (le value.schema du manifeste fait foi).
export const GEOCOMPLETE_MAX = 500;

export type GeoCompleteSettings = {
  placeholder: string;
  allowedCountry: GeoCompletePays;
  // Clé publique de navigateur Google Maps du client ; vide = saisie libre seule, jamais d'appel Google.
  googleMapsKey: string;
  // Lien vers la politique de confidentialité du site qui publie le formulaire (https uniquement).
  politiqueConfidentialiteUrl: string;
};

export const GEOCOMPLETE_DEFAULTS: GeoCompleteSettings = {
  placeholder: "",
  allowedCountry: "Worldwide",
  googleMapsKey: "",
  politiqueConfidentialiteUrl: "",
};

// Forme d'une clé d'API Google (« AIza » + 35 caractères). Tout autre texte (export Jotform masqué
// « REDACTED », clé tronquée) n'est pas une clé : le widget reste en saisie libre.
export const GOOGLE_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{35}$/;
export const estCleGoogle = (value: unknown): value is string => typeof value === "string" && GOOGLE_KEY_PATTERN.test(value.trim());

export const HTTPS_URL_PATTERN = /^https:\/\/[^\s]+$/i;

// Réglage Jotform `allowedCountry` → valeur du widget. Jotform le stocke dans la langue de l'éditeur
// (« Worldwide », « À l'échelle mondiale ») : tout ce qui n'est ni US ni UK vaut « Worldwide ».
export function normaliserPays(raw: unknown): GeoCompletePays {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (["us", "usa", "états-unis", "etats-unis", "united states"].includes(text)) return "US";
  if (["uk", "gb", "royaume-uni", "united kingdom"].includes(text)) return "UK";
  return "Worldwide";
}

// Codes région (CLDR, minuscules) passés à Google pour restreindre la recherche ; vide = monde entier.
export function codesRegion(pays: GeoCompletePays): string[] {
  if (pays === "US") return ["us"];
  if (pays === "UK") return ["gb"];
  return [];
}

// Réglages du composant (posés par l'import ou le builder dans le schéma publié), avec les défauts
// du manifeste. Une valeur invalide ne casse pas le rendu : elle retombe sur le défaut.
export function geoCompleteSettings(component: Record<string, unknown>): GeoCompleteSettings {
  const placeholder = typeof component.placeholder === "string" ? component.placeholder.trim().slice(0, 200) : "";
  const politique = typeof component.politiqueConfidentialiteUrl === "string" ? component.politiqueConfidentialiteUrl.trim() : "";
  return {
    placeholder,
    allowedCountry: normaliserPays(component.allowedCountry),
    googleMapsKey: estCleGoogle(component.googleMapsKey) ? component.googleMapsKey.trim() : "",
    politiqueConfidentialiteUrl: HTTPS_URL_PATTERN.test(politique) ? politique : "",
  };
}

// Caractères de contrôle (retours à la ligne compris) : une adresse tient sur une ligne, et la chaîne
// part telle quelle dans le payload Jotform.
const CONTROLES = /[\u0000-\u001f\u007f]+/g;

// Forme enregistrée : une ligne, espaces resserrés, bornée à GEOCOMPLETE_MAX ; vide → "".
export function serializeGeoCompleteValue(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return [...raw.replace(CONTROLES, " ").replace(/\s+/g, " ").trim()].slice(0, GEOCOMPLETE_MAX).join("").trim();
}

// --- Google Maps Platform (Places) ------------------------------------------------------------
//
// Le script Maps JavaScript est chargé avec la bibliothèque Places. Deux API coexistent chez Google :
//   - la nouvelle (AutocompleteSuggestion / Place.fetchFields), à activer sur la clé (« Places API
//     (New) ») ;
//   - l'ancienne (AutocompleteService / PlacesService.getDetails), celle du widget Jotform, encore
//     active sur les clés existantes.
// Le composant essaie la nouvelle puis, si elle échoue, bascule sur l'ancienne pour la page.
// Les deux renvoient l'adresse formatée (`formattedAddress` / `formatted_address`), celle que
// Jotform soumettait.

export function googlePlacesScriptUrl(key: string): string {
  return `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&libraries=places&language=fr&region=FR`;
}

// Saisie minimale avant une recherche, délai entre la frappe et la requête.
export const GEOCOMPLETE_SAISIE_MIN = 3;
export const GEOCOMPLETE_DEBOUNCE_MS = 300;
export const GEOCOMPLETE_LIMITE_SUGGESTIONS = 5;

// Suggestion affichée : un libellé, et de quoi obtenir l'adresse formatée au choix.
export type SuggestionGeo<Source = unknown> = { label: string; source: Source };

const texte = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { toString?: unknown }).toString === "function") {
    const s = String(value);
    return s === "[object Object]" ? "" : s;
  }
  return "";
};

// Réponse de AutocompleteSuggestion.fetchAutocompleteSuggestions → suggestions (placePrediction.text).
export function suggestionsNouvelleApi(response: unknown): SuggestionGeo[] {
  const list = (response as { suggestions?: unknown } | null)?.suggestions;
  if (!Array.isArray(list)) return [];
  const out: SuggestionGeo[] = [];
  for (const item of list) {
    const prediction = (item as { placePrediction?: unknown } | null)?.placePrediction;
    if (!prediction || typeof prediction !== "object") continue;
    const label = texte((prediction as { text?: unknown }).text).trim();
    if (label) out.push({ label, source: prediction });
  }
  return out.slice(0, GEOCOMPLETE_LIMITE_SUGGESTIONS);
}

// Prédictions de AutocompleteService.getPlacePredictions → suggestions (description, place_id).
export function suggestionsAncienneApi(predictions: unknown): SuggestionGeo<{ placeId: string }>[] {
  if (!Array.isArray(predictions)) return [];
  const out: SuggestionGeo<{ placeId: string }>[] = [];
  for (const prediction of predictions) {
    const { description, place_id: placeId } = (prediction ?? {}) as { description?: unknown; place_id?: unknown };
    if (typeof description === "string" && description.trim() && typeof placeId === "string" && placeId) {
      out.push({ label: description.trim(), source: { placeId } });
    }
  }
  return out.slice(0, GEOCOMPLETE_LIMITE_SUGGESTIONS);
}

// Adresse retenue au choix d'une suggestion : l'adresse formatée de Google si elle est connue
// (format attendu par n8n, avec le code postal), sinon le libellé de la suggestion.
export function adresseChoisie(formatee: unknown, label: string): string {
  return serializeGeoCompleteValue(typeof formatee === "string" && formatee.trim() ? formatee : label);
}

// --- Information des répondants et consentement ----------------------------------------------

export type GeoCompleteMode = "libre" | "google";

export const GEOCOMPLETE_CONSENTEMENT = {
  texte:
    "Ce champ peut proposer des adresses pendant la saisie grâce à Google (Google Maps Platform). L'activer transmet à Google (Google LLC, États-Unis) votre adresse IP, des informations techniques sur votre navigateur et le texte que vous tapez dans les champs d'adresse de cette page, à chaque recherche. Google peut aussi déposer ou lire des identifiants (cookies ou équivalents) sur votre appareil. Vous pouvez continuer sans Google : saisissez l'adresse complète vous-même, votre réponse n'en dépend pas. Votre choix vaut pour cette page seulement. Vous pouvez le retirer à tout moment, mais les identifiants déjà déposés par Google restent sur votre appareil jusqu'à ce que vous les supprimiez dans votre navigateur.",
  accepter: "Activer les suggestions Google",
  refuser: "Continuer sans Google",
} as const;

export const GEOCOMPLETE_RETRAIT_GOOGLE = "Retirer mon accord Google";
export const GEOCOMPLETE_POLITIQUE_LIBELLE = "Politique de confidentialité";

export function geoCompleteInformation(mode: GeoCompleteMode): string {
  if (mode === "google") {
    return "Suggestions Google actives : le texte tapé, votre adresse IP et des informations techniques sur votre navigateur sont transmis à Google (Google LLC, États-Unis), qui peut aussi déposer ou lire des identifiants sur votre appareil.";
  }
  return "Saisie libre : aucune donnée n'est transmise à un tiers.";
}
