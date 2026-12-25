import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  CARTE_RETOUR_MANUEL,
  CARTE_RETRAIT_GOOGLE,
  CARTE_TYPE,
  GOOGLE_CONSENTEMENT,
  OSM_ACTIVATION_BOUTON,
} from "@/lib/carte";
import { registerCarteComponent } from "./carte-component";

// Classe Field minimale : stocke la valeur comme Formio (dataValue) ; les écouteurs posés par le
// composant (this.addEventListener) sont reliés aux éléments factices du mini-DOM.
class FakeField {
  dataValue: unknown;
  disabled = false;
  component: Record<string, unknown>;
  refs: Record<string, unknown> = {};
  constructor(component: Record<string, unknown>, data: Record<string, unknown>) {
    this.component = component;
    // Comme Formio : la valeur initiale est celle des données, sinon la valeur vide du champ.
    this.dataValue = data[component.key as string] ?? null;
  }
  static schema(...sources: object[]) {
    return Object.assign({}, ...sources);
  }
  loadRefs(element: unknown, refs: Record<string, string>) {
    for (const name of Object.keys(refs)) this.refs[name] = element;
  }
  addEventListener(target: FakeElement, type: string, handler: Handler) {
    target.on(type, handler);
  }
  updateValue(value: unknown) {
    const changed = value !== this.dataValue;
    this.dataValue = value;
    return changed;
  }
  setValue(value: unknown) {
    return this.updateValue(value);
  }
  render(content = "") {
    return `<field>${content}</field>`;
  }
  attach() {}
  detach() {}
}

// --- Mini-DOM instrumenté : sentinelle réseau et stockage -----------------------------------------
//
// Assez pour construire toute l'interface réelle du widget (attach()), et pour prouver ce que
// l'onglet Réseau d'un navigateur montrerait : chaque source posée (img, script), chaque fetch,
// chaque accès au stockage ou à la géolocalisation est consigné. Aucun appel ne peut passer inaperçu.

type Handler = (event: Record<string, unknown>) => void;
type ReponseFetch = { ok: boolean; json: () => Promise<unknown> };
type Reseau = {
  sources: string[];
  fetch: Mock<(url: string, init?: { signal: AbortSignal }) => Promise<ReponseFetch | undefined>>;
  stockages: string[];
  document: { activeElement: FakeElement | null; head: FakeElement };
};

class FakeElement {
  hidden = false;
  textContent = "";
  value = "";
  disabled = false;
  tabIndex = 0;
  type = "";
  style: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  clientWidth = 600;
  clientHeight = 320;
  alt = "";
  loading = "";
  referrerPolicy = "";
  draggable = false;
  inputMode = "";
  min = "";
  max = "";
  step = "";
  maxLength = 0;
  autocomplete = "";
  href = "";
  target = "";
  rel = "";
  handlers = new Map<string, Set<Handler>>();
  classes = new Set<string>();
  private srcValue = "";
  constructor(
    readonly tag: string,
    private reseau: Reseau,
  ) {}

  set className(value: string) {
    this.classes = new Set(value.split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classes].join(" ");
  }
  classList = {
    add: (...names: string[]) => names.forEach((name) => this.classes.add(name)),
    remove: (...names: string[]) => names.forEach((name) => this.classes.delete(name)),
    toggle: (name: string, force?: boolean) => {
      const actif = force ?? !this.classes.has(name);
      if (actif) this.classes.add(name);
      else this.classes.delete(name);
      return actif;
    },
  };
  // Toute source posée est consignée : c'est la « requête » qu'enverrait un navigateur.
  set src(url: string) {
    this.srcValue = url;
    this.reseau.sources.push(`${this.tag} ${url}`);
  }
  get src() {
    return this.srcValue;
  }
  setAttribute(name: string, value: unknown) {
    this.attrs[name] = String(value);
  }
  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parent?.removeChild(node);
      node.parent = this;
      this.children.push(node);
    }
  }
  appendChild(node: FakeElement) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes: FakeElement[]) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    this.parent?.removeChild(this);
  }
  private removeChild(node: FakeElement) {
    this.children = this.children.filter((child) => child !== node);
    node.parent = null;
  }
  on(type: string, handler: Handler) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    const base = { preventDefault: () => undefined, clientX: 0, clientY: 0, pointerId: 1, key: "" };
    for (const handler of [...(this.handlers.get(type) ?? [])]) handler({ ...base, ...event });
  }
  click() {
    this.dispatch("click");
  }
  focus() {
    this.reseau.document.activeElement = this;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 600, height: 320 };
  }
  descendants(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }
  parClasse(className: string) {
    return this.descendants().filter((node) => node.classes.has(className));
  }
  bouton(texte: string) {
    const found = this.descendants().find((node) => node.tag === "button" && node.textContent === texte);
    if (!found) throw new Error(`Bouton « ${texte} » absent`);
    return found;
  }
  textes() {
    return this.descendants()
      .map((node) => node.textContent)
      .filter((texte) => texte !== "");
  }
}

