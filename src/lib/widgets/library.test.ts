// Widgets de bibliothèque dans un formulaire (ADR 0003) : épinglage, rendu, validation et lecture des
// réponses. La base est prouvée à part (scripts/widget-library-check.ts).

import { describe, expect, it } from "vitest";
import { buildScreens } from "@/app/f/[slug]/question-mode";
import { summarizeSubmission } from "@/app/f/[slug]/form-summary";
import { countQuestions } from "../drafts";
import { toRawRequest } from "../jotform/compat";
import type { FormioSchema } from "../jotform/import";
import { prefillableKeys, sanitizeDraftData } from "../prefill";
import { submissionPdfRows } from "../submission-pdf";
import { cellValue, displayData, displayRules, firstQuestions } from "../submissions-view";
import { validateSubmission } from "../validate";
import {
  hostedWidgetUrl,
  isFrameSrcAllowed,
  LIBRARY_WIDGET_TYPE,
  libraryWidgetComponent,
  resolveWidgetSettings,
  WIDGET_CATEGORIES,
  WIDGET_FRAME_KEY,
  type WidgetFrameProps,
} from "./library";
import { WIDGET_CATEGORY_LABELS } from "./library-messages";
import { parseWidgetManifest, type WidgetManifest } from "./manifest";
import { LibraryWidgetPinError, pinSchemaWidgets, schemaForRender } from "./pinning";
import type { RegisteredWidget } from "./registry";

const VERSION_ID = "11111111-1111-4111-8111-111111111111";

function widget(over: Partial<WidgetManifest> = {}, hostedUrl: string | null = null): RegisteredWidget {
  // Passage par JSON, comme en base : une clé à `undefined` est absente.
  const { manifest, errors } = parseWidgetManifest(JSON.parse(JSON.stringify({
    id: "zztest.compteur",
    version: "1.0.0",
    contractVersion: "^1.1",
    runtime: "iframe",
    kind: "field",
    label: "ZZTEST Compteur",
    description: "ZZTEST",
    author: "ZZTEST",
    settings: [
      { key: "unite", type: "string", label: "Unité", default: "points" },
      { key: "max", type: "number", label: "Maximum", default: 10 },
      { key: "fige", type: "string", label: "Figé", default: "oui", disabled: true },
    ],
    value: { schema: { type: "object", additionalProperties: false, required: ["total"], properties: { total: { type: "integer", minimum: 0 }, note: { type: "string", maxLength: 20 } } } },
    permissions: [],
    ...over,
  })));
  expect(errors).toEqual([]);
  return { id: manifest!.id, version: manifest!.version, type: LIBRARY_WIDGET_TYPE, manifeste: "base", library: { versionId: VERSION_ID, hostedUrl }, manifest: manifest! };
}

const statique = widget({ id: "zztest.logo", kind: "display", value: undefined, settings: [] } as Partial<WidgetManifest>);
const component = (over: object = {}) => ({ ...libraryWidgetComponent(widget().manifest), key: "compteur", ...over }) as FormioSchema["components"][number];
const form = (...components: FormioSchema["components"]): FormioSchema => ({ display: "form", components });

