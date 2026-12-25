import { describe, expect, it } from "vitest";
import exempleAdresseJson from "../../widgets/exemples/zztest-formulaire-adresse.json";
import manifesteAdresse100 from "../../widgets/hbox.adresse/1.0.0/widget.json";
import manifesteAdresseJson from "../../widgets/hbox.adresse/1.1.0/widget.json";
import type { FormioSchema } from "./jotform/import";
import { validateSubmission } from "./validate";
import { parseWidgetManifest } from "./widgets/manifest";
import { unsupportedSchemaKeywords } from "./widgets/value-schema";
import {
  ADRESSE_DEFAULTS,
  ADRESSE_RETOUR_MANUEL,
  SERVICE_ADRESSE,
  SERVICES_ADRESSE,
  adresseInformation,
  adresseSettings,
  fromApiAdresse,
  parseAdresseValue,
  rechercheAdresseUrl,
  requeteAdresse,
  serializeAdresseValue,
} from "./adresse";

describe("adresseSettings", () => {
  it("applique les défauts du manifeste (coordonnées désactivées)", () => {
    expect(adresseSettings({})).toEqual(ADRESSE_DEFAULTS);
    expect(ADRESSE_DEFAULTS.inclureCoordonnees).toBe(false);
  });

  it("lit le réglage des coordonnées et ne retient qu'un lien https absolu", () => {
    const url = "https://www.exemple.zztest/confidentialite";
    expect(adresseSettings({ inclureCoordonnees: true, politiqueConfidentialiteUrl: ` ${url} ` })).toEqual({
      inclureCoordonnees: true,
      politiqueConfidentialiteUrl: url,
    });
    expect(adresseSettings({ inclureCoordonnees: "oui" }).inclureCoordonnees).toBe(false);
    for (const refus of ["javascript:alert(1)", "http://www.exemple.zztest/p", "data:text/html,x", "exemple", 42]) {
      expect(adresseSettings({ politiqueConfidentialiteUrl: refus }).politiqueConfidentialiteUrl, String(refus)).toBe("");
    }
  });
});

describe("parseAdresseValue / serializeAdresseValue", () => {
  it("accepte un objet ou une chaîne JSON et refuse le reste", () => {
    expect(parseAdresseValue({ adresse: "8 Bd du Port", codePostal: "80000", ville: "Amiens" })).toEqual({
      adresse: "8 Bd du Port",
      codePostal: "80000",
      ville: "Amiens",
    });
    expect(parseAdresseValue('{"adresse":"8 Bd du Port","codePostal":"80000","ville":"Amiens"}')).toEqual({
      adresse: "8 Bd du Port",
      codePostal: "80000",
      ville: "Amiens",
    });
    expect(parseAdresseValue("")).toBeNull();
    expect(parseAdresseValue("pas du json")).toBeNull();
    expect(parseAdresseValue(null)).toBeNull();
    expect(parseAdresseValue([1, 2])).toBeNull();
  });

  it("ne garde des coordonnées que si elles sont des nombres valides", () => {
    expect(parseAdresseValue({ adresse: "x", codePostal: "1", ville: "v", lat: 49.89, lng: 2.3, traced: "x" })).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
      lat: 49.89,
      lng: 2.3,
    });
    expect(parseAdresseValue({ adresse: "x", codePostal: "1", ville: "v", lat: 999, lng: 0 })).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
    });
    expect(parseAdresseValue({ adresse: "x", codePostal: "1", ville: "v", lat: "49", lng: 2 })).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
    });
  });

  it("sérialise en bornant les chaînes et ne retient les coordonnées que sur demande (minimisation)", () => {
    expect(serializeAdresseValue({ adresse: " 8 Bd du Port ", codePostal: " 80000 ", ville: " Amiens " }, false)).toEqual({
      adresse: "8 Bd du Port",
      codePostal: "80000",
      ville: "Amiens",
    });
    expect(serializeAdresseValue({ adresse: "x", codePostal: "1", ville: "v", lat: 49.89, lng: 2.3 }, false)).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
    });
    expect(serializeAdresseValue({ adresse: "x", codePostal: "1", ville: "v", lat: 49.89, lng: 2.3 }, true)).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
      lat: 49.89,
      lng: 2.3,
    });
    expect(serializeAdresseValue({ adresse: "x", codePostal: "1", ville: "v" }, true)).toEqual({
      adresse: "x",
      codePostal: "1",
      ville: "v",
    });
  });
});

