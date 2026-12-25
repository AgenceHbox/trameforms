import { afterEach, describe, expect, it, vi } from "vitest";
import { GEOCOMPLETE_CONSENTEMENT, GEOCOMPLETE_RETRAIT_GOOGLE, GEOCOMPLETE_TYPE } from "@/lib/geocomplete";

// Classe Field minimale : stocke la valeur comme Formio (dataValue) ; les écouteurs posés par le
// composant (this.addEventListener) sont reliés aux éléments factices du mini-DOM.
class FakeField {
  dataValue: unknown;
  disabled = false;
  component: Record<string, unknown>;
  refs: Record<string, unknown> = {};
  constructor(component: Record<string, unknown>, data: Record<string, unknown>) {
    this.component = component;
    this.dataValue = data[component.key as string] ?? "";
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

// --- Mini-DOM instrumenté : chaque script injecté, fetch et accès au stockage est consigné ---------

type Handler = (event: Record<string, unknown>) => void;
type Reseau = {
  scripts: FakeElement[];
  fetch: ReturnType<typeof vi.fn>;
  stockages: string[];
  document: { activeElement: FakeElement | null; head: FakeElement };
  window: Record<string, unknown>;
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
  href = "";
  target = "";
  rel = "";
  src = "";
  async = false;
  onerror: (() => void) | null = null;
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
      node.parent = this;
      this.children.push(node);
    }
  }
  appendChild(node: FakeElement) {
    if (node.tag === "script") this.reseau.scripts.push(node);
    this.append(node);
    return node;
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = [];
    this.append(...nodes);
  }
  querySelector(tag: string) {
    return this.descendants().find((node) => node.tag === tag) ?? null;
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
  bouton(texte: string) {
    const found = this.descendants().find((node) => node.tag === "button" && node.textContent === texte);
    if (!found) throw new Error(`Bouton « ${texte} » absent`);
    return found;
  }
}

function sentinelle(): Reseau {
  const reseau = {
    scripts: [],
    fetch: vi.fn(() => new Promise(() => undefined)),
    stockages: [],
    document: { activeElement: null, head: null as unknown as FakeElement },
    window: {},
  } as Reseau;
  reseau.document.head = new FakeElement("head", reseau);
  const interdit = (nom: string) => () => {
    reseau.stockages.push(nom);
    throw new Error(`${nom} : accès interdit`);
  };
  vi.stubGlobal("document", {
    createElement: (tag: string) => new FakeElement(tag, reseau),
    head: reseau.document.head,
    get activeElement() {
      return reseau.document.activeElement;
    },
    get cookie() {
      return interdit("document.cookie")();
    },
  });
  Object.defineProperties(reseau.window, {
    localStorage: { get: interdit("localStorage") },
    sessionStorage: { get: interdit("sessionStorage") },
  });
  vi.stubGlobal("window", reseau.window);
  vi.stubGlobal("fetch", reseau.fetch);
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: interdit("navigator.geolocation") } });
  return reseau;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const CLE = `AIza${"Z".repeat(35)}`;
const ADRESSE_FORMATEE = "8 Bd du Port, 80000 Amiens, France";

type Ui = Record<string, FakeElement>;
type Instance = FakeField & { ui: Ui; mode: string; attach(host: unknown): unknown; detach(): unknown };

// Bibliothèque Places factice : nouvelle API (AutocompleteSuggestion) et ancienne (AutocompleteService).
function placesFactices(options: { nouvelleEchoue?: boolean } = {}) {
  const appels = { nouvelle: [] as Record<string, unknown>[], ancienne: [] as Record<string, unknown>[], details: 0 };
  const library = {
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: {
      fetchAutocompleteSuggestions: (request: Record<string, unknown>) => {
        appels.nouvelle.push(request);
        if (options.nouvelleEchoue) return Promise.reject(new Error("Places API (New) non activée"));
        return Promise.resolve({
          suggestions: [
            {
              placePrediction: {
                text: { toString: () => "8 Boulevard du Port, Amiens, France" },
                toPlace: () => {
                  const place: { formattedAddress?: string; fetchFields: () => Promise<unknown> } = {
                    fetchFields: () => {
                      place.formattedAddress = ADRESSE_FORMATEE;
                      return Promise.resolve({});
                    },
                  };
                  return place;
                },
              },
            },
          ],
        });
      },
    },
    AutocompleteService: class {
      getPlacePredictions(request: Record<string, unknown>, callback: (p: unknown, s: string) => void) {
        appels.ancienne.push(request);
        callback([{ description: "8 Boulevard du Port, Amiens, France", place_id: "zztest-1" }], "OK");
      }
    },
    PlacesService: class {
      getDetails(_request: Record<string, unknown>, callback: (p: unknown, s: string) => void) {
        appels.details += 1;
        callback({ formatted_address: ADRESSE_FORMATEE }, "OK");
      }
    },
  };
  return { library, appels };
}

