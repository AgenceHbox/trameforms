// Contrat entre l'éditeur visuel du plugin Timon (apps/timon/src/model) et le serveur : ce que
// l'éditeur produit est accepté par les gardes de l'API et validé par le moteur du serveur. Les widgets
// de la bibliothèque y sont vérifiés aussi pour l'app Twenty, qui porte le même modèle.

import { describe, expect, it } from "vitest";
import en from "../../apps/timon/src/locales/en.json";
import fr from "../../apps/timon/src/locales/fr.json";
import { withRequired } from "../../apps/timon/src/model/editor.js";
import { createField, PALETTE } from "../../apps/timon/src/model/fields.js";
import * as timonLibrary from "../../apps/timon/src/model/library.js";
import { conditionMet, writeCondition } from "../../apps/timon/src/model/schema.js";
import { WIDGET_ICON_PATHS as TIMON_ICONS } from "../../apps/timon/src/ui/widget-icons.js";
import * as twentyLibrary from "../../apps/twenty/src/lib/form-editor/library";
import { WIDGET_ICON_PATHS as TWENTY_ICONS } from "../../apps/twenty/src/lib/form-editor/widget-icons";
import { assertFormioSchema } from "./drafts";
import type { FormioSchema } from "./jotform/import";
import { schemaCode } from "./schema-code";
import { validateSubmission } from "./validate";
import { WIDGET_ICONS } from "./widgets/icons";
import { LIBRARY_WIDGET_TYPE, libraryWidgetComponent, resolveWidgetSettings } from "./widgets/library";
import { isSettingShown, libraryPaletteWidget } from "./widgets/library-palette";
import type { CurrentLibraryWidget } from "./widgets/library-store";
import { parseWidgetManifest } from "./widgets/manifest";
import { LibraryWidgetPinError, pinSchemaWidgets } from "./widgets/pinning";
import { loadWidgetRegistry } from "./widgets/registry";

type Texts = { [key: string]: string | Texts };

const translator = (texts: Texts) => (key: string, params: Record<string, string> = {}) => {
  const text = key.split(".").reduce<string | Texts>((node, part) => (node as Texts)[part], texts);
  return (text as string).replace(/\{(\w+)\}/g, (_, name: string) => params[name]);
};
const t = translator(fr);
const formOf = (...components: unknown[]) => ({ display: "form", components }) as FormioSchema;
const errorPaths = (schema: FormioSchema, data: Record<string, unknown>) =>
  validateSubmission(schema, data).errors.map((error) => error.path);

describe("éditeur visuel du plugin Timon : contrat serveur", () => {
  it("crée des champs acceptés par l'API, sans code exécutable", () => {
    for (const texts of [fr, en]) {
      const schema = formOf(...PALETTE.map(({ kind }) => createField(kind, translator(texts))));
      expect(() => assertFormioSchema(schema)).not.toThrow();
      expect(schemaCode(schema)).toEqual([]);
    }
  });

  it("reprend les réglages par défaut des widgets du registre", () => {
    const widgets = loadWidgetRegistry().filter(({ type }) => PALETTE.some(({ kind }) => kind === type));
    // Un module extra de la palette peut manquer au registre : l'instance ne le livre pas forcément.
    const types = widgets.map(({ type }) => type);
    const missing = PALETTE.filter((entry) => entry.group === "widgets" && !types.includes(entry.kind));
    expect(missing.filter((entry) => !("extra" in entry)).map(({ kind }) => kind)).toEqual([]);
    for (const { type, manifest } of widgets) {
      const field: Record<string, unknown> = createField(type, t);
      for (const setting of manifest.settings ?? []) {
        // Les options à classer reçoivent un exemple : vides, le champ ne servirait à rien.
        if (setting.key === "options") expect(field.options).not.toBe("");
        else expect(field[setting.key], `${type}.${setting.key}`).toEqual(setting.default);
      }
    }
  });

  it("rend un champ obligatoire pour le serveur, date comprise", () => {
    for (const kind of ["textfield", "email", "date", "select", "radio", "selectboxes", "checkbox", "adresse", "signatureDessin"]) {
      const field = createField(kind, t);
      expect(errorPaths(formOf(field), {}), `${kind} facultatif`).toEqual([]);
      const errors = errorPaths(formOf(withRequired(field, true)), {});
      expect(errors.length, `${kind} obligatoire`).toBeGreaterThan(0);
    }
  });

  it("évalue une condition simple comme le serveur, dans les deux notations", () => {
    const source = { ...createField("select", t), key: "source" };
    const boxes = { ...createField("selectboxes", t), key: "source" };
    const box = { ...createField("checkbox", t), key: "source" };
    const cases: [unknown, string, unknown[]][] = [
      [source, "option1", ["option1", "option2", ""]],
      [boxes, "option1", [{ option1: true, option2: false }, { option1: false, option2: true }]],
      [box, "true", [true, false]],
    ];
    const notations = [{}, { conditional: { show: true, conjunction: "all", conditions: [{ component: "x", operator: "isEqual", value: "x" }] } }];
    for (const [field, eq, values] of cases) {
      for (const notation of notations) {
        for (const negate of [false, true]) {
          const condition = { when: "source", eq, negate };
          const target = writeCondition(withRequired({ ...createField("textfield", t), key: "cible", ...notation }, true), condition);
          for (const value of values) {
            const data = { source: value };
            // Champ obligatoire laissé vide : refusé exactement quand le serveur le juge affiché.
            expect(errorPaths(formOf(field, target), data).includes("cible"), JSON.stringify({ condition, value, notation })).toBe(
              conditionMet(condition, data),
            );
          }
        }
      }
    }
  });
});