describe("service d'adresses (URL construite, jamais appelée en test)", () => {
  it("construit l'URL de recherche en encodant la saisie", () => {
    expect(rechercheAdresseUrl("8 bd du Port Amiens")).toBe(
      "https://data.geopf.fr/geocodage/search?q=8%20bd%20du%20Port%20Amiens&limit=5",
    );
  });

  it("n'envoie que les saisies que le service accepte", () => {
    expect(requeteAdresse("  8 bd du Port ")).toBe("8 bd du Port");
    expect(requeteAdresse("« Écluse")).toBe("Écluse");
    expect(requeteAdresse("ab")).toBe("");
    expect(requeteAdresse("--- ")).toBe("");
    expect(requeteAdresse("a".repeat(300))).toHaveLength(200);
  });

  it("relit une suggestion (adresse = numéro + rue, coordonnées [lng, lat] bornées)", () => {
    const feature = {
      geometry: { type: "Point", coordinates: [2.3003, 49.8957] },
      properties: {
        label: "8 Boulevard du Port 80000 Amiens",
        housenumber: "8",
        street: "Boulevard du Port",
        name: "8 Boulevard du Port",
        postcode: "80000",
        city: "Amiens",
      },
    };
    expect(fromApiAdresse(feature)).toEqual({
      label: "8 Boulevard du Port 80000 Amiens",
      adresse: "8 Boulevard du Port",
      codePostal: "80000",
      ville: "Amiens",
      lat: 49.8957,
      lng: 2.3003,
    });
  });

  it("retombe sur le nom quand il n'y a pas de rue (municipalité), écarte les coordonnées hors bornes", () => {
    expect(fromApiAdresse({ properties: { label: "Amiens", name: "Amiens", postcode: "80000", city: "Amiens" } })).toEqual({
      label: "Amiens",
      adresse: "Amiens",
      codePostal: "80000",
      ville: "Amiens",
    });
    expect(
      fromApiAdresse({
        geometry: { coordinates: [999, 49.89] },
        properties: { label: "8 Bd du Port 80000 Amiens", housenumber: "8", street: "Boulevard du Port", postcode: "80000", city: "Amiens" },
      }),
    ).toEqual({
      label: "8 Bd du Port 80000 Amiens",
      adresse: "8 Boulevard du Port",
      codePostal: "80000",
      ville: "Amiens",
    });
  });

  it("refuse ce qui n'est pas une adresse exploitable", () => {
    expect(fromApiAdresse({ properties: { label: "", postcode: "80000", city: "Amiens" } })).toBeNull();
    expect(fromApiAdresse({ properties: { label: "x", postcode: "", city: "Amiens" } })).toBeNull();
    expect(fromApiAdresse({ properties: { label: "x", postcode: "80000", city: "" } })).toBeNull();
    expect(fromApiAdresse(null as unknown as Record<string, unknown>)).toBeNull();
    expect(fromApiAdresse({ properties: null })).toBeNull();
  });
});