// Monte un formulaire (un enregistrement = un montage) avec un ou plusieurs champs GeoComplete.
async function monter(settings: Record<string, unknown>[] = [{}]) {
  vi.resetModules();
  const reseau = sentinelle();
  const { registerGeoCompleteComponent } = await import("./geocomplete-component");
  const registry: Record<string, unknown> = { field: FakeField };
  registerGeoCompleteComponent({ components: registry, addComponent: (name, component) => (registry[name] = component) });
  const GeoComplete = registry[GEOCOMPLETE_TYPE] as unknown as new (c: Record<string, unknown>, d: Record<string, unknown>) => Instance;
  const champs = settings.map((extra, index) => {
    const instance = new GeoComplete({ key: `q${116 + index}_adresse`, label: "Adresse", ...extra }, {});
    const host = new FakeElement("div", reseau);
    instance.attach(host);
    return { instance, host, ui: instance.ui };
  });
  // Google répond au script : la bibliothèque Places est importée.
  const repondreGoogle = (library: unknown) => {
    const script = reseau.scripts.at(-1)!;
    const callback = new URL(script.src).searchParams.get("callback")!;
    reseau.window.google = { maps: { importLibrary: (name: string) => (name === "places" ? Promise.resolve(library) : Promise.reject(new Error(name))) } };
    (reseau.window[callback] as () => void)();
  };
  // Montage suivant sur la même page (navigation /f/A → /f/B) : FormRenderer réenregistre les widgets.
  const remonter = (extra: Record<string, unknown>) => {
    registerGeoCompleteComponent({ components: registry, addComponent: () => expect.unreachable() });
    const instance = new GeoComplete({ key: "q200_adresse", label: "Adresse", ...extra }, {});
    instance.attach(new FakeElement("div", reseau));
    return instance;
  };
  return { reseau, champs, repondreGoogle, remonter };
}

const saisir = (champ: FakeElement, valeur: string) => {
  champ.focus();
  champ.value = valeur;
  champ.dispatch("input");
};

describe("enregistrement", () => {
  it("fournit un schéma de champ saisissable, une valeur vide chaîne", async () => {
    const { champs } = await monter();
    expect(champs[0].instance.dataValue).toBe("");
    expect(champs[0].instance.render()).toContain("tfGeoComplete");
  });
});

describe("état initial : saisie libre, aucune requête tierce", () => {
  it("sans clé : champ texte seul, pas d'offre Google, la valeur suit la saisie", async () => {
    const { reseau, champs } = await monter([{ placeholder: "Votre adresse" }]);
    const { instance, ui } = champs[0];
    expect(instance.mode).toBe("libre");
    expect(ui.consent.hidden).toBe(true);
    expect(ui.information.hidden).toBe(true);
    expect(ui.input.placeholder).toBe("Votre adresse");
    saisir(ui.input, "  1 rue du Test,\n87000 Limoges ");
    expect(instance.dataValue).toBe("1 rue du Test, 87000 Limoges");
    expect(reseau.scripts).toEqual([]);
    expect(reseau.fetch).not.toHaveBeenCalled();
    expect(reseau.stockages).toEqual([]);
  });

  it("avec clé : offre de consentement à deux boutons de même poids, rien de chargé avant le choix", async () => {
    vi.useFakeTimers();
    const { reseau, champs } = await monter([{ googleMapsKey: CLE, politiqueConfidentialiteUrl: "https://www.exemple.zztest/vie-privee" }]);
    const { ui, host } = champs[0];
    expect(ui.consent.hidden).toBe(false);
    expect(ui.accepter.className).toBe(ui.refuser.className);
    expect(host.descendants().some((n) => n.tag === "a" && n.href === "https://www.exemple.zztest/vie-privee" && !n.hidden)).toBe(true);
    saisir(ui.input, "8 bd du Port Amiens");
    vi.advanceTimersByTime(1000);
    await flush();
    expect(reseau.scripts).toEqual([]);
  });

  it("refuser : plus d'offre, aucun script, saisie libre", async () => {
    const { reseau, champs } = await monter([{ googleMapsKey: CLE }, { googleMapsKey: CLE }]);
    champs[0].host.bouton(GEOCOMPLETE_CONSENTEMENT.refuser).click();
    for (const { instance, ui } of champs) {
      expect(instance.mode).toBe("libre");
      expect(ui.consent.hidden).toBe(true);
    }
    expect(reseau.scripts).toEqual([]);
  });
});

