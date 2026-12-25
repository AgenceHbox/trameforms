// Palette « Widgets H-Box » du builder admin (ADR 0002). Données ZZTEST uniquement.

import { describe, expect, it } from "vitest";
import type { FormioSchema } from "../jotform/import";
import {
  PALETTE_GROUP_KEY,
  SETTINGS_TAB_KEY,
  widgetBuilderGroup,
  widgetPaletteEntries,
  widgetSettingsTab,
} from "./palette";
import { UnreviewedWidgetError, pinSchemaWidgets, resolveComponentWidget, schemaForRender } from "./pinning";
import { WIDGET_MANIFEST_SOURCES, loadWidgetRegistry, widgetByRef, parseWidgetRegistry, type RegisteredWidget } from "./registry";

const carte100 = WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as Record<string, unknown>;
const adresse100 = WIDGET_MANIFEST_SOURCES["hbox.adresse@1.0.0"] as Record<string, unknown>;

const entry = (id: string, version: string, type: string) => ({ id, version, type, manifeste: `widgets/${id}/${version}/widget.json` });

const build = (entries: ReturnType<typeof entry>[], sources: Record<string, unknown>): RegisteredWidget[] => {
  const { widgets, errors } = parseWidgetRegistry({ version: 1, widgets: entries }, sources);
  expect(errors).toEqual([]);
  return widgets!;
};

// Adresse 1.0.0 revue (épinglée par des formulaires publiés) + 1.1.0 importée, en specification.
const adresse110Spec = { ...structuredClone(adresse100), version: "1.1.0", status: "specification" };
const registreAvecSpec = build(
  [entry("hbox.adresse", "1.0.0", "adresse"), entry("hbox.adresse", "1.1.0", "adresse")],
  { "hbox.adresse@1.0.0": adresse100, "hbox.adresse@1.1.0": adresse110Spec },
);

describe("widgetPaletteEntries (registre du dépôt)", () => {
  const entries = widgetPaletteEntries(loadWidgetRegistry());

  it("propose chaque widget revu une fois, sous son type de base", () => {
    expect(entries.filter((e) => !e.extra).map((e) => e.type)).toEqual(["adresse", "carte", "signatureDessin", "listeClassable", "geocomplete"]);
    const carte = entries.find((e) => e.type === "carte")!;
    expect(carte).toMatchObject({ id: "hbox.carte", version: "1.1.0", title: carte100.label });
    expect(carte.permissions).toContain("network:fetch");
  });

  it("pose un schéma de brouillon au type de base, avec les défauts des réglages du manifeste", () => {
    const carte = entries.find((e) => e.type === "carte")!;
    expect(carte.schema).toMatchObject({ type: "carte", key: "carte", input: true, provider: "osm", zoom: 12, precision: 5, cliquable: true });
    // Aucun épinglage dans le brouillon : la publication l'ajoute.
    expect(carte.schema).not.toHaveProperty("trameformsWidget");
    const liste = entries.find((e) => e.type === "listeClassable")!;
    expect(liste.schema.options).toBe("");
  });
});

describe("palette et statut specification", () => {
  it("garde la version revue, jamais la version importée non revue", () => {
    const [adresse] = widgetPaletteEntries(registreAvecSpec);
    expect(adresse.version).toBe("1.0.0");
  });

  it("n'affiche pas un widget dont aucune version n'est revue", () => {
    const seul = build([entry("hbox.carte", "1.0.0", "carte")], { "hbox.carte@1.0.0": { ...carte100, status: "specification" } });
    expect(widgetPaletteEntries(seul)).toEqual([]);
    expect(widgetBuilderGroup([])).toMatchObject({ ignore: true, components: {} });
  });

  it("une version importée en specification ne change ni la publication ni un formulaire déjà épinglé", () => {
    const brouillon: FormioSchema = { display: "form", components: [{ key: "zztest_adresse", type: "adresse", input: true }] };
    const publie = pinSchemaWidgets(brouillon, registreAvecSpec);
    expect(publie.components[0].trameformsWidget).toEqual({ id: "hbox.adresse", version: "1.0.0" });
    const { schema, errors } = schemaForRender(publie, registreAvecSpec);
    expect(errors).toEqual([]);
    expect(schema.components[0].type).toBe("adresse__1_0_0");
  });

  it("refuse de publier ou de rendre un widget sans version revue (échec fermé)", () => {
    const seul = build([entry("hbox.carte", "1.0.0", "carte")], { "hbox.carte@1.0.0": { ...carte100, status: "specification" } });
    const brouillon: FormioSchema = { display: "form", components: [{ key: "zztest_point", type: "carte", input: true }] };
    expect(() => pinSchemaWidgets(brouillon, seul)).toThrow(UnreviewedWidgetError);
    expect(resolveComponentWidget(brouillon.components[0], seul).error).toContain("aucune version n'est encore revue");
    const epingle = { key: "zztest_point", type: "carte", input: true, trameformsWidget: { id: "hbox.carte", version: "1.0.0" } };
    expect(resolveComponentWidget(epingle, seul).error).toContain("n'est pas revu");
  });
});

