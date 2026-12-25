// Modèle de l'éditeur de widgets : ce que l'écran saisit doit toujours donner un manifeste que le serveur
// accepte, ou un message placé sur le champ à corriger.

import { describe, expect, it, vi } from "vitest";
import { parseWidgetManifest, type WidgetManifest } from "@/lib/widgets/manifest";
import { checkWidgetValue } from "@/lib/widgets/value-schema";
import {
  addHost,
  declaredHosts,
  editorProblems,
  editorState,
  EMPTY_VALUE,
  explainBlocked,
  manifestSettings,
  moveItem,
  newField,
  newSetting,
  previewWidget,
  settingKeyFromLabel,
  starterState,
  valueFormOf,
  valueSchema,
  visibleSettings,
  widgetInput,
  widgetKeyFromName,
  type EditorState,
  type SettingForm,
  type ValueForm,
} from "./editor-model";

const state = (over: Partial<EditorState> = {}): EditorState => ({
  ...starterState("ZZTEST"),
  key: "zztest.compteur",
  name: "ZZTEST Compteur",
  summary: "Compte des points.",
  ...over,
});
const setting = (over: Partial<SettingForm>): SettingForm => ({ ...newSetting(), key: "ton", label: "Ton", ...over });
const value = (over: Partial<ValueForm>): ValueForm => ({ ...EMPTY_VALUE, ...over });
const fieldsOf = (over: Partial<EditorState>) => editorProblems(state(over)).map(({ field }) => field);

// Le manifeste que le serveur construirait de cette saisie.
function manifestOf(from: EditorState): WidgetManifest {
  const input = widgetInput(from);
  const { manifest, errors } = parseWidgetManifest({
    ...input.definition,
    id: from.key,
    version: "1.0.0",
    contractVersion: "^1.1",
    runtime: "iframe",
    label: input.name,
    description: input.summary,
    author: input.author,
  });
  expect(errors).toEqual([]);
  return manifest!;
}

describe("widget de départ", () => {
  it("il ne manque que le nom et la description courte", () => {
    expect(editorProblems(starterState("ZZTEST")).map(({ field }) => field)).toEqual(["name", "key", "summary"]);
    expect(editorProblems(state())).toEqual([]);
    expect(manifestOf(state())).toMatchObject({ kind: "field", value: { schema: { type: "integer", minimum: 0 } } });
  });
});

describe("noms proposés", () => {
  it.each([
    ["Météo du jour !", "perso.meteo-du-jour"],
    ["3 dés", "perso.des"],
    ["é", ""],
    [`${"long ".repeat(20)}`, "perso.long-long-long-long-long-long-long-long"],
  ])("identifiant de « %s »", (name, key) => {
    expect(widgetKeyFromName(name)).toBe(key);
    if (key) expect(fieldsOf({ key })).toEqual([]);
  });

  it("nom d'un paramètre dans le code", () => {
    expect(settingKeyFromLabel("Couleur de fond")).toBe("couleurDeFond");
    expect(settingKeyFromLabel("Été 2027")).toBe("ete2027");
  });
});

describe("forme de la réponse", () => {
  const forms: [string, ValueForm, unknown, unknown][] = [
    ["texte", value({ minLength: "2", maxLength: "5", pattern: "^[0-9]+$" }), "123", "abc"],
    ["nombre", value({ kind: "number", min: "0,5", max: "3" }), 1.5, 4],
    ["nombre entier", value({ kind: "number", integer: true }), 2, 2.5],
    ["oui ou non", value({ kind: "boolean" }), true, "peut-être"],
    ["choix", value({ kind: "choice", choices: "petit\n grand \n\n" }), "grand", "moyen"],
    [
      "plusieurs informations",
      value({
        kind: "fields",
        fields: [
          { ...newField(), name: "ville", required: true },
          { ...newField(), name: "taille", kind: "choice", choices: "S\nL" },
          { ...newField(), name: "nombre", kind: "number" },
        ],
      }),
      { ville: "ZZTEST", taille: "S" },
      { taille: "S" },
    ],
  ];

  it.each(forms)("%s : schéma accepté, valeur contrôlée, relecture à l'identique", (_name, form, good, bad) => {
    const from = state({ value: form });
    expect(editorProblems(from)).toEqual([]);
    const schema = manifestOf(from).value!.schema;
    expect(checkWidgetValue(schema, good).errors).toEqual([]);
    expect(checkWidgetValue(schema, bad).errors).not.toEqual([]);
    const read = valueFormOf(schema);
    expect(read.kind).toBe(form.kind);
    expect(valueSchema(read)).toEqual(schema);
  });

  it("aucune réponse : widget d'affichage, sans réponse obligatoire", () => {
    const manifest = manifestOf(state({ value: value({ kind: "none" }), required: true }));
    expect(manifest.kind).toBe("display");
    expect(manifest.value).toBeUndefined();
    expect(manifest.required).toBeUndefined();
  });

  it.each([
    [{ type: "string", title: "Titre d'origine" }],
    [{ enum: [1, 2] }],
    [{ type: "object", properties: { a: { type: "object", properties: {} } } }],
    [{ type: "object", properties: { a: { type: "string" } }, additionalProperties: true }],
  ])("un schéma que l'écran ne sait pas montrer est gardé tel quel : %j", (schema) => {
    const form = valueFormOf(schema);
    expect(form.kind).toBe("custom");
    expect(valueSchema(form)).toBe(schema);
  });
});

