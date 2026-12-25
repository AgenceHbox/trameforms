import { describe, expect, it } from "vitest";
import {
  CARTE_AIDE_CLAVIER,
  CARTE_DEFAULTS,
  CARTE_RETOUR_MANUEL,
  CARTE_RETRAIT_GOOGLE,
  GOOGLE_CONSENTEMENT,
  NOMINATIM_INTERVALLE_MS,
  OSM_ACTIVATION_BOUTON,
  carteInformation,
  carteKeyAction,
  carteSettings,
  creerLimiteurNominatim,
  clampMercatorLat,
  estTouchePlacement,
  googleMapsDecision,
  googleMapsEstPropose,
  googleMapsScriptUrl,
  latToTileY,
  lonToTileX,
  nominatimReverseUrl,
  osmTileUrl,
  parseCarteValue,
  projectToPixels,
  serializeCarteValue,
  tileToLat,
  tileToLon,
  unprojectPixels,
  wrapLon,
} from "./carte";

describe("carteSettings", () => {
  it("applique les défauts du manifeste (OpenStreetMap par défaut)", () => {
    expect(carteSettings({})).toEqual(CARTE_DEFAULTS);
    expect(CARTE_DEFAULTS.provider).toBe("osm");
  });

  it("lit les réglages du composant et borne le zoom et la précision", () => {
    expect(carteSettings({ provider: "google", googleMapsKey: " cle ", zoom: 15.6, cliquable: false })).toEqual({
      provider: "google",
      googleMapsKey: "cle",
      zoom: 16,
      cliquable: false,
      precision: 5,
      politiqueConfidentialiteUrl: "",
    });
    expect(carteSettings({ provider: "inconnu" }).provider).toBe("osm");
    expect(carteSettings({ zoom: 99 }).zoom).toBe(19);
    expect(carteSettings({ zoom: -3 }).zoom).toBe(2);
    // P2-1 (avis h-box.rgpd) : la précision est bornée, 5 décimales (~1 m) par défaut.
    expect(carteSettings({}).precision).toBe(5);
    expect(carteSettings({ precision: 3 }).precision).toBe(3);
    expect(carteSettings({ precision: 99 }).precision).toBe(6);
    expect(carteSettings({ precision: -1 }).precision).toBe(2);
    expect(carteSettings({ precision: "3" }).precision).toBe(5);
  });

  it("ne retient un lien de politique de confidentialité que s'il est une URL https absolue", () => {
    const url = "https://www.exemple.zztest/confidentialite";
    expect(carteSettings({ politiqueConfidentialiteUrl: ` ${url} ` }).politiqueConfidentialiteUrl).toBe(url);
    for (const refus of ["javascript:alert(1)", "http://www.exemple.zztest/p", "data:text/html,x", "exemple", 42]) {
      expect(carteSettings({ politiqueConfidentialiteUrl: refus }).politiqueConfidentialiteUrl, String(refus)).toBe("");
    }
  });
});

