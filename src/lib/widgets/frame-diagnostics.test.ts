// Aperçu de l'éditeur (ADR 0003) : même isolation que le cadre servi, et diagnostics rapportés comme du
// simple texte.

import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { widgetFrameCsp, widgetInnerDocument, widgetPreviewDocument, widgetShellDocument } from "./frame";
import { parseWidgetDiagnostic, SHELL_PROBE_SCRIPT, widgetProbeScript } from "./frame-diagnostics";
import type { WidgetManifest } from "./manifest";

const permissions: WidgetManifest["permissions"] = [{ id: "network:fetch", hosts: ["api.zztest.example"], raison: "ZZTEST" }];
const source = { type: "inline" as const, html: "<p>\nZZTEST</p>", css: "p{\ncolor:red}", js: "ligne1();\nligne2();" };
const unescape = (text: string) => text.replaceAll("&lt;", "<").replaceAll("&quot;", '"').replaceAll("&amp;", "&");

describe("document d'aperçu", () => {
  const html = widgetPreviewDocument('ZZTEST "x" <b>', source, { permissions });
  const policy = unescape(/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)![1]);

  it("porte la même politique que le cadre servi, avant tout script", () => {
    const served = widgetFrameCsp({ permissions }, "'self'").split("; ");
    expect(policy.split("; ")).toEqual(served.filter((part) => !part.startsWith("sandbox") && !part.startsWith("frame-ancestors")));
    expect(policy).toContain("connect-src https://api.zztest.example");
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"));
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).not.toContain("allow-same-origin");
  });

  it("n'ajoute aucune sonde au cadre servi dans un formulaire", () => {
    expect(widgetShellDocument("ZZTEST", source)).not.toContain("diagnostic");
    expect(widgetInnerDocument(source)).not.toContain("diagnostic");
  });

  it("connaît la ligne où commence le JavaScript de l'auteur", () => {
    const inner = unescape(/srcdoc="([^"]*)"/.exec(html)![1]);
    const first = Number(/var first = (\d+);/.exec(inner)![1]);
    expect(inner.split("\n")[first - 1]).toContain("ligne1();");
    expect(inner.split("\n")[first]).toContain("ligne2();");
  });
});

describe("parseWidgetDiagnostic", () => {
  const message = { trameforms: 1, type: "diagnostic", kind: "error", text: "ZZTEST", directive: "", line: 3 };

  it("accepte un message conforme et borne ses textes", () => {
    expect(parseWidgetDiagnostic(message)).toEqual({ kind: "error", text: "ZZTEST", directive: "", line: 3 });
    expect(parseWidgetDiagnostic({ ...message, text: "x".repeat(9000), directive: "y".repeat(9000) })).toMatchObject({ text: "x".repeat(500), directive: "y".repeat(40) });
  });

  it.each([
    [null],
    ["diagnostic"],
    [[message]],
    [{ ...message, trameforms: 2 }],
    [{ ...message, kind: "autre" }],
    [{ ...message, text: { html: "<b>" } }],
    [{ ...message, line: -1 }],
    [{ ...message, line: 1.5 }],
    [{ ...message, enTrop: true }],
    [{ trameforms: 1, type: "diagnostic", kind: "error", text: "x", directive: "" }],
  ])("ignore %j", (data) => {
    expect(parseWidgetDiagnostic(data)).toBeNull();
  });
});

describe("sondes", () => {
  function run(script: string) {
    const listeners: Record<string, (event: unknown) => void> = {};
    const sent: unknown[] = [];
    const listen = (name: string, listener: (event: unknown) => void) => {
      listeners[name] = listener;
    };
    const original = vi.fn();
    const window = { parent: { postMessage: (data: unknown) => sent.push(data) }, addEventListener: listen };
    const sandbox = createContext({ window, document: { addEventListener: listen }, console: { error: original, warn: original } });
    runInContext(script, sandbox);
    return { listeners, sandbox, original, sent: () => sent.map(parseWidgetDiagnostic), window };
  }

  it("rapportent erreurs, promesses rejetées, fichiers introuvables et appels bloqués", () => {
    const probe = run(widgetProbeScript(10));
    probe.listeners.error({ target: probe.window, message: "ReferenceError: zz", lineno: 12 });
    probe.listeners.error({ target: { src: "https://cdn.zztest.example/x.js" }, lineno: 0 });
    probe.listeners.unhandledrejection({ reason: "refus" });
    probe.listeners.securitypolicyviolation({ blockedURI: "https://api.zztest.example", effectiveDirective: "connect-src" });
    runInContext('console.warn("attention", { a: 1 })', probe.sandbox);
    expect(probe.sent()).toEqual([
      { kind: "error", text: "ReferenceError: zz", directive: "", line: 3 },
      { kind: "resource", text: "https://cdn.zztest.example/x.js", directive: "", line: 0 },
      { kind: "error", text: "refus", directive: "", line: 0 },
      { kind: "blocked", text: "https://api.zztest.example", directive: "connect-src", line: 0 },
      { kind: "warning", text: 'attention {"a":1}', directive: "", line: 0 },
    ]);
    // La console du navigateur garde le message d'origine.
    expect(probe.original).toHaveBeenCalledWith("attention", { a: 1 });
  });

  it("s'arrêtent après 20 messages", () => {
    const probe = run(widgetProbeScript(1));
    runInContext('for (let i = 0; i < 100; i += 1) console.error("x" + i)', probe.sandbox);
    expect(probe.sent()).toHaveLength(20);
  });

  it("la coque signale une tentative de changer de page", () => {
    const probe = run(SHELL_PROBE_SCRIPT);
    probe.listeners.securitypolicyviolation({ blockedURI: "https://zztest.example", effectiveDirective: "frame-src" });
    expect(probe.sent()).toMatchObject([{ kind: "navigation" }]);
  });
});