describe("contrôles", () => {
  it.each<[string, Partial<EditorState>]>([
    ["name", { name: " " }],
    ["key", { key: "Pas valable" }],
    ["summary", { summary: "x".repeat(161) }],
    ["author", { author: "" }],
    ["demoUrl", { demoUrl: "http://zztest.example" }],
    ["videoUrl", { videoUrl: "javascript:alert(1)" }],
    ["html", { html: "", css: "", js: " " }],
    ["html", { html: "é".repeat(140_000) }],
    ["url", { sourceType: "hosted", url: "zztest.example" }],
    ["height", { height: "5" }],
    ["height", { height: "abc" }],
    ["hosts", { hosts: "pas un site" }],
    ["hosts", { hosts: "api.zztest.example:8443" }],
    ["value-minLength", { value: value({ minLength: "9", maxLength: "3" }) }],
    ["value-min", { value: value({ kind: "number", min: "abc" }) }],
    ["value-choices", { value: value({ kind: "choice", choices: "a\na" }) }],
    ["value-add-field", { value: value({ kind: "fields" }) }],
    ["value-pattern", { value: value({ pattern: "^(a+)+$" }) }],
    ["value-pattern", { value: value({ pattern: "[" }) }],
    ["value-maxLength", { value: value({ pattern: "^a$", maxLength: "" }) }],
  ])("%s", (field, over) => {
    expect(fieldsOf(over)).toEqual([field]);
  });

  it("explique en clair le refus d'une expression trop coûteuse", () => {
    const [{ message }] = editorProblems(state({ value: value({ pattern: "^(a+)+$" }) }));
    expect(message).toContain("Format refusé");
    expect(message).toContain("Simplifiez-la");
  });

  it("paramètres : nom, doublon, choix, valeur par défaut", () => {
    const settings = [setting({ label: "", key: "1" }), setting({}), setting({ type: "select" }), setting({ key: "nombre", type: "number", default: "abc" })];
    const names = fieldsOf({ settings }).map((field) => field.replace(/^setting-[^-]+-/, ""));
    expect(names).toEqual(["label", "key", "key", "options", "default"]);
  });

  it("paramètre oui/non sans valeur par défaut : rien n'est enregistré à sa place", () => {
    const [none, no] = manifestSettings([setting({ type: "boolean", default: "" }), setting({ key: "autre", type: "boolean", default: "false" })]);
    expect("default" in none).toBe(false);
    expect(no.default).toBe(false);
  });

  it("une ligne créée dans le navigateur n'a jamais l'identifiant d'une ligne préparée par le serveur", async () => {
    const [first] = starterState("ZZTEST").settings;
    vi.resetModules();
    const browser = await import("./editor-model");
    expect(browser.newSetting().uid).not.toBe(first.uid);
    expect(browser.newField().uid).not.toBe(first.uid);
  });
});

describe("conditions entre paramètres", () => {
  const mode = setting({ key: "mode", label: "Mode", type: "select", options: "simple\navance", default: "simple" });
  const color = setting({ key: "couleur", label: "Couleur", type: "color", default: "#112233", conditionKey: "mode", conditionValue: "avance" });
  const border = setting({ key: "bord", label: "Bord", type: "boolean", default: "false", conditionKey: "couleur", conditionValue: "#112233" });

  it("suivent les réglages en cours, en chaîne", () => {
    const settings = manifestOf(state({ settings: [mode, color, border] })).settings;
    const shown = (values: Record<string, unknown>) => visibleSettings(settings, values).map(({ key }) => key);
    expect(shown({ mode: "simple", couleur: "#112233" })).toEqual(["mode"]);
    expect(shown({ mode: "avance", couleur: "#112233" })).toEqual(["mode", "couleur", "bord"]);
  });

  it("déplacé au-dessus de celui dont il dépend, le paramètre est signalé", () => {
    const settings = moveItem([mode, color], 1, 0);
    expect(settings.map(({ key }) => key)).toEqual(["couleur", "mode"]);
    expect(fieldsOf({ settings })).toEqual([`setting-${color.uid}-condition`]);
    expect(moveItem(settings, 0, 5)).toBe(settings);
  });

  it("un paramètre désactivé n'est pas proposé, une étiquette masquée est gardée", () => {
    const [off, hidden] = manifestSettings([setting({ disabled: true }), setting({ key: "autre", hideLabel: true })]);
    expect(visibleSettings([off, hidden], {})).toEqual([hidden]);
    expect(hidden.hideLabel).toBe(true);
  });
});

