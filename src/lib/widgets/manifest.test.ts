import { describe, expect, it } from "vitest";
import { WIDGET_CONTRACT_VERSION, contractAccepted, parseWidgetManifest } from "./manifest";

const validManifest = {
  id: "hbox.carte",
  version: "1.0.0",
  contractVersion: "^1.0",
  kind: "field",
  label: "Carte",
  description: "Affiche une carte et renvoie le point choisi.",
  author: "H-Box",
  entry: "dist/carte.js",
  settings: [
    { key: "provider", type: "select", label: "Fournisseur", default: "osm", options: ["osm", "google"] },
    { key: "zoom", type: "number", label: "Zoom initial", default: 12 },
  ],
  value: { schema: { type: "object", additionalProperties: false, required: ["lat", "lng"] } },
  permissions: [
    { id: "network:fetch", hosts: ["tile.openstreetmap.org"], raison: "Charger les tuiles exige de joindre le fournisseur." },
  ],
};

describe("parseWidgetManifest", () => {
  it("accepte un manifeste conforme", () => {
    const { manifest, errors } = parseWidgetManifest(validManifest);
    expect(errors).toEqual([]);
    expect(manifest?.id).toBe("hbox.carte");
    expect(manifest?.settings).toHaveLength(2);
  });

  it("refuse un value.schema portant un mot-clé que le serveur n'appliquerait pas (récursivement)", () => {
    const avecFormat = {
      ...validManifest,
      value: {
        schema: {
          type: "object",
          properties: { email: { type: "string", format: "email" }, liste: { oneOf: [{ type: "string" }] } },
        },
      },
    };
    const { manifest, errors } = parseWidgetManifest(avecFormat);
    expect(manifest).toBeUndefined();
    expect(errors.join(" ")).toContain("value.schema.properties.email : mot-clé « format » non supporté");
    expect(errors.join(" ")).toContain("value.schema.properties.liste : mot-clé « oneOf » non supporté");
    const motCleMalPlace = parseWidgetManifest({ ...validManifest, value: { schema: { type: "number", pattern: "^a" } } });
    expect(motCleMalPlace.errors.join(" ")).toContain("« pattern » exige un « type » auquel il s'applique");
    const additionalSchema = parseWidgetManifest({
      ...validManifest,
      value: { schema: { type: "object", additionalProperties: { type: "string" } } },
    });
    expect(additionalSchema.errors.join(" ")).toContain("additionalProperties : seul un booléen est supporté");
  });

  it("refuse une clé inconnue et un champ requis manquant", () => {
    const sansAuthor: Record<string, unknown> = { ...validManifest, surprise: true };
    delete sansAuthor.author;
    const { errors } = parseWidgetManifest(sansAuthor);
    expect(errors.join(" ")).toContain("clé inconnue « surprise »");
    expect(errors.join(" ")).toContain("« author » est requis");
  });

  it("refuse un id ou une version mal formés", () => {
    expect(parseWidgetManifest({ ...validManifest, id: "Hbox.Carte" }).errors.join(" ")).toContain("« id » invalide");
    expect(parseWidgetManifest({ ...validManifest, version: "1.0" }).errors.join(" ")).toContain("semver");
  });

  it("exige des hôtes pour network:fetch et une raison pour chaque permission", () => {
    const sansHotes = parseWidgetManifest({ ...validManifest, permissions: [{ id: "network:fetch", raison: "x" }] });
    expect(sansHotes.errors.join(" ")).toContain("« hosts »");
    const sansRaison = parseWidgetManifest({
      ...validManifest,
      permissions: [{ id: "uploads:write", hosts: ["exemple.fr"], raison: "" }],
    });
    expect(sansRaison.errors.join(" ")).toContain("« raison » est requise");
    expect(sansRaison.errors.join(" ")).toContain("« hosts » n'a de sens que pour network:fetch");
  });

  it("refuse une permission hors catalogue et des options sur un réglage non select", () => {
    const horsCatalogue = parseWidgetManifest({ ...validManifest, permissions: [{ id: "db:write", raison: "x" }] });
    expect(horsCatalogue.errors.join(" ")).toContain("catalogue v1");
    const optionsInutiles = parseWidgetManifest({
      ...validManifest,
      settings: [{ key: "zoom", type: "number", label: "Zoom", options: ["12"] }],
    });
    expect(optionsInutiles.errors.join(" ")).toContain("n'a de sens que pour un réglage select");
    const selectSansOptions = parseWidgetManifest({
      ...validManifest,
      settings: [{ key: "provider", type: "select", label: "Fournisseur" }],
    });
    expect(selectSansOptions.errors.join(" ")).toContain("« options »");
  });

  it("refuse une entry absolue ou remontante", () => {
    expect(parseWidgetManifest({ ...validManifest, entry: "/etc/carte.js" }).errors.join(" ")).toContain("« entry »");
    expect(parseWidgetManifest({ ...validManifest, entry: "../carte.js" }).errors.join(" ")).toContain("« entry »");
    expect(parseWidgetManifest({ ...validManifest, entry: "dist/carte.ts" }).errors.join(" ")).toContain("« entry »");
  });
});

