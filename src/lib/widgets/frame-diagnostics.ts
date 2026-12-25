// Diagnostics de l'aperçu d'un widget (éditeur de l'administration, ADR 0003) : erreurs JavaScript,
// fichiers introuvables et appels bloqués par la politique de sécurité, rapportés à l'auteur.
//
// Ces sondes n'existent que dans l'aperçu, jamais dans un formulaire. Elles s'exécutent à côté du code du
// widget, qui peut donc les imiter ou les faire taire : ce qu'elles disent n'est que du texte à afficher,
// contrôlé et borné par `parseWidgetDiagnostic`.

export const MAX_DIAGNOSTICS = 20;
const MAX_TEXT = 500;

const KINDS = ["error", "warning", "resource", "blocked", "navigation"] as const;
export type WidgetDiagnostic = {
  // « navigation » : le widget a voulu remplacer sa page par une autre.
  kind: (typeof KINDS)[number];
  // Message d'erreur, ou adresse du fichier ou de l'appel.
  text: string;
  // Directive de la politique de sécurité en cause (« connect-src »…), sinon vide.
  directive: string;
  // Ligne dans le JavaScript de l'auteur ; 0 si elle est inconnue.
  line: number;
};

const SEND = `var sent = 0;
  function send(kind, text, directive, line) {
    if (sent >= ${MAX_DIAGNOSTICS}) return;
    sent += 1;
    window.parent.postMessage({ trameforms: 1, type: "diagnostic", kind: kind, text: String(text).slice(0, ${MAX_TEXT}), directive: String(directive || ""), line: line > 0 ? line : 0 }, "*");
  }`;

// Dans la coque : elle seule voit que le second cadre a voulu changer d'adresse.
export const SHELL_PROBE_SCRIPT = `(function () {
  ${SEND}
  document.addEventListener("securitypolicyviolation", function (event) {
    send("navigation", event.blockedURI, event.effectiveDirective, 0);
  });
})();`;

// Dans le cadre du widget, avant son code. `firstLine` : ligne du document où commence ce code.
export const widgetProbeScript = (firstLine: number) => `(function () {
  ${SEND}
  var first = ${firstLine};
  function own(line) { return line >= first ? line - first + 1 : 0; }
  function describe(value) {
    if (value instanceof Error) return value.name + ": " + value.message;
    if (value !== null && typeof value === "object") {
      try { return JSON.stringify(value); } catch (error) { return String(value); }
    }
    return String(value);
  }
  function lineOf(value) {
    var found = value instanceof Error ? String(value.stack).match(/srcdoc:[0-9]+/g) : null;
    var lines = (found || []).map(function (text) { return own(Number(text.slice(7))); });
    return lines.filter(function (line) { return line > 0; })[0] || 0;
  }
  window.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target !== window) send("resource", target.src || target.href || target.nodeName, "", 0);
    else send("error", event.message, "", own(event.lineno));
  }, true);
  window.addEventListener("unhandledrejection", function (event) {
    send("error", describe(event.reason), "", lineOf(event.reason));
  });
  document.addEventListener("securitypolicyviolation", function (event) {
    send("blocked", event.blockedURI, event.effectiveDirective, 0);
  });
  ["error", "warn"].forEach(function (name) {
    var original = console[name];
    console[name] = function () {
      var items = Array.prototype.slice.call(arguments);
      send(name === "error" ? "error" : "warning", items.map(describe).join(" "), "", items.map(lineOf).filter(Boolean)[0]);
      original.apply(console, items);
    };
  });
})();`;

const MESSAGE_KEYS = ["trameforms", "type", "kind", "text", "directive", "line"];

export function parseWidgetDiagnostic(data: unknown): WidgetDiagnostic | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const message = data as Record<string, unknown>;
  const keys = Object.keys(message);
  if (message.trameforms !== 1 || message.type !== "diagnostic" || keys.length !== MESSAGE_KEYS.length || !MESSAGE_KEYS.every((key) => keys.includes(key))) return null;
  const { text, directive, line } = message;
  const kind = KINDS.find((known) => known === message.kind);
  if (!kind || typeof text !== "string" || typeof directive !== "string" || !Number.isInteger(line) || (line as number) < 0) return null;
  return { kind, text: text.slice(0, MAX_TEXT), directive: directive.slice(0, 40), line: line as number };
}
