import { describe, expect, it } from "vitest";
import { assertSaasCodeFree, MAX_SCHEMA_DEPTH, newSchemaCode, SaasSchemaCodeError, SchemaTooDeepError } from "./schema-code";
import { validateSubmission } from "./validate";

const schemaWith = (extra: Record<string, unknown>) => ({
  display: "form",
  components: [{ type: "panel", key: "p", components: [{ type: "textfield", key: "a", label: "A", input: true, ...extra }] }],
});

// Code qui signale son exécution dans le processus du serveur.
const JS = "globalThis.__zztest = typeof process.env; ";
// Le même code en JSONLogic : `_invoke` (Lodash) atteint `Function` par le constructeur d'un texte.
const LOGIC = { _invoke: [{ _invoke: [{ var: "" }, "constructor.constructor", `${JS}return true`] }, "call"] };

describe("newSchemaCode", () => {
  // Chaque forme ci-dessous est réellement exécutée par la validation serveur : la garde doit la voir.
  it.each<[string, Record<string, unknown>]>([
    ["validation personnalisée", { validate: { custom: `${JS}valid = true` } }],
    ["valeur calculée côté serveur", { calculateServer: true, calculateValue: `${JS}value = 'z'` }],
    ["valeur par défaut", { customDefaultValue: `${JS}value = 'z'` }],
    ["condition", { customConditional: `${JS}show = true` }],
    ["choix calculés", { type: "select", dataSrc: "custom", data: { custom: `${JS}values = []` }, validate: { onlyAvailableItems: true } }],
    ["déclencheur de logique", { logic: [{ trigger: { type: "javascript", javascript: `${JS}result = true` }, actions: [{ type: "value", value: "value = 'q'" }] }] }],
    ["date", { type: "datetime", widget: { type: "calendar", minDate: `(() => { ${JS} return moment(0) })()` } }],
    [
      "action de logique, sous un nom anodin",
      { logic: [{ trigger: { type: "simple", simple: { show: true, when: "p.a", eq: "x" } }, actions: [{ type: "value", value: `${JS}value = 'q'` }] }] },
    ],
    ["JSONLogic : validation", { validate: { json: LOGIC } }],
    ["JSONLogic : validation, dans une liste", { validate: { json: [LOGIC] } }],
    ["JSONLogic : validation personnalisée", { validate: { custom: LOGIC } }],
    ["JSONLogic : condition", { conditional: { json: LOGIC } }],
    ["JSONLogic : valeur calculée", { calculateServer: true, calculateValue: LOGIC }],
    ["JSONLogic : valeur par défaut", { customDefaultValue: LOGIC }],
    ["JSONLogic : choix calculés", { type: "select", dataSrc: "custom", data: { custom: LOGIC }, validate: { onlyAvailableItems: true } }],
  ])("%s : exécutée par le serveur, donc refusée", (_name, extra) => {
    const schema = schemaWith(extra);
    expect(newSchemaCode(schema)).not.toEqual([]);

    const probe = globalThis as { __zztest?: string };
    delete probe.__zztest;
    const flat = { ...schema, components: schema.components[0].components };
    if (JSON.stringify(extra).includes("p.a")) {
      (extra.logic as { trigger: { simple: { when: string } } }[])[0].trigger.simple.when = "a";
    }
    const value = extra.type === "datetime" ? "2026-12-23T00:00:00.000Z" : "x";
    validateSubmission(flat as never, extra.customDefaultValue ? {} : { a: value });
    expect(probe.__zztest).toBe("object");
  });

  it.each<[string, Record<string, unknown>]>([
    ["gabarit avec appel", { label: "{{ alert(1) }}" }],
    ["gabarit d'instructions", { template: "{% alert(1) %}" }],
    ["contrôleur du formulaire", { controller: "alert(1)" }],
    ["JSONLogic en texte au lieu d'un objet", { validate: { json: "valid = alert(1)" } }],
    ["gabarit coupé dans une liste", { label: ["{{ alert(1", "2) }}"] }],
    ["bouton du calendrier", { shortcutButtons: [{ label: "A", onClick: "date = alert(1)" }] }],
    ["JSONLogic ordinaire", { validate: { json: { "==": [{ var: "data.a" }, "x"] } } }],
    ["objet à la place des choix JSON", { data: { json: LOGIC } }],
    ["liste `json` hors de `data`", { conditional: { json: [LOGIC] } }],
    ["code glissé dans les choix JSON", { data: { json: [{ validate: { json: LOGIC } }] } }],
  ])("%s : refusé aussi", (_name, extra) => {
    expect(newSchemaCode(schemaWith(extra))).not.toEqual([]);
  });

  it("accepte les choix JSON d'une liste déroulante", () => {
    expect(newSchemaCode(schemaWith({ type: "select", dataSrc: "json", data: { json: [{ label: "A", value: "a" }] } }))).toEqual([]);
    expect(newSchemaCode(schemaWith({ type: "select", dataSrc: "json", data: { json: ["a", "b"] } }))).toEqual([]);
  });

  it("un gabarit jamais refermé ne coûte pas un temps démesuré", () => {
    const start = performance.now();
    expect(newSchemaCode(schemaWith({ label: "{{".repeat(400_000) }))).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it("laisse passer un schéma ordinaire", () => {
    expect(newSchemaCode(schemaWith({
      template: "<span>{{ item.label }}</span>",
      validate: { required: true, custom: "", json: "" },
      conditional: { show: true, when: "b", eq: "oui", json: "" },
      calculateValue: "",
      logic: [],
      widget: { type: "calendar", minDate: "2026-01-01", maxDate: null },
      data: { custom: "", values: [{ label: "custom", value: "custom" }] },
      customClass: "zztest",
    }))).toEqual([]);
  });

  it("ne signale que le code absent du schéma remplacé", () => {
    const logic = [{ name: "n", trigger: { type: "simple" }, actions: [] }];
    const before = schemaWith({ customConditional: "show = true", logic });
    // jsonb rend les clés dans un autre ordre : même bloc, même code.
    const reordered = [{ actions: [], trigger: { type: "simple" }, name: "n" }];
    expect(newSchemaCode(schemaWith({ customConditional: "show = true", logic: reordered }), before)).toEqual([]);
    expect(newSchemaCode(schemaWith({ customConditional: "show = false", logic }), before)).toEqual(["customConditional"]);
    expect(newSchemaCode(schemaWith({ calculateValue: "show = true" }), before)).toEqual(["calculateValue"]);
  });

  it("JSONLogic posé depuis l'éditeur : accepté tel quel, refusé s'il change", () => {
    const before = schemaWith({ validate: { json: { if: [{ "==": [{ var: "data.a" }, "x"] }, true, "non"], note: 1 } } });
    const same = schemaWith({ validate: { json: { note: 1, if: [{ "==": [{ var: "data.a" }, "x"] }, true, "non"] } } });
    expect(newSchemaCode(same, before)).toEqual([]);
    expect(newSchemaCode(schemaWith({ validate: { json: LOGIC } }), before)).toEqual(["json"]);
    // Des choix JSON acceptés sans contrôle ne peuvent pas servir de laissez-passer.
    const choices = schemaWith({ type: "select", data: { json: [LOGIC] } });
    expect(newSchemaCode(schemaWith({ validate: { json: [LOGIC] } }), choices)).toEqual(["json"]);
  });

  it("refuse une imbrication démesurée sans épuiser la pile", () => {
    const deep = JSON.parse("[".repeat(200_000) + "]".repeat(200_000));
    expect(() => newSchemaCode({ display: "form", components: deep })).toThrow(SchemaTooDeepError);
    expect(MAX_SCHEMA_DEPTH).toBeGreaterThan(50);
  });
});

describe("assertSaasCodeFree", () => {
  const probe = globalThis as { __zztest?: string };

  it("en saas, refuse tout code — texte comme JSONLogic _invoke — sans l'exécuter", () => {
    for (const extra of [
      { validate: { custom: `${JS}valid = true` } },
      { calculateServer: true, calculateValue: LOGIC },
      { conditional: { json: LOGIC } },
      { logic: [{ trigger: { type: "javascript", javascript: JS }, actions: [] }] },
    ]) {
      delete probe.__zztest;
      expect(() => assertSaasCodeFree(schemaWith(extra), "saas")).toThrow(SaasSchemaCodeError);
      expect(probe.__zztest).toBeUndefined();
    }
  });

  it("en saas, laisse passer un schéma sans code", () => {
    expect(() =>
      assertSaasCodeFree(
        schemaWith({
          template: "<span>{{ item.label }}</span>",
          validate: { required: true, custom: "", json: "" },
          conditional: { show: true, when: "b", eq: "oui", json: "" },
          data: { json: [{ label: "A", value: "a" }] },
        }),
        "saas",
      ),
    ).not.toThrow();
  });

  it("en self-hosted, ne change rien (le code posé depuis l'éditeur reste possible)", () => {
    expect(() => assertSaasCodeFree(schemaWith({ validate: { custom: JS }, calculateValue: LOGIC }), "self-hosted")).not.toThrow();
  });

  it("signale les propriétés fautives, triées et sans doublon", () => {
    const schema = schemaWith({ customDefaultValue: JS, calculateValue: JS });
    try {
      assertSaasCodeFree(schema, "saas");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SaasSchemaCodeError);
      expect((error as SaasSchemaCodeError).keys).toEqual(["calculateValue", "customDefaultValue"]);
    }
  });

  it("refuse une imbrication démesurée en saas aussi", () => {
    const deep = JSON.parse("[".repeat(200_000) + "]".repeat(200_000));
    expect(() => assertSaasCodeFree({ display: "form", components: deep }, "saas")).toThrow(SchemaTooDeepError);
  });
});

describe("validation serveur en mode saas", () => {
  const probe = globalThis as { __zztest?: string };
  // Schéma plat (sans panel) portant du code, comme celui qu'une version déjà en base servirait.
  const coded = (extra: Record<string, unknown>) => ({
    display: "form",
    components: [{ type: "textfield", key: "a", label: "A", input: true, ...extra }],
  });

  it("un schéma qui porte du code n'est jamais évalué : la sonde reste à zéro, en saas comme avec _invoke", () => {
    for (const extra of [{ calculateServer: true, calculateValue: `${JS}value = 'z'` }, { calculateServer: true, calculateValue: LOGIC }]) {
      delete probe.__zztest;
      expect(() => validateSubmission(coded(extra) as never, { a: "x" }, undefined, "saas")).toThrow(SaasSchemaCodeError);
      expect(probe.__zztest).toBeUndefined();
      // Le même schéma en self-hosted s'exécute (comportement inchangé) : la sonde prouve que le
      // refus saas a bien lieu AVANT l'évaluation, pas après.
      validateSubmission(coded(extra) as never, { a: "x" }, undefined, "self-hosted");
      expect(probe.__zztest).toBe("object");
      delete probe.__zztest;
    }
  });

  it("en saas, un schéma ordinaire est validé normalement", () => {
    const plain = coded({ validate: { required: true } });
    expect(validateSubmission(plain as never, { a: "x" }, undefined, "saas").errors).toEqual([]);
    expect(validateSubmission(plain as never, {}, undefined, "saas").errors).toHaveLength(1);
  });
});
