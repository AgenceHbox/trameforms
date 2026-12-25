// Composant Formio « Carte » (widget hbox.carte, contrat ADR 0002) : le visiteur choisit un point et
// la valeur { lat, lng, adresse? } part dans la soumission.
//
// Trois modes exclusifs, le plus sobre d'abord (avis h-box.rgpd du 2026-12-03,
// docs/rgpd/widget-carte-destinataires.md) :
//   - manuel (état INITIAL, et après un refus ou un retrait) : saisie des coordonnées, AUCUNE requête
//     tierce ;
//   - osm : carte OpenStreetMap, chargée seulement par le bouton d'activation, qui suit une
//     information visible ;
//   - google : Google Maps (si le client a choisi ce fournisseur et donné sa clé), chargé seulement
//     après un consentement libre — deux boutons de même poids — et retirable à tout moment ; un
//     refus ou un retrait arrête tout appel Google sur la page.
// L'adresse d'un point n'est JAMAIS demandée automatiquement : bouton « Rechercher l'adresse »
// (action explicite ; une requête par seconde au plus côté OpenStreetMap) ou saisie manuelle.
// Aucun stockage (ni cookie ni stockage local), aucune géolocalisation du navigateur. La logique
// sans DOM (projection, formats, URLs, clavier, textes d'information) est dans src/lib/carte.ts.
//
// Chargé côté navigateur uniquement, avec Formio.

import {
  CARTE_AIDE_CLAVIER,
  CARTE_CENTRE_DEFAUT,
  CARTE_POLITIQUE_LIBELLE,
  CARTE_RECHERCHER_ADRESSE,
  CARTE_RETOUR_MANUEL,
  CARTE_RETRAIT_GOOGLE,
  CARTE_TYPE,
  GOOGLE_CONSENTEMENT,
  OSM_ACTIVATION_BOUTON,
  OSM_ATTRIBUTION,
  OSM_COPYRIGHT_URL,
  TILE_SIZE,
  ZOOM_MAX,
  ZOOM_MIN,
  carteInformation,
  carteKeyAction,
  carteSettings,
  clampMercatorLat,
  creerLimiteurNominatim,
  estTouchePlacement,
  googleMapsDecision,
  googleMapsEstPropose,
  googleMapsScriptUrl,
  nominatimReverseUrl,
  osmTileUrl,
  parseCarteValue,
  projectToPixels,
  serializeCarteValue,
  unprojectPixels,
  wrapLon,
  type CarteMode,
  type CarteSettings,
  type CarteValue,
  type GoogleMapsChoix,
} from "@/lib/carte";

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

// Surface minimale de l'API Google Maps utilisée ici (chargée à la demande, jamais typée par le dépôt).
type GoogleLatLng = { lat: () => number; lng: () => number };
type GoogleMap = {
  addListener: (event: string, handler: (event: { latLng: GoogleLatLng }) => void) => void;
  getCenter: () => GoogleLatLng;
  panTo: (center: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
};
type GoogleMarker = { setPosition: (position: { lat: number; lng: number } | null) => void };
type GoogleGeocoder = {
  geocode: (
    request: { location: { lat: number; lng: number } },
    callback: (results: { formatted_address?: string }[] | null, status: string) => void,
  ) => void;
};
type GoogleNamespace = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  Marker: new (options: Record<string, unknown>) => GoogleMarker;
  Geocoder: new () => GoogleGeocoder;
};

const googleLoaders = new Map<string, Promise<GoogleNamespace>>();

// Une carte vivante d'une page : elle sait se resynchroniser quand le choix Google de la page change.
type CarteVivante = { syncChoixGoogle(): void };

// Gestionnaire du choix Google Maps, BORNÉ AU CYCLE DE VIE d'un formulaire affiché (une page).
// FormRenderer en crée un à chaque montage et le partage avec toutes les cartes de cette page ;
// il est réinitialisé au démontage. Le choix vaut pour la page, n'est jamais mémorisé (ni cookie
// ni stockage local) et ne doit pas fuiter vers le formulaire suivant (navigation /f/A → /f/B).
//
// Il remplace l'ancien état de module (`googleChoix` + `cartesVivantes`), qui survivait à la
// navigation sans frontière de cycle de vie claire : deux montages simultanés (deux formulaires,
// double montage du mode strict) partageaient le même choix et se le volaient à la réinitialisation.
export type GestionnaireGoogle = {
  // Choix courant de la page (undefined = pas encore choisi).
  choix: () => GoogleMapsChoix | undefined;
  // Pose un choix (accepte, refus ou retire) et resynchronise toutes les cartes vivantes de la page.
  choisir: (choix: GoogleMapsChoix) => void;
  // Ressynchronise toutes les cartes vivantes sur le choix courant.
  syncChoixGoogle: () => void;
  inscrire: (carte: CarteVivante) => void;
  desinscrire: (carte: CarteVivante) => void;
  // Changement/démontage de formulaire : le choix est remis à zéro et les cartes oubliées.
  reinitialiser: () => void;
};