describe("information des répondants et activation (avis h-box.rgpd)", () => {
  it("nomme le destinataire avant l'activation et annonce la saisie manuelle sans tiers", () => {
    expect(SERVICE_ADRESSE.activation).toContain("IGN");
    expect(SERVICE_ADRESSE.activation).toContain("adresse IP");
    expect(SERVICE_ADRESSE.activation).toContain("saisie manuelle");
    expect(SERVICE_ADRESSE.activation).toContain("votre réponse n'en dépend pas");
    expect(adresseInformation("manuel")).toContain("aucune donnée n'est transmise");
    expect(adresseInformation("autocomplet")).toContain("data.geopf.fr");
    expect(ADRESSE_RETOUR_MANUEL).toContain("saisie manuelle");
  });

  it("chaque version joint l'hôte de son manifeste et le nomme au répondant", () => {
    for (const manifeste of [manifesteAdresse100, manifesteAdresseJson]) {
      const service = SERVICES_ADRESSE[manifeste.version as keyof typeof SERVICES_ADRESSE];
      const [hote] = manifeste.permissions[0].hosts;
      expect(new URL(service.api).host).toBe(hote);
      expect(service.activation).toContain(hote);
      expect(service.actif).toContain(hote);
    }
  });

  it("la version 1.1.0 garde le format de réponse de la 1.0.0", () => {
    expect(manifesteAdresseJson.value).toEqual(manifesteAdresse100.value);
  });
});

describe("manifeste hbox.adresse (contrat v1)", () => {
  it("est valide et n'emploie que le sous-ensemble de value.schema que le serveur applique en entier", () => {
    const { manifest, errors } = parseWidgetManifest(manifesteAdresseJson);
    expect(errors).toEqual([]);
    expect(manifest?.id).toBe("hbox.adresse");
    expect(manifest?.kind).toBe("field");
    expect(unsupportedSchemaKeywords(manifest?.value?.schema)).toEqual([]);
  });

  it("déclare pour seul hôte le service autorisé, et seulement network:fetch", () => {
    const { manifest } = parseWidgetManifest(manifesteAdresseJson);
    expect(manifest?.permissions).toEqual([
      { id: "network:fetch", hosts: ["data.geopf.fr"], raison: expect.any(String) },
    ]);
  });

  it("refuse un value.schema hors sous-ensemble et un network:fetch sans hôte", () => {
    const horsSousEnsemble = {
      ...structuredClone(manifesteAdresseJson),
      value: { schema: { type: "object", properties: { adresse: { type: "string", format: "uri" } } } },
    };
    expect(parseWidgetManifest(horsSousEnsemble).errors.join(" ")).toContain("« format »");
    const sansHote = {
      ...structuredClone(manifesteAdresseJson),
      permissions: [{ id: "network:fetch", raison: "x" }],
    };
    expect(parseWidgetManifest(sansHote).errors.join(" ")).toContain("« hosts »");
  });
});

describe("validation serveur de l'exemple ZZTEST (widgets/exemples/zztest-formulaire-adresse.json)", () => {
  const exemple = exempleAdresseJson as FormioSchema;
  const complet = {
    zztest_nom: "ZZTEST",
    zztest_adresse: { adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" },
  };

  it("valide une soumission complète", () => {
    const { data, errors } = validateSubmission(exemple, complet);
    expect(errors).toEqual([]);
    expect(data.zztest_adresse).toEqual({ adresse: "8 Boulevard du Port", codePostal: "80000", ville: "Amiens" });
  });

  it("rejette une clé non déclarée (réduction aux clés du manifeste)", () => {
    const { data, errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_adresse: { adresse: "x", codePostal: "80000", ville: "Amiens", traced: ["a"], cle_inconnue: true },
    });
    expect(errors).toEqual([]);
    expect(data.zztest_adresse).toEqual({ adresse: "x", codePostal: "80000", ville: "Amiens" });
  });

  it("rejette une valeur hors schéma (coordonnées hors bornes, types)", () => {
    const { errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_adresse: { adresse: "x", codePostal: "80000", ville: "Amiens", lat: 123, lng: 2.3 },
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("zztest_adresse");
    expect(errors[0].message).toContain("supérieur à 90");
  });

  it("exige les trois champs d'adresse (adresse, code postal, ville)", () => {
    const { errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_adresse: { adresse: "x", codePostal: "80000" },
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain("ville : requis");
  });

  it("laisse passer une soumission sans adresse (champ non requis)", () => {
    const { errors } = validateSubmission(exemple, { zztest_nom: "ZZTEST" });
    expect(errors).toEqual([]);
  });
});
