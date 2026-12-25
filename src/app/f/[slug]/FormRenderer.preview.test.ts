import { afterEach, describe, expect, it, vi } from "vitest";

type Handler = (arg: unknown) => void;

class FakeEl {
  hidden = false;
  className = "";
  textContent = "";
  parentNode: FakeEl | null = null;
  nextElementSibling: FakeEl | null = null;
  isConnected = false;
  children: FakeEl[] = [];
  listeners = new Map<string, Handler[]>();
  attrs = new Map<string, string>();
  classList = {
    toggle: (name: string, force?: boolean) => {
      const has = this.className.split(/\s+/).includes(name);
      const next = force ?? !has;
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      if (next) set.add(name); else set.delete(name);
      this.className = [...set].join(" ");
      return next;
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
  };
  constructor(public tag = "div") {}
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  appendChild(child: FakeEl) {
    child.parentNode = this;
    child.isConnected = true;
    this.children.push(child);
    this.children.forEach((c, i) => { c.nextElementSibling = this.children[i + 1] ?? null; });
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode.children.forEach((c, i) => { c.nextElementSibling = this.parentNode!.children[i + 1] ?? null; });
      this.parentNode = null;
    }
    this.isConnected = false;
  }
  addEventListener(type: string, handler: Handler) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), handler]);
  }
  dispatch(type: string, detail?: unknown) {
    for (const h of this.listeners.get(type) ?? []) h({ detail });
  }
  querySelector() { return null; }
  scrollIntoView() {}
}

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("FormRenderer preview", () => {
  it("ne déclenche aucun envoi ni widget ALTCHA en aperçu", async () => {
    type CreatedForm = {
      nosubmit: boolean;
      page: number;
      pages: unknown[];
      isLastPage: () => boolean;
      element: FakeEl;
      on: ReturnType<typeof vi.fn>;
      emit: ReturnType<typeof vi.fn>;
      setAlert: ReturnType<typeof vi.fn>;
      showErrors: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
      customErrors: unknown[];
    };
    const created: { options: Record<string, unknown>; schema: unknown; form: CreatedForm; host: FakeEl }[] = [];
    const fetchMock = vi.fn();
    const createdElements: FakeEl[] = [];
    const container = new FakeEl("div");

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { scrollTo: vi.fn(), location: { assign: vi.fn() } });
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        const el = new FakeEl(tag);
        createdElements.push(el);
        return el;
      },
    });

    // Capture React hooks so we can execute the component without a DOM renderer.
    const states: unknown[] = [];
    const refs: { current: unknown }[] = [];
    let stateCursor = 0;
    let refCursor = 0;
    const effects: Array<() => void | (() => void)> = [];

    vi.doMock("react", () => ({
      useState: (init: unknown) => {
        const i = stateCursor++;
        if (!(i in states)) states[i] = typeof init === "function" ? (init as () => unknown)() : init;
        return [states[i], (v: unknown) => { states[i] = typeof v === "function" ? (v as (p: unknown) => unknown)(states[i]) : v; }];
      },
      useRef: (init: unknown) => {
        const i = refCursor++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useEffect: (fn: () => void | (() => void)) => { effects.push(fn); },
    }));

    const withUploadUrls = vi.fn((schema: unknown) => ({ patched: true, schema }));
    const createUploadService = vi.fn(() => ({ uploadFile: vi.fn() }));

    vi.doMock("@formio/js", () => ({
      Formio: {
        createForm: async (host: FakeEl, schema: unknown, options: Record<string, unknown>) => {
          const form = {
            nosubmit: false,
            page: 0,
            pages: [],
            isLastPage: () => true,
            element: host,
            on: vi.fn(),
            emit: vi.fn(),
            setAlert: vi.fn(),
            showErrors: vi.fn(),
            destroy: vi.fn(),
            customErrors: [] as unknown[],
          };
          created.push({ options, schema, form, host });
          return form;
        },
      },
      Components: {},
    }));
    vi.doMock("altcha", () => ({}));
    vi.doMock("altcha/i18n/fr-fr", () => ({}));
    vi.doMock("./carte-component", () => ({ creerGestionnaireGoogle: () => ({ reinitialiser: vi.fn() }) }));
    vi.doMock("./widgets", () => ({ registerWidgets: vi.fn() }));
    vi.doMock("./upload-service", () => ({ withUploadUrls, createUploadService }));

    const mod = await import("./FormRenderer");
    const FormRenderer = mod.default as unknown as (props: Record<string, unknown>) => unknown;

    // "Render" the component: call it to register hooks, then run effects.
    FormRenderer({ slug: "mon-form", schema: { display: "form", components: [] }, preview: true, notice: null });

    // Provide container ref target expected by effect.
    const containerRef = refs[0];
    containerRef.current = container;

    // Run mount effect(s).
    const cleanups: Array<void | (() => void)> = [];
    for (const effect of effects) cleanups.push(effect());
    await flush();

    expect(created).toHaveLength(1);
    const { options, schema, form } = created[0];

    // Pas de service d'upload / pas de réécriture d'URLs en aperçu.
    expect(options.fileService).toBeUndefined();
    expect(withUploadUrls).not.toHaveBeenCalled();
    expect(schema).toEqual({ display: "form", components: [] });

    // Récupère le handler submit branché.
    const submitCalls = form.on.mock.calls.filter((c: unknown[]) => c[0] === "submit");
    expect(submitCalls).toHaveLength(1);
    const onSubmit = submitCalls[0][1] as (submission: unknown) => Promise<void>;

    // Aucun widget ALTCHA inséré dans le DOM (donc aucune requête /api/altcha).
    const altchaEls = createdElements.filter((el) => el.tag === "altcha-widget");
    expect(altchaEls).toHaveLength(1); // créé hors React
    expect(altchaEls[0].isConnected).toBe(false); // jamais inséré en preview

    fetchMock.mockClear();
    await onSubmit({ data: { nom: "Test" } });

    // Aucun POST soumission.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(form.emit).toHaveBeenCalledWith("submitError", "L’aperçu n’envoie aucune réponse.");
    expect(form.setAlert).toHaveBeenCalledWith("info", "Aperçu seulement : aucune réponse n’a été envoyée.");

    for (const cleanup of cleanups) if (typeof cleanup === "function") cleanup();
  });
});
