// Bibliothèque JavaScript mise à la disposition d'un widget dans son cadre isolé (ADR 0003,
// docs/widgets/bibliotheque.md). Écrite pour Trameforms à partir de la documentation publique de
// Jotform : elle offre les fonctions courantes de `JFCustomWidget` au-dessus du protocole de
// frame-protocol.ts, sans reprendre de code tiers.
//
// Texte servi tel quel au navigateur : injecté en tête d'un widget dont le code est en base (frame.ts),
// ou chargé depuis /widget-lib.js par un widget hébergé ailleurs. Aucune barre oblique inverse ni
// accent grave ici, pour que la source se lise comme du JavaScript ordinaire.

export const WIDGET_CLIENT_SCRIPT = `(function () {
  "use strict";
  var host = window.parent;
  var state = { settings: {}, value: null, label: "", readOnly: false, required: false, locale: "fr" };
  var listeners = { ready: [], submit: [], populate: [] };
  var started = false;
  var manualHeight = false;
  var lastHeight = 0;

  function warn(text) {
    if (window.console) console.warn("Trameforms : " + text);
  }

  function post(message) {
    message.trameforms = 1;
    if (host !== window) host.postMessage(message, "*");
  }

  // Valeur JSON simple : une date devient un texte, une fonction disparait.
  function plain(value) {
    if (value === undefined) return null;
    try {
      var text = JSON.stringify(value);
      return text === undefined ? null : JSON.parse(text);
    } catch (error) {
      warn("valeur impossible a transmettre");
      return null;
    }
  }

  function isEmpty(value) {
    return value === null || value === undefined || value === "";
  }

  function call(callback, argument) {
    try {
      callback(argument);
    } catch (error) {
      if (window.console) console.error(error);
    }
  }

  function emit(name, argument) {
    listeners[name].slice().forEach(function (callback) {
      call(callback, argument);
    });
  }

  function valueOf(data) {
    var wrapped = data !== null && typeof data === "object" && Object.prototype.hasOwnProperty.call(data, "value");
    return plain(wrapped ? data.value : data);
  }

  function sendHeight(height) {
    var rounded = Math.ceil(Number(height));
    if (!isFinite(rounded) || rounded <= 0 || rounded === lastHeight) return;
    lastHeight = rounded;
    post({ type: "height", height: rounded });
  }

  // Hauteur automatique, tant que le widget n'a pas demande la sienne. Cadre masque : rien a mesurer.
  function measure() {
    var root = document.documentElement;
    if (manualHeight || !root || root.clientWidth === 0) return;
    sendHeight(root.getBoundingClientRect().height);
  }

  var api = {
    subscribe: function (name, callback) {
      if (typeof callback !== "function") return;
      if (!Object.prototype.hasOwnProperty.call(listeners, name)) {
        warn("evenement inconnu : " + name);
        return;
      }
      listeners[name].push(callback);
      // Abonnement tardif : l'etat est deja connu.
      if (started && name === "ready") {
        setTimeout(function () {
          call(callback, { value: state.value });
        }, 0);
      }
    },
    sendData: function (data) {
      state.value = valueOf(data);
      post({ type: "value", value: state.value });
    },
    sendSubmit: function (result) {
      var given = result !== null && typeof result === "object" ? result : {};
      if (Object.prototype.hasOwnProperty.call(given, "value")) state.value = plain(given.value);
      post({ type: "submit", value: state.value, valid: given.valid === undefined ? true : Boolean(given.valid) });
    },
    getWidgetSettings: function () {
      return plain(state.settings);
    },
    getWidgetSetting: function (name) {
      var key = String(name);
      var settings = state.settings;
      if (Object.prototype.hasOwnProperty.call(settings, key)) return plain(settings[key]);
      if (key === "QuestionLabel") return state.label;
      // Un reglage Trameforms commence par une minuscule ; un widget Jotform emploie souvent une majuscule.
      var lower = key.charAt(0).toLowerCase() + key.slice(1);
      return Object.prototype.hasOwnProperty.call(settings, lower) ? plain(settings[lower]) : undefined;
    },
    requestFrameResize: function (size) {
      var height = parseFloat(size !== null && typeof size === "object" ? size.height : size);
      if (!isFinite(height)) return;
      manualHeight = true;
      sendHeight(height);
    },
    isWidgetRequired: function () {
      return state.required;
    },
    replaceWidget: function () {
      warn("replaceWidget n'est pas pris en charge");
    },
    isReadOnly: function () {
      return state.readOnly;
    },
    getLocale: function () {
      return state.locale;
    }
  };

  window.addEventListener("message", function (event) {
    var message = event.data;
    if (event.source !== host || message === null || typeof message !== "object" || message.trameforms !== 1) return;
    if (message.type === "init" && !started) {
      started = true;
      state.settings = message.settings || {};
      state.value = message.value === undefined ? null : message.value;
      state.label = String(message.label || "");
      state.readOnly = message.readOnly === true;
      state.required = message.required === true;
      state.locale = String(message.locale || "fr");
      if (document.documentElement) document.documentElement.lang = state.locale;
      emit("ready", { value: state.value });
      if (!isEmpty(state.value)) emit("populate", { value: state.value });
      measure();
    } else if (message.type === "update" && started) {
      state.value = message.value === undefined ? null : message.value;
      state.readOnly = message.readOnly === true;
      emit("populate", { value: state.value });
    } else if (message.type === "submit" && started) {
      if (listeners.submit.length > 0) emit("submit", { value: state.value });
      else api.sendSubmit({ value: state.value, valid: true });
    }
  });

  Object.freeze(api);
  ["JFCustomWidget", "TrameformsWidget"].forEach(function (name) {
    Object.defineProperty(window, name, { value: api, writable: false, configurable: false, enumerable: true });
  });

  function start() {
    if (window.ResizeObserver) new ResizeObserver(measure).observe(document.documentElement);
    post({ type: "ready" });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
`;
