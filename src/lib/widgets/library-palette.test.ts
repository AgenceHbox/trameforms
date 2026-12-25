// Widgets de bibliothèque dans les éditeurs (ADR 0003) : fiche de palette, règle « une seule fois »,
// réglages conditionnels, onglet du builder et aperçu d'un brouillon. Données ZZTEST uniquement.

import { describe, expect, it } from "vitest";
import type { FormioSchema } from "../jotform/import";
import { LIBRARY_WIDGET_TYPE, libraryWidgetComponent, WIDGET_FRAME_KEY, type WidgetFrameProps } from "./library";
import { LIBRARY_GROUP_KEY, libraryBuilderGroup, libraryBuilderInfo, libraryEntryId, librarySettingsTabs } from "./library-builder";
import { WIDGET_EDITOR_MESSAGES } from "./library-messages";
import { editorFrameProps, exhaustedWidgets, isSettingShown, libraryEditorWidget, libraryPaletteWidget, repeatedWidgets } from "./library-palette";
import type { CurrentLibraryWidget } from "./library-store";
import { parseWidgetManifest, type WidgetManifest } from "./manifest";
import { schemaForPreview } from "./pinning";

const VERSION_ID = "11111111-1111-4111-8111-111111111111";

function current(over: Partial<WidgetManifest> = {}, status: "active" | "disabled" = "active"): CurrentLibraryWidget {
  const { manifest, errors } = parseWidgetManifest(JSON.parse(JSON.stringify({
    id: "zztest.compteur",
    version: "1.2.0",
    contractVersion: "^1.1",
    runtime: "iframe",
    kind: "field",
    label: "ZZTEST Compteur",
    description: "ZZTEST description longue",
    author: "ZZTEST",
    required: true,
    settings: [
      { key: "mode", type: "select", label: "Mode", options: ["simple", "double"], default: "simple", help: "Aide du mode" },
      { key: "bonus", type: "number", label: "Bonus", default: 2, showIf: { key: "mode", equals: "double" } },
      { key: "note", type: "text", label: "Note", showIf: { key: "bonus", equals: 5 } },
      { key: "teinte", type: "color", label: "Teinte", default: "#336699" },
      { key: "fige", type: "string", label: "Figé", default: "oui", disabled: true },
      { key: "suite", type: "string", label: "Suite", showIf: { key: "fige", equals: "oui" } },
    ],
    value: { schema: { type: "integer", minimum: 0 } },
    permissions: [{ id: "network:fetch", raison: "ZZTEST", hosts: ["api.zztest.example"] }],
    ...over,
  })));
  expect(errors).toEqual([]);
  return {
    widget: { id: manifest!.id, version: manifest!.version, type: LIBRARY_WIDGET_TYPE, manifeste: "base", library: { versionId: VERSION_ID, hostedUrl: null }, manifest: manifest! },
    card: { name: "ZZTEST Compteur", summary: "Compte des points.", category: "calculation", icon: "calculator" },
    status,
  };
}

const unique = libraryEditorWidget(current({ id: "zztest.unique", multiplePerForm: false }), "/admin/widget-frame");
const compteur = libraryEditorWidget(current(), "/admin/widget-frame");
const placed = (widget: typeof compteur, key: string) => ({ ...widget.component, key }) as FormioSchema["components"][number];