describe("suggestions Google après accord", () => {
  it("accepter charge Maps + Places une fois pour tous les champs de la page", async () => {
    const { reseau, champs } = await monter([{ googleMapsKey: CLE }, { googleMapsKey: CLE }]);
    champs[0].host.bouton(GEOCOMPLETE_CONSENTEMENT.accepter).click();
    expect(champs.map(({ instance }) => instance.mode)).toEqual(["google", "google"]);
    expect(reseau.scripts).toHaveLength(1);
    const url = new URL(reseau.scripts[0].src);
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/js");
    expect(url.searchParams.get("key")).toBe(CLE);
    expect(url.searchParams.get("libraries")).toBe("places");
    expect(champs[0].ui.retirer.hidden).toBe(false);
  });

  it("la frappe propose des adresses ; le choix pose l'adresse formatée de Google", async () => {
    vi.useFakeTimers();
    const { champs, repondreGoogle } = await monter([{ googleMapsKey: CLE, allowedCountry: "UK" }]);
    const { instance, ui, host } = champs[0];
    host.bouton(GEOCOMPLETE_CONSENTEMENT.accepter).click();
    const { library, appels } = placesFactices();
    repondreGoogle(library);
    await flush();
    saisir(ui.input, "8 bd du Port");
    expect(instance.dataValue).toBe("8 bd du Port");
    vi.advanceTimersByTime(300);
    await flush();
    expect(appels.nouvelle).toHaveLength(1);
    expect(appels.nouvelle[0]).toMatchObject({ input: "8 bd du Port", includedRegionCodes: ["gb"] });
    expect(ui.resultats.children).toHaveLength(1);
    ui.resultats.children[0].children[0].click();
    await flush();
    expect(instance.dataValue).toBe(ADRESSE_FORMATEE);
    expect(ui.input.value).toBe(ADRESSE_FORMATEE);
    expect(ui.resultats.children).toEqual([]);
  });

  it("bascule sur l'ancienne API Places si la nouvelle n'est pas activée sur la clé", async () => {
    vi.useFakeTimers();
    const { champs, repondreGoogle } = await monter([{ googleMapsKey: CLE }]);
    const { instance, ui, host } = champs[0];
    host.bouton(GEOCOMPLETE_CONSENTEMENT.accepter).click();
    const { library, appels } = placesFactices({ nouvelleEchoue: true });
    repondreGoogle(library);
    await flush();
    saisir(ui.input, "8 bd du Port");
    vi.advanceTimersByTime(300);
    await flush();
    expect(appels.ancienne).toHaveLength(1);
    expect(appels.ancienne[0].componentRestrictions).toBeUndefined();
    ui.resultats.children[0].children[0].click();
    await flush();
    expect(appels.details).toBe(1);
    expect(instance.dataValue).toBe(ADRESSE_FORMATEE);
  });

  it("le retrait vaut pour la page : suggestions retirées, réponses en vol ignorées, valeur gardée", async () => {
    vi.useFakeTimers();
    const { champs, repondreGoogle } = await monter([{ googleMapsKey: CLE }, { googleMapsKey: CLE }]);
    const [premier, second] = champs;
    premier.host.bouton(GEOCOMPLETE_CONSENTEMENT.accepter).click();
    const { library, appels } = placesFactices();
    repondreGoogle(library);
    await flush();
    saisir(premier.ui.input, "8 bd du Port");
    vi.advanceTimersByTime(300);
    await flush();
    expect(premier.ui.resultats.children).toHaveLength(1);
    // Une frappe programmée, puis le retrait avant son échéance.
    saisir(premier.ui.input, "8 bd du Port Amiens");
    premier.host.bouton(GEOCOMPLETE_RETRAIT_GOOGLE).click();
    vi.advanceTimersByTime(1000);
    await flush();
    expect(appels.nouvelle).toHaveLength(1);
    for (const { instance, ui } of [premier, second]) {
      expect(instance.mode).toBe("libre");
      expect(ui.consent.hidden).toBe(true); // un retrait ne se redemande pas
      expect(ui.resultats.children).toEqual([]);
    }
    expect(premier.instance.dataValue).toBe("8 bd du Port Amiens");
  });

  it("un nouveau montage (formulaire suivant) repart sans choix", async () => {
    const { champs, remonter } = await monter([{ googleMapsKey: CLE }]);
    champs[0].host.bouton(GEOCOMPLETE_CONSENTEMENT.accepter).click();
    expect(champs[0].instance.mode).toBe("google");
    const suivant = remonter({ googleMapsKey: CLE });
    expect(suivant.mode).toBe("libre");
    expect(suivant.ui.consent.hidden).toBe(false);
  });
});
