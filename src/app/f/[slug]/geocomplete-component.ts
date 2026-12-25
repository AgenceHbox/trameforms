// Composant Formio « GeoComplete » (widget hbox.geocomplete, contrat ADR 0002) : portage du widget
// Jotform GeoComplete. Un seul champ texte « adresse complète » ; la valeur soumise est une CHAÎNE
// (adresse formatée par Google ou texte tapé), comme dans le rawRequest Jotform.
//
// Deux modes exclusifs, le plus sobre d'abord (même principe que les widgets carte et adresse,
// docs/rgpd/widget-geocomplete-destinataires.md) :
//   - libre (état INITIAL, et après un refus ou un retrait) : le répondant tape son adresse, AUCUNE
//     requête tierce ;
//   - google : suggestions Google Places pendant la frappe, seulement si le formulaire porte une clé
//     Google ET que le répondant a accepté (deux boutons de même poids). L'accord vaut pour tous les
//     champs GeoComplete de la page, se retire à tout moment et n'est jamais mémorisé.
// Choisir une suggestion pose l'adresse formatée de Google (« …, CP Ville, Pays »). Aucun stockage
// (ni cookie ni stockage local), aucune géolocalisation du navigateur. La logique sans DOM
// (réglages, formats, normalisation des réponses Google, textes) est dans src/lib/geocomplete.ts.
//
// Chargé côté navigateur uniquement, avec Formio. Styles : classes génériques déjà présentes dans
// form.css (tf-carte-*, tf-etab-list / tf-etab-item), comme le widget adresse.

import {
  GEOCOMPLETE_CONSENTEMENT,
  GEOCOMPLETE_DEBOUNCE_MS,
  GEOCOMPLETE_MAX,
  GEOCOMPLETE_POLITIQUE_LIBELLE,
  GEOCOMPLETE_RETRAIT_GOOGLE,
  GEOCOMPLETE_SAISIE_MIN,
  GEOCOMPLETE_TYPE,
  adresseChoisie,
  codesRegion,
  geoCompleteInformation,
  geoCompleteSettings,
  googlePlacesScriptUrl,
  serializeGeoCompleteValue,
  suggestionsAncienneApi,
  suggestionsNouvelleApi,
  type GeoCompleteMode,
  type GeoCompleteSettings,
  type SuggestionGeo,
} from "@/lib/geocomplete";
import { googleMapsDecision, googleMapsEstPropose } from "@/lib/carte";
import { creerGestionnaireGoogle, type GestionnaireGoogle } from "./carte-component";

type Flags = Record<string, unknown>;