describe("fiche de palette", () => {
  it("donne ce qu'il faut à un éditeur, jamais la source ni l'adresse du cadre", () => {
    const card = libraryPaletteWidget(current());
    expect(card).toEqual({
      type: LIBRARY_WIDGET_TYPE,
      id: "zztest.compteur",
      version: "1.2.0",
      label: "ZZTEST Compteur",
      extra: false,
      status: "active",
      kind: "field",
      description: "Compte des points.",
      category: "calculation",
      icon: "calculator",
      defaultLabel: "ZZTEST Compteur",
      hideLabel: false,
      required: true,
      multiplePerForm: true,
      hosts: ["api.zztest.example"],
      settings: current().widget.manifest.settings,
    });
  });

  it("nomme aussi l'hébergeur d'un widget hébergé ailleurs, et rien pour un widget qui ne joint personne", () => {
    const hosted = current();
    hosted.widget.library!.hostedUrl = "https://widgets.zztest.example/a";
    expect(libraryPaletteWidget(hosted).hosts).toEqual(["widgets.zztest.example", "api.zztest.example"]);
    expect(libraryPaletteWidget(current({ permissions: [] })).hosts).toEqual([]);
  });

  it("fournit à l'éditeur du site le composant à poser et le cadre avec les réglages du moment", () => {
    expect(compteur.component).toEqual(libraryWidgetComponent(current().widget.manifest));
    const props = editorFrameProps({ ...compteur.component, widgetSettings: { mode: "double", fige: "non" } }, [compteur]);
    expect(props).toMatchObject({ src: `/admin/widget-frame/${VERSION_ID}`, settings: { mode: "double", bonus: 2, fige: "oui" } });
    expect(editorFrameProps(compteur.component, [])).toBeNull();
    expect(editorFrameProps({ type: "textfield" }, [compteur])).toBeNull();
  });
});

describe("une seule fois par formulaire", () => {
  const schema: FormioSchema = {
    display: "wizard",
    components: [{ key: "page", type: "panel", components: [placed(unique, "a"), placed(compteur, "b")] }],
  };

  it("épuise un widget déjà posé, même dans une étape", () => {
    expect(exhaustedWidgets(schema, [unique, compteur])).toEqual(["zztest.unique"]);
    expect(exhaustedWidgets({ components: [] }, [unique])).toEqual([]);
  });

  it("repère un collage qui ferait doublon, y compris dans un bloc copié", () => {
    expect(repeatedWidgets(schema, [{ key: "bloc", type: "panel", components: [placed(unique, "c")] }], [unique, compteur])).toEqual([unique]);
    expect(repeatedWidgets(schema, [placed(compteur, "d")], [unique, compteur])).toEqual([]);
    expect(repeatedWidgets({ components: [] }, [{ key: "bloc", type: "panel", components: [placed(unique, "c"), placed(unique, "d")] }], [unique])).toEqual([unique]);
  });
});

describe("conditions d'affichage des réglages", () => {
  const shown = (values: Record<string, unknown>) => compteur.settings.filter((setting) => isSettingShown(compteur.settings, values, setting)).map(({ key }) => key);

  it("suit la valeur dont dépend le réglage, en cascade", () => {
    expect(shown({ mode: "simple", bonus: 5, fige: "oui" })).toEqual(["mode", "teinte", "suite"]);
    expect(shown({ mode: "double", bonus: 5, fige: "oui" })).toEqual(["mode", "bonus", "note", "teinte", "suite"]);
    expect(shown({ mode: "double", bonus: 1, fige: "non" })).toEqual(["mode", "bonus", "teinte"]);
  });
});