describe("widgetBuilderGroup", () => {
  it("décrit le groupe Formio avec une entrée de palette par widget", () => {
    const group = widgetBuilderGroup(widgetPaletteEntries(loadWidgetRegistry()));
    expect(group.title).toBe("Widgets H-Box");
    expect(group.ignore).toBeUndefined();
    expect(group.components.carte).toMatchObject({
      key: "carte",
      group: PALETTE_GROUP_KEY,
      title: carte100.label,
      schema: { type: "carte" },
    });
  });
});

describe("widgetSettingsTab", () => {
  it("transforme les réglages déclaratifs en champs d'édition", () => {
    const carte = widgetByRef("hbox.carte", "1.1.0")!;
    const tab = widgetSettingsTab(carte);
    expect(tab.key).toBe(SETTINGS_TAB_KEY);
    const byKey = Object.fromEntries(tab.components.map((c) => [c.key, c]));
    expect(byKey.provider).toMatchObject({ type: "select", data: { values: [{ value: "osm" }, { value: "google" }] }, defaultValue: "osm" });
    expect(byKey.zoom).toMatchObject({ type: "number", defaultValue: 12 });
    expect(byKey.cliquable).toMatchObject({ type: "checkbox", defaultValue: true });
    // Le nom affiché d'un choix n'est jamais sa valeur enregistrée ; la clé n'apparaît que pour Google.
    expect(byKey.provider).toMatchObject({ data: { values: [{ label: "OpenStreetMap" }, { label: "Google Maps" }] } });
    expect(byKey.googleMapsKey).toMatchObject({ type: "textfield", label: "Clé Google Maps", conditional: { show: true, when: "provider", eq: "google" } });
    expect(byKey.googleMapsKey.description).toBeTruthy();
    const info = String(byKey[`${SETTINGS_TAB_KEY}Info`].content);
    expect(info).toContain("nominatim.openstreetmap.org");
    expect(info).not.toContain("network:fetch");
    expect(String(byKey[`${SETTINGS_TAB_KEY}Version`].content)).toContain("Version 1.1.0 (hbox.carte)");
  });

  it("ouvre la fenêtre sur les réglages du widget, sauf s'il n'en a pas", () => {
    const registry = loadWidgetRegistry();
    for (const widget of registry) {
      expect(widgetSettingsTab(widget).weight < 0).toBe((widget.manifest.settings ?? []).length > 0);
    }
  });

  it("refuse une clé Google ou un lien mal formés au lieu de les ignorer, et accepte un champ vide", () => {
    const tab = widgetSettingsTab(widgetByRef("hbox.geocomplete", "1.1.0")!);
    const check = (key: string, input: string) => {
      const field = tab.components.find((component) => component.key === key) as { validate: { custom: string } };
      return new Function("input", `let valid; ${field.validate.custom} return valid;`)(input) as true | string;
    };
    const fausseCle = `AIza${"Z".repeat(35)}`;
    expect(check("googleMapsKey", "")).toBe(true);
    expect(check("googleMapsKey", ` ${fausseCle} `)).toBe(true);
    expect(check("googleMapsKey", fausseCle.slice(0, -1))).toContain("39 caractères");
    expect(check("politiqueConfidentialiteUrl", "https://exemple.zztest/a")).toBe(true);
    expect(check("politiqueConfidentialiteUrl", "exemple.zztest/a")).toContain("https://");
  });

  it("nomme dans la palette le service d'adresses utilisé", () => {
    const { components } = widgetBuilderGroup(widgetPaletteEntries(loadWidgetRegistry()));
    expect(components.adresse).toMatchObject({ title: "Adresse française", description: expect.stringContaining("Base Adresse Nationale") });
    expect(components.geocomplete).toMatchObject({ title: "Adresse avec Google", description: expect.stringContaining("clé Google Maps") });
    // Le nom du widget n'est pas la question posée à la personne.
    expect(components.adresse.schema.label).toBe("Adresse");
  });

  it("échappe les textes du manifeste (aucun HTML de widget injecté dans le builder)", () => {
    const piege = { ...structuredClone(carte100), label: "<img src=x onerror=alert(1)>" };
    const [widget] = build([entry("hbox.carte", "1.0.0", "carte")], { "hbox.carte@1.0.0": piege });
    const info = String(widgetSettingsTab(widget).components[0].content);
    expect(info).not.toContain("<img");
    expect(info).toContain("&lt;img");
  });
});