export function creerGestionnaireGoogle(): GestionnaireGoogle {
  let choix: GoogleMapsChoix | undefined;
  const cartes = new Set<CarteVivante>();
  // Après un accord, un refus ou un retrait Google, chaque carte vivante se resynchronise : les
  // cartes Google reviennent au manuel (démontage, géocodages et rappels en vol invalidés par le
  // numéro de vie), les cartes en attente suivent l'accord ou masquent l'offre. OpenStreetMap n'est
  // pas concerné (choix par carte, indépendant de Google).
  const syncChoixGoogle = () => {
    for (const carte of [...cartes]) carte.syncChoixGoogle();
  };
  return {
    choix: () => choix,
    choisir(nouveau) {
      choix = nouveau;
      syncChoixGoogle();
    },
    syncChoixGoogle,
    inscrire: (carte) => {
      cartes.add(carte);
    },
    desinscrire: (carte) => {
      cartes.delete(carte);
    },
    reinitialiser: () => {
      choix = undefined;
      cartes.clear();
    },
  };
}

// Gestionnaire de la page actuellement montée, posé par `registerCarteComponent` à l'enregistrement
// (FormRenderer transmet celui de son montage) et lu par chaque carte à l'attach(). La classe est
// enregistrée une seule fois par Formio ; ce pointeur est le canal par lequel le gestionnaire du
// montage courant atteint les instances. `undefined` tant qu'aucun montage n'a eu lieu.
let gestionnaireActif: GestionnaireGoogle | undefined;

// Une requête Nominatim par seconde au plus, sur la page.
const limiteurNominatim = creerLimiteurNominatim();

// Une recherche d'adresse qui ne répond pas est abandonnée après ce délai.
const RECHERCHE_ADRESSE_DELAI_MS = 10_000;

// Un seul script Google Maps par clé et par page ; hôte déclaré dans le manifeste du widget.
function loadGoogleMaps(key: string): Promise<GoogleNamespace> {
  const existing = googleLoaders.get(key);
  if (existing) return existing;
  const promise = new Promise<GoogleNamespace>((resolve, reject) => {
    const scope = window as unknown as Record<string, unknown> & { google?: GoogleNamespace };
    const callback = `__tfGoogleMapsReady${googleLoaders.size}`;
    scope[callback] = () => {
      delete scope[callback];
      if (scope.google) resolve(scope.google);
      else reject(new Error("Google Maps indisponible"));
    };
    const script = document.createElement("script");
    script.src = `${googleMapsScriptUrl(key)}&loading=async&callback=${callback}`;
    script.async = true;
    script.onerror = () => {
      delete scope[callback];
      reject(new Error("Chargement de Google Maps impossible"));
    };
    document.head.appendChild(script);
  });
  googleLoaders.set(key, promise);
  return promise;
}

// Attend `ms`, sauf si la demande est annulée entre-temps (rejet).
function attendre(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const annuler = () => {
      clearTimeout(minuteur);
      reject(new Error("AbortError"));
    };
    const minuteur = setTimeout(() => {
      signal.removeEventListener("abort", annuler);
      resolve();
    }, ms);
    if (signal.aborted) annuler();
    else signal.addEventListener("abort", annuler, { once: true });
  });
}