describe("parseCarteValue / serializeCarteValue", () => {
  it("accepte un objet ou une chaîne JSON et refuse le reste", () => {
    expect(parseCarteValue({ lat: 45.75, lng: 4.85 })).toEqual({ lat: 45.75, lng: 4.85 });
    expect(parseCarteValue('{"lat":45.75,"lng":4.85,"adresse":"Lyon"}')).toEqual({ lat: 45.75, lng: 4.85, adresse: "Lyon" });
    expect(parseCarteValue("")).toBeNull();
    expect(parseCarteValue("pas du json")).toBeNull();
    expect(parseCarteValue(null)).toBeNull();
    expect(parseCarteValue([45.75, 4.85])).toBeNull();
    expect(parseCarteValue({ lat: 91, lng: 0 })).toBeNull();
    expect(parseCarteValue({ lat: 0, lng: Number.NaN })).toBeNull();
  });

  it("sérialise dans un format unique : coordonnées arrondies à la précision par défaut, adresse vide omise", () => {
    expect(serializeCarteValue({ lat: 45.764043123, lng: 4.835659876, adresse: "  Lyon  " })).toEqual({
      lat: 45.76404,
      lng: 4.83566,
      adresse: "Lyon",
    });
    expect(serializeCarteValue({ lat: 1, lng: 2, adresse: "   " })).toEqual({ lat: 1, lng: 2 });
  });

  it("arrondit les coordonnées à la précision demandée (P2-1), jamais plus que 6 décimales", () => {
    expect(serializeCarteValue({ lat: 45.764043, lng: 4.835659 }, 3)).toEqual({ lat: 45.764, lng: 4.836 });
    expect(serializeCarteValue({ lat: 45.764043, lng: 4.835659 }, 5)).toEqual({ lat: 45.76404, lng: 4.83566 });
    expect(serializeCarteValue({ lat: 45.764043, lng: 4.835659 }, 6)).toEqual({ lat: 45.764043, lng: 4.835659 });
  });
});

describe("projection Web Mercator", () => {
  it("fait correspondre tuiles et coordonnées (aller-retour)", () => {
    const { lat, lng } = { lat: 45.764, lng: 4.8357 };
    const px = projectToPixels(lat, lng, 12);
    const back = unprojectPixels(px.x, px.y, 12);
    expect(back.lat).toBeCloseTo(lat, 6);
    expect(back.lng).toBeCloseTo(lng, 6);
  });

  it("place le point zéro au centre de la carte au zoom 0", () => {
    expect(lonToTileX(0, 0)).toBeCloseTo(0.5);
    expect(latToTileY(0, 0)).toBeCloseTo(0.5);
    expect(tileToLon(0.5, 0)).toBeCloseTo(0);
    expect(tileToLat(0.5, 0)).toBeCloseTo(0);
  });

  it("borne la latitude de projection et boucle la longitude", () => {
    expect(clampMercatorLat(89)).toBeCloseTo(85.05112878);
    expect(clampMercatorLat(-89)).toBeCloseTo(-85.05112878);
    expect(wrapLon(190)).toBeCloseTo(-170);
    expect(wrapLon(-190)).toBeCloseTo(170);
    expect(wrapLon(180)).toBe(180);
  });
});

describe("URLs réseau (construites, jamais appelées en test)", () => {
  it("construit les URLs de tuiles OSM en bouclant x et bornant y", () => {
    expect(osmTileUrl(12, 2073, 1412)).toBe("https://tile.openstreetmap.org/12/2073/1412.png");
    expect(osmTileUrl(2, 5, 1)).toBe("https://tile.openstreetmap.org/2/1/1.png");
    expect(osmTileUrl(2, -1, 1)).toBe("https://tile.openstreetmap.org/2/3/1.png");
    expect(osmTileUrl(2, 0, -1)).toBeNull();
    expect(osmTileUrl(2, 0, 4)).toBeNull();
  });

  it("construit les URLs de géocodage et du script Google Maps", () => {
    expect(nominatimReverseUrl(45.75, 4.85)).toBe(
      "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=45.75&lon=4.85&zoom=18&accept-language=fr",
    );
    expect(googleMapsScriptUrl("clé&=x")).toBe(
      `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent("clé&=x")}&language=fr&region=FR`,
    );
  });

  it("espace les requêtes Nominatim d'une seconde au minimum (politique d'usage)", () => {
    let maintenant = 10_000;
    const delai = creerLimiteurNominatim(() => maintenant);
    expect(delai()).toBe(0); // première requête : immédiate
    expect(delai()).toBe(NOMINATIM_INTERVALLE_MS); // 2e requête à la même milliseconde : elle part à +1 s
    maintenant += 400;
    expect(delai()).toBe(1600); // 3e demandée à +0,4 s : part 1 s après la 2e, donc à +2 s
    maintenant += 5_000;
    expect(delai()).toBe(0); // plus de retard : immédiate
  });
});

