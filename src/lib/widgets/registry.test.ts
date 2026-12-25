import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import registryJson from "../../../widgets/registry.json";
import { WIDGET_MODULES } from "../../app/f/[slug]/widgets";
import {
  WIDGET_MANIFEST_SOURCES,
  baselineWidgetByType,
  compareSemver,
  latestWidgetByType,
  loadWidgetRegistry,
  parseWidgetRegistry,
  widgetRef,
} from "./registry";

const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

describe("registre du dépôt (widgets/registry.json)", () => {
  it("est valide et chargé tel quel depuis les fichiers revus dans Git", () => {
    // Les fichiers sur disque, pas seulement les imports bundlés : ce que Git relit est ce qui est validé.
    const registryFromDisk = readJson("../../../widgets/registry.json");
    const sources: Record<string, unknown> = {};
    for (const entry of registryFromDisk.widgets as { id: string; version: string; manifeste: string }[]) {
      sources[widgetRef(entry.id, entry.version)] = readJson(`../../../${entry.manifeste}`);
    }
    const { widgets, errors } = parseWidgetRegistry(registryFromDisk, sources);
    expect(errors).toEqual([]);
    expect([...new Set(widgets?.filter((widget) => !widget.extra).map((widget) => widget.id))].sort()).toEqual(["hbox.adresse", "hbox.carte", "hbox.geocomplete", "hbox.liste-classable", "hbox.signature"]);
    expect(loadWidgetRegistry().map((widget) => widget.id).sort()).toEqual(
      (registryJson.widgets as { id: string }[]).map((widget) => widget.id).sort(),
    );
  });

  it("ne contient aucun secret : forme stricte, aucune clé hors contrat", () => {
    const raw = readJson("../../../widgets/registry.json") as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(["version", "widgets"]);
    for (const entry of raw.widgets as Record<string, unknown>[]) {
      expect(Object.keys(entry).filter((key) => key !== "extra").sort()).toEqual(["id", "manifeste", "type", "version"]);
    }
  });

  it("résout les types Formio enregistrés", () => {
    expect(latestWidgetByType("carte")?.id).toBe("hbox.carte");
    expect(baselineWidgetByType("carte")?.id).toBe("hbox.carte");
    expect(latestWidgetByType("textfield")).toBeUndefined();
  });

  it("chaque version du registre a un manifeste embarqué et un module d'enregistrement navigateur", () => {
    for (const widget of loadWidgetRegistry()) {
      const ref = widgetRef(widget.id, widget.version);
      expect(WIDGET_MANIFEST_SOURCES[ref]).toBeDefined();
      expect(WIDGET_MODULES[ref]).toBeDefined();
    }
  });
});

describe("parseWidgetRegistry", () => {
  const validEntry = {
    id: "hbox.carte",
    version: "1.0.0",
    type: "carte",
    manifeste: "widgets/hbox.carte/1.0.0/widget.json",
  };
  const carte100 = WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as Record<string, unknown>;
  const sources = { "hbox.carte@1.0.0": carte100 };

  it("refuse les clés inconnues (aucun secret ne peut s'y glisser)", () => {
    const { errors } = parseWidgetRegistry({ version: 1, widgets: [{ ...validEntry, apiKey: "AIza…" }] }, sources);
    expect(errors.join(" ")).toContain("clé inconnue « apiKey »");
    const topLevel = parseWidgetRegistry({ version: 1, widgets: [], googleMapsKey: "AIza…" }, sources);
    expect(topLevel.errors.join(" ")).toContain("clé inconnue « googleMapsKey »");
  });

  it("refuse les doublons de version et un type Formio partagé entre deux widgets", () => {
    const { errors } = parseWidgetRegistry({ version: 1, widgets: [validEntry, validEntry] }, sources);
    expect(errors.join(" ")).toContain("« hbox.carte@1.0.0 » est déjà au registre");
    const autre = { id: "hbox.autre", version: "1.0.0", type: "carte", manifeste: "widgets/hbox.autre/1.0.0/widget.json" };
    const partage = parseWidgetRegistry({ version: 1, widgets: [validEntry, autre] }, { ...sources, "hbox.autre@1.0.0": { ...carte100, id: "hbox.autre" } });
    expect(partage.errors.join(" ")).toContain("déjà pris par « hbox.carte »");
  });

  it("accepte plusieurs versions d'un même widget, sous le même type", () => {
    const v2 = { ...validEntry, version: "2.0.0", manifeste: "widgets/hbox.carte/2.0.0/widget.json" };
    const { widgets, errors } = parseWidgetRegistry(
      { version: 1, widgets: [v2, validEntry] },
      { ...sources, "hbox.carte@2.0.0": { ...carte100, version: "2.0.0" } },
    );
    expect(errors).toEqual([]);
    expect(latestWidgetByType("carte", widgets)?.version).toBe("2.0.0");
    expect(baselineWidgetByType("carte", widgets)?.version).toBe("1.0.0");
    const autreType = parseWidgetRegistry(
      { version: 1, widgets: [validEntry, { ...v2, type: "carteV2" }] },
      { ...sources, "hbox.carte@2.0.0": { ...carte100, version: "2.0.0" } },
    );
    expect(autreType.errors.join(" ")).toContain("un type par widget");
  });

  it("ordonne les versions en semver numérique", () => {
    expect(compareSemver("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
  });

  it("refuse un manifeste absent, un id ou une version divergents", () => {
    const absent = parseWidgetRegistry({ version: 1, widgets: [{ ...validEntry, id: "hbox.inconnu", manifeste: "widgets/hbox.inconnu/1.0.0/widget.json" }] }, sources);
    expect(absent.errors.join(" ")).toContain("aucun manifeste embarqué");
    const mauvaiseVersion = parseWidgetRegistry(
      { version: 1, widgets: [{ ...validEntry, version: "2.0.0", manifeste: "widgets/hbox.carte/2.0.0/widget.json" }] },
      { "hbox.carte@2.0.0": carte100 },
    );
    expect(mauvaiseVersion.errors.join(" ")).toContain("le manifeste déclare la version 1.0.0");
  });

  it("refuse proprement un widget exigeant un contrat plus récent", () => {
    const futur = { ...structuredClone(carte100), contractVersion: "^2.0" };
    const { errors } = parseWidgetRegistry({ version: 1, widgets: [validEntry] }, { "hbox.carte@1.0.0": futur });
    expect(errors.join(" ")).toContain("plus récent que celui de l'instance");
  });

  it("refuse un chemin de manifeste remontant hors du dépôt", () => {
    const { errors } = parseWidgetRegistry(
      { version: 1, widgets: [{ ...validEntry, manifeste: "../secrets/widget.json" }] },
      sources,
    );
    expect(errors.join(" ")).toContain("sans remontée");
  });
});