// `type` : type Formio d'une version précise du widget (pinning.ts, ex. carte__1_0_0).
// `gestionnaire` : le choix Google de la page montée, partagé par toutes ses cartes ; sans lui
// (usage autonome ou test), un gestionnaire neuf est créé. Il est posé AVANT le garde de
// réenregistrement : le composant n'est enregistré qu'une fois, mais chaque montage apporte son
// propre gestionnaire, que les prochaines cartes doivent lire à l'attach().
export function registerCarteComponent(
  Components: FormioComponents,
  type: string = CARTE_TYPE,
  gestionnaire: GestionnaireGoogle = creerGestionnaireGoogle(),
) {
  gestionnaireActif = gestionnaire;
  if (Components.components[type]) return;
  const Field = Components.components.field as FieldClass;

  class CarteComponent extends Field {
    static schema(...extend: object[]) {
      return Field.schema({ type: CARTE_TYPE, label: "Point sur la carte", key: "carte", input: true }, ...extend);
    }

    get defaultSchema() {
      return CarteComponent.schema();
    }

    get emptyValue() {
      return null;
    }

    // État d'affichage, recréé à chaque rendu (Formio redessine l'étape à chaque navigation).
    // `declare` : aucun initialiseur émis, Formio appelle déjà des méthodes dans son constructeur.
    declare private ui: ReturnType<CarteComponent["buildUi"]> | undefined;
    declare private settings: CarteSettings;
    declare private mode: CarteMode;
    declare private center: { lat: number; lng: number };
    declare private zoom: number;
    declare private drag: { x: number; y: number; moved: number } | undefined;
    declare private reverseRequest: AbortController | undefined;
    declare private googleMap: GoogleMap | undefined;
    declare private googleMarker: GoogleMarker | undefined;
    // Gestionnaire du choix Google de la page : posé à l'attach(), partagé par toutes ses cartes.
    declare private gestionnaire: GestionnaireGoogle;
    // Numéro de vie de la Google Map de cette instance : un chargement ou un rappel de géocodage
    // arrivé après un retrait (ou un démontage) porte un numéro périmé et est ignoré.
    declare private googleSession: number;

    render() {
      return super.render(`<div ref="tfCarte" class="tf-carte"></div>`);
    }

    attach(element: HTMLElement) {
      this.loadRefs(element, { tfCarte: "single" });
      const host = this.refs.tfCarte as HTMLElement | undefined;
      if (host) {
        // Le gestionnaire de la page courante (posé à l'enregistrement) ; défensif : sans
        // enregistrement préalable, un gestionnaire neuf (usage autonome).
        this.gestionnaire = gestionnaireActif ?? creerGestionnaireGoogle();
        this.settings = carteSettings(this.component);
        this.zoom = this.settings.zoom;
        this.center = parseCarteValue(this.dataValue) ?? CARTE_CENTRE_DEFAUT;
        this.googleSession = 0;
        this.ui = this.buildUi(host);
        // État initial : la saisie manuelle, sans requête tierce — sauf si l'accord Google a déjà
        // été donné librement sur cette page (deuxième carte, étape suivante d'un assistant).
        this.setMode(this.offreGoogle() && googleMapsDecision(this.gestionnaire.choix()) === "charger" ? "google" : "manuel");
        this.showValue();
        this.gestionnaire.inscrire(this);
      }
      return super.attach(element);
    }

    detach() {
      this.gestionnaire?.desinscrire(this);
      this.reverseRequest?.abort();
      this.reverseRequest = undefined;
      this.drag = undefined;
      this.googleSession += 1;
      this.googleMap = undefined;
      this.googleMarker = undefined;
      this.ui = undefined;
      return super.detach();
    }

    setValue(value: unknown, flags: Flags = {}) {
      const changed = super.setValue(value, flags);
      this.showValue();
      return changed;
    }

    // Point d'arrivée du focus demandé par Formio (lien d'erreur) : le premier champ du mode actif.
    focus() {
      const ui = this.ui;
      if (!ui) return;
      if (this.mode === "google") ui.google.focus();
      else if (this.mode === "osm") ui.viewport.focus();
      else ui.lat.focus();
    }

    // Google Maps n'est proposé que si le client l'a choisi ET renseigné sa clé.
    private offreGoogle() {
      return this.settings.provider === "google" && this.settings.googleMapsKey !== "";
    }

    private buildUi(host: HTMLElement) {
      host.replaceChildren();

      // Consentement Google Maps : l'information, puis deux boutons de même poids (même classe).
      const consent = el("div", "tf-carte-consent");
      consent.hidden = true;
      consent.setAttribute("role", "group");
      consent.setAttribute("aria-label", "Choix de la carte Google Maps");
      const consentText = el("p", undefined, GOOGLE_CONSENTEMENT.texte);
      const accepter = bouton("tf-carte-choix", GOOGLE_CONSENTEMENT.accepter);
      const refuser = bouton("tf-carte-choix", GOOGLE_CONSENTEMENT.refuser);
      const choix = el("div", "tf-carte-choix-ligne");
      choix.append(accepter, refuser);
      consent.append(consentText, this.lienPolitique(), choix);

      const toolbar = el("div", "tf-carte-toolbar");
      const zoomOut = bouton("tf-carte-zoom", "−");
      zoomOut.setAttribute("aria-label", "Zoom arrière");
      const zoomIn = bouton("tf-carte-zoom", "+");
      zoomIn.setAttribute("aria-label", "Zoom avant");
      toolbar.append(zoomOut, zoomIn);

      const viewport = el("div", "tf-carte-viewport");
      viewport.tabIndex = 0;
      viewport.setAttribute("role", "application");
      viewport.setAttribute("aria-label", CARTE_AIDE_CLAVIER);
      // Couche OpenStreetMap : tuiles, marqueur, attribution.
      const osm = el("div", "tf-carte-osm");
      const tiles = el("div", "tf-carte-tiles");
      const marker = el("div", "tf-carte-marker");
      marker.hidden = true;
      const attribution = el("p", "tf-carte-attribution");
      const credit = el("a", undefined, OSM_ATTRIBUTION);
      credit.href = OSM_COPYRIGHT_URL;
      credit.target = "_blank";
      credit.rel = "noopener noreferrer";
      attribution.append(credit);
      osm.append(tiles, marker, attribution);
      // Couche Google Maps : la Google Map y est créée après le consentement ; c'est elle qui reçoit
      // les flèches et le zoom clavier de Google.
      const google = el("div", "tf-carte-google");
      // Viseur : le point qu'Entrée ou Espace place au clavier (visible au focus clavier).
      const viseur = el("div", "tf-carte-viseur");
      viseur.setAttribute("aria-hidden", "true");
      viewport.append(google, osm, viseur);

      // Activation d'OpenStreetMap : l'information PRÉCÈDE le bouton et est visible avant tout appel.
      const activation = el("div", "tf-carte-activation");
      const activationText = el("p", "tf-carte-information", carteInformation("osm"));
      const activerOsm = bouton("tf-carte-choix", OSM_ACTIVATION_BOUTON);
      activation.append(activationText, this.lienPolitique(), activerOsm);

      // Retour au mode manuel depuis une carte ; sous Google, c'est le retrait de l'accord.
      const retour = bouton("tf-carte-retirer", CARTE_RETOUR_MANUEL);
      retour.hidden = true;

      // Saisie manuelle : aucune requête.
      const manuel = el("div", "tf-carte-manuel");
      const lat = el("input", "tf-carte-input");
      lat.type = "number";
      lat.inputMode = "decimal";
      lat.min = "-90";
      lat.max = "90";
      lat.step = "any";
      const lng = el("input", "tf-carte-input");
      lng.type = "number";
      lng.inputMode = "decimal";
      lng.min = "-180";
      lng.max = "180";
      lng.step = "any";
      manuel.append(this.champ("Latitude", lat), this.champ("Longitude", lng));

      // Adresse : saisie manuelle, ou recherche demandée explicitement (carte active, point choisi).
      const adresse = el("input", "tf-carte-input");
      adresse.type = "text";
      adresse.maxLength = 500;
      adresse.autocomplete = "off";
      const chercher = bouton("tf-carte-choix", CARTE_RECHERCHER_ADRESSE);
      chercher.hidden = true;
      const adresseLigne = el("div", "tf-carte-adresse-ligne");
      adresseLigne.append(this.champ("Adresse (facultatif)", adresse), chercher);

      const information = el("p", "tf-carte-information", carteInformation("manuel"));
      const valueLine = el("p", "tf-carte-value");
      valueLine.setAttribute("role", "status");
      valueLine.setAttribute("aria-live", "polite");
      const retirer = bouton("tf-carte-retirer", "Retirer le point");
      retirer.hidden = true;
      const status = el("p", "tf-carte-status");
      status.setAttribute("role", "status");

      host.append(consent, toolbar, viewport, retour, activation, manuel, adresseLigne, information, valueLine, retirer, status);

      this.addEventListener(accepter, "click", () => this.decideGoogle(true));
      this.addEventListener(refuser, "click", () => this.decideGoogle(false));
      this.addEventListener(activerOsm, "click", () => this.setMode("osm"));
      this.addEventListener(retour, "click", () => {
        // Sous Google, ce bouton est le RETRAIT de l'accord : il vaut pour toute la page. Toutes
        // les cartes encore en Google Maps sont démontées (plus aucun appel, géocodages invalidés)
        // et l'offre ne se représente nulle part. Sous OpenStreetMap, il ne concerne que cette carte.
        if (this.mode === "google") {
          this.gestionnaire.choisir("retire");
        } else {
          this.setMode("manuel");
        }
      });
      this.addEventListener(chercher, "click", () => {
        const value = parseCarteValue(this.dataValue);
        if (value) this.reverseGeocode(value);
      });

      this.addEventListener(zoomIn, "click", () => this.setZoom(this.zoom + 1));
      this.addEventListener(zoomOut, "click", () => this.setZoom(this.zoom - 1));
      this.addEventListener(retirer, "click", () => {
        this.poser(null);
        this.focus();
      });

      this.addEventListener(lat, "input", () => this.onManuel());
      this.addEventListener(lng, "input", () => this.onManuel());
      this.addEventListener(adresse, "input", () => this.onAdresse());

      this.addEventListener(viewport, "pointerdown", (event) => this.onPointerDown(event as PointerEvent));
      this.addEventListener(viewport, "pointermove", (event) => this.onPointerMove(event as PointerEvent));
      this.addEventListener(viewport, "pointerup", (event) => this.onPointerUp(event as PointerEvent));
      this.addEventListener(viewport, "pointercancel", () => {
        this.drag = undefined;
      });
      this.addEventListener(viewport, "keydown", (event) => this.onKeyDown(event as KeyboardEvent));

      return {
        consent,
        accepter,
        refuser,
        toolbar,
        zoomOut,
        zoomIn,
        viewport,
        osm,
        tiles,
        marker,
        google,
        viseur,
        activation,
        activerOsm,
        retour,
        manuel,
        lat,
        lng,
        adresse,
        chercher,
        information,
        valueLine,
        retirer,
        status,
      };
    }

    // Champ et son libellé (le libellé enveloppe le champ : nom accessible sans identifiant).
    private champ(label: string, input: HTMLInputElement) {
      const enveloppe = el("label", "tf-carte-champ");
      enveloppe.append(el("span", "tf-carte-champ-label", label), input);
      return enveloppe;
    }

    // Lien vers la politique de confidentialité du site qui publie le formulaire (s'il est renseigné).
    private lienPolitique() {
      const lien = el("a", "tf-carte-politique", CARTE_POLITIQUE_LIBELLE);
      lien.href = this.settings.politiqueConfidentialiteUrl;
      lien.target = "_blank";
      lien.rel = "noopener noreferrer";
      lien.hidden = !this.settings.politiqueConfidentialiteUrl;
      return lien;
    }

    // --- Modes ------------------------------------------------------------------------------------

    // Bascule vers un mode. Retour au manuel = plus aucune requête vers un fournisseur de carte :
    // tuiles retirées, géocodage annulé, Google Map démontée.
    private setMode(mode: CarteMode) {
      const ui = this.ui;
      if (!ui) return;
      const cible: CarteMode = mode === "google" && !this.offreGoogle() ? "manuel" : mode;
      if (this.mode === "google" && cible !== "google") this.demonterGoogle();
      this.mode = cible;
      const carteActive = cible !== "manuel";
      // L'offre Google ne se montre qu'avant tout choix ; un refus ou un retrait ne se redemande pas.
      ui.consent.hidden = !(cible === "manuel" && this.offreGoogle() && googleMapsEstPropose(this.gestionnaire.choix()));
      ui.toolbar.hidden = !carteActive;
      ui.viewport.hidden = !carteActive;
      ui.osm.hidden = cible !== "osm";
      ui.google.hidden = cible !== "google";
      ui.activation.hidden = carteActive;
      ui.retour.hidden = !carteActive;
      ui.retour.textContent = cible === "google" ? CARTE_RETRAIT_GOOGLE : CARTE_RETOUR_MANUEL;
      ui.manuel.hidden = carteActive;
      ui.information.textContent = carteInformation(cible);
      // Un seul arrêt de tabulation sur la carte : sous Google, la carte reçoit elle-même les flèches.
      ui.viewport.tabIndex = cible === "google" ? -1 : 0;
      ui.google.tabIndex = cible === "google" ? 0 : -1;
      this.setStatus("");
      if (cible === "manuel") {
        this.reverseRequest?.abort();
        this.reverseRequest = undefined;
        ui.tiles.replaceChildren();
      } else if (cible === "osm") {
        this.renderOsm();
      } else {
        this.attachGoogle();
      }
      this.montrerRecherche();
    }

    // Un choix Google a eu lieu sur la page (gestionnaire.choisir). Accord : une carte qui offre
    // Google et n'est pas déjà en Google Maps y passe (même comportement qu'une carte nouvellement
    // montée). Refus ou retrait : une carte Google revient à la saisie manuelle (démontage, plus
    // aucun appel) et l'offre disparaît. OpenStreetMap n'est pas touché (choix par carte).
    syncChoixGoogle() {
      if (this.mode === "osm") return;
      if (googleMapsDecision(this.gestionnaire.choix()) === "charger") {
        if (this.mode !== "google") this.setMode("google");
      } else {
        this.setMode("manuel");
      }
    }

    private decideGoogle(accepte: boolean) {
      // Le choix vaut pour toute la page : le gestionnaire le pose et resynchronise chaque carte.
      this.gestionnaire.choisir(accepte ? "accepte" : "refus");
      this.showValue();
      this.focus();
    }

    // L'API Google n'offre pas de destruction : son conteneur est vidé, les références sont
    // libérées et le numéro de vie invalide tout rappel encore en vol.
    private demonterGoogle() {
      this.googleSession += 1;
      this.googleMap = undefined;
      this.googleMarker = undefined;
      this.ui?.google.replaceChildren();
    }

    // Google Maps n'est atteint qu'après le consentement libre du répondant (decideGoogle), ou
    // parce que cet accord a déjà été donné sur la page.
    private attachGoogle() {
      const ui = this.ui!;
      const session = this.googleSession;
      ui.google.replaceChildren();
      loadGoogleMaps(this.settings.googleMapsKey)
        .then((google) => {
          if (session !== this.googleSession || this.ui !== ui || this.mode !== "google") return;
          this.googleMap = new google.Map(ui.google, {
            center: this.center,
            zoom: this.zoom,
            mapTypeControl: false,
            streetViewControl: false,
            clickableIcons: false,
          });
          this.googleMarker = new google.Marker({ map: this.googleMap });
          if (this.settings.cliquable && !this.disabled) {
            this.googleMap.addListener("click", (event) => this.choosePoint({ lat: event.latLng.lat(), lng: event.latLng.lng() }));
          }
          this.showValue();
        })
        .catch((error: unknown) => {
          console.error("Google Maps :", error);
          if (session !== this.googleSession || this.ui !== ui) return;
          this.setStatus("La carte Google n'a pas pu être chargée. Revenez à la saisie manuelle ou activez la carte OpenStreetMap.", true);
        });
    }

    // --- Affichage de la valeur ----------------------------------------------------------------

    // Valeur courante → champs, marqueur et ligne de lecture ; la carte se centre sur le point choisi.
    private showValue() {
      const ui = this.ui;
      if (!ui || !this.settings) return;
      const value = parseCarteValue(this.dataValue);
      ui.valueLine.textContent = value
        ? `Point choisi : ${value.lat.toFixed(this.settings.precision)}, ${value.lng.toFixed(this.settings.precision)}${value.adresse ? ` — ${value.adresse}` : ""}`
        : this.settings.cliquable
          ? "Aucun point choisi."
          : "Aucun point.";
      const verrouille = this.disabled || !this.settings.cliquable;
      ui.retirer.hidden = !value;
      ui.retirer.disabled = this.disabled;
      ui.zoomIn.disabled = this.disabled;
      ui.zoomOut.disabled = this.disabled;
      ui.lat.disabled = verrouille;
      ui.lng.disabled = verrouille;
      ui.adresse.disabled = this.disabled;
      // Les champs suivent la valeur, sauf celui en cours de frappe.
      if (document.activeElement !== ui.lat) ui.lat.value = value ? String(value.lat) : "";
      if (document.activeElement !== ui.lng) ui.lng.value = value ? String(value.lng) : "";
      if (document.activeElement !== ui.adresse) ui.adresse.value = value?.adresse ?? "";
      if (this.mode === "google") {
        this.googleMarker?.setPosition(value ? { lat: value.lat, lng: value.lng } : null);
        if (value) this.googleMap?.panTo({ lat: value.lat, lng: value.lng });
      } else if (this.mode === "osm") {
        if (value && !this.drag) this.center = { lat: value.lat, lng: value.lng };
        this.renderOsm();
      }
      this.montrerRecherche();
    }

    // La recherche d'adresse se propose sur une carte active, pour un point choisi.
    private montrerRecherche() {
      const ui = this.ui;
      if (!ui) return;
      ui.chercher.hidden = this.mode === "manuel" || !parseCarteValue(this.dataValue);
      ui.chercher.disabled = this.disabled;
    }

    // Pose la valeur et rafraîchit l'affichage.
    private poser(value: CarteValue | null) {
      this.updateValue(value, { modified: true });
      this.showValue();
    }

    // Saisie manuelle des coordonnées : un point valide dès que latitude et longitude sont saisies ;
    // toute saisie incomplète ou hors bornes retire le point (jamais une ancienne valeur qui
    // resterait soumise alors que le champ affiche autre chose). Un champ vide n'est pas « 0 ».
    private onManuel() {
      const ui = this.ui!;
      const latitude = ui.lat.value.trim();
      const longitude = ui.lng.value.trim();
      if (latitude === "" || longitude === "") {
        const vide = latitude === "" && longitude === "";
        this.poser(null);
        this.setStatus(vide ? "" : "Les latitude et longitude sont toutes deux nécessaires pour placer un point.");
        return;
      }
      const point = parseCarteValue({ lat: Number(latitude), lng: Number(longitude) });
      if (!point) {
        this.poser(null);
        this.setStatus("Latitude entre -90 et 90 et longitude entre -180 et 180 : les deux sont nécessaires pour placer un point.");
        return;
      }
      this.setStatus("");
      this.poser(serializeCarteValue({ ...point, adresse: this.adresseSaisie() }, this.settings.precision));
    }

    private onAdresse() {
      const current = parseCarteValue(this.dataValue);
      const adresse = this.adresseSaisie();
      if (!current) {
        this.setStatus(adresse ? "Indiquez d'abord un point (coordonnées ou carte) pour lui associer une adresse." : "");
        return;
      }
      this.setStatus("");
      this.poser(serializeCarteValue({ ...current, adresse }, this.settings.precision));
    }

    private adresseSaisie() {
      const saisie = this.ui!.adresse.value.trim();
      return saisie === "" ? undefined : saisie.slice(0, 500);
    }

    private setStatus(message: string, erreur = false) {
      const ui = this.ui;
      if (!ui) return;
      ui.status.textContent = message;
      ui.status.classList.toggle("tf-carte-error", erreur);
    }

    private setZoom(zoom: number) {
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
      if (next === this.zoom) return;
      this.zoom = next;
      if (this.mode === "google") this.googleMap?.setZoom(next);
      else this.renderOsm();
    }

    // Point choisi (clic, clavier) : l'adresse du point précédent ne le suit pas.
    private choosePoint(point: { lat: number; lng: number }) {
      this.poser(serializeCarteValue({ lat: clampMercatorLat(point.lat), lng: wrapLon(point.lng) }, this.settings.precision));
    }

    // Adresse du point, demandée explicitement : un échec ne bloque ni ne vide le point choisi.
    // Aucune requête de géocodage n'est émise sans ce bouton.
    private reverseGeocode(value: CarteValue) {
      const ui = this.ui;
      if (!ui || this.mode === "manuel") return;
      this.reverseRequest?.abort();
      const request = (this.reverseRequest = new AbortController());
      const session = this.googleSession;
      const minuteur = setTimeout(() => request.abort(), RECHERCHE_ADRESSE_DELAI_MS);
      // Seule la dernière recherche demandée s'applique, et seulement au point encore en place.
      const apply = (adresse: string | undefined) => {
        if (this.reverseRequest !== request) return;
        clearTimeout(minuteur);
        this.reverseRequest = undefined;
        this.montrerRecherche();
        const current = parseCarteValue(this.dataValue);
        if (!current || current.lat !== value.lat || current.lng !== value.lng) return;
        if (!adresse) {
          this.setStatus("Adresse introuvable pour ce point. Vous pouvez la saisir vous-même.");
          return;
        }
        this.setStatus("");
        this.poser(serializeCarteValue({ ...current, adresse }, this.settings.precision));
      };
      this.setStatus("Recherche de l'adresse…");
      ui.chercher.disabled = true;
      if (this.mode === "google") {
        const scope = window as unknown as { google?: GoogleNamespace };
        if (!scope.google) {
          apply(undefined);
          return;
        }
        new scope.google.Geocoder().geocode({ location: { lat: value.lat, lng: value.lng } }, (results, status) => {
          // Accord retiré (ou carte démontée) entre-temps : la réponse est ignorée.
          if (session !== this.googleSession || this.mode !== "google") return;
          apply(status === "OK" ? results?.[0]?.formatted_address : undefined);
        });
        return;
      }
      // OpenStreetMap : une requête par seconde au plus (politique d'usage Nominatim). Le Referer
      // est réduit à l'origine (minimisation, art. 5.1.c RGPD, avis h-box.rgpd P1-3).
      attendre(limiteurNominatim(), request.signal)
        .then(() => fetch(nominatimReverseUrl(value.lat, value.lng), { signal: request.signal, referrerPolicy: "origin" }))
        .then((response) => (response.ok ? (response.json() as Promise<{ display_name?: string }>) : undefined))
        .then((data) => apply(data?.display_name))
        .catch(() => {
          clearTimeout(minuteur);
          // Annulée par un retour au manuel, un retrait ou une recherche plus récente : silence.
          if (this.reverseRequest !== request) return;
          this.reverseRequest = undefined;
          this.montrerRecherche();
          this.setStatus("Recherche de l'adresse impossible. Vous pouvez la saisir vous-même.");
        });
    }

    // --- Fournisseur OpenStreetMap (sur activation) -----------------------------------------------

    private renderOsm() {
      const ui = this.ui;
      if (!ui || this.mode !== "osm") return;
      const width = ui.viewport.clientWidth || 600;
      const height = ui.viewport.clientHeight || 320;
      const centerPx = projectToPixels(this.center.lat, this.center.lng, this.zoom);
      const originX = centerPx.x - width / 2;
      const originY = centerPx.y - height / 2;

      const tiles: HTMLImageElement[] = [];
      for (let tx = Math.floor(originX / TILE_SIZE); tx * TILE_SIZE < originX + width; tx += 1) {
        for (let ty = Math.floor(originY / TILE_SIZE); ty * TILE_SIZE < originY + height; ty += 1) {
          const url = osmTileUrl(this.zoom, tx, ty);
          if (!url) continue;
          const img = el("img", "tf-carte-tile");
          img.src = url;
          img.alt = "";
          img.draggable = false;
          img.loading = "lazy";
          // Minimisation (art. 5.1.c RGPD) : le Referer vers tile.openstreetmap.org ne porte que
          // l'origine du site, jamais l'URL complète du formulaire (avis h-box.rgpd P1-3).
          img.referrerPolicy = "origin";
          img.style.left = `${tx * TILE_SIZE - originX}px`;
          img.style.top = `${ty * TILE_SIZE - originY}px`;
          tiles.push(img);
        }
      }
      ui.tiles.replaceChildren(...tiles);

      const value = parseCarteValue(this.dataValue);
      if (value) {
        const px = projectToPixels(value.lat, value.lng, this.zoom);
        ui.marker.style.left = `${px.x - originX}px`;
        ui.marker.style.top = `${px.y - originY}px`;
        ui.marker.hidden = false;
      } else {
        ui.marker.hidden = true;
      }
    }

    private onPointerDown(event: PointerEvent) {
      if (this.disabled || this.mode !== "osm") return;
      this.drag = { x: event.clientX, y: event.clientY, moved: 0 };
      this.ui!.viewport.setPointerCapture?.(event.pointerId);
    }

    private onPointerMove(event: PointerEvent) {
      if (!this.drag) return;
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
      const centerPx = projectToPixels(this.center.lat, this.center.lng, this.zoom);
      const next = unprojectPixels(centerPx.x - dx, centerPx.y - dy, this.zoom);
      this.center = { lat: next.lat, lng: next.lng };
      this.renderOsm();
    }

    // Un appui sans déplacement est un clic : le point est posé là (si le réglage l'autorise).
    private onPointerUp(event: PointerEvent) {
      const drag = this.drag;
      this.drag = undefined;
      if (!drag || drag.moved >= 6 || this.disabled || !this.settings.cliquable) return;
      const ui = this.ui!;
      const rect = ui.viewport.getBoundingClientRect();
      const width = ui.viewport.clientWidth || rect.width;
      const height = ui.viewport.clientHeight || rect.height;
      const centerPx = projectToPixels(this.center.lat, this.center.lng, this.zoom);
      const point = unprojectPixels(
        centerPx.x - width / 2 + (event.clientX - rect.left),
        centerPx.y - height / 2 + (event.clientY - rect.top),
        this.zoom,
      );
      this.choosePoint(point);
    }

    private onKeyDown(event: KeyboardEvent) {
      if (this.disabled) return;
      if (this.mode === "google") {
        // Entrée / Espace : le point est posé au centre RÉEL de la Google Map, sous le viseur.
        // Les flèches et le zoom clavier restent gérés par Google (aucun preventDefault ici).
        if (!this.settings.cliquable || !estTouchePlacement(event.key) || !this.googleMap) return;
        event.preventDefault();
        const centre = this.googleMap.getCenter();
        this.choosePoint({ lat: centre.lat(), lng: centre.lng() });
        return;
      }
      if (this.mode !== "osm") return;
      const action = carteKeyAction(event.key, this.settings.cliquable);
      if (!action) return;
      event.preventDefault();
      if ("zoom" in action) {
        this.setZoom(this.zoom + action.zoom);
        return;
      }
      if ("choose" in action) {
        // Entrée / Espace : le point est posé au centre de la vue, sous le viseur.
        this.choosePoint(this.center);
        return;
      }
      const centerPx = projectToPixels(this.center.lat, this.center.lng, this.zoom);
      const next = unprojectPixels(centerPx.x + action.pan[0], centerPx.y + action.pan[1], this.zoom);
      this.center = { lat: next.lat, lng: next.lng };
      this.renderOsm();
    }
  }

  Components.addComponent(type, CarteComponent);
}
