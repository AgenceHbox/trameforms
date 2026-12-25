import { describe, expect, it } from "vitest";
import { checkWidgetValue, unsafePattern, unsupportedSchemaKeywords } from "./value-schema";

const carteSchema = {
  type: "object",
  additionalProperties: false,
  required: ["lat", "lng"],
  properties: {
    lat: { type: "number", minimum: -90, maximum: 90 },
    lng: { type: "number", minimum: -180, maximum: 180 },
    adresse: { type: "string", maxLength: 500 },
  },
};

describe("unsafePattern", () => {
  it.each(["^[0-9]{5}$", "^\\d+(?:cm|mm)$", "^[a-z]+-[a-z]+$", "^(oui|non)$", "^(lun|mar|mer|jeu|ven|sam|dim)$", "^(?:a|b(?:c|d)) [|(]\\|$"])("accepte %s", (pattern) => {
    expect(unsafePattern(pattern)).toBeNull();
  });

  it("borne le produit des alternatives, groupes imbriqués compris", () => {
    expect(unsafePattern(`^${"(a|aa)".repeat(6)}$`)).toBeNull();
    expect(unsafePattern(`^${"(a|aa)".repeat(7)}$`)).toContain("alternatives");
    expect(unsafePattern(`^${"(a|aa)".repeat(30)}$`)).toContain("alternatives");
    // Aucun groupe à alternative n'est ici voisin d'un autre au premier niveau.
    expect(unsafePattern(`^(?:x${"(?:(a|aa))".repeat(30)})$`)).toContain("alternatives");
    expect(unsafePattern(`^${"(a|".repeat(30)}b${")".repeat(30)}$`)).toContain("alternatives");
  });

  it.each(["^(a+)+$", "^(a|a)*$", "^(?=x)a$", "^(a)\\1$", "a+", "^a|b$", "^a*b*c*$", "^a{1,5000}$", "^a\\$"])("refuse %s", (pattern) => {
    expect(unsafePattern(pattern)).not.toBeNull();
  });
});

