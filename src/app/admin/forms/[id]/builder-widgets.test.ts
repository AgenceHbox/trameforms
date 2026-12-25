// Enregistrement des widgets dans le builder admin (ADR 0002), sur un faux registre Formio.

import { describe, expect, it, vi } from "vitest";
import { SETTINGS_TAB_KEY } from "@/lib/widgets/palette";
import { WIDGET_MANIFEST_SOURCES, loadWidgetRegistry, parseWidgetRegistry } from "@/lib/widgets/registry";
import type { LibraryEditorWidget } from "@/lib/widgets/library-palette";
import { registerBuilderLibrary, registerBuilderWidgets, type BuilderComponents } from "./builder-widgets";

// Faux Formio : `field` porte le formulaire d'édition générique, comme Component.editForm.
function fakeComponents() {
  const baseEditForm = vi.fn((...extend: unknown[]) => ({ extend }));
  class Field {
    static editForm = baseEditForm;
    static schema(...extend: object[]) {
      return Object.assign({}, ...extend);
    }
  }
  const Components: BuilderComponents = {
    components: { field: Field },
    addComponent(name, component) {
      this.components[name] = component;
    },
  };
  return { Components, baseEditForm };
}

type Registered = { builderInfo: { group: string; schema: { type: string } }; editForm: (...extend: unknown[]) => { extend: unknown[] } };

// Registre du dépôt, avec la carte marquée « module extra ».
const registreAvecExtra = loadWidgetRegistry().map((widget) => (widget.id === "hbox.carte" ? { ...widget, extra: true } : widget));

describe("registerBuilderWidgets", () => {
  it("enregistre chaque widget revu sous son type de base, avec palette et onglet de réglages", () => {
    const { Components, baseEditForm } = fakeComponents();
    const { group, errors } = registerBuilderWidgets(Components, registreAvecExtra, undefined, ["hbox.carte"]);
    expect(errors).toEqual([]);
    expect(Object.keys(group.components)).toEqual(["adresse", "carte", "signatureDessin", "listeClassable", "geocomplete"]);

    const carte = Components.components.carte as Registered;
    expect(carte).toBeDefined();
    expect(carte.builderInfo).toMatchObject({ group: "trameforms", schema: { type: "carte" } });
    // Aucun type de version (carte__1_0_0) : c'est le rendu public qui les pose.
    expect(Object.keys(Components.components).some((type) => type.includes("__"))).toBe(false);

    const form = carte.editForm();
    expect(baseEditForm).toHaveBeenCalledOnce();
    expect((form.extend[0] as { key: string }[])[0].key).toBe(SETTINGS_TAB_KEY);
  });

  it("module extra non activé : absent de la palette, toujours modifiable dans un brouillon", () => {
    const { Components, baseEditForm } = fakeComponents();
    const { group, errors } = registerBuilderWidgets(Components, registreAvecExtra);
    expect(errors).toEqual([]);
    expect(Object.keys(group.components)).toEqual(["adresse", "signatureDessin", "listeClassable", "geocomplete"]);
    const carte = Components.components.carte as Registered;
    // Sans groupe : Formio ne l'ajoute pas de lui-même à la palette.
    expect(carte.builderInfo).toMatchObject({ group: "", schema: { type: "carte" } });
    carte.editForm();
    expect(baseEditForm).toHaveBeenCalledOnce();
  });

  it("ré-enregistrer (remontage du builder) n'empile pas les onglets", () => {
    const { Components, baseEditForm } = fakeComponents();
    registerBuilderWidgets(Components);
    registerBuilderWidgets(Components);
    (Components.components.carte as Registered).editForm();
    expect(baseEditForm).toHaveBeenCalledOnce();
    expect(baseEditForm.mock.calls[0]).toHaveLength(1);
  });

  it("écarte de la palette un widget sans module, sans casser les autres", () => {
    const { Components } = fakeComponents();
    const { group, errors } = registerBuilderWidgets(Components, loadWidgetRegistry(), {});
    expect(group.ignore).toBe(true);
    expect(errors).toHaveLength(new Set(loadWidgetRegistry().map((widget) => widget.id)).size);
    expect(errors[0]).toContain("sans module d'enregistrement");
  });

  it("rend le nom de chaque widget par type, module extra non activé compris", () => {
    const { Components } = fakeComponents();
    const { titles } = registerBuilderWidgets(Components, registreAvecExtra);
    expect(titles.carte).toBe((WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as { label: string }).label);
  });

  it("bibliothèque : le dialogue suit le widget en cours d'édition", () => {
    const { Components, baseEditForm } = fakeComponents();
    const component = { type: "widgetBibliotheque", key: "widget", trameformsWidget: { id: "zztest.compteur" } };
    const widget = {
      id: "zztest.compteur", version: "1.0.0", label: "ZZTEST Compteur", description: "ZZTEST", status: "active", kind: "field",
      settings: [{ key: "max", type: "number", label: "Maximum" }], component, frame: { hosts: [] },
    } as unknown as LibraryEditorWidget;
    let edited: Record<string, unknown> | null = null;
    const group = registerBuilderLibrary(Components, [widget], () => edited);
    expect(Object.keys(group.components)).toEqual(["widget:zztest.compteur"]);

    const Library = Components.components.widgetBibliotheque as { builderInfo: { title: string; group: string }; editForm: () => unknown };
    // Sans groupe : Formio ne l'ajoute pas de lui-même à la palette.
    expect(Library.builderInfo).toMatchObject({ title: "Widget", group: "" });
    edited = component;
    expect(Library.builderInfo.title).toBe("ZZTEST Compteur");
    Library.editForm();
    const [tabs] = baseEditForm.mock.calls[0] as [{ key: string; components: { key: string }[] }[]];
    expect(tabs[0].key).toBe(SETTINGS_TAB_KEY);
    expect(tabs[0].components.map(({ key }) => key)).toContain("widgetSettings.max");
  });

  it("n'enregistre pas une version en specification", () => {
    const { Components } = fakeComponents();
    const carte = WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as Record<string, unknown>;
    const { widgets } = parseWidgetRegistry(
      { version: 1, widgets: [{ id: "hbox.carte", version: "1.0.0", type: "carte", manifeste: "widgets/hbox.carte/1.0.0/widget.json" }] },
      { "hbox.carte@1.0.0": { ...carte, status: "specification" } },
    );
    const register = vi.fn();
    const { group } = registerBuilderWidgets(Components, widgets!, { "hbox.carte@1.0.0": register });
    expect(register).not.toHaveBeenCalled();
    expect(group.components).toEqual({});
  });
});