describe("relecture d'un widget enregistré", () => {
  it("redonne exactement ce qui a été saisi", () => {
    const from = state({
      description: "Longue description",
      demoUrl: "https://zztest.example/demo",
      accessible: true,
      settings: [setting({ type: "boolean", default: "true", help: "Aide" }), setting({ key: "pas", type: "number", default: "0", conditionKey: "ton", conditionValue: "true" })],
      hosts: "https://API.zztest.example/v1\ncdn.zztest.example",
      hostsReason: "Chercher la météo.",
      height: "120",
      hideLabel: true,
      multiple: false,
      required: true,
      defaultLabel: "Votre total",
    });
    const input = widgetInput(from);
    const card = { ...input, key: from.key, description: input.description ?? "", demoUrl: input.demoUrl ?? null, videoUrl: null, screenshot: null, accessible: true };
    expect(widgetInput(editorState(card, manifestOf(from), input.source))).toEqual(input);
  });

  it("garde les accès d'un widget importé, les seuls que le contrat lui permette", () => {
    const from = state();
    const input = widgetInput(from);
    const card = { ...input, key: from.key, description: "", demoUrl: null, videoUrl: null, screenshot: null, accessible: false };
    const saved = (permissions: WidgetManifest["permissions"]) => widgetInput(editorState(card, { ...manifestOf(from), permissions }, input.source)).definition.permissions;
    const network = { id: "network:fetch" as const, hosts: ["api.zztest.example", "cdn.zztest.example"], raison: "Chercher la météo." };
    expect(saved([network])).toEqual([network]);
    // Deux demandes séparées sont réunies : tous les sites et toutes les raisons restent.
    expect(saved([network, { ...network, hosts: ["b.example"], raison: "Afficher une carte." }])).toEqual([
      { ...network, hosts: [...network.hosts, "b.example"], raison: "Chercher la météo. Afficher une carte." },
    ]);
    for (const id of ["uploads:write", "form:fields:read"] as const) {
      expect(parseWidgetManifest({ ...manifestOf(from), permissions: [{ id, raison: "ZZTEST" }] }).errors.join()).toContain(id);
    }
  });
});

describe("sites contactés", () => {
  it("garde le nom du site d'une adresse collée, sans doublon", () => {
    expect(declaredHosts("https://Api.zztest.example/v1?x=1\napi.zztest.example\n\n")).toEqual(["api.zztest.example"]);
    expect(addHost("a.example", "b.example")).toBe("a.example\nb.example");
    expect(addHost("a.example", "a.example")).toBe("a.example");
  });

  it("un appel bloqué dit quoi faire, et ne propose que ce qui suffirait", () => {
    const explain = (uri: string, directive = "connect-src") => explainBlocked(uri, directive, "https://formulaires.zztest.example");
    expect(explain("https://api.zztest.example/v1")).toMatchObject({ host: "api.zztest.example" });
    for (const uri of ["http://api.zztest.example/", "https://api.zztest.example:8443/", "wss://api.zztest.example/", "https://formulaires.zztest.example/image.png", "eval", "data", ""]) {
      expect(explain(uri).host).toBeUndefined();
      expect(explain(uri).text).not.toBe("");
    }
    expect(explain("https://autre.zztest.example/", "frame-src").host).toBeUndefined();
  });
});

describe("aperçu", () => {
  it("écarte une saisie incomplète sans s'arrêter", () => {
    const preview = previewWidget(state({ settings: [setting({}), setting({ key: "", label: "" })], height: "abc", value: value({ pattern: "^(a+)+$" }) }));
    expect(preview.settings.map(({ key }) => key)).toEqual(["ton"]);
    expect(preview.height).toBeUndefined();
    // L'expression refusée n'est jamais exécutée dans l'onglet.
    expect(preview.valueSchema).not.toHaveProperty("pattern");
    expect(preview.source).not.toBeNull();
  });

  it("n'affiche rien tant que l'adresse n'est pas valable", () => {
    expect(previewWidget(state({ sourceType: "hosted", url: "http://zztest.example" })).source).toBeNull();
    expect(previewWidget(state({ sourceType: "hosted", url: "https://zztest.example/w" })).source).toEqual({ type: "hosted", url: "https://zztest.example/w" });
  });
});