function sentinelle(): Reseau {
  // Par défaut, un fetch ne répond jamais : un appel non maîtrisé par le test reste visible (spy)
  // sans laisser sortir quoi que ce soit.
  const reseau: Reseau = {
    sources: [],
    fetch: vi.fn<(url: string, init?: { signal: AbortSignal }) => Promise<ReponseFetch | undefined>>(
      () => new Promise(() => undefined),
    ),
    stockages: [],
    document: { activeElement: null, head: null as unknown as FakeElement },
  };
  reseau.document.head = new FakeElement("head", reseau);
  // Fonction classique (donc constructible avec `new`) : l'accès est consigné puis lève.
  function interdit(nom: string) {
    return function () {
      reseau.stockages.push(nom);
      throw new Error(`${nom} : accès interdit avant consentement`);
    };
  }
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag, reseau),
    head: reseau.document.head,
    get activeElement() {
      return reseau.document.activeElement;
    },
    set activeElement(node: FakeElement | null) {
      reseau.document.activeElement = node;
    },
    get cookie() {
      return interdit("document.cookie (lecture)")();
    },
    set cookie(_value: string) {
      interdit("document.cookie (écriture)")();
    },
  });
  vi.stubGlobal("window", {
    get localStorage() {
      return interdit("localStorage")();
    },
    get sessionStorage() {
      return interdit("sessionStorage")();
    },
  });
  vi.stubGlobal("fetch", reseau.fetch);
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: interdit("navigator.geolocation") } });
  for (const api of ["XMLHttpRequest", "WebSocket", "EventSource", "indexedDB", "sendBeacon"]) {
    vi.stubGlobal(api, interdit(api));
  }
  return reseau;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// Quelques tours de micro-tâches : les promesses du composant (chargement, géocodage) se résolvent.
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

type Ui = Record<string, FakeElement>;
type CarteInstance = FakeField & {
  ui: Ui;
  mode: string;
  googleMap?: unknown;
  googleMarker?: unknown;
  attach(host: HTMLElement): unknown;
};

type MonteResultat = {
  carte: CarteInstance;
  host: FakeElement;
  ui: Ui;
  reseau: Reseau;
};
type Monte = (settings?: Record<string, unknown>, valeur?: unknown) => MonteResultat;
type MonteAsync = (settings?: Record<string, unknown>, valeur?: unknown) => Promise<MonteResultat>;
type PageApi = { monter: Monte; reinitialiserChoixGoogle: () => void };

// Une « page » : module neuf ET gestionnaire Google neuf (le choix vaut pour la page, partagé par
// toutes ses cartes) ; chaque montage est une carte de cette page, sur un DOM instrumenté neuf. Le
// gestionnaire est exposé via `reinitialiserChoixGoogle` (changement/démontage de formulaire).
async function page(): Promise<PageApi> {
  vi.resetModules();
  const carteModule = await import("./carte-component");
  const gestionnaire = carteModule.creerGestionnaireGoogle();
  const register = carteModule.registerCarteComponent;
  const monter: Monte = (settings = {}, valeur = null) => {
    const reseau = sentinelle();
    const registry: Record<string, unknown> = { field: FakeField };
    register({ components: registry, addComponent: (name, component) => (registry[name] = component) }, CARTE_TYPE, gestionnaire);
    const Carte = registry[CARTE_TYPE] as unknown as new (component: Record<string, unknown>, data: Record<string, unknown>) => CarteInstance;
    const carte = new Carte({ key: "zztest_point", label: "Point (ZZTEST)", ...settings }, { zztest_point: valeur });
    const host = new FakeElement("div", reseau);
    carte.attach(host as unknown as HTMLElement);
    return { carte, host, ui: carte.ui, reseau };
  };
  return { monter, reinitialiserChoixGoogle: () => gestionnaire.reinitialiser() };
}

// Une page à une seule carte : le cas le plus courant dans les tests.
const ouvrir: MonteAsync = async (settings, valeur) => (await page()).monter(settings, valeur);

// Saisit dans un champ du mini-DOM, comme au clavier (champ focus, événement « input »).
const saisir = (champ: FakeElement, valeur: string) => {
  champ.focus();
  champ.value = valeur;
  champ.dispatch("input");
};

// Faux namespace Google Maps : compte cartes, marqueurs et géocodages ; getCenter rend le centre donné.
function fauxGoogle(centre: { lat: number; lng: number }) {
  const etat = { cartes: 0, marqueurs: 0, geocodages: [] as Array<(results: { formatted_address?: string }[] | null, status: string) => void>, appels: [] as string[] };
  class Map {
    constructor() {
      etat.cartes += 1;
    }
    addListener() {}
    getCenter() {
      etat.appels.push("getCenter");
      return { lat: () => centre.lat, lng: () => centre.lng };
    }
    panTo() {
      etat.appels.push("panTo");
    }
    setZoom() {}
  }
  class Marker {
    constructor() {
      etat.marqueurs += 1;
    }
    setPosition() {}
  }
  class Geocoder {
    geocode(_requete: unknown, callback: (results: { formatted_address?: string }[] | null, status: string) => void) {
      etat.geocodages.push(callback);
    }
  }
  return { etat, namespace: { Map, Marker, Geocoder } };
}