// Un widget de bibliothèque tel que le serveur le garde (données ZZTEST).
function libraryWidget(id: string, over: Record<string, unknown> = {}): CurrentLibraryWidget {
  // Par JSON, comme un vrai manifeste : une propriété sans valeur n'y figure pas.
  const { manifest, errors } = parseWidgetManifest(JSON.parse(JSON.stringify({
    id, version: "1.2.0", contractVersion: "^1.1", runtime: "iframe", kind: "field", label: `ZZTEST ${id}`, description: "ZZTEST", author: "ZZTEST",
    defaultLabel: "Votre score", required: true, permissions: [], value: { schema: { type: "integer", minimum: 0 } },
    settings: [
      { key: "mode", type: "select", label: "Mode", options: ["simple", "double"], default: "simple", help: "Aide" },
      { key: "bonus", type: "number", label: "Bonus", default: 2, showIf: { key: "mode", equals: "double" } },
      { key: "note", type: "text", label: "Note", showIf: { key: "bonus", equals: 5 } },
      { key: "son", type: "boolean", label: "Son", default: false },
      { key: "teinte", type: "color", label: "Teinte", default: "#336699" },
      { key: "fige", type: "string", label: "Figé", default: "oui", disabled: true },
      { key: "suite", type: "string", label: "Suite", showIf: { key: "fige", equals: "oui" } },
    ],
    ...over,
  })));
  expect(errors).toEqual([]);
  return {
    widget: { id, version: "1.2.0", type: LIBRARY_WIDGET_TYPE, manifeste: "base", library: { versionId: "11111111-1111-4111-8111-111111111111", hostedUrl: null }, manifest: manifest! },
    card: { name: `ZZTEST ${id}`, summary: "Résumé", category: "calculation", icon: "calculator" },
    status: "active",
  };
}

const field = libraryWidget("zztest.compteur");
const once = libraryWidget("zztest.accord", { multiplePerForm: false });
const display = libraryWidget("zztest.banniere", { kind: "display", value: undefined, required: undefined, hideLabel: true });

describe.each([
  ["du plugin Timon", timonLibrary as unknown as typeof twentyLibrary],
  ["de l'app Twenty", twentyLibrary],
])("widgets de la bibliothèque dans l'éditeur %s : contrat serveur", (_, model) => {
  // Aller-retour en JSON : ce que reçoit vraiment le plugin.
  const read = (...widgets: CurrentLibraryWidget[]) => model.readLibrary(JSON.parse(JSON.stringify(widgets.map(libraryPaletteWidget))));

  it("lit la réponse de l'API et pose le même composant que l'éditeur du site", () => {
    for (const current of [field, once, display]) {
      const [widget] = read(current);
      const { key, ...component } = model.createLibraryField(widget);
      const { key: siteKey, ...expected } = libraryWidgetComponent(current.widget.manifest);
      expect(component).toEqual(expected);
      expect([key, siteKey]).toEqual(["votreScore", "widget"]);
      const schema = formOf({ key, ...component });
      expect(() => assertFormioSchema(schema)).not.toThrow();
      expect(schemaCode(schema)).toEqual([]);
    }
  });

  it("lit et montre les réglages comme le serveur", () => {
    const { manifest } = field.widget;
    const [widget] = read(field);
    const given: Record<string, unknown>[] = [
      {}, { mode: "double" }, { mode: "double", bonus: 5 }, { bonus: 5 }, { mode: "autre", bonus: "5", son: "oui", teinte: "rouge" }, { fige: "non", suite: "x" }, { inconnu: 1 },
    ];
    for (const widgetSettings of given) {
      const values = model.settingValues(widget, { widgetSettings });
      expect(values, JSON.stringify(widgetSettings)).toEqual(resolveWidgetSettings(manifest, widgetSettings));
      expect(model.shownSettings(widget, values).map(({ key }) => key), JSON.stringify(widgetSettings)).toEqual(
        manifest.settings.filter((setting) => isSettingShown(manifest.settings, values, setting)).map(({ key }) => key),
      );
    }
  });

  it("applique la règle « une seule fois » que la publication contrôle", () => {
    const library = [field, once, display].map(({ widget }) => widget);
    const [several, single] = read(field, once);
    const place = (widget: typeof several, key: string) => ({ ...model.createLibraryField(widget), key });
    const publish = (schema: FormioSchema) => pinSchemaWidgets(schema, loadWidgetRegistry(), library);

    const valid = formOf(place(several, "a"), place(several, "b"), place(single, "c"));
    expect(model.isExhausted(several, valid)).toBe(false);
    expect(model.isExhausted(single, valid)).toBe(true);
    expect(publish(valid).components.map((component) => component.trameformsWidget)).toEqual([
      { id: several.id, version: "1.2.0" }, { id: several.id, version: "1.2.0" }, { id: single.id, version: "1.2.0" },
    ]);
    expect(() => publish(formOf(place(single, "a"), { type: "panel", key: "p", components: [place(single, "b")] }))).toThrow(LibraryWidgetPinError);
    expect(() => pinSchemaWidgets(formOf(place(single, "a")), loadWidgetRegistry(), [])).toThrow(LibraryWidgetPinError);
  });
});

describe("icônes des widgets dans les plugins", () => {
  it("dessine toutes celles que propose le site", () => {
    for (const paths of [TIMON_ICONS, TWENTY_ICONS]) expect(Object.keys(paths).sort()).toEqual([...WIDGET_ICONS].sort());
    expect(TWENTY_ICONS).toEqual(TIMON_ICONS);
  });
});
