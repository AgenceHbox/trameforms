// Cadre isolé d'un widget de bibliothèque (ADR 0003) : politique, document servi, bibliothèque
// JavaScript. L'effet réel de l'isolation se prouve dans un navigateur (docs/adr/0003, « Preuves »).

import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { publicFrameAncestors, widgetFrameCsp, widgetFrameResponse, widgetInnerDocument, widgetShellDocument } from "./frame";
import { WIDGET_CLIENT_SCRIPT } from "./frame-client";
import type { WidgetManifest } from "./manifest";

const manifest = (permissions: WidgetManifest["permissions"] = []): WidgetManifest => ({
  id: "zztest.compteur",
  version: "1.0.0",
  contractVersion: "^1.1",
  runtime: "iframe",
  kind: "field",
  label: 'ZZTEST "Compteur" <b>',
  description: "ZZTEST",
  author: "ZZTEST",
  settings: [],
  value: { schema: { type: "string", maxLength: 100 } },
  permissions,
});
const inline = { type: "inline" as const, html: "<p>ZZTEST</p>", css: "p{color:red}", js: "var a = 1;" };
const directives = (csp: string) => Object.fromEntries(csp.split("; ").map((part) => [part.split(" ")[0], part.split(" ").slice(1).join(" ")]));

describe("widgetFrameCsp", () => {
  it("sans hôte déclaré, n'autorise que le code du widget", () => {
    const csp = directives(widgetFrameCsp(manifest(), "'self'"));
    expect(csp).toMatchObject({
      sandbox: "allow-scripts",
      "default-src": "'none'",
      "script-src": "'unsafe-inline'",
      "connect-src": "'none'",
      "img-src": "data: blob:",
      "frame-src": "'none'",
      "form-action": "'none'",
      "base-uri": "'none'",
      "frame-ancestors": "'self'",
    });
    expect(csp.sandbox).not.toContain("allow-same-origin");
  });

  it("ajoute les hôtes déclarés en https, jamais un texte qui ouvrirait une directive", () => {
    const hosts = ["api.zztest.example", "a;script-src *", "*", "x y"];
    const csp = widgetFrameCsp(manifest([{ id: "network:fetch", hosts, raison: "ZZTEST" }]), "'self'");
    expect(directives(csp)["connect-src"]).toBe("https://api.zztest.example");
    expect(directives(csp)["script-src"]).toBe("'unsafe-inline' https://api.zztest.example");
    expect(csp).not.toContain("*");
  });
});

describe("publicFrameAncestors", () => {
  it("suit EMBED_ALLOWED_ORIGINS sans jamais exclure la page de l'instance", () => {
    expect(publicFrameAncestors(undefined)).toBe("*");
    expect(publicFrameAncestors("https://zztest.example")).toBe("'self' https://zztest.example");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(publicFrameAncestors("pas une origine")).toBe("'self'");
  });
});

