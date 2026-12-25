import { describe, expect, it } from "vitest";
import type { FormioSchema } from "./jotform/import";
import { validateSubmission } from "./validate";

const schema: FormioSchema = {
  display: "form",
  components: [
    {
      key: "q8_programme_type",
      type: "radio",
      input: true,
      label: "Programme",
      values: [
        { label: "Partir", value: "Partir" },
        { label: "Venir", value: "Venir" },
      ],
      validate: { required: true },
    },
    {
      key: "q38_prenom_venir",
      type: "textfield",
      input: true,
      label: "Prénom",
      validate: { required: true },
      conditional: { show: true, conjunction: "any", conditions: [{ component: "q8_programme_type", operator: "isEqual", value: "Venir" }] },
    },
    { key: "q93_email", type: "email", input: true, label: "Email" },
  ],
};

describe("validateSubmission", () => {
  it("accepte une soumission complète", () => {
    const { errors } = validateSubmission(schema, { q8_programme_type: "Venir", q38_prenom_venir: "Inès" });
    expect(errors).toEqual([]);
  });

  it("exige un champ requis seulement s'il est affiché", () => {
    expect(validateSubmission(schema, { q8_programme_type: "Venir" }).errors).toHaveLength(1);
    expect(validateSubmission(schema, { q8_programme_type: "Partir" }).errors).toEqual([]);
  });

  it("vide un champ masqué envoyé quand même", () => {
    const { data } = validateSubmission(schema, { q8_programme_type: "Partir", q38_prenom_venir: "injecté" });
    expect(data.q38_prenom_venir).toBeUndefined();
  });

  describe("limite de lignes d'un tableau", () => {
    const tableau = (extra: object = {}) => ({
      key: "fratrie", type: "datagrid", input: true, tree: true, label: "Fratrie", validate: { maxLength: 2 },
      components: [{ key: "col1", type: "textfield", input: true, label: "Prénom" }],
      ...extra,
    });
    const lignes = (nombre: number) => Array.from({ length: nombre }, (_, i) => ({ col1: `ZZTEST ${i}` }));
    const valide = (component: object, data: Record<string, unknown>) =>
      validateSubmission({ display: "form", components: [component] } as FormioSchema, data).errors;

    it("refuse les lignes au-delà de la limite, accepte jusqu'à la limite", () => {
      expect(valide(tableau(), { fratrie: lignes(2) })).toEqual([]);
      expect(valide(tableau(), { fratrie: lignes(3) })).toEqual([{ path: "fratrie", message: "Fratrie : 2 lignes au maximum" }]);
    });

    it("n'impose rien sans limite (absente, vide ou nulle)", () => {
      for (const maxLength of [undefined, "", 0]) expect(valide(tableau({ validate: { maxLength } }), { fratrie: lignes(30) })).toEqual([]);
    });

    it("contrôle aussi un tableau placé dans une page ou dans un conteneur", () => {
      const page = { key: "page1", type: "panel", components: [tableau()] };
      expect(valide(page, { fratrie: lignes(3) }).map((e) => e.path)).toEqual(["fratrie"]);
      const conteneur = { key: "famille", type: "container", input: true, components: [tableau()] };
      expect(valide(conteneur, { famille: { fratrie: lignes(3) } }).map((e) => e.path)).toEqual(["famille.fratrie"]);
    });
  });

  it("refuse un e-mail mal formé et un champ requis manquant", () => {
    const { errors } = validateSubmission(schema, { q93_email: "pas-un-mail" });
    expect(errors.map((e) => e.path).sort()).toEqual(["q8_programme_type", "q93_email"]);
  });
});