describe("épinglage", () => {
  it("fige l'identifiant et la version active, et réduit les réglages à ceux du manifeste", () => {
    const draft = form(component({ widgetSettings: { max: 3, unite: 12, intrus: "x", fige: "non" }, trameformsFrame: { src: "javascript:alert(1)" } }));
    const [pinned] = pinSchemaWidgets(draft, [], [widget()]).components;
    expect(pinned.trameformsWidget).toEqual({ id: "zztest.compteur", version: "1.0.0" });
    expect(pinned.widgetSettings).toEqual({ unite: "points", max: 3, fige: "oui" });
    expect(pinned).not.toHaveProperty(WIDGET_FRAME_KEY);
    // Le brouillon n'est pas modifié.
    expect(draft.components[0].trameformsWidget).toEqual({ id: "zztest.compteur" });
  });

  it("refuse un widget absent, posé deux fois s'il est unique, ou dans un tableau", () => {
    expect(() => pinSchemaWidgets(form(component()), [], [])).toThrow(LibraryWidgetPinError);
    expect(() => pinSchemaWidgets(form(component(), component({ key: "b" })), [], [widget({ multiplePerForm: false })])).toThrow(/qu'une fois/);
    expect(() => pinSchemaWidgets(form(component(), component({ key: "b" })), [], [widget()])).not.toThrow();
    const grid = { type: "datagrid", key: "lignes", input: true, components: [component()] } as FormioSchema["components"][number];
    expect(() => pinSchemaWidgets(form(grid), [], [widget()])).toThrow(/tableau/);
  });

  it("un widget statique ne devient ni question ni champ obligatoire", () => {
    const posed = component({ trameformsWidget: { id: "zztest.logo" }, input: true, validate: { required: true } });
    const [pinned] = pinSchemaWidgets(form(posed), [], [statique]).components;
    expect(pinned.input).toBe(false);
    expect(pinned).not.toHaveProperty("validate");
  });
});

describe("rendu", () => {
  const published = pinSchemaWidgets(form(component({ widgetSettings: { max: 3 } })), [], [widget()]);
  const frame = (schema: FormioSchema) => schema.components[0][WIDGET_FRAME_KEY] as WidgetFrameProps;

  it("décrit le cadre de la version épinglée", () => {
    const { schema, errors } = schemaForRender(published, [], [widget({ version: "1.1.0" }), widget()]);
    expect(errors).toEqual([]);
    expect(frame(schema)).toMatchObject({ src: `/widget-frame/${VERSION_ID}`, hosts: [], height: 150, settings: { max: 3 } });
    expect(frame(schemaForRender(published, [], [widget()], "/admin/widget-frame").schema).src).toBe(`/admin/widget-frame/${VERSION_ID}`);
  });

  // Sans cela, un widget obligatoire qui ne répond qu'à l'envoi bloque le bouton pour toujours.
  it("laisse le bouton d'envoi actif quand un widget de bibliothèque est obligatoire, et seulement alors", () => {
    const button = { type: "button", key: "submit", input: true, disableOnInvalid: true } as FormioSchema["components"][number];
    const rendered = (...components: FormioSchema["components"]) => {
      const schema = pinSchemaWidgets(form(...components, button), [], [widget()]);
      const { components: out } = schemaForRender(schema, [], [widget()]).schema;
      expect(schema.components.at(-1)?.disableOnInvalid).toBe(true);
      return out.at(-1)?.disableOnInvalid;
    };
    expect(rendered(component({ validate: { required: true } }))).toBe(false);
    expect(rendered(component())).toBe(true);
    expect(rendered({ type: "textfield", key: "nom", input: true, validate: { required: true } })).toBe(true);
  });

  it("échoue fermé si la version épinglée est introuvable", () => {
    const { schema, errors } = schemaForRender(published, [], [widget({ version: "1.1.0" })]);
    expect(errors.join()).toContain("zztest.compteur@1.0.0");
    expect(frame(schema)).toBeUndefined();
  });

  it("annonce l'hébergeur et les hôtes déclarés, sans doublon", () => {
    const permissions = [{ id: "network:fetch" as const, hosts: ["api.zztest.example", "widgets.zztest.example"], raison: "ZZTEST" }];
    const hosted = schemaForRender(published, [], [widget({ permissions }, "https://widgets.zztest.example/a.html")]).schema;
    expect(frame(hosted)).toMatchObject({
      src: "https://widgets.zztest.example/a.html",
      hosts: ["widgets.zztest.example", "api.zztest.example"],
    });
    const inline = schemaForRender(published, [], [widget({ permissions })]).schema;
    expect(frame(inline).hosts).toEqual(["api.zztest.example", "widgets.zztest.example"]);
  });
});

describe("validation serveur", () => {
  const published = pinSchemaWidgets(form(component({ validate: { required: true } })), [], [widget()]);
  const submit = (data: Record<string, unknown>, library = [widget()]) => validateSubmission(published, data, [], "self-hosted", library);

  it("accepte une valeur conforme et écarte les clés non déclarées", () => {
    const { data, errors } = submit({ compteur: { total: 3, intrus: "x" } });
    expect(errors).toEqual([]);
    expect(data.compteur).toEqual({ total: 3 });
  });

  it("refuse une valeur non conforme, un champ obligatoire vide et une version introuvable", () => {
    expect(submit({ compteur: { total: -1 } }).errors).toHaveLength(1);
    expect(submit({ compteur: "<script>" }).errors).toHaveLength(1);
    expect(submit({}).errors.length).toBeGreaterThan(0);
    expect(submit({ compteur: { total: 3 } }, []).errors.length).toBeGreaterThan(0);
  });

  it("écarte ce qu'enverrait un widget statique", () => {
    const schema = pinSchemaWidgets(form(component({ trameformsWidget: { id: "zztest.logo" }, key: "logo" })), [], [statique]);
    const { data, errors } = validateSubmission(schema, { logo: "ZZTEST" }, [], "self-hosted", [statique]);
    expect(errors).toEqual([]);
    expect(data).not.toHaveProperty("logo");
  });
});

describe("lecture et reprise des réponses", () => {
  const published = pinSchemaWidgets(
    form(component({ label: "Compteur" }), component({ key: "logo", label: "Logo", trameformsWidget: { id: "zztest.logo" } })),
    [],
    [widget(), statique],
  );

  it("compte, liste et résume la réponse, jamais le widget statique", () => {
    const value = { total: 3, note: "ZZTEST" };
    expect(countQuestions(published)).toBe(1);
    expect(firstQuestions(published, Infinity).map(({ key }) => key)).toEqual(["compteur"]);
    expect(cellValue({ compteur: value }, "compteur")).toBe("3, ZZTEST");
    expect(summarizeSubmission(published, { compteur: value, logo: "x" })).toEqual([{ label: "Compteur", value: "Total : 3, ZZTEST" }]);
  });

  it("présente une réponse reçue en texte JSON sans montrer de JSON, et ne la change pas dans un fichier de données", () => {
    const text = JSON.stringify({ rue: "1 rue ZZTEST", nom: "ZZTEST École", prive: false, _base_x: "ZZTEST" });
    const line = "ZZTEST École, 1 rue ZZTEST, Prive : Non";
    expect(summarizeSubmission(published, { compteur: text })).toEqual([{ label: "Compteur", value: line }]);
    const rules = displayRules(published);
    expect(displayData({ compteur: text }, rules)).toEqual({ compteur: line });
    expect(displayData({ compteur: text }, rules, "parsed")).toEqual({ compteur: JSON.parse(text) });
    expect(displayData({ compteur: text }, rules, "raw")).toEqual({ compteur: text });
    // Le même texte, saisi dans un champ ordinaire, n'est pas interprété.
    const plain = { components: [{ type: "textarea", key: "compteur", label: "Texte", input: true }] };
    expect(summarizeSubmission(plain, { compteur: text })).toEqual([{ label: "Texte", value: text }]);
    expect(displayData({ compteur: text }, displayRules(plain))).toEqual({ compteur: text });
  });

  it("transmet la réponse au PDF et au webhook au format Jotform", () => {
    const value = { total: 3, note: "ZZTEST" };
    expect(submissionPdfRows({ compteur: value }, published)).toEqual([{ label: "Compteur", value: "Total : 3, ZZTEST" }]);
    const imported = form(component({ properties: { jotformType: "control_widget" } }));
    const raw = toRawRequest(imported, { compteur: value }, { legacyFormId: "1", submittedAt: new Date(0) });
    expect(raw.compteur).toBe(JSON.stringify(value));
  });

  it("garde la valeur entière d'un brouillon de répondant, ou l'abandonne", () => {
    expect(sanitizeDraftData(published, { compteur: { total: 3 }, logo: "x" })).toEqual({ compteur: { total: 3 } });
    expect(sanitizeDraftData(published,{ compteur: "x".repeat(100_001) })).toEqual({});
  });

  it("ne préremplit par l'adresse qu'un widget dont la valeur est un texte", () => {
    expect(prefillableKeys(schemaForRender(published, [], [widget(), statique]).schema).size).toBe(0);
    const texte = widget({ value: { schema: { type: "string", maxLength: 50 } } });
    expect([...prefillableKeys(schemaForRender(published, [], [texte, statique]).schema)]).toEqual(["compteur"]);
  });

  it("mode « une question par écran » : le widget statique accompagne la question suivante", () => {
    const instance = (raw: object) => ({ id: "x", component: raw, visible: true }) as unknown as Parameters<typeof buildScreens>[0][number];
    const [champ, logo] = published.components;
    const { screens } = buildScreens([instance(logo), instance(champ)]);
    expect(screens).toHaveLength(1);
    expect(screens[0].key).toBe("compteur");
  });
});

describe("réglages et adresses", () => {
  it("retombe sur la valeur par défaut pour un réglage du mauvais type", () => {
    const settings = [
      { key: "ton", type: "select" as const, label: "Ton", options: ["a", "b"], default: "a" },
      { key: "teinte", type: "color" as const, label: "Teinte" },
    ];
    expect(resolveWidgetSettings({ settings }, { ton: "c", teinte: "red" })).toEqual({ ton: "a" });
    expect(resolveWidgetSettings({ settings }, { ton: "b", teinte: "#ff0000" })).toEqual({ ton: "b", teinte: "#ff0000" });
    expect(resolveWidgetSettings({ settings }, null)).toEqual({ ton: "a" });
  });

  it("n'admet qu'une adresse https sans identifiant", () => {
    expect(hostedWidgetUrl("https://zztest.example/w?a=1")).toBe("https://zztest.example/w?a=1");
    for (const url of ["http://zztest.example/", "https://u:p@zztest.example/", "javascript:alert(1)", "/f/x", 3]) expect(hostedWidgetUrl(url)).toBeNull();
  });

  it("n'affiche qu'une route de cadre ou une adresse https", () => {
    for (const src of [`/widget-frame/${VERSION_ID}`, `/admin/widget-frame/${VERSION_ID}`, `/admin/w/zztest-a/widget-frame/${VERSION_ID}`, "https://zztest.example/"]) {
      expect(isFrameSrcAllowed(src)).toBe(true);
    }
    for (const src of ["javascript:alert(1)", "//zztest.example/", "/admin/forms", `/widget-frame/${VERSION_ID}/../../admin`, undefined]) {
      expect(isFrameSrcAllowed(src)).toBe(false);
    }
  });

  it("chaque catégorie a son libellé", () => {
    expect(Object.keys(WIDGET_CATEGORY_LABELS).sort()).toEqual([...WIDGET_CATEGORIES].sort());
  });
});