describe("clavier", () => {
  it("Entrée et Espace placent le point au centre quand le réglage le permet", () => {
    expect(carteKeyAction("Enter", true)).toEqual({ choose: true });
    expect(carteKeyAction(" ", true)).toEqual({ choose: true });
    expect(carteKeyAction("Enter", false)).toBeNull();
    expect(carteKeyAction(" ", false)).toBeNull();
    expect(["Enter", " ", "Spacebar", "Tab", "ArrowUp", "+"].filter(estTouchePlacement)).toEqual(["Enter", " ", "Spacebar"]);
  });

  it("flèches = déplacer, +/- = zoomer, autre touche = rien", () => {
    expect(carteKeyAction("ArrowLeft", true)).toEqual({ pan: [-64, 0] });
    expect(carteKeyAction("ArrowDown", false)).toEqual({ pan: [0, 64] });
    expect(carteKeyAction("+", true)).toEqual({ zoom: 1 });
    expect(carteKeyAction("-", true)).toEqual({ zoom: -1 });
    expect(carteKeyAction("Tab", true)).toBeNull();
    expect(CARTE_AIDE_CLAVIER).toContain("Entrée ou Espace");
  });
});

describe("information, activation et consentement (avis h-box.rgpd)", () => {
  it("ne charge Google qu'après acceptation ; refus et retrait = plus aucun appel Google", () => {
    expect(googleMapsDecision(undefined)).toBe("demander");
    expect(googleMapsDecision("accepte")).toBe("charger");
    expect(googleMapsDecision("refus")).toBe("manuel");
    expect(googleMapsDecision("retire")).toBe("manuel");
  });

  it("ne présente l'offre Google qu'avant tout choix : ni après un refus ni après un retrait", () => {
    expect(googleMapsEstPropose(undefined)).toBe(true);
    expect(googleMapsEstPropose("accepte")).toBe(false);
    expect(googleMapsEstPropose("refus")).toBe(false);
    expect(googleMapsEstPropose("retire")).toBe(false);
  });

  it("nomme le destinataire, le pays, les données, les identifiants et l'alternative sans incidence", () => {
    expect(GOOGLE_CONSENTEMENT.texte).toContain("Google LLC, États-Unis");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("adresse IP");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("saisie manuelle");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("OpenStreetMap");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("votre réponse n'en dépend pas");
    // P1-1 (avis h-box.rgpd) : les identifiants sont annoncés, et le retrait n'efface pas ceux déjà posés.
    expect(GOOGLE_CONSENTEMENT.texte).toContain("déposer ou lire des identifiants");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("le retirer à tout moment");
    expect(GOOGLE_CONSENTEMENT.texte).toContain("restent sur votre appareil");
    // Refus aussi simple qu'accepter : un bouton dédié, sans négation cachée dans l'acceptation.
    expect(GOOGLE_CONSENTEMENT.refuser).toContain("sans Google");
    expect(GOOGLE_CONSENTEMENT.accepter).not.toContain("sans");
    expect(CARTE_RETRAIT_GOOGLE).toContain("Retirer");
  });

  it("informe sur chaque destinataire, sur les identifiants Google et sur l'absence de tiers en saisie manuelle", () => {
    expect(carteInformation("osm")).toContain("Fondation OpenStreetMap (Royaume-Uni)");
    expect(carteInformation("osm")).toContain("Nominatim");
    expect(carteInformation("google")).toContain("Google LLC, États-Unis");
    expect(carteInformation("google")).toContain("identifiants");
    expect(carteInformation("manuel")).toContain("aucune donnée n'est transmise");
    expect(OSM_ACTIVATION_BOUTON).toContain("OpenStreetMap");
    expect(CARTE_RETOUR_MANUEL).toContain("saisie manuelle");
  });
});