describe("checkWidgetValue", () => {
  it("accepte une valeur conforme et la réduit aux clés déclarées", () => {
    const { value, errors } = checkWidgetValue(carteSchema, {
      lat: 45.75,
      lng: 4.85,
      adresse: "Place Bellecour, Lyon",
      injecte: "donnée non déclarée",
    });
    expect(errors).toEqual([]);
    expect(value).toEqual({ lat: 45.75, lng: 4.85, adresse: "Place Bellecour, Lyon" });
  });

  it("signale les clés requises manquantes et les bornes dépassées", () => {
    expect(checkWidgetValue(carteSchema, { lng: 4.85 }).errors.join(" ")).toContain("valeur.lat : requis");
    expect(checkWidgetValue(carteSchema, { lat: 91, lng: 0 }).errors.join(" ")).toContain("supérieur à 90");
    expect(checkWidgetValue(carteSchema, { lat: 0, lng: -181 }).errors.join(" ")).toContain("inférieur à -180");
  });

  it("contrôle les types et les longueurs", () => {
    expect(checkWidgetValue(carteSchema, { lat: "45", lng: 4 }).errors.join(" ")).toContain("nombre attendu");
    expect(checkWidgetValue(carteSchema, { lat: 0, lng: 0, adresse: "x".repeat(501) }).errors.join(" ")).toContain(
      "plus de 500 caractères",
    );
    expect(checkWidgetValue(carteSchema, "pas un objet").errors.join(" ")).toContain("objet attendu");
  });

  it("gère enum, integer et boolean", () => {
    const schema = {
      type: "object",
      properties: {
        provider: { enum: ["osm", "google"] },
        zoom: { type: "integer", minimum: 2, maximum: 19 },
        cliquable: { type: "boolean" },
      },
    };
    expect(checkWidgetValue(schema, { provider: "osm", zoom: 12, cliquable: true }).errors).toEqual([]);
    expect(checkWidgetValue(schema, { provider: "bing" }).errors.join(" ")).toContain("hors de la liste");
    expect(checkWidgetValue(schema, { zoom: 12.5 }).errors.join(" ")).toContain("entier attendu");
    expect(checkWidgetValue(schema, { cliquable: "oui" }).errors.join(" ")).toContain("booléen attendu");
  });

  it("conserve les clés non déclarées quand additionalProperties n'est pas false", () => {
    const { value, errors } = checkWidgetValue({ type: "object", properties: { a: { type: "number" } } }, { a: 1, b: 2 });
    expect(errors).toEqual([]);
    expect(value).toEqual({ a: 1, b: 2 });
  });

  it("applique pattern côté serveur", () => {
    const schema = { type: "object", properties: { code: { type: "string", pattern: "^[0-9]{5}$" } } };
    expect(checkWidgetValue(schema, { code: "87000" }).errors).toEqual([]);
    expect(checkWidgetValue(schema, { code: "87O00" }).errors.join(" ")).toContain("valeur.code : format invalide");
  });

  it("échoue fermé sur un mot-clé non supporté (format) au lieu de l'ignorer", () => {
    const schema = { type: "object", properties: { email: { type: "string", format: "email" } } };
    const { errors } = checkWidgetValue(schema, { email: "pas-un-email" });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("schéma de valeur non supporté");
    expect(errors[0]).toContain("« format »");
  });

  describe("chaîne qui porte du JSON (contentSchema)", () => {
    const schema = {
      type: "string",
      maxLength: 100,
      contentMediaType: "application/json",
      contentSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code"],
        properties: {
          code: { type: "string", maxLength: 3, pattern: "^[A-Z]{3}$" },
          liste: { type: "array", maxItems: 2, items: { type: "string" } },
        },
      },
    };
    const run = (value: unknown) => checkWidgetValue(schema, value);

    it("rend une valeur conforme à l'identique", () => {
      const text = '{"code":"ABC","liste":["é","b"]}';
      expect(unsupportedSchemaKeywords(schema)).toEqual([]);
      expect(run(text)).toEqual({ value: text, errors: [] });
    });

    it("réécrit la chaîne sans clé étrangère, clés de « required » d'abord", () => {
      expect(run('{"liste":["a"],"constructor":1,"__proto__":{"x":1},"code":"ABC"}')).toEqual({ value: '{"code":"ABC","liste":["a"]}', errors: [] });
    });

    it("ne dépend pas de l'ordre de « properties », que la base ne garde pas", () => {
      const { code, liste } = schema.contentSchema.properties;
      const stored = { ...schema, contentSchema: { ...schema.contentSchema, properties: { liste, code } } };
      expect(checkWidgetValue(stored, '{"code":"ABC","liste":["a"]}').value).toBe('{"code":"ABC","liste":["a"]}');
    });

    it("juge la clé que lira le destinataire quand elle est en double", () => {
      expect(run('{"code":"ABC","code":"x"}').errors.join(" ")).toContain("valeur.code : format invalide");
    });

    it.each([
      ["pas du JSON", "JSON attendu"],
      ['{"code":"ABC"', "JSON attendu"],
      ["[]", "objet attendu"],
      ["{}", "valeur.code : requis"],
      ['{"code":"ABC","liste":"a"}', "tableau attendu"],
      ['{"code":"ABC","liste":["a",1]}', "valeur.liste[1] : chaîne attendue"],
      ['{"code":"ABC","liste":["a","b","c"]}', "plus de 2 éléments"],
      [`{"code":"${"A".repeat(200)}"}`, "plus de 100 caractères"],
    ])("refuse %s", (value, message) => {
      expect(run(value).errors.join(" ")).toContain(message);
    });

    it("refuse les formes que le serveur n'applique pas", () => {
      const issues = (over: object) => unsupportedSchemaKeywords({ ...schema, ...over }).join(" ");
      expect(issues({ contentMediaType: "text/html" })).toContain("application/json");
      expect(issues({ contentSchema: undefined })).not.toBe("");
      expect(issues({ contentSchema: schema })).toContain("un seul niveau");
      expect(unsupportedSchemaKeywords({ type: "string", contentMediaType: "application/json" }).join(" ")).toContain("vont ensemble");
      // Hors du JSON sérialisé, un tableau reste refusé.
      expect(unsupportedSchemaKeywords({ type: "array", items: { type: "string" } })).not.toEqual([]);
    });
  });

  it("liste les sorties du sous-ensemble supporté", () => {
    expect(unsupportedSchemaKeywords({ type: "object", properties: { a: { type: "string", maxLength: 3 } } })).toEqual([]);
    expect(unsupportedSchemaKeywords({ type: ["string", "null"] })).toHaveLength(1);
    expect(unsupportedSchemaKeywords({ $ref: "#/x" }).join(" ")).toContain("« $ref »");
    expect(unsupportedSchemaKeywords({ type: "string", pattern: "(" }).join(" ")).toContain("expression régulière invalide");
    expect(unsupportedSchemaKeywords({ minimum: 1 }).join(" ")).toContain("exige un « type »");
  });
});