// Simule la fin du chargement du script Google : la balise appelle son rappel avec le namespace.
const googlePret = (namespace: unknown) => {
  const scope = window as unknown as Record<string, unknown>;
  const rappel = Object.keys(scope).find((key) => key.startsWith("__tfGoogleMapsReady"));
  if (!rappel) throw new Error("Aucun script Google Maps en attente");
  scope.google = namespace;
  (scope[rappel] as () => void)();
};

describe("registerCarteComponent", () => {
  it("enregistre le type « carte » une seule fois", () => {
    const registry: Record<string, unknown> = { field: FakeField };
    const Components = {
      components: registry,
      addComponent: (name: string, component: unknown) => {
        registry[name] = component;
      },
    };
    registerCarteComponent(Components);
    expect(registry[CARTE_TYPE]).toBeDefined();
    // Second appel : aucun écrasement (le composant est déjà là).
    const avant = registry[CARTE_TYPE];
    registerCarteComponent({ components: registry, addComponent: () => expect.unreachable() });
    expect(registry[CARTE_TYPE]).toBe(avant);
  });

  it("fournit un schéma par défaut de champ saisissable et une valeur vide nulle", () => {
    const registry: Record<string, unknown> = { field: FakeField };
    registerCarteComponent({ components: registry, addComponent: (name, component) => (registry[name] = component) });
    const Carte = registry[CARTE_TYPE] as (new (component: { key: string }, data: Record<string, unknown>) => FakeField) & {
      schema: (...extend: object[]) => Record<string, unknown>;
    };
    expect(Carte.schema()).toMatchObject({ type: CARTE_TYPE, input: true, key: "carte" });
    const instance = new Carte({ key: "zztest_point" }, {});
    expect(instance.dataValue).toBeNull();
    instance.setValue({ lat: 45.76, lng: 4.83 });
    expect(instance.dataValue).toEqual({ lat: 45.76, lng: 4.83 });
    expect(instance.render()).toContain("tf-carte");
  });
});