describe("document du cadre", () => {
  it("garde le code du widget dans sa balise", () => {
    const html = widgetInnerDocument({ ...inline, css: "a{}</style><script>x()</script>", js: 'var s = "</script><!-- <script>";' });
    expect(html).toContain('var s = "<\\/script><\\x21-- <script>";');
    expect(html).toContain("a{}<\\/style>");
    // Bibliothèque injectée avant le code du widget.
    expect(html.indexOf("JFCustomWidget")).toBeLessThan(html.indexOf("var s ="));
  });

  it("échappe titre et srcdoc, et isole le second cadre", () => {
    const html = widgetShellDocument(manifest().label, inline);
    expect(html).toContain('title="ZZTEST &quot;Compteur&quot; &lt;b>"');
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).not.toContain("allow-same-origin");
    // Tout le code du widget est dans l'attribut : aucune balise du widget au premier niveau.
    expect(html).not.toContain("<p>ZZTEST</p>");
    expect(html).toContain("&lt;p>ZZTEST&lt;/p>");
  });

  it("répond 404 sans cache si la version est introuvable ou hébergée ailleurs", async () => {
    const options = { frameAncestors: "'self'", cacheControl: "private, max-age=300" };
    for (const version of [null, { manifest: manifest(), source: { type: "hosted" as const, url: "https://zztest.example/" } }]) {
      const response = widgetFrameResponse(version, options);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    const response = widgetFrameResponse({ manifest: manifest(), source: inline }, options);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

type Api = {
  subscribe: (name: string, callback: (data: { value: unknown }) => void) => void;
  sendData: (data: unknown) => void;
  sendSubmit: (data: unknown) => void;
  getWidgetSettings: () => Record<string, unknown>;
  getWidgetSetting: (name: string) => unknown;
  requestFrameResize: (size: unknown) => void;
  isWidgetRequired: () => boolean;
  isReadOnly: () => boolean;
  getLocale: () => string;
};

// Fenêtre minimale : la bibliothèque n'a besoin que des messages et de la hauteur du document.
function openWidget(height = 0) {
  const sent: Record<string, unknown>[] = [];
  const handlers: Record<string, (event: unknown) => void> = {};
  const parent = { postMessage: (message: Record<string, unknown>) => sent.push(structuredClone(message)) };
  const window: Record<string, unknown> = {
    parent,
    addEventListener: (name: string, handler: (event: unknown) => void) => (handlers[name] = handler),
  };
  const document = {
    readyState: "complete",
    documentElement: { clientWidth: height ? 300 : 0, lang: "", getBoundingClientRect: () => ({ height }) },
  };
  const context = createContext({ window, document, setTimeout: (run: () => void) => run(), console: { warn: vi.fn(), error: vi.fn() } });
  runInContext(WIDGET_CLIENT_SCRIPT, context);
  const deliver = (data: unknown, source: unknown = parent) => handlers.message({ data, source });
  const init = (over: object = {}) =>
    deliver({ trameforms: 1, type: "init", settings: { questions: "a" }, value: null, label: "Mon champ", readOnly: false, required: true, locale: "fr", ...over });
  return { api: window.JFCustomWidget as Api, window, sent, deliver, init };
}

describe("bibliothèque JFCustomWidget", () => {
  it("se signale, puis remet valeur, réglages et contexte aux abonnés", () => {
    const { api, sent, init } = openWidget();
    expect(sent).toEqual([{ trameforms: 1, type: "ready" }]);
    const ready = vi.fn();
    const populate = vi.fn();
    api.subscribe("ready", ready);
    api.subscribe("populate", populate);
    init({ value: "ZZTEST" });
    expect(ready).toHaveBeenCalledExactlyOnceWith({ value: "ZZTEST" });
    expect(populate).toHaveBeenCalledExactlyOnceWith({ value: "ZZTEST" });
    expect(api.getWidgetSettings()).toEqual({ questions: "a" });
    expect(api.getWidgetSetting("questions")).toBe("a");
    // Un widget Jotform emploie souvent une majuscule initiale.
    expect(api.getWidgetSetting("Questions")).toBe("a");
    expect(api.getWidgetSetting("QuestionLabel")).toBe("Mon champ");
    expect(api.getWidgetSetting("inconnu")).toBeUndefined();
    expect([api.isWidgetRequired(), api.isReadOnly(), api.getLocale()]).toEqual([true, false, "fr"]);
    // Un abonnement tardif est servi.
    const late = vi.fn();
    api.subscribe("ready", late);
    expect(late).toHaveBeenCalledOnce();
  });

  it("envoie la valeur et répond à la demande finale, avec ou sans abonné", () => {
    const { api, sent, init, deliver } = openWidget();
    init();
    api.sendData({ value: "un" });
    expect(sent.at(-1)).toEqual({ trameforms: 1, type: "value", value: "un" });
    deliver({ trameforms: 1, type: "submit" });
    expect(sent.at(-1)).toEqual({ trameforms: 1, type: "submit", value: "un", valid: true });
    api.subscribe("submit", () => api.sendSubmit({ valid: false, value: "" }));
    deliver({ trameforms: 1, type: "submit" });
    expect(sent.at(-1)).toEqual({ trameforms: 1, type: "submit", value: "", valid: false });
  });

  it("ignore un message qui ne vient pas du cadre parent", () => {
    const { api, deliver } = openWidget();
    const ready = vi.fn();
    api.subscribe("ready", ready);
    deliver({ trameforms: 1, type: "init", settings: {}, value: "faux" }, {});
    expect(ready).not.toHaveBeenCalled();
  });

  it("adapte la hauteur jusqu'à ce que le widget demande la sienne", () => {
    const { api, sent, init } = openWidget(120.2);
    init();
    expect(sent.at(-1)).toEqual({ trameforms: 1, type: "height", height: 121 });
    api.requestFrameResize({ width: 300, height: "240px" });
    expect(sent.at(-1)).toEqual({ trameforms: 1, type: "height", height: 240 });
  });

  it("ne peut pas être remplacée par la page du widget", () => {
    const { window } = openWidget();
    expect(Object.getOwnPropertyDescriptor(window, "JFCustomWidget")).toMatchObject({ writable: false, configurable: false });
    expect(window.TrameformsWidget).toBe(window.JFCustomWidget);
  });
});