describe("builder de l'administration", () => {
  type Field = { key: string; type: string; customConditional?: (context: object) => boolean } & Record<string, unknown>;
  const fieldsOf = (widget: Parameters<typeof librarySettingsTabs>[0]) => librarySettingsTabs(widget)[0].components as Field[];

  it("ne propose que les widgets actifs, sous une clé qui ne masque aucun type Formio", () => {
    const disabled = libraryEditorWidget(current({ id: "textfield" }, "disabled"), "/admin/widget-frame");
    const group = libraryBuilderGroup([compteur, disabled]);
    expect(Object.keys(group.components)).toEqual(["widget:zztest.compteur"]);
    expect(group.components["widget:zztest.compteur"]).toMatchObject({ group: LIBRARY_GROUP_KEY, schema: { type: LIBRARY_WIDGET_TYPE, trameformsWidget: { id: "zztest.compteur" } } });
    expect(libraryEntryId("widget:zztest.compteur")).toBe("zztest.compteur");
    expect(libraryEntryId("textfield")).toBeNull();
    expect(libraryBuilderGroup([disabled]).ignore).toBe(true);
  });

  it("donne un champ visuel par réglage, sans les réglages désactivés", () => {
    const [info, ...fields] = fieldsOf(compteur);
    expect(fields.map(({ key, type }) => [key, type])).toEqual([
      ["widgetSettings.mode", "select"],
      ["widgetSettings.bonus", "number"],
      ["widgetSettings.note", "textarea"],
      ["widgetSettings.teinte", "input"],
      ["widgetSettings.suite", "textfield"],
    ]);
    expect(fields[0]).toMatchObject({ defaultValue: "simple", description: "Aide du mode", data: { values: [{ value: "simple" }, { value: "double" }] } });
    expect(fields[3]).toMatchObject({ inputType: "color" });
    expect(info.content).toContain("api.zztest.example");
    expect(info.content).toContain("1.2.0");
  });

  it("applique la condition d'affichage sans effacer la valeur masquée", () => {
    const bonus = fieldsOf(compteur).find(({ key }) => key === "widgetSettings.bonus")!;
    expect(bonus.clearOnHide).toBe(false);
    expect(bonus.customConditional!({ data: { widgetSettings: { mode: "double" } } })).toBe(true);
    expect(bonus.customConditional!({ data: { widgetSettings: { mode: "simple" } } })).toBe(false);
    expect(bonus.customConditional!({})).toBe(false);
  });

  it("échappe les textes de l'auteur, accolades de gabarit comprises", () => {
    const piege = current({ settings: [{ key: "a", type: "select", label: "{{ alert(1) }}<img src=x>", help: "<b>{{ 1 }}</b>", options: ["<i>{{ 2 }}</i>"] }] });
    piege.card.name = "<img src=x onerror=alert(1)>";
    piege.card.summary = "{{ data.constructor }}";
    const widget = libraryEditorWidget(piege, "/admin/widget-frame");
    const [info, field] = fieldsOf(widget);
    const options = (field.data as { values: { label: string; value: string }[] }).values;
    const html = [info.content, field.label, field.description, options[0].label, libraryBuilderInfo(widget).title, libraryBuilderGroup([widget]).components["widget:zztest.compteur"].title].join("");
    expect(html).not.toMatch(/\{\{|<img|<b>|<i>/);
    // La valeur enregistrée reste celle du manifeste.
    expect(options[0].value).toBe("<i>{{ 2 }}</i>");
  });

  it("signale un widget désactivé ou absent, qui reste ouvrable", () => {
    expect(fieldsOf(libraryEditorWidget(current({}, "disabled"), "/x"))[0].content).toContain("désactivé dans la bibliothèque");
    expect(fieldsOf(undefined)).toHaveLength(1);
    expect(libraryBuilderInfo(undefined).title).toBe(WIDGET_EDITOR_MESSAGES.fallbackName);
  });

  it("retire l'onglet de validation d'un widget statique", () => {
    const ignored = (widget: typeof compteur) => librarySettingsTabs(widget).filter((tab) => tab.ignore).map((tab) => tab.key);
    expect(ignored(compteur)).toEqual(["data"]);
    expect(ignored(libraryEditorWidget(current({ kind: "display", value: undefined, required: undefined }), "/x"))).toEqual(["data", "validation"]);
  });
});

describe("aperçu d'un brouillon", () => {
  const draft: FormioSchema = { display: "form", components: [placed(compteur, "points"), placed(unique, "seul")] };

  it("pose le cadre d'administration de la version active", () => {
    const { schema, problems } = schemaForPreview(draft, [current().widget, current({ id: "zztest.unique", multiplePerForm: false }).widget], "/admin/w/zztest/widget-frame");
    expect(problems).toEqual([]);
    expect((schema.components[0][WIDGET_FRAME_KEY] as WidgetFrameProps).src).toBe(`/admin/w/zztest/widget-frame/${VERSION_ID}`);
    expect(draft.components[0]).not.toHaveProperty(WIDGET_FRAME_KEY);
  });

  it("dit ce que la publication refusera, sans cadre pour un widget introuvable", () => {
    const { schema, problems } = schemaForPreview(draft, [current().widget], "/admin/widget-frame");
    expect(problems.join(" ")).toContain("introuvable ou désactivé");
    expect(schema.components[1][WIDGET_FRAME_KEY]).toBeUndefined();
  });
});