// Avis h-box.rgpd (2026-12-03), tests d'acceptation : (a) zéro requête vers un domaine tiers avant
// le clic d'activation ; (b) refus fonctionnel et aussi simple que l'acceptation ; (c) retrait du
// consentement possible ; (d) mention d'information visible avant tout appel OpenStreetMap ;
// (e) aucun cookie ni stockage tiers avant le consentement.
describe("(a, d, e) état initial : saisie manuelle, aucune requête tierce", () => {
  it("la sentinelle est armée : stockage, cookies, géolocalisation et API réseau tierces lèvent", async () => {
    const { reseau } = await ouvrir();
    expect(() => window.localStorage.getItem("x")).toThrow("localStorage");
    expect(() => (window as unknown as { sessionStorage: unknown }).sessionStorage).toThrow("sessionStorage");
    expect(() => document.cookie).toThrow("document.cookie");
    expect(() => navigator.geolocation.getCurrentPosition(() => undefined)).toThrow("navigator.geolocation");
    for (const api of ["XMLHttpRequest", "WebSocket", "EventSource"]) {
      expect(() => new (globalThis as unknown as Record<string, new () => void>)[api](), api).toThrow(api);
    }
    expect(reseau.stockages).toEqual([
      "localStorage",
      "sessionStorage",
      "document.cookie (lecture)",
      "navigator.geolocation",
      "XMLHttpRequest",
      "WebSocket",
      "EventSource",
    ]);
  });

  it.each([
    ["fournisseur OpenStreetMap", {}],
    ["fournisseur Google avec clé", { provider: "google", googleMapsKey: "ZZTEST-cle-publique" }],
  ])("s'ouvre sur la saisie manuelle sans aucun appel (%s), information visible avant le bouton", async (_nom, settings) => {
    const { carte, host, ui, reseau } = await ouvrir(settings);
    expect(carte.mode).toBe("manuel");
    expect(reseau.sources).toEqual([]);
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(reseau.stockages).toEqual([]);
    expect(reseau.document.head.children).toEqual([]);
    expect(ui.manuel.hidden).toBe(false);
    expect(ui.viewport.hidden).toBe(true);
    expect(ui.tiles.children).toEqual([]);
    // (d) l'information précède le bouton d'activation OpenStreetMap et nomme le destinataire.
    const [texte, lien, bouton] = ui.activation.children;
    expect(ui.activation.hidden).toBe(false);
    expect(texte.textContent).toContain("Fondation OpenStreetMap (Royaume-Uni)");
    expect(texte.textContent).toContain("Nominatim");
    expect(lien.hidden).toBe(true);
    expect(bouton.textContent).toBe(OSM_ACTIVATION_BOUTON);
    expect(host.bouton(OSM_ACTIVATION_BOUTON)).toBe(bouton);
    // Le formulaire reste utilisable : les champs sont actifs, la valeur se pose sans requête.
    saisir(ui.lat, "45.764043");
    saisir(ui.lng, "4.835659");
    expect(carte.dataValue).toEqual({ lat: 45.76404, lng: 4.83566 });
    expect(reseau.sources).toEqual([]);
  });

  it("la saisie manuelle est complète : coordonnées et adresse posent la valeur ; hors bornes, le point est retiré", async () => {
    const { carte, ui, reseau } = await ouvrir();
    saisir(ui.lat, "45.764043");
    expect(carte.dataValue).toBeNull(); // longitude manquante : pas encore de point (un champ vide n'est pas 0)
    expect(ui.status.textContent).toContain("toutes deux nécessaires");
    saisir(ui.lng, "4.835659");
    saisir(ui.adresse, " Place ZZTEST ");
    expect(carte.dataValue).toEqual({ lat: 45.76404, lng: 4.83566, adresse: "Place ZZTEST" });
    expect(ui.valueLine.textContent).toContain("Place ZZTEST");
    saisir(ui.lat, "123");
    expect(carte.dataValue).toBeNull();
    expect(ui.status.textContent).toContain("Latitude entre -90 et 90");
    expect(ui.retirer.hidden).toBe(true);
    // Adresse sans point : ignorée, expliquée.
    saisir(ui.adresse, "Rue ZZTEST");
    expect(carte.dataValue).toBeNull();
    expect(ui.status.textContent).toContain("Indiquez d'abord un point");
    expect(reseau.sources).toEqual([]);
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("une valeur existante remplit les champs ; « Retirer le point » les vide", async () => {
    const { carte, ui } = await ouvrir({}, { lat: 45.764043, lng: 4.835659, adresse: "Place ZZTEST" });
    expect([ui.lat.value, ui.lng.value, ui.adresse.value]).toEqual(["45.764043", "4.835659", "Place ZZTEST"]);
    ui.retirer.click();
    expect(carte.dataValue).toBeNull();
    expect([ui.lat.value, ui.lng.value, ui.adresse.value]).toEqual(["", "", ""]);
  });

  it("réglage « cliquable » faux ou champ désactivé : la saisie manuelle est verrouillée", async () => {
    const lecture = await ouvrir({ cliquable: false });
    expect(lecture.ui.lat.disabled).toBe(true);
    expect(lecture.ui.lng.disabled).toBe(true);
    const desactive = await ouvrir();
    desactive.carte.disabled = true;
    desactive.carte.setValue(null);
    expect(desactive.ui.lat.disabled).toBe(true);
    expect(desactive.ui.adresse.disabled).toBe(true);
  });

  it("le lien vers la politique de confidentialité n'apparaît que si le site en donne une (https)", async () => {
    const sans = await ouvrir();
    expect(sans.host.descendants().filter((node) => node.tag === "a" && node.href === "").every((node) => node.hidden)).toBe(true);
    const avec = await ouvrir({ politiqueConfidentialiteUrl: "javascript:alert(1)" });
    expect(avec.host.descendants().filter((node) => node.tag === "a" && node.href.includes("javascript"))).toEqual([]);
    const valide = await ouvrir({ politiqueConfidentialiteUrl: "https://www.exemple.zztest/confidentialite" });
    const liens = valide.host.descendants().filter((node) => node.href === "https://www.exemple.zztest/confidentialite");
    expect(liens).toHaveLength(2); // sous l'information d'activation, sous l'offre Google le cas échéant
    expect(liens.every((node) => !node.hidden)).toBe(true);
  });
});

describe("(d) activation d'OpenStreetMap : information visible, puis explicitement demandée", () => {
  it("aucune tuile avant le clic ; le clic charge les tuiles OpenStreetMap et rien d'autre", async () => {
    const { carte, host, ui, reseau } = await ouvrir();
    host.bouton(OSM_ACTIVATION_BOUTON).click();
    expect(carte.mode).toBe("osm");
    expect(reseau.sources.length).toBeGreaterThan(0);
    expect(reseau.sources.every((source) => source.startsWith("img https://tile.openstreetmap.org/"))).toBe(true);
    // P1-3 (avis h-box.rgpd) : le Referer des tuiles ne porte que l'origine, pas l'URL du formulaire.
    expect(ui.tiles.children.length).toBeGreaterThan(0);
    expect(ui.tiles.children.every((tuile) => tuile.referrerPolicy === "origin")).toBe(true);
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(ui.activation.hidden).toBe(true);
    expect(ui.information.textContent).toContain("Nominatim");
    expect(host.bouton(CARTE_RETOUR_MANUEL).hidden).toBe(false);
  });

  it("choisir un point (clic, puis Entrée) ne déclenche aucun géocodage : la valeur part sans adresse", async () => {
    const { carte, ui, reseau } = await ouvrir();
    ui.activerOsm.click();
    // Clic au centre de la vue : point = centre initial.
    ui.viewport.dispatch("pointerdown", { clientX: 300, clientY: 160 });
    ui.viewport.dispatch("pointerup", { clientX: 300, clientY: 160 });
    expect(carte.dataValue).toEqual({ lat: 46.6, lng: 2.4 });
    expect(ui.chercher.hidden).toBe(false);
    ui.viewport.dispatch("keydown", { key: "ArrowRight" });
    ui.viewport.dispatch("keydown", { key: " " });
    const valeur = carte.dataValue as { lat: number; lng: number; adresse?: string };
    expect(valeur.lng).toBeGreaterThan(2.4);
    expect(valeur.adresse).toBeUndefined();
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("« Rechercher l'adresse » est la seule porte vers Nominatim, et espacée d'une seconde au moins", async () => {
    vi.useFakeTimers();
    const { carte, ui, reseau } = await ouvrir();
    ui.activerOsm.click();
    // Clic au centre de la vue.
    ui.viewport.dispatch("pointerdown", { clientX: 300, clientY: 160 });
    ui.viewport.dispatch("pointerup", { clientX: 300, clientY: 160 });
    const reponse = (display_name: string): ReponseFetch => ({ ok: true, json: () => Promise.resolve({ display_name }) });
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponse("Place ZZTEST")));

    ui.chercher.click();
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(1);
    expect(reseau.fetch.mock.calls[0]?.[0]).toBe(
      "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=46.6&lon=2.4&zoom=18&accept-language=fr",
    );
    // P1-3 (avis h-box.rgpd) : le Referer du géocodage Nominatim est réduit à l'origine.
    expect(reseau.fetch.mock.calls[0]?.[1]).toMatchObject({ referrerPolicy: "origin" });
    expect(carte.dataValue).toEqual({ lat: 46.6, lng: 2.4, adresse: "Place ZZTEST" });

    // Deuxième demande dans la même seconde : la requête attend (politique : 1 requête/s maximum).
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponse("Autre ZZTEST")));
    ui.chercher.click();
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(1);
    expect(ui.status.textContent).toContain("Recherche de l'adresse");
    vi.advanceTimersByTime(1000);
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(2);
    expect((carte.dataValue as { adresse: string }).adresse).toBe("Autre ZZTEST");
  });

  it("« Revenir à la saisie manuelle » retire les tuiles, annule la recherche en cours et arrête tout appel", async () => {
    vi.useFakeTimers();
    const { carte, ui, reseau } = await ouvrir();
    ui.activerOsm.click();
    // Clic au centre de la vue.
    ui.viewport.dispatch("pointerdown", { clientX: 300, clientY: 160 });
    ui.viewport.dispatch("pointerup", { clientX: 300, clientY: 160 });
    ui.chercher.click();
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(1);
    const signal = (reseau.fetch.mock.calls[0]?.[1] as { signal: AbortSignal }).signal;
    const avant = reseau.sources.length;

    ui.retour.click();
    expect(signal.aborted).toBe(true);
    expect(carte.mode).toBe("manuel");
    expect(ui.tiles.children).toEqual([]);
    expect(ui.viewport.hidden).toBe(true);
    expect(ui.manuel.hidden).toBe(false);
    expect(reseau.sources).toHaveLength(avant);
    expect(ui.information.textContent).toContain("aucune donnée n'est transmise");
    // Le point choisi reste soumis : revenir au manuel ne perd pas la réponse.
    expect(carte.dataValue).toEqual({ lat: 46.6, lng: 2.4 });
  });
});