// Surface de la classe Field de Formio utilisée ici (Formio ne publie pas de types précis).
type FieldInstance = {
  component: { key: string; label?: string } & Record<string, unknown>;
  id: string;
  dataValue: unknown;
  disabled: boolean;
  refs: Record<string, unknown>;
  loadRefs: (element: HTMLElement, refs: Record<string, string>) => void;
  addEventListener: (target: EventTarget, type: string, handler: (event: Event) => void) => void;
  updateValue: (value: unknown, flags?: Flags) => boolean;
  render(content?: string): string;
  attach(element: HTMLElement): unknown;
  detach(): unknown;
  setValue(value: unknown, flags?: Flags): boolean;
};
type FieldClass = (new (...args: unknown[]) => FieldInstance) & {
  schema: (...extend: object[]) => object;
};
type FormioComponents = {
  components: Record<string, unknown>;
  addComponent: (name: string, component: unknown) => void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const bouton = (className: string, text: string) => {
  const node = el("button", className, text);
  node.type = "button";
  return node;
};

// --- Google Places (chargé à la demande, jamais typé par le dépôt) ------------------------------

type PlacePrediction = { toPlace: () => { fetchFields: (request: { fields: string[] }) => Promise<unknown>; formattedAddress?: string } };
type LegacyPrediction = { placeId: string };
export type PlacesLibrary = {
  AutocompleteSessionToken?: new () => unknown;
  AutocompleteSuggestion?: { fetchAutocompleteSuggestions: (request: Record<string, unknown>) => Promise<unknown> };
  AutocompleteService?: new () => {
    getPlacePredictions: (request: Record<string, unknown>, callback: (predictions: unknown, status: string) => void) => void;
  };
  PlacesService?: new (attribution: HTMLElement) => {
    getDetails: (
      request: Record<string, unknown>,
      callback: (place: { formatted_address?: string } | null, status: string) => void,
    ) => void;
  };
};
type GoogleScope = { maps?: { importLibrary?: (name: string) => Promise<unknown>; places?: PlacesLibrary } };

const placesLoaders = new Map<string, Promise<PlacesLibrary>>();
// La nouvelle API Places a échoué sur cette page (non activée sur la clé) : l'ancienne prend le relais.
let placesAncienneApi = false;

// Un seul script Google par clé et par page ; hôtes déclarés dans le manifeste du widget. Si Google
// Maps est déjà chargé (widget carte), la bibliothèque Places est importée sans second script.
function loadPlaces(key: string): Promise<PlacesLibrary> {
  const existing = placesLoaders.get(key);
  if (existing) return existing;
  const promise = new Promise<PlacesLibrary>((resolve, reject) => {
    const scope = window as unknown as Record<string, unknown> & { google?: GoogleScope };
    const viaImport = () => {
      const importLibrary = scope.google?.maps?.importLibrary;
      if (importLibrary) {
        importLibrary("places").then((library) => resolve(library as PlacesLibrary), reject);
      } else if (scope.google?.maps?.places) {
        resolve(scope.google.maps.places);
      } else {
        reject(new Error("Google Places indisponible"));
      }
    };
    if (scope.google?.maps) {
      viaImport();
      return;
    }
    const callback = `__tfGeoCompleteReady${placesLoaders.size}`;
    scope[callback] = () => {
      delete scope[callback];
      viaImport();
    };
    const script = document.createElement("script");
    script.src = `${googlePlacesScriptUrl(key)}&loading=async&callback=${callback}`;
    script.async = true;
    script.onerror = () => {
      delete scope[callback];
      reject(new Error("Chargement de Google Places impossible"));
    };
    document.head.appendChild(script);
  });
  // Un échec de chargement n'est pas mis en cache : un nouvel accord peut réessayer.
  promise.catch(() => placesLoaders.delete(key));
  placesLoaders.set(key, promise);
  return promise;
}

// Gestionnaire du choix Google des champs GeoComplete de la page montée. Il est DISTINCT de celui des
// cartes : l'accord donné pour une carte ne couvre pas l'envoi du texte tapé, et inversement. Un
// gestionnaire neuf est créé à chaque enregistrement (un montage de formulaire), donc le choix ne
// fuit pas vers le formulaire suivant.
let gestionnaireActif: GestionnaireGoogle | undefined;

// `type` : type Formio d'une version précise du widget (pinning.ts, ex. geocomplete__1_0_0).
export function registerGeoCompleteComponent(Components: FormioComponents, type: string = GEOCOMPLETE_TYPE) {
  gestionnaireActif = creerGestionnaireGoogle();
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class GeoCompleteComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: GEOCOMPLETE_TYPE, label: "Adresse complète", key: "adresse", input: true }, ...extend);
    }

    get defaultSchema() {
      return GeoCompleteComponent.schema();
    }

    get emptyValue() {
      return "";
    }

    // `declare` : aucun initialiseur émis, Formio appelle déjà des méthodes dans son constructeur.
    declare private ui: ReturnType<GeoCompleteComponent["buildUi"]> | undefined;
    declare private settings: GeoCompleteSettings;
    declare private mode: GeoCompleteMode;
    declare private gestionnaire: GestionnaireGoogle;
    declare private places: PlacesLibrary | undefined;
    declare private jeton: unknown;
    declare private searchTimer: ReturnType<typeof setTimeout> | undefined;
    // Numéro de vie du mode Google : toute réponse arrivée après un retrait, un démontage ou une
    // recherche plus récente porte un numéro périmé et est ignorée.
    declare private googleSession: number;
    declare private requete: number;

    render() {
      return super.render(`<div ref="tfGeoComplete" class="tf-carte"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfGeoComplete: "single" });
      const host = this.refs.tfGeoComplete as HTMLElement | undefined;
      if (host) {
        this.gestionnaire = gestionnaireActif ?? creerGestionnaireGoogle();
        this.settings = geoCompleteSettings(this.component);
        this.googleSession = 0;
        this.requete = 0;
        this.mode = "libre";
        this.ui = this.buildUi(host);
        this.syncChoixGoogle();
        this.showValue();
        this.gestionnaire.inscrire(this);
      }
      return super.attach(element);
    }

    detach() {
      this.gestionnaire?.desinscrire(this);
      clearTimeout(this.searchTimer);
      this.googleSession += 1;
      this.ui = undefined;
      return super.detach();
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.showValue();
      return changed;
    }

    focus() {
      this.ui?.input.focus();
    }

    // Appelé par le gestionnaire quand le choix Google de la page change.
    syncChoixGoogle() {
      this.setMode(this.offreGoogle() && googleMapsDecision(this.gestionnaire.choix()) === "charger" ? "google" : "libre");
    }

    // Google n'est proposé que si le formulaire porte une clé Google valide.
    private offreGoogle() {
      return this.settings.googleMapsKey !== "";
    }

    private buildUi(host: HTMLElement) {
      host.replaceChildren();

      const input = el("input", "tf-carte-input");
      input.type = "text";
      input.maxLength = GEOCOMPLETE_MAX;
      input.autocomplete = "street-address";
      if (this.settings.placeholder) input.placeholder = this.settings.placeholder;
      input.setAttribute("aria-label", String(this.component.label ?? "Adresse complète"));

      const status = el("p", "tf-carte-status");
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      const resultats = el("ul", "tf-etab-list");
      resultats.setAttribute("aria-label", "Adresses proposées par Google");

      // Consentement Google : l'information, puis deux boutons de même poids (même classe).
      const consent = el("div", "tf-carte-consent");
      consent.hidden = true;
      consent.setAttribute("role", "group");
      consent.setAttribute("aria-label", "Suggestions d'adresse Google");
      const accepter = bouton("tf-carte-choix", GEOCOMPLETE_CONSENTEMENT.accepter);
      const refuser = bouton("tf-carte-choix", GEOCOMPLETE_CONSENTEMENT.refuser);
      const choix = el("div", "tf-carte-choix-ligne");
      choix.append(accepter, refuser);
      consent.append(el("p", undefined, GEOCOMPLETE_CONSENTEMENT.texte), this.lienPolitique(), choix);

      const retirer = bouton("tf-carte-retirer", GEOCOMPLETE_RETRAIT_GOOGLE);
      retirer.hidden = true;
      const information = el("p", "tf-carte-information", geoCompleteInformation("libre"));
      information.hidden = !this.offreGoogle();

      host.append(input, resultats, status, consent, retirer, information);

      this.addEventListener(input, "input", () => this.onSaisie());
      this.addEventListener(input, "keydown", (event) => this.onKeyDown(event as KeyboardEvent));
      this.addEventListener(accepter, "click", () => this.decideGoogle(true));
      this.addEventListener(refuser, "click", () => this.decideGoogle(false));
      // Le retrait vaut pour toute la page : tous les champs GeoComplete repassent en saisie libre.
      this.addEventListener(retirer, "click", () => {
        this.gestionnaire.choisir("retire");
        this.focus();
      });

      return { input, resultats, status, consent, accepter, refuser, retirer, information };
    }

    private lienPolitique() {
      const lien = el("a", "tf-carte-politique", GEOCOMPLETE_POLITIQUE_LIBELLE);
      lien.href = this.settings.politiqueConfidentialiteUrl;
      lien.target = "_blank";
      lien.rel = "noopener noreferrer";
      lien.hidden = !this.settings.politiqueConfidentialiteUrl;
      return lien;
    }

    private decideGoogle(accepte: boolean) {
      this.gestionnaire.choisir(accepte ? "accepte" : "refus");
      this.focus();
    }

    // Bascule de mode. Quitter Google = plus aucun appel : recherche en vol invalidée, suggestions
    // retirées. La valeur déjà saisie n'est pas perdue.
    private setMode(mode: GeoCompleteMode) {
      const ui = this.ui;
      if (!ui) return;
      const cible: GeoCompleteMode = mode === "google" && this.offreGoogle() ? "google" : "libre";
      if (this.mode === "google" && cible !== "google") {
        this.googleSession += 1;
        clearTimeout(this.searchTimer);
        this.jeton = undefined;
        ui.resultats.replaceChildren();
        this.setStatus("");
      }
      const entre = this.mode !== "google" && cible === "google";
      this.mode = cible;
      ui.consent.hidden = !(cible === "libre" && this.offreGoogle() && googleMapsEstPropose(this.gestionnaire.choix()));
      ui.retirer.hidden = cible !== "google";
      ui.information.textContent = geoCompleteInformation(cible);
      if (entre) this.chargerGoogle();
      this.syncDisabled();
    }

    // Charge Google Places (après l'accord seulement). Un échec laisse la saisie libre utilisable.
    private chargerGoogle() {
      const session = this.googleSession;
      loadPlaces(this.settings.googleMapsKey)
        .then((places) => {
          if (session !== this.googleSession || this.mode !== "google") return;
          this.places = places;
        })
        .catch(() => {
          if (session !== this.googleSession || this.mode !== "google") return;
          this.setStatus("Suggestions Google indisponibles. Vous pouvez saisir l'adresse vous-même.", true);
        });
    }

    private showValue() {
      const ui = this.ui;
      if (!ui) return;
      if (document.activeElement !== ui.input) ui.input.value = typeof this.dataValue === "string" ? this.dataValue : "";
      this.syncDisabled();
    }

    private syncDisabled() {
      const ui = this.ui;
      if (!ui) return;
      for (const node of [ui.input, ui.accepter, ui.refuser, ui.retirer]) node.disabled = this.disabled;
    }

    // Saisie libre : la valeur suit le texte tapé (comme le champ Jotform) ; en mode Google, une
    // recherche est programmée après un court délai.
    private onSaisie() {
      const ui = this.ui!;
      this.updateValue(serializeGeoCompleteValue(ui.input.value), { modified: true });
      if (this.mode !== "google") return;
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => void this.rechercher(), GEOCOMPLETE_DEBOUNCE_MS);
    }

    private onKeyDown(event: KeyboardEvent) {
      const ui = this.ui!;
      if (event.key === "ArrowDown") {
        const premier = ui.resultats.querySelector?.("button");
        if (premier) {
          event.preventDefault();
          premier.focus();
        }
      } else if (event.key === "Escape") {
        ui.resultats.replaceChildren();
      }
    }

    private async rechercher() {
      const ui = this.ui;
      if (!ui || this.mode !== "google") return;
      const query = ui.input.value.trim();
      const numero = ++this.requete;
      const session = this.googleSession;
      const perimee = () => session !== this.googleSession || numero !== this.requete || this.mode !== "google" || !this.ui;
      if (query.length < GEOCOMPLETE_SAISIE_MIN) {
        ui.resultats.replaceChildren();
        this.setStatus("");
        return;
      }
      try {
        const places = this.places ?? (await loadPlaces(this.settings.googleMapsKey));
        if (perimee()) return;
        this.places = places;
        const suggestions = await this.suggestions(places, query);
        if (perimee()) return;
        ui.resultats.replaceChildren(...suggestions.map((suggestion) => this.resultItem(suggestion)));
        this.setStatus(suggestions.length === 0 ? "Aucune adresse proposée : vous pouvez saisir l'adresse complète vous-même." : "");
      } catch {
        if (perimee()) return;
        ui.resultats.replaceChildren();
        this.setStatus("Suggestions Google indisponibles. Vous pouvez saisir l'adresse vous-même.", true);
      }
    }

    // Nouvelle API Places d'abord ; si elle échoue (non activée sur la clé), l'ancienne pour la page.
    private async suggestions(places: PlacesLibrary, query: string): Promise<SuggestionGeo[]> {
      const regions = codesRegion(this.settings.allowedCountry);
      if (this.jeton === undefined && places.AutocompleteSessionToken) this.jeton = new places.AutocompleteSessionToken();
      if (!placesAncienneApi && places.AutocompleteSuggestion) {
        try {
          const response = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: query,
            language: "fr",
            ...(this.jeton !== undefined ? { sessionToken: this.jeton } : {}),
            ...(regions.length > 0 ? { includedRegionCodes: regions } : {}),
          });
          return suggestionsNouvelleApi(response);
        } catch (error) {
          if (!places.AutocompleteService) throw error;
          placesAncienneApi = true;
        }
      }
      const Service = places.AutocompleteService;
      if (!Service) throw new Error("Google Places indisponible");
      return new Promise((resolve, reject) => {
        new Service().getPlacePredictions(
          {
            input: query,
            language: "fr",
            ...(this.jeton !== undefined ? { sessionToken: this.jeton } : {}),
            ...(regions.length > 0 ? { componentRestrictions: { country: regions } } : {}),
          },
          (predictions, status) => {
            if (status === "OK") resolve(suggestionsAncienneApi(predictions));
            else if (status === "ZERO_RESULTS") resolve([]);
            else reject(new Error(`Google Places : ${status}`));
          },
        );
      });
    }

    private resultItem(suggestion: SuggestionGeo) {
      const item = el("li");
      const button = el("button", "tf-etab-item");
      button.type = "button";
      button.append(el("span", "tf-etab-item-name", suggestion.label));
      this.addEventListener(button, "click", () => void this.choisir(suggestion));
      item.append(button);
      return item;
    }

    // Adresse formatée de la suggestion choisie (celle que Jotform soumettait) ; au mieux.
    private async adresseFormatee(suggestion: SuggestionGeo): Promise<unknown> {
      const places = this.places;
      const source = suggestion.source as Partial<PlacePrediction & LegacyPrediction>;
      if (typeof source.toPlace === "function") {
        const place = source.toPlace();
        await place.fetchFields({ fields: ["formattedAddress"] });
        return place.formattedAddress;
      }
      const Service = places?.PlacesService;
      if (typeof source.placeId === "string" && Service) {
        return new Promise((resolve) => {
          new Service(document.createElement("div")).getDetails(
            { placeId: source.placeId, fields: ["formatted_address"], ...(this.jeton !== undefined ? { sessionToken: this.jeton } : {}) },
            (place, status) => resolve(status === "OK" ? place?.formatted_address : undefined),
          );
        });
      }
      return undefined;
    }

    private async choisir(suggestion: SuggestionGeo) {
      const session = this.googleSession;
      let formatee: unknown;
      try {
        formatee = await this.adresseFormatee(suggestion);
      } catch {
        formatee = undefined;
      }
      // Accord retiré (ou champ démonté) entre-temps : rien n'est posé depuis Google.
      if (session !== this.googleSession || !this.ui) return;
      const value = adresseChoisie(formatee, suggestion.label);
      // Une sélection clôt la session de facturation Google : la prochaine recherche en ouvre une.
      this.jeton = undefined;
      this.requete += 1;
      this.updateValue(value, { modified: true });
      this.ui.input.value = value;
      this.ui.resultats.replaceChildren();
      this.setStatus("Adresse sélectionnée.");
      this.focus();
    }

    private setStatus(message: string, erreur = false) {
      const ui = this.ui;
      if (!ui) return;
      ui.status.textContent = message;
      ui.status.classList.toggle("tf-carte-error", erreur);
    }
  }

  Components.addComponent(type, GeoCompleteComponent);
}
