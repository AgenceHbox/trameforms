// Composant des widgets de bibliothèque : échange avec le cadre, sur un Formio et un DOM réduits au
// nécessaire. Le rendu réel se vérifie dans un navigateur (docs/adr/0003, « Preuves »).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIDGET_FRAME_KEY } from "@/lib/widgets/library";
import { WIDGET_FIELD_MESSAGES } from "@/lib/widgets/library-messages";
import { collectWidgetValues, registerLibraryWidgetComponent, SUBMIT_REPLY_TIMEOUT_MS } from "./library-widget-component";

type Message = Record<string, unknown>;

class FakeElement {
  className = "";
  textContent = "";
  title = "";
  src = "";
  referrerPolicy = "";
  style: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: FakeElement[] = [];
  sent: Message[] = [];
  contentWindow = { postMessage: (message: Message) => this.sent.push(message) };
  focused = false;
  click = () => {};
  constructor(readonly tag: string) {}
  focus() {
    this.focused = true;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  replaceChildren(...children: FakeElement[]) {
    this.children = children;
  }
}

class FakeField {
  static schema(...parts: object[]) {
    return Object.assign({}, ...parts);
  }
  refs: Record<string, unknown> = {};
  dataValue: unknown = null;
  disabled = false;
  builderMode = false;
  options: Record<string, unknown> = {};
  listener: ((event: { source: unknown; data: unknown }) => void) | undefined;
  host = new FakeElement("div");
  constructor(readonly component: Record<string, unknown>) {}
  loadRefs() {
    this.refs = { tfWidget: this.host };
  }
  addEventListener(target: unknown, _type: string, handler: () => void) {
    if (target instanceof FakeElement) target.click = handler;
    else this.listener = handler;
  }
  updateValue(value: unknown, flags: { resetValue?: boolean } = {}) {
    // Comme Formio : null ne remplace la valeur qu'avec `resetValue`.
    if (value === null && !flags.resetValue) return false;
    this.dataValue = value;
    return true;
  }
  setValue(value: unknown) {
    this.dataValue = value;
    return true;
  }
  render(content: string) {
    return content;
  }
  attach() {}
  detach() {}
}

type Instance = FakeField & {
  attach: (element: unknown) => void;
  detach: () => void;
  requestValue: (draft?: boolean) => Promise<void> | null;
};

const frame = {
  src: "/widget-frame/11111111-1111-4111-8111-111111111111",
  hosts: [] as string[],
  height: 150,
  settings: { max: 3 },
  valueSchema: { type: "string", maxLength: 5 },
};

function mount(over: object = {}, component: object = {}, builderMode = false) {
  const registry = { field: FakeField } as Record<string, unknown>;
  registerLibraryWidgetComponent({ components: registry, addComponent: (name, value) => (registry[name] = value) });
  const Component = registry.widgetBibliotheque as new (component: object) => Instance;
  const instance = new Component({ key: "w", label: "Compteur", validate: { required: true }, [WIDGET_FRAME_KEY]: { ...frame, ...over }, ...component });
  instance.builderMode = builderMode;
  instance.attach({});
  const iframe = instance.host.children.find(({ tag }) => tag === "iframe");
  const status = instance.host.children.at(-1)!;
  const receive = (data: Message, source: unknown = iframe?.contentWindow) => instance.listener?.({ source, data: { trameforms: 1, ...data } });
  return { instance, iframe, status, receive };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { createElement: (tag: string) => new FakeElement(tag) });
  vi.stubGlobal("window", {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("éditeur de l'administration", () => {
  function mountInBuilder(option: (component: object) => object | null) {
    const registry = { field: FakeField } as Record<string, unknown>;
    registerLibraryWidgetComponent({ components: registry, addComponent: (name, value) => (registry[name] = value) });
    const Component = registry.widgetBibliotheque as new (component: object) => Instance;
    const instance = new Component({ key: "w", label: "Compteur", widgetSettings: { max: 7 } });
    Object.assign(instance, { builderMode: true, options: { trameformsWidgetFrame: option } });
    instance.attach({});
    return { instance, iframe: instance.host.children.find(({ tag }) => tag === "iframe") };
  }

  it("prend le cadre donné par l'éditeur, inerte et sans effet sur la valeur", () => {
    const { instance, iframe } = mountInBuilder((component) => ({ ...frame, settings: (component as { widgetSettings: object }).widgetSettings }));
    expect(iframe).toMatchObject({ src: frame.src, inert: true, attributes: { sandbox: "allow-scripts" } });
    const receive = (data: Message) => instance.listener?.({ source: iframe!.contentWindow, data: { trameforms: 1, ...data } });
    receive({ type: "ready" });
    expect(iframe!.sent[0]).toMatchObject({ type: "init", settings: { max: 7 } });
    receive({ type: "value", value: "abc" });
    expect(instance.dataValue).toBeNull();
  });

  it("affiche le champ indisponible quand le widget n'est plus dans la bibliothèque", () => {
    const { instance, iframe } = mountInBuilder(() => null);
    expect(iframe).toBeUndefined();
    expect(instance.host.children[0].textContent).toBe(WIDGET_FIELD_MESSAGES.unavailable);
  });
});

describe("cadre", () => {
  it("est isolé et porte le nom du champ", () => {
    const { iframe } = mount();
    expect(iframe!.attributes.sandbox).toBe("allow-scripts");
    expect(iframe).toMatchObject({ title: "Compteur", src: frame.src, referrerPolicy: "no-referrer", style: { height: "150px" } });
  });

  it("n'est pas créé pour une adresse refusée ou absente", () => {
    for (const src of ["javascript:alert(1)", "/admin/forms", undefined]) {
      const { instance, iframe } = mount({ src });
      expect(iframe).toBeUndefined();
      expect(instance.host.children[0].textContent).toBe(WIDGET_FIELD_MESSAGES.unavailable);
      expect(instance.requestValue()).toBeNull();
    }
  });

  it("annonce sous le widget les hôtes joints, hébergeur ou service déclaré", () => {
    const note = (over: object) => mount(over).instance.host.children.find(({ className }) => className === "tf-widget-note");
    expect(note({ hosts: ["api.zztest.example"] })?.textContent).toBe(
      "Ce champ fait appel à api.zztest.example, qui peut recevoir votre adresse IP et ce que vous y saisissez.",
    );
    expect(note({})).toBeUndefined();
  });

  describe("hébergé ailleurs", () => {
    const hosted = (path: string) => ({ src: `https://widgets.zztest.example/${path}`, hosts: ["widgets.zztest.example", "api.zztest.example"] });
    const panelOf = (instance: Instance) => instance.host.children.find(({ className }) => className === "tf-widget-offer");
    const textsOf = (instance: Instance) => panelOf(instance)!.children.map(({ textContent }) => textContent);
    const buttonOf = (instance: Instance) => panelOf(instance)!.children.at(-1)!;

    it("n'est chargé qu'à la demande, les hôtes joints étant annoncés avant", () => {
      const { instance, iframe } = mount(hosted("demande"));
      expect(iframe).toBeUndefined();
      expect(instance.requestValue()).toBeNull();
      expect(textsOf(instance)).toEqual([WIDGET_FIELD_MESSAGES.hostedNotice, expect.stringContaining("widgets.zztest.example et api.zztest.example, qui peuvent"), WIDGET_FIELD_MESSAGES.hostedLoad]);

      buttonOf(instance).click();
      expect(panelOf(instance)).toBeUndefined();
      expect(instance.host.children[0]).toMatchObject({ tag: "iframe", src: hosted("demande").src, focused: true, attributes: { sandbox: "allow-scripts" } });

      // Étape redessinée (Précédent) : déjà demandé, il revient seul. Un autre champ, lui, redemande.
      expect(mount(hosted("demande")).iframe).toBeDefined();
      expect(mount(hosted("demande"), { key: "autre" }).iframe).toBeUndefined();
    });

    it("garde la réponse d'un brouillon repris sans être chargé, et le dit", () => {
      const { instance } = mount(hosted("brouillon"));
      expect(textsOf(instance)).not.toContain(WIDGET_FIELD_MESSAGES.hostedAnswered);
      instance.setValue("abc");
      expect(textsOf(instance)).toContain(WIDGET_FIELD_MESSAGES.hostedAnswered);
      expect(instance.dataValue).toBe("abc");
    });

    it("n'est jamais contacté depuis l'éditeur", () => {
      const { instance, iframe } = mount(hosted("editeur"), {}, true);
      expect(iframe).toBeUndefined();
      expect(buttonOf(instance)).toMatchObject({ inert: true });
    });
  });

  it("signale un chargement trop long", () => {
    const { status } = mount();
    vi.advanceTimersByTime(15_000);
    expect(status.textContent).toBe(WIDGET_FIELD_MESSAGES.slow);
  });
});

describe("messages", () => {
  it("remet au widget ses seuls réglages, valeur et contexte", () => {
    const { iframe, receive } = mount();
    receive({ type: "ready" });
    expect(iframe!.sent).toEqual([
      { trameforms: 1, type: "init", settings: { max: 3 }, value: null, label: "Compteur", readOnly: false, required: true, locale: "fr" },
    ]);
  });

  it("ignore un autre émetteur et un message mal formé", () => {
    const { instance, iframe, receive } = mount();
    receive({ type: "value", value: "abc" }, {});
    receive({ type: "value", value: "abc", extra: 1 });
    receive({ type: "value", value: "x".repeat(200_000) });
    receive({ type: "height", height: "900" });
    expect(instance.dataValue).toBeNull();
    expect(iframe!.style.height).toBe("150px");
    receive({ type: "height", height: 99_999 });
    expect(iframe!.style.height).toBe("2000px");
  });

  it("prend la valeur, prévient si elle sera refusée, et sait la vider", () => {
    const { instance, status, receive } = mount();
    receive({ type: "ready" });
    receive({ type: "value", value: "abc" });
    expect(instance.dataValue).toBe("abc");
    expect(status.textContent).toBe("");
    receive({ type: "value", value: "trop long" });
    expect(status.textContent).toBe(WIDGET_FIELD_MESSAGES.invalid);
    receive({ type: "value", value: "" });
    expect(instance.dataValue).toBeNull();
    expect(status.textContent).toBe("");
  });

  it("n'accepte rien d'un champ en lecture seule ni d'un widget statique", () => {
    const locked = mount();
    locked.instance.disabled = true;
    locked.receive({ type: "value", value: "abc" });
    expect(locked.instance.dataValue).toBeNull();
    const statique = mount({ valueSchema: null });
    statique.receive({ type: "ready" });
    statique.receive({ type: "value", value: "abc" });
    expect(statique.instance.dataValue).toBeNull();
    expect(statique.instance.requestValue()).toBeNull();
  });

  it("transmet une valeur posée par le formulaire, sans renvoyer celle du widget", () => {
    const { instance, iframe, receive } = mount();
    receive({ type: "ready" });
    receive({ type: "value", value: "abc" });
    instance.setValue("abc");
    expect(iframe!.sent).toHaveLength(1);
    instance.setValue("def");
    expect(iframe!.sent.at(-1)).toEqual({ trameforms: 1, type: "update", value: "def", readOnly: false });
  });
});

describe("valeur finale", () => {
  it("attend la réponse du widget ; incomplète, un champ obligatoire est vide, sauf pour un brouillon", async () => {
    const { instance, iframe, receive } = mount();
    receive({ type: "ready" });
    const wait = collectWidgetValues([{ everyComponent: (visit) => visit(instance) } as { everyComponent: (visit: (c: Instance) => void) => void }]);
    expect(iframe!.sent.at(-1)).toEqual({ trameforms: 1, type: "submit" });
    receive({ type: "submit", value: "abc", valid: true });
    await wait;
    expect(instance.dataValue).toBe("abc");

    const draft = instance.requestValue(true);
    receive({ type: "submit", value: "ab", valid: false });
    await draft;
    expect(instance.dataValue).toBe("ab");

    const final = instance.requestValue();
    receive({ type: "submit", value: "ab", valid: false });
    await final;
    expect(instance.dataValue).toBeNull();
  });

  it("n'attend pas indéfiniment un widget muet, ni un cadre retiré", async () => {
    const { instance, receive } = mount();
    receive({ type: "ready" });
    const silent = instance.requestValue();
    await vi.advanceTimersByTimeAsync(SUBMIT_REPLY_TIMEOUT_MS);
    await silent;
    const removed = instance.requestValue();
    instance.detach();
    await removed;
    expect(instance.requestValue()).toBeNull();
  });

  it("n'attend rien d'un formulaire sans widget de bibliothèque", () => {
    expect(collectWidgetValues([{}, { everyComponent: () => {} }])).toBeNull();
  });
});
