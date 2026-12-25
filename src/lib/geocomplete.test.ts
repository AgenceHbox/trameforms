import { describe, expect, it } from "vitest";
import {
  GEOCOMPLETE_CONSENTEMENT,
  GEOCOMPLETE_DEFAULTS,
  GEOCOMPLETE_MAX,
  adresseChoisie,
  codesRegion,
  estCleGoogle,
  geoCompleteInformation,
  geoCompleteSettings,
  googlePlacesScriptUrl,
  normaliserPays,
  serializeGeoCompleteValue,
  suggestionsAncienneApi,
  suggestionsNouvelleApi,
} from "./geocomplete";

// Clé factice à la forme d'une clé Google (AIza + 35 caractères), jamais une vraie clé.
const CLE_ZZTEST = `AIza${"Z".repeat(35)}`;

describe("réglages GeoComplete", () => {
  it("applique les défauts du manifeste", () => {
    expect(geoCompleteSettings({})).toEqual(GEOCOMPLETE_DEFAULTS);
  });

  it("reprend placeholder, zone et clé valides", () => {
    expect(
      geoCompleteSettings({
        placeholder: "  Votre adresse  ",
        allowedCountry: "UK",
        googleMapsKey: ` ${CLE_ZZTEST} `,
        politiqueConfidentialiteUrl: "https://www.exemple.zztest/confidentialite",
      }),
    ).toEqual({
      placeholder: "Votre adresse",
      allowedCountry: "UK",
      googleMapsKey: CLE_ZZTEST,
      politiqueConfidentialiteUrl: "https://www.exemple.zztest/confidentialite",
    });
  });

  it("écarte une clé qui n'en est pas une et un lien non https", () => {
    const settings = geoCompleteSettings({ googleMapsKey: "REDACTED", politiqueConfidentialiteUrl: "javascript:alert(1)" });
    expect(settings.googleMapsKey).toBe("");
    expect(settings.politiqueConfidentialiteUrl).toBe("");
    expect(estCleGoogle(CLE_ZZTEST)).toBe(true);
    expect(estCleGoogle(`${CLE_ZZTEST}x`)).toBe(false);
    expect(estCleGoogle(undefined)).toBe(false);
  });

  it("normalise allowedCountry quelle que soit la langue de l'éditeur Jotform", () => {
    expect(normaliserPays("Worldwide")).toBe("Worldwide");
    expect(normaliserPays("À l'échelle mondiale")).toBe("Worldwide");
    expect(normaliserPays("US")).toBe("US");
    expect(normaliserPays("UK")).toBe("UK");
    expect(normaliserPays(undefined)).toBe("Worldwide");
    expect(codesRegion("Worldwide")).toEqual([]);
    expect(codesRegion("US")).toEqual(["us"]);
    expect(codesRegion("UK")).toEqual(["gb"]);
  });
});

describe("valeur GeoComplete", () => {
  it("reste une chaîne sur une ligne, bornée", () => {
    expect(serializeGeoCompleteValue("  8 Bd du Port,\n80000   Amiens, France ")).toBe("8 Bd du Port, 80000 Amiens, France");
    expect(serializeGeoCompleteValue("x".repeat(GEOCOMPLETE_MAX + 20))).toHaveLength(GEOCOMPLETE_MAX);
    expect(serializeGeoCompleteValue({ adresse: "objet" })).toBe("");
    expect(serializeGeoCompleteValue(null)).toBe("");
  });

  it("préfère l'adresse formatée de Google au libellé de la suggestion", () => {
    expect(adresseChoisie("8 Bd du Port, 80000 Amiens, France", "8 Boulevard du Port, Amiens, France")).toBe(
      "8 Bd du Port, 80000 Amiens, France",
    );
    expect(adresseChoisie(undefined, "8 Boulevard du Port, Amiens, France")).toBe("8 Boulevard du Port, Amiens, France");
    expect(adresseChoisie("  ", "Libellé")).toBe("Libellé");
  });
});

describe("réponses Google Places", () => {
  it("nouvelle API : libellés des placePrediction, limités à 5", () => {
    const prediction = (label: string) => ({ placePrediction: { text: { toString: () => label } } });
    const response = { suggestions: [prediction("A, France"), { queryPrediction: {} }, ...Array.from({ length: 6 }, (_, i) => prediction(`P${i}`))] };
    const suggestions = suggestionsNouvelleApi(response);
    expect(suggestions.map((s) => s.label)).toEqual(["A, France", "P0", "P1", "P2", "P3"]);
    expect(suggestionsNouvelleApi(null)).toEqual([]);
    expect(suggestionsNouvelleApi({ suggestions: "x" })).toEqual([]);
  });

  it("ancienne API : description et place_id requis", () => {
    expect(
      suggestionsAncienneApi([
        { description: "8 Boulevard du Port, Amiens, France", place_id: "zztest-1" },
        { description: "", place_id: "zztest-2" },
        { description: "Sans identifiant" },
      ]),
    ).toEqual([{ label: "8 Boulevard du Port, Amiens, France", source: { placeId: "zztest-1" } }]);
    expect(suggestionsAncienneApi(undefined)).toEqual([]);
  });

  it("charge Maps JavaScript avec la bibliothèque Places et la clé encodée", () => {
    expect(googlePlacesScriptUrl("a b")).toBe("https://maps.googleapis.com/maps/api/js?key=a%20b&libraries=places&language=fr&region=FR");
  });
});

describe("information des répondants", () => {
  it("nomme le destinataire, le pays, les identifiants et l'alternative", () => {
    expect(GEOCOMPLETE_CONSENTEMENT.texte).toContain("Google LLC, États-Unis");
    expect(GEOCOMPLETE_CONSENTEMENT.texte).toContain("texte que vous tapez");
    expect(GEOCOMPLETE_CONSENTEMENT.texte).toContain("identifiants");
    expect(GEOCOMPLETE_CONSENTEMENT.texte).toContain("continuer sans Google");
    expect(geoCompleteInformation("libre")).toContain("aucune donnée n'est transmise");
    expect(geoCompleteInformation("google")).toContain("Google LLC");
  });
});