describe("(a, b, c, e) Google Maps : consentement libre, refus aussi simple, retrait réel", () => {
  const cleGoogle = { provider: "google", googleMapsKey: "ZZTEST-cle-publique" };

  it("(a) avant le choix, aucune requête Google ; l'offre nomme le destinataire et oppose deux boutons de même poids", async () => {
    const { host, ui, reseau } = await ouvrir({ ...cleGoogle, politiqueConfidentialiteUrl: "https://www.exemple.zztest/confidentialite" });
    expect(ui.consent.hidden).toBe(false);
    expect(ui.consent.textes().join(" ")).toContain("Google LLC, États-Unis");
    expect(ui.consent.textes().join(" ")).toContain("déposer ou lire des identifiants");
    expect(ui.consent.textes().join(" ")).toContain("le retirer à tout moment");
    expect(ui.consent.textes()).toContain("Politique de confidentialité");
    const accepter = host.bouton(GOOGLE_CONSENTEMENT.accepter);
    const refuser = host.bouton(GOOGLE_CONSENTEMENT.refuser);
    expect(accepter.className).toBe(refuser.className);
    expect([accepter.hidden, refuser.hidden, accepter.disabled, refuser.disabled]).toEqual([false, false, false, false]);
    expect(reseau.sources).toEqual([]);
    expect(reseau.document.head.children).toEqual([]);
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(reseau.stockages).toEqual([]);
  });

  it("(b) « Continuer sans Google » : rien n'est chargé, la saisie manuelle reste pleinement utilisable, l'offre ne revient pas", async () => {
    const { monter } = await page();
    const { carte, host, ui, reseau } = await monter(cleGoogle);
    host.bouton(GOOGLE_CONSENTEMENT.refuser).click();
    expect(carte.mode).toBe("manuel");
    expect(ui.consent.hidden).toBe(true);
    expect(reseau.sources).toEqual([]);
    expect(reseau.document.head.children).toEqual([]);
    expect(reseau.document.activeElement).toBe(ui.lat);
    saisir(ui.lat, "48.856613");
    saisir(ui.lng, "2.352222");
    expect(carte.dataValue).toEqual({ lat: 48.85661, lng: 2.35222 });
    // Même page, autre carte (ou étape suivante) : l'offre n'est pas représentée, rien n'est chargé.
    const seconde = await monter(cleGoogle);
    expect(seconde.ui.consent.hidden).toBe(true);
    expect(seconde.carte.mode).toBe("manuel");
    expect(seconde.reseau.sources).toEqual([]);
    expect(seconde.reseau.document.head.children).toEqual([]);
    // L'activation OpenStreetMap reste possible, mais jamais automatique.
    expect(seconde.ui.activation.hidden).toBe(false);
    expect(seconde.ui.tiles.children).toEqual([]);
  });

  it("« Activer » charge le script Google une seule fois par page, seulement après le clic", async () => {
    const { monter } = await page();
    const { carte, host, ui, reseau } = await monter(cleGoogle);
    host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    expect(carte.mode).toBe("google");
    expect(reseau.document.head.children).toHaveLength(1);
    expect(reseau.sources).toEqual([
      "script https://maps.googleapis.com/maps/api/js?key=ZZTEST-cle-publique&language=fr&region=FR&loading=async&callback=__tfGoogleMapsReady0",
    ]);
    expect(reseau.fetch).not.toHaveBeenCalled();
    // Deuxième carte de la page : l'accord vaut pour la page, le script n'est pas rechargé.
    const seconde = await monter(cleGoogle);
    expect(seconde.carte.mode).toBe("google");
    expect(reseau.document.head.children).toHaveLength(1);
    expect(ui.consent.hidden).toBe(true);
    expect(host.bouton(CARTE_RETRAIT_GOOGLE).hidden).toBe(false);
  });

  it("(c) retrait pendant le chargement : la Google Map n'est jamais créée quand le script arrive", async () => {
    const { carte, host, ui, reseau } = await ouvrir(cleGoogle);
    host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    host.bouton(CARTE_RETRAIT_GOOGLE).click();
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });
    expect(() => googlePret(google.namespace)).not.toThrow();
    await flush();
    expect(google.etat.cartes).toBe(0);
    expect(carte.mode).toBe("manuel");
    expect(carte.googleMap).toBeUndefined();
    expect(ui.google.children).toEqual([]);
    expect(reseau.sources).toHaveLength(1);
  });

  it("(c) retrait après chargement : la carte est démontée, un géocodage en vol est ignoré, plus aucun appel Google", async () => {
    const { monter } = await page();
    const { carte, host, ui, reseau } = await monter(cleGoogle);
    host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });
    googlePret(google.namespace);
    await flush();
    expect(google.etat.cartes).toBe(1);
    expect(carte.googleMap).toBeDefined();

    // Point choisi, recherche d'adresse lancée : Google a reçu la demande, la réponse n'est pas arrivée.
    ui.viewport.dispatch("keydown", { key: "Enter" });
    ui.chercher.click();
    expect(google.etat.geocodages).toHaveLength(1);

    host.bouton(CARTE_RETRAIT_GOOGLE).click();
    expect(carte.mode).toBe("manuel");
    expect(carte.googleMap).toBeUndefined();
    expect(carte.googleMarker).toBeUndefined();
    expect(ui.google.children).toEqual([]);
    expect(ui.consent.hidden).toBe(true);
    expect(ui.activation.hidden).toBe(false);
    expect(ui.information.textContent).not.toContain("Google");
    // La réponse arrive après le retrait : ignorée, et Google n'est plus sollicité.
    const appelsAvantRetrait = google.etat.appels.length;
    google.etat.geocodages[0]([{ formatted_address: "Place ZZTEST" }], "OK");
    await flush();
    expect(carte.dataValue).toEqual({ lat: 48.85661, lng: 2.35222 });
    expect(google.etat.appels).toHaveLength(appelsAvantRetrait);
    expect(google.etat.geocodages).toHaveLength(1);

    // Plus aucun appel Google sur la page : une nouvelle carte reste en saisie manuelle.
    const seconde = await monter(cleGoogle);
    expect(seconde.carte.mode).toBe("manuel");
    expect(seconde.ui.consent.hidden).toBe(true);
    expect(reseau.document.head.children).toHaveLength(1);
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("clé Google absente : aucune offre Google, jamais de requête vers Google", async () => {
    const { carte, ui, reseau } = await ouvrir({ provider: "google" });
    expect(ui.consent.hidden).toBe(true);
    expect(carte.mode).toBe("manuel");
    expect(reseau.sources).toEqual([]);
  });

  it("(b) refus avec deux cartes en attente : le refus sur l'une masque l'offre des deux", async () => {
    const { monter } = await page();
    const premiere = await monter(cleGoogle);
    const seconde = await monter(cleGoogle);
    expect(premiere.ui.consent.hidden).toBe(false);
    expect(seconde.ui.consent.hidden).toBe(false);

    premiere.host.bouton(GOOGLE_CONSENTEMENT.refuser).click();
    expect(premiere.carte.mode).toBe("manuel");
    expect(seconde.carte.mode).toBe("manuel");
    expect(premiere.ui.consent.hidden).toBe(true);
    expect(seconde.ui.consent.hidden).toBe(true);
    // Aucun appel Google sur l'une comme sur l'autre.
    expect(premiere.reseau.sources).toEqual([]);
    expect(seconde.reseau.sources).toEqual([]);
  });

  it("(c) retrait avec DEUX cartes Google chargées : le retrait sur l'une démonte les deux, plus aucun appel", async () => {
    const { monter } = await page();
    // Première carte : accepte Google, la Google Map se charge.
    const premiere = await monter(cleGoogle);
    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });
    googlePret(google.namespace);
    await flush();
    expect(google.etat.cartes).toBe(1);

    // Deuxième carte de la page : l'accord vaut pour la page, elle charge Google aussi (même script).
    const seconde = await monter(cleGoogle);
    await flush();
    expect(premiere.carte.mode).toBe("google");
    expect(seconde.carte.mode).toBe("google");
    expect(google.etat.cartes).toBe(2);
    expect(premiere.carte.googleMap).toBeDefined();
    expect(seconde.carte.googleMap).toBeDefined();

    // Retrait sur la première : les DEUX cartes reviennent en manuel, conteneurs démontés.
    premiere.host.bouton(CARTE_RETRAIT_GOOGLE).click();
    expect(premiere.carte.mode).toBe("manuel");
    expect(seconde.carte.mode).toBe("manuel");
    expect(premiere.carte.googleMap).toBeUndefined();
    expect(seconde.carte.googleMap).toBeUndefined();
    expect(premiere.carte.googleMarker).toBeUndefined();
    expect(seconde.carte.googleMarker).toBeUndefined();
    expect(premiere.ui.google.children).toEqual([]);
    expect(seconde.ui.google.children).toEqual([]);

    // Plus aucun appel Google sur la page : une nouvelle carte reste en saisie manuelle, offre absente.
    const troisieme = await monter(cleGoogle);
    expect(troisieme.carte.mode).toBe("manuel");
    expect(troisieme.ui.consent.hidden).toBe(true);
    expect(troisieme.reseau.sources).toEqual([]);
    expect(google.etat.cartes).toBe(2); // aucune nouvelle Google Map créée

    // Un clic ou un zoom sur la carte 2 (démontée) ne déclenche plus aucun appel Google.
    const appelsApresRetrait = google.etat.appels.length;
    seconde.ui.viewport.dispatch("keydown", { key: "Enter" });
    seconde.ui.viewport.dispatch("keydown", { key: "+" });
    seconde.ui.viewport.dispatch("pointerdown", { clientX: 300, clientY: 160 });
    seconde.ui.viewport.dispatch("pointerup", { clientX: 300, clientY: 160 });
    expect(google.etat.appels).toHaveLength(appelsApresRetrait);
  });

  it("accord sur la carte 1 : la carte 2 bascule aussi en Google et masque son offre", async () => {
    const { monter } = await page();
    const premiere = await monter(cleGoogle);
    const seconde = await monter(cleGoogle);
    expect(premiere.ui.consent.hidden).toBe(false);
    expect(seconde.ui.consent.hidden).toBe(false);

    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    // L'accord vaut pour la page : la seconde carte suit et son offre est recalculée (masquée).
    expect(premiere.carte.mode).toBe("google");
    expect(seconde.carte.mode).toBe("google");
    expect(premiere.ui.consent.hidden).toBe(true);
    expect(seconde.ui.consent.hidden).toBe(true);
  });

  it("(c) géocodage Google en vol sur la carte 2 au retrait : le rappel est ignoré, aucune adresse posée", async () => {
    const { monter } = await page();
    const premiere = await monter(cleGoogle);
    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });
    googlePret(google.namespace);
    await flush();

    const seconde = await monter(cleGoogle);
    await flush();
    expect(google.etat.cartes).toBe(2);
    // En production, le script Google expose window.google ; ici on le pose à la main.
    (window as unknown as Record<string, unknown>).google = google.namespace;

    // Point choisi sur la carte 2, recherche d'adresse lancée : la réponse Google n'est pas arrivée.
    seconde.ui.viewport.dispatch("keydown", { key: "Enter" });
    seconde.ui.chercher.click();
    expect(google.etat.geocodages).toHaveLength(1);

    // Retrait sur la carte 1 : la carte 2 est démontée aussi, son géocodage en vol invalidé.
    premiere.host.bouton(CARTE_RETRAIT_GOOGLE).click();
    expect(seconde.carte.mode).toBe("manuel");

    // La réponse Google arrive après le retrait : ignorée, le point reste mais sans adresse.
    google.etat.geocodages[0]([{ formatted_address: "Place ZZTEST" }], "OK");
    await flush();
    expect(seconde.carte.dataValue).toEqual({ lat: 48.85661, lng: 2.35222 });
  });

  it("(c) chargement Google en vol sur la carte 2 au retrait : la promesse résolue ne crée aucune carte", async () => {
    const { monter } = await page();
    const premiere = await monter(cleGoogle);
    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    // Le script Google n'est pas encore arrivé : la promesse est en vol, le rappel vit sur window.
    const premiereWindow = window as unknown as Record<string, unknown> & { google?: unknown };
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });

    const seconde = await monter(cleGoogle);
    expect(premiere.carte.mode).toBe("google");
    expect(seconde.carte.mode).toBe("google");

    // Retrait sur la première avant l'arrivée du script : les deux reviennent au manuel.
    premiere.host.bouton(CARTE_RETRAIT_GOOGLE).click();
    expect(premiere.carte.mode).toBe("manuel");
    expect(seconde.carte.mode).toBe("manuel");

    // Le script arrive enfin : la promesse se résout, mais aucune carte n'est créée (sessions périmées).
    premiereWindow.google = google.namespace;
    const rappel = Object.keys(premiereWindow).find((cle) => cle.startsWith("__tfGoogleMapsReady"));
    (premiereWindow[rappel!] as () => void)();
    await flush();
    expect(google.etat.cartes).toBe(0);
    expect(premiere.carte.googleMap).toBeUndefined();
    expect(seconde.carte.googleMap).toBeUndefined();
  });

  it("une instance détachée est nettoyée et ne reçoit plus d'ordre de retrait", async () => {
    const { monter } = await page();
    const premiere = await monter(cleGoogle);
    const seconde = await monter(cleGoogle);
    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    const google = fauxGoogle({ lat: 48.856613, lng: 2.352222 });
    googlePret(google.namespace);
    await flush();
    expect(google.etat.cartes).toBe(2);

    seconde.carte.detach();
    expect(seconde.carte.googleMap).toBeUndefined();
    expect(seconde.carte.googleMarker).toBeUndefined();

    // Le retrait sur la première reste sans effet sur la carte détachée (hors registre).
    premiere.host.bouton(CARTE_RETRAIT_GOOGLE).click();
    expect(premiere.carte.mode).toBe("manuel");
    expect(premiere.carte.googleMap).toBeUndefined();
    expect(google.etat.cartes).toBe(2);
  });
});

