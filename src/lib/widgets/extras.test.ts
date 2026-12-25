// Modules extra : hors des palettes par défaut, activés par instance. Le registre d'essai est celui du
// dépôt, avec la carte marquée « extra ».

import { describe, expect, it } from "vitest";
import { availableWidgets, enabledExtraWidgets } from "./extras";
import { loadWidgetRegistry } from "./registry";

const registry = loadWidgetRegistry().map((widget) => (widget.id === "hbox.carte" ? { ...widget, extra: true } : widget));
const enabled = (value?: string) => enabledExtraWidgets({ TRAMEFORMS_EXTRA_WIDGETS: value }, registry);
const types = (value?: string) => availableWidgets({ TRAMEFORMS_EXTRA_WIDGETS: value }, registry).map((widget) => widget.type);

describe("modules extra", () => {
  it("ne propose pas un module extra par défaut", () => {
    for (const value of [undefined, "", " , "]) {
      expect(enabled(value)).toEqual([]);
      expect(types(value)).toEqual(["adresse", "signatureDessin", "listeClassable", "geocomplete"]);
    }
  });

  it("le propose quand l'instance l'active", () => {
    expect(enabled(" hbox.carte ,hbox.carte")).toEqual(["hbox.carte"]);
    expect(types("hbox.carte")).toContain("carte");
    expect(availableWidgets({ TRAMEFORMS_EXTRA_WIDGETS: "hbox.carte" }, registry).find((widget) => widget.extra)).toMatchObject({
      type: "carte", id: "hbox.carte", version: "1.1.0", extra: true,
    });
  });

  it("ignore un identifiant inconnu ou qui n'est pas un module extra", () => {
    expect(enabled("zztest.inconnu,hbox.signature")).toEqual([]);
  });
});
