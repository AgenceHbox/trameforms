import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  ADRESSE_ACTIVATION_BOUTON,
  ADRESSE_AUCUN_RESULTAT,
  ADRESSE_RETOUR_MANUEL,
  ADRESSE_SERVICE_INDISPONIBLE,
  ADRESSE_TYPE,
} from "@/lib/adresse";
import { registerAdresseComponent } from "./adresse-component";

// Classe Field minimale : stocke la valeur comme Formio (dataValue) ; les écouteurs posés par le
// composant (this.addEventListener) sont reliés aux éléments factices du mini-DOM.
class FakeField {
  dataValue: unknown;
  disabled = false;
  component: Record<string, unknown>;
  refs: Record<string, unknown> = {};
  constructor(component: Record<string, unknown>, data: Record<string, unknown>) {
    this.component = component;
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
// Assez pour construire l'interface réelle du widget (attach()), et pour prouver ce que l'onglet
// Réseau montrerait : chaque fetch et chaque accès au stockage ou à la géolocalisation est consigné.

type Handler = (event: Record<string, unknown>) => void;
type ReponseFetch = { ok: boolean; json: () => Promise<unknown> };
type FetchSignature = (url: string, init?: { signal: AbortSignal; referrerPolicy?: string }) => Promise<ReponseFetch | undefined>;
type Reseau = {
  sources: string[];
  fetch: Mock<FetchSignature>;
  stockages: string[];
  document: { activeElement: FakeElement | null; head: FakeElement };
};

class FakeElement {
  hidden = false;
  textContent = "";
  value = "";
  disabled = false;
  type = "";
  placeholder = "";
  maxLength = 0;
  autocomplete = "";
  inputMode = "";
  href = "";
  target = "";
  rel = "";
  attrs: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  handlers = new Map<string, Set<Handler>>();
  classes = new Set<string>();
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
  replaceChildren(...nodes: FakeElement[]) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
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
    for (const handler of [...(this.handlers.get(type) ?? [])]) handler({ preventDefault: () => undefined, ...event });
  }
  click() {
    this.dispatch("click");
  }
  focus() {
    this.reseau.document.activeElement = this;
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
  inputs() {
    return this.descendants().filter((node) => node.tag === "input");
  }
}

function sentinelle(): Reseau {
  const reseau: Reseau = {
    sources: [],
    fetch: vi.fn<FetchSignature>(() => new Promise(() => undefined)),
    stockages: [],
    document: { activeElement: null, head: null as unknown as FakeElement },
  };
  reseau.document.head = new FakeElement("head", reseau);
  function interdit(nom: string) {
    return function () {
      reseau.stockages.push(nom);
      throw new Error(`${nom} : accès interdit`);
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

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

type Ui = Record<string, FakeElement>;
type AdresseInstance = FakeField & {
  ui: Ui;
  mode: string;
  settings: { inclureCoordonnees: boolean; politiqueConfidentialiteUrl: string };
  attach(host: HTMLElement): unknown;
};

type MonteResultat = { adresse: AdresseInstance; host: FakeElement; ui: Ui; reseau: Reseau };

async function ouvrir(settings: Record<string, unknown> = {}, valeur: unknown = null): Promise<MonteResultat> {
  const reseau = sentinelle();
  const registry: Record<string, unknown> = { field: FakeField };
  registerAdresseComponent({ components: registry, addComponent: (name, component) => (registry[name] = component) });
  const Adresse = registry[ADRESSE_TYPE] as unknown as new (
    component: Record<string, unknown>,
    data: Record<string, unknown>,
  ) => AdresseInstance;
  const adresse = new Adresse({ key: "zztest_adresse", label: "Adresse", ...settings }, { zztest_adresse: valeur });
  const host = new FakeElement("div", reseau);
  adresse.attach(host as unknown as HTMLElement);
  return { adresse, host, ui: adresse.ui, reseau };
}

const saisir = (champ: FakeElement, valeur: string) => {
  champ.focus();
  champ.value = valeur;
  champ.dispatch("input");
};

const reponseAdresses = (features: Record<string, unknown>[]): ReponseFetch => ({
  ok: true,
  json: () => Promise.resolve({ features }),
});

const featureAmiens = {
  geometry: { type: "Point", coordinates: [2.3003, 49.8957] },
  properties: {
    label: "8 Boulevard du Port 80000 Amiens",
    housenumber: "8",
    street: "Boulevard du Port",
    postcode: "80000",
    city: "Amiens",
  },
};

describe("registerAdresseComponent", () => {
  it("enregistre le type « adresse » une seule fois", () => {
    const registry: Record<string, unknown> = { field: FakeField };
    registerAdresseComponent({ components: registry, addComponent: (name, component) => (registry[name] = component) });
    expect(registry[ADRESSE_TYPE]).toBeDefined();
    const avant = registry[ADRESSE_TYPE];
    registerAdresseComponent({ components: registry, addComponent: () => expect.unreachable() });
    expect(registry[ADRESSE_TYPE]).toBe(avant);
  });

  it("fournit un schéma par défaut de champ saisissable et une valeur vide nulle", () => {
    const registry: Record<string, unknown> = { field: FakeField };
    registerAdresseComponent({ components: registry, addComponent: (name, component) => (registry[name] = component) });
    const Adresse = registry[ADRESSE_TYPE] as (new (component: { key: string }, data: Record<string, unknown>) => FakeField) & {
      schema: (...extend: object[]) => Record<string, unknown>;
    };
    expect(Adresse.schema()).toMatchObject({ type: ADRESSE_TYPE, input: true, key: "adresse" });
    const instance = new Adresse({ key: "zztest_adresse" }, {});
    expect(instance.dataValue).toBeNull();
    expect(instance.render()).toContain("tfAdresse");
  });
});

describe("état initial : saisie manuelle, aucune requête tierce", () => {
  it("s'ouvre sur la saisie manuelle, l'information précède le bouton et nomme le destinataire", async () => {
    const { adresse, host, ui, reseau } = await ouvrir();
    expect(adresse.mode).toBe("manuel");
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(reseau.sources).toEqual([]);
    expect(reseau.stockages).toEqual([]);
    expect(ui.autocomplet.hidden).toBe(true);
    expect(ui.activation.hidden).toBe(false);
    const [texte, lien, bouton] = ui.activation.children;
    expect(texte.textContent).toContain("data.geopf.fr");
    expect(texte.textContent).toContain("adresse IP");
    expect(lien.hidden).toBe(true); // aucun lien de politique de confidentialité renseigné
    expect(bouton.textContent).toBe(ADRESSE_ACTIVATION_BOUTON);
    expect(host.bouton(ADRESSE_ACTIVATION_BOUTON)).toBe(bouton);
    // La saisie manuelle reste utilisable sans requête.
    saisir(ui.adresse, "8 Boulevard du Port");
    saisir(ui.codePostal, "80000");
    saisir(ui.ville, "Amiens");
    expect(adresse.dataValue).toEqual({ adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("ne pose aucune coordonnée en saisie manuelle, même si le réglage le demande", async () => {
    const { adresse, ui } = await ouvrir({ inclureCoordonnees: true });
    saisir(ui.adresse, "8 Boulevard du Port");
    saisir(ui.codePostal, "80000");
    saisir(ui.ville, "Amiens");
    expect(adresse.dataValue).toEqual({ adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
  });

  it("effacement : vider les trois champs retire la valeur", async () => {
    const { adresse, ui } = await ouvrir({}, { adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
    expect([ui.adresse.value, ui.codePostal.value, ui.ville.value]).toEqual(["8 Boulevard du Port", "80000", "Amiens"]);
    saisir(ui.adresse, "");
    saisir(ui.codePostal, "");
    saisir(ui.ville, "");
    expect(adresse.dataValue).toBeNull();
  });

  it("le lien vers la politique de confidentialité n'apparaît que pour une URL https", async () => {
    const sans = await ouvrir({ politiqueConfidentialiteUrl: "javascript:alert(1)" });
    expect(sans.host.descendants().filter((node) => node.tag === "a" && node.href !== "")).toEqual([]);
    const avec = await ouvrir({ politiqueConfidentialiteUrl: "https://www.exemple.zztest/confidentialite" });
    const liens = avec.host.descendants().filter((node) => node.href === "https://www.exemple.zztest/confidentialite");
    expect(liens).toHaveLength(1);
    expect(liens.every((node) => !node.hidden)).toBe(true);
  });
});

describe("autocomplétion : activation puis appel vers le seul hôte autorisé", () => {
  it("aucune requête avant l'activation ; le bouton charge l'autocomplétion", async () => {
    const { adresse, host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    expect(adresse.mode).toBe("autocomplet");
    expect(ui.activation.hidden).toBe(true);
    expect(ui.autocomplet.hidden).toBe(false);
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(ui.information.textContent).toContain("data.geopf.fr");
  });

  it("une saisie déclenche un appel vers le seul hôte autorisé, Referer réduit à l'origine", async () => {
    vi.useFakeTimers();
    const { host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponseAdresses([featureAmiens])));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(1);
    expect(reseau.fetch.mock.calls[0]?.[0]).toBe(
      "https://data.geopf.fr/geocodage/search?q=8%20bd%20du%20Port%20Amiens&limit=5",
    );
    expect(reseau.fetch.mock.calls[0]?.[1]).toMatchObject({ referrerPolicy: "origin" });
    // Une seule suggestion affichée, portant l'adresse complète.
    expect(ui.resultats.children).toHaveLength(1);
    const nom = ui.resultats.children[0].descendants().find((node) => node.classes.has("tf-etab-item-name"));
    expect(nom?.textContent).toBe("8 Boulevard du Port 80000 Amiens");
  });

  it("une saisie trop courte n'émet aucune requête", async () => {
    vi.useFakeTimers();
    const { host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    saisir(ui.recherche, "ab");
    vi.advanceTimersByTime(300);
    await flush();
    expect(reseau.fetch).not.toHaveBeenCalled();
  });

  it("choisir une suggestion remplit adresse, code postal et ville (et coordonnées si le réglage le demande)", async () => {
    vi.useFakeTimers();
    const { adresse, host, ui, reseau } = await ouvrir({ inclureCoordonnees: true });
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponseAdresses([featureAmiens])));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    ui.resultats.children[0].children[0].click();
    expect(adresse.dataValue).toEqual({
      adresse: "8 Boulevard du Port",
      codePostal: "80000",
      ville: "Amiens",
      lat: 49.8957,
      lng: 2.3003,
    });
    expect([ui.adresse.value, ui.codePostal.value, ui.ville.value]).toEqual(["8 Boulevard du Port", "80000", "Amiens"]);
  });

  it("sans le réglage des coordonnées, la sélection ne remplit que les trois champs texte", async () => {
    vi.useFakeTimers();
    const { adresse, host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponseAdresses([featureAmiens])));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    ui.resultats.children[0].children[0].click();
    expect(adresse.dataValue).toEqual({ adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
  });

  it("« Revenir à la saisie manuelle » annule la recherche en cours et retire les suggestions", async () => {
    vi.useFakeTimers();
    const { adresse, host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponseAdresses([featureAmiens])));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    expect(reseau.fetch).toHaveBeenCalledTimes(1);
    const signal = (reseau.fetch.mock.calls[0]?.[1] as { signal: AbortSignal }).signal;
    host.bouton(ADRESSE_RETOUR_MANUEL).click();
    expect(signal.aborted).toBe(true);
    expect(adresse.mode).toBe("manuel");
    expect(ui.autocomplet.hidden).toBe(true);
    expect(ui.activation.hidden).toBe(false);
    expect(ui.resultats.children).toEqual([]);
  });

  it("distingue une recherche sans résultat d'un service qui refuse de répondre", async () => {
    vi.useFakeTimers();
    const { host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.resolve(reponseAdresses([])));
    saisir(ui.recherche, "zztest rue introuvable");
    vi.advanceTimersByTime(300);
    await flush();
    expect(ui.status.textContent).toBe(ADRESSE_AUCUN_RESULTAT);
    expect(ui.status.classes.has("tf-carte-error")).toBe(false);
    reseau.fetch.mockImplementationOnce(() => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    expect(ui.status.textContent).toBe(ADRESSE_SERVICE_INDISPONIBLE);
    expect(ui.status.classes.has("tf-carte-error")).toBe(true);
  });

  it("une erreur réseau n'empêche pas la saisie manuelle", async () => {
    vi.useFakeTimers();
    const { adresse, host, ui, reseau } = await ouvrir();
    host.bouton(ADRESSE_ACTIVATION_BOUTON).click();
    reseau.fetch.mockImplementationOnce(() => Promise.reject(new Error("réseau")));
    saisir(ui.recherche, "8 bd du Port Amiens");
    vi.advanceTimersByTime(300);
    await flush();
    expect(ui.status.textContent).toBe(ADRESSE_SERVICE_INDISPONIBLE);
    expect(ui.status.classes.has("tf-carte-error")).toBe(true);
    // La saisie manuelle reste disponible et pose la valeur.
    saisir(ui.adresse, "8 Boulevard du Port");
    saisir(ui.codePostal, "80000");
    saisir(ui.ville, "Amiens");
    expect(adresse.dataValue).toEqual({ adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
  });
});