describe("contrat 1.1 (widgets de bibliothèque, ADR 0003)", () => {
  const iframe = {
    ...validManifest,
    // Retirée par le passage en JSON de `errorsOf`.
    entry: undefined,
    contractVersion: "^1.1",
    runtime: "iframe",
    value: { schema: { type: "string", maxLength: 200 } },
    multiplePerForm: false,
    required: true,
    defaultLabel: "Ma carte",
    hideLabel: true,
    height: 240,
    settings: [
      { key: "titre", type: "text", label: "Titre", help: "Affiché en haut." },
      { key: "encadre", type: "boolean", label: "Encadré", default: true },
      { key: "couleur", type: "color", label: "Couleur", default: "#b42318", showIf: { key: "encadre", equals: true } },
      { key: "cache", type: "number", label: "Caché", default: 2, disabled: true },
    ],
  };
  const errorsOf = (over: object) => parseWidgetManifest(JSON.parse(JSON.stringify({ ...iframe, ...over }))).errors.join(" ");

  it("accepte un widget en cadre isolé, et un widget statique sans valeur", () => {
    expect(errorsOf({})).toBe("");
    expect(errorsOf({ kind: "display", value: undefined, required: undefined })).toBe("");
  });

  it("refuse les nouveautés sous une plage ^1.0, et un widget statique du dépôt", () => {
    expect(errorsOf({ contractVersion: "^1.0" })).toContain("^1.1");
    expect(errorsOf({ kind: "display", value: undefined, required: undefined, runtime: "component", entry: "a.js" })).toContain("iframe");
    expect(errorsOf({ kind: "display", required: undefined })).toContain("n'a pas de « value »");
    expect(errorsOf({ value: undefined })).toContain("« value");
  });

  it("refuse des réglages incohérents", () => {
    expect(errorsOf({ settings: [{ key: "a", type: "string", label: "A", showIf: { key: "b", equals: 1 } }] })).toContain("déclaré avant");
    expect(errorsOf({ settings: [{ key: "a", type: "color", label: "A", default: "rouge" }] })).toContain("« default »");
    expect(errorsOf({ height: 5000 })).toContain("« height »");
  });

  it("refuse à un cadre isolé les autres réponses, les fichiers et une expression régulière coûteuse", () => {
    expect(errorsOf({ permissions: [{ id: "form:fields:read", raison: "ZZTEST" }] })).toContain("form:fields:read");
    expect(errorsOf({ value: { schema: { type: "string", maxLength: 200, pattern: "^(a+)+$" } } })).toContain("groupe répété");
    const alternatives = { type: "string", maxLength: 200, pattern: `^${"(a|aa)".repeat(30)}$` };
    expect(errorsOf({ value: { schema: alternatives } })).toContain("combinaisons d'alternatives");
    expect(errorsOf({ value: { schema: { type: "object", properties: { code: alternatives } } } })).toContain("properties.code.pattern");
    expect(errorsOf({ value: { schema: { type: "string", pattern: "^a$" } } })).toContain("maxLength");
    expect(errorsOf({ value: { schema: { type: "string", maxLength: 5, pattern: "^[0-9]{5}$" } } })).toBe("");
  });

  it("accepte une chaîne JSON décrite par contentSchema, avec les mêmes limites à l'intérieur", () => {
    const json = (contentSchema: object) => ({ value: { schema: { type: "string", maxLength: 200, contentMediaType: "application/json", contentSchema } } });
    expect(errorsOf(json({ type: "array", items: { type: "string", maxLength: 9 } }))).toBe("");
    expect(errorsOf(json({ type: "array", items: { type: "string", maxLength: 9, pattern: "^(a+)+$" } }))).toContain("contentSchema.items.pattern");
    expect(parseWidgetManifest({ ...validManifest, ...json({ type: "object" }) }).errors.join(" ")).toContain("^1.1");
  });
});

describe("contractAccepted", () => {
  it("accepte la même majeure avec une mineure d'instance au moins égale", () => {
    expect(contractAccepted("^1.0", "1.0")).toBe(true);
    expect(contractAccepted("^1.0", "1.3")).toBe(true);
    expect(contractAccepted("^1.2", "1.3")).toBe(true);
  });

  it("refuse proprement un contrat plus récent ou une autre majeure", () => {
    expect(contractAccepted("^1.1", "1.0")).toBe(false);
    expect(contractAccepted("^2.0", "1.0")).toBe(false);
    expect(contractAccepted("1.0", "1.0")).toBe(false);
  });

  it("couvre la version du contrat implémentée", () => {
    expect(contractAccepted("^1.0", WIDGET_CONTRACT_VERSION)).toBe(true);
  });
});