describe("changement de formulaire", () => {
  const cleGoogle = { provider: "google", googleMapsKey: "ZZTEST-cle-publique" };

  it("réinitialise le choix Google au démontage : une nouvelle carte redemande le consentement", async () => {
    const { monter, reinitialiserChoixGoogle } = await page();
    const premiere = await monter(cleGoogle);
    premiere.host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    expect(premiere.carte.mode).toBe("google");

    // Navigation /f/A → /f/B : le formulaire est démonté, le choix est remis à zéro.
    reinitialiserChoixGoogle();

    // Le formulaire suivant redemande le consentement et ne charge aucun tiers.
    const seconde = await monter(cleGoogle);
    expect(seconde.carte.mode).toBe("manuel");
    expect(seconde.ui.consent.hidden).toBe(false);
    expect(seconde.reseau.sources).toEqual([]);
  });
});

describe("parcours clavier après acceptation de Google", () => {
  const cleGoogle = { provider: "google", googleMapsKey: "ZZTEST-cle-publique" };
  const centre = { lat: 48.856613, lng: 2.352222 };

  async function carteGooglePrete(settings: Record<string, unknown> = {}) {
    const { carte, host, ui, reseau } = await ouvrir({ ...cleGoogle, ...settings });
    host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    googlePret(fauxGoogle(centre).namespace);
    await flush();
    expect(carte.googleMap).toBeDefined();
    return { carte, ui, reseau };
  }

  it("Entrée puis Espace placent le point au centre RÉEL de la Google Map ; les flèches restent à Google", async () => {
    const { carte, ui, reseau } = await carteGooglePrete();
    const preventDefault = vi.fn();
    // La carte Google est le point d'arrivée du clavier (le viewport ne l'est plus).
    expect(ui.google.tabIndex).toBe(0);
    expect(ui.viewport.tabIndex).toBe(-1);
    ui.viewport.dispatch("keydown", { key: "Enter", preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(carte.dataValue).toEqual({ lat: 48.85661, lng: 2.35222 });
    ui.viewport.dispatch("keydown", { key: " ", preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    // Flèche : laissée à la Google Map (aucune interception).
    ui.viewport.dispatch("keydown", { key: "ArrowRight", preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(carte.dataValue).toEqual({ lat: 48.85661, lng: 2.35222 });
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("aucun placement au clavier si le réglage « cliquable » est faux, le champ est désactivé ou la carte n'est pas prête", async () => {
    const verrou = await carteGooglePrete({ cliquable: false });
    verrou.ui.viewport.dispatch("keydown", { key: "Enter" });
    expect(verrou.carte.dataValue).toBeNull();
    const desactive = await carteGooglePrete();
    desactive.carte.disabled = true;
    desactive.ui.viewport.dispatch("keydown", { key: " " });
    expect(desactive.carte.dataValue).toBeNull();
    // Script pas encore arrivé : Entrée ne fait rien.
    const { monter } = await page();
    const { host, ui } = await monter(cleGoogle);
    host.bouton(GOOGLE_CONSENTEMENT.accepter).click();
    ui.viewport.dispatch("keydown", { key: "Enter" });
    expect(ui.valueLine.textContent).toContain("Aucun point choisi");
  });
});
