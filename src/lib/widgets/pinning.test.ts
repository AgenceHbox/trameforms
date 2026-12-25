// Épinglage id + version des widgets (ADR 0002) : un schéma publié garde la version de widget
// qu'il a figée, même après une mise à jour du registre. Données ZZTEST uniquement.

import { describe, expect, it } from "vitest";
import type { FormioSchema } from "../jotform/import";
import { validateSubmission } from "../validate";
import { pinSchemaWidgets, resolveComponentWidget, runtimeWidgetType, schemaForRender } from "./pinning";
import { WIDGET_MANIFEST_SOURCES, parseWidgetRegistry, type RegisteredWidget } from "./registry";

const carte100 = WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as Record<string, unknown>;
const entry = (version: string) => ({
  id: "hbox.carte",
  version,
  type: "carte",
  manifeste: `widgets/hbox.carte/${version}/widget.json`,
});

// Version 2.0.0 fictive (rupture) : la valeur exige désormais une « precision ».
const carte200 = {
  ...structuredClone(carte100),
  version: "2.0.0",
  value: {
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["lat", "lng", "precision"],
      properties: {
        lat: { type: "number", minimum: -90, maximum: 90 },
        lng: { type: "number", minimum: -180, maximum: 180 },
        precision: { type: "string", enum: ["exacte", "approximative"] },
      },
    },
  },
};

const registry = (versions: string[], sources: Record<string, unknown>): RegisteredWidget[] => {
  const { widgets, errors } = parseWidgetRegistry({ version: 1, widgets: versions.map(entry) }, sources);
  expect(errors).toEqual([]);
  return widgets!;
};

const registreV1 = registry(["1.0.0"], { "hbox.carte@1.0.0": carte100 });
const registreV1V2 = registry(["1.0.0", "2.0.0"], { "hbox.carte@1.0.0": carte100, "hbox.carte@2.0.0": carte200 });
const registreV2Seule = registry(["2.0.0"], { "hbox.carte@2.0.0": carte200 });

const brouillon: FormioSchema = {
  display: "wizard",
  components: [
    {
      key: "page1",
      type: "panel",
      components: [
        { key: "zztest_nom", type: "textfield", input: true, label: "Nom (ZZTEST)" },
        {
          key: "colonnes",
          type: "columns",
          columns: [{ components: [{ key: "zztest_point", type: "carte", input: true, label: "Point" }] }],
        },
      ],
    },
  ],
};

const pointDe = (schema: FormioSchema) =>
  ((schema.components[0].components![1].columns as { components: Record<string, unknown>[] }[])[0].components[0]);

describe("pinSchemaWidgets (publication)", () => {
  it("épingle chaque widget, même imbriqué en colonnes, sur la version courante, sans toucher l'original", () => {
    const publie = pinSchemaWidgets(brouillon, registreV1);
    expect(pointDe(publie).trameformsWidget).toEqual({ id: "hbox.carte", version: "1.0.0" });
    expect(pointDe(brouillon).trameformsWidget).toBeUndefined();
    expect(publie.components[0].components![0].trameformsWidget).toBeUndefined();
  });

  it("remplace une référence copiée d'un ancien schéma : republier adopte la version courante", () => {
    const ancien = pinSchemaWidgets(brouillon, registreV1);
    expect(pointDe(pinSchemaWidgets(ancien, registreV1V2)).trameformsWidget).toEqual({ id: "hbox.carte", version: "2.0.0" });
  });
});

describe("schéma publié en 1.0.0, registre mis à jour en 2.0.0", () => {
  const publieV1 = pinSchemaWidgets(brouillon, registreV1);
  const soumissionV1 = { zztest_nom: "ZZTEST", zztest_point: { lat: 45.76, lng: 4.83, adresse: "Place ZZTEST" } };

  it("la soumission de l'ancien schéma est validée par le manifeste 1.0.0, pas par le 2.0.0", () => {
    const { data, errors } = validateSubmission(publieV1, soumissionV1, registreV1V2);
    expect(errors).toEqual([]);
    expect(data.zztest_point).toEqual({ lat: 45.76, lng: 4.83, adresse: "Place ZZTEST" });
  });

  it("une nouvelle publication suit le manifeste 2.0.0", () => {
    const publieV2 = pinSchemaWidgets(brouillon, registreV1V2);
    const { errors } = validateSubmission(publieV2, soumissionV1, registreV1V2);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain("valeur.precision : requis");
    const ok = validateSubmission(publieV2, { zztest_nom: "ZZTEST", zztest_point: { lat: 45.76, lng: 4.83, precision: "exacte" } }, registreV1V2);
    expect(ok.errors).toEqual([]);
  });

  it("le rendu prend le type Formio de la version épinglée", () => {
    const { schema, errors } = schemaForRender(publieV1, registreV1V2);
    expect(errors).toEqual([]);
    expect(pointDe(schema).type).toBe("carte__1_0_0");
    expect(pointDe(publieV1).type).toBe("carte");
    expect(runtimeWidgetType({ type: "carte", version: "2.0.0" })).toBe("carte__2_0_0");
  });

  it("une version épinglée retirée du registre bloque rendu et soumission (échec fermé)", () => {
    const { errors } = validateSubmission(publieV1, soumissionV1, registreV2Seule);
    expect(errors.map((error) => error.path)).toEqual(["zztest_point"]);
    expect(errors[0].message).toContain("hbox.carte@1.0.0");
    expect(errors[0].message).toContain("n'est plus au registre");
    expect(schemaForRender(publieV1, registreV2Seule).errors.join(" ")).toContain("n'est plus au registre");
  });
});

describe("schémas publiés avant l'épinglage", () => {
  it("résolvent la version de référence (la plus ancienne) du type", () => {
    const resolution = resolveComponentWidget({ key: "zztest_point", type: "carte" }, registreV1V2);
    expect(resolution.widget?.version).toBe("1.0.0");
    const { schema } = schemaForRender(brouillon, registreV1V2);
    expect(pointDe(schema).type).toBe("carte__1_0_0");
  });

  it("refusent une référence mal formée ou de type incohérent", () => {
    expect(resolveComponentWidget({ key: "k", type: "carte", trameformsWidget: "hbox.carte" }, registreV1).error).toContain("invalide");
    expect(
      resolveComponentWidget({ key: "k", type: "textfield", trameformsWidget: { id: "hbox.carte", version: "1.0.0" } }, registreV1).error,
    ).toContain("pas « carte »");
  });
});
