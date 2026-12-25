// Compatibilité des schémas déjà publiés avec le contrat de widgets (ADR 0002) : une
// FormVersion est immuable, donc un schéma figé AVANT l'arrivée du registre doit se valider
// exactement comme avant, et un schéma publié AVEC un widget est contrôlé par le value.schema
// du manifeste. Données ZZTEST uniquement.

import { describe, expect, it } from "vitest";
import exempleCarteJson from "../../../widgets/exemples/zztest-formulaire-carte.json";
import exempleGeoCompleteJson from "../../../widgets/exemples/zztest-formulaire-geocomplete.json";
import { toRawRequest } from "../jotform/compat";
import type { FormioSchema } from "../jotform/import";
import { pinSchemaWidgets } from "./pinning";
import { validateSubmission } from "../validate";


describe("exemple ZZTEST du widget carte (widgets/exemples/zztest-formulaire-carte.json)", () => {
  const exemple = exempleCarteJson as FormioSchema;

  it("valide une soumission complète", () => {
    const { data, errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_point_depart: { lat: 45.764043, lng: 4.835659, adresse: "Place ZZTEST" },
    });
    expect(errors).toEqual([]);
    expect(data.zztest_point_depart).toEqual({ lat: 45.764043, lng: 4.835659, adresse: "Place ZZTEST" });
  });

  it("réduit la valeur du widget aux clés déclarées par le manifeste", () => {
    const { data, errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_point_depart: { lat: 45.76, lng: 4.83, precision: "gps", traced: ["a", "b"] },
    });
    expect(errors).toEqual([]);
    expect(data.zztest_point_depart).toEqual({ lat: 45.76, lng: 4.83 });
  });

  it("refuse une valeur hors contrat (coordonnées bornées, types)", () => {
    const { errors } = validateSubmission(exemple, {
      zztest_nom: "ZZTEST",
      zztest_point_depart: { lat: 123, lng: "est" },
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("zztest_point_depart");
    expect(errors[0].message).toContain("supérieur à 90");
    expect(errors[0].message).toContain("nombre attendu");
  });

  it("laisse passer une soumission sans point (champ non requis)", () => {
    const { errors } = validateSubmission(exemple, { zztest_nom: "ZZTEST" });
    expect(errors).toEqual([]);
  });
});

describe("exemple ZZTEST du widget GeoComplete (widgets/exemples/zztest-formulaire-geocomplete.json)", () => {
  const exemple = exempleGeoCompleteJson as FormioSchema;
  const adresse = "1 rue du Test, 87000 Limoges, France";

  it("valide une adresse chaîne et la garde telle quelle dans le payload Jotform", () => {
    const { data, errors } = validateSubmission(exemple, { zztest_nom: "ZZTEST", q116_adresseZztest: adresse });
    expect(errors).toEqual([]);
    expect(data.q116_adresseZztest).toBe(adresse);
    const raw = toRawRequest(exemple, data, { legacyFormId: "000000000000000", submittedAt: new Date(0) });
    expect(raw.q116_adresseZztest).toBe(adresse);
  });

  it("valide aussi une fois épinglé à la publication (hbox.geocomplete@1.1.0)", () => {
    const publie = pinSchemaWidgets(exemple);
    expect(publie.components[1].trameformsWidget).toEqual({ id: "hbox.geocomplete", version: "1.1.0" });
    expect(validateSubmission(publie, { zztest_nom: "ZZTEST", q116_adresseZztest: adresse }).errors).toEqual([]);
  });

  it("refuse une valeur hors contrat : objet, trop longue, sur plusieurs lignes", () => {
    for (const valeur of [{ adresse }, "x".repeat(501), "1 rue du Test\n87000 Limoges"]) {
      const { errors } = validateSubmission(exemple, { zztest_nom: "ZZTEST", q116_adresseZztest: valeur });
      expect(errors.map((error) => error.path)).toContain("q116_adresseZztest");
    }
  });

  it("le champ requis reste requis (validation serveur)", () => {
    const { errors } = validateSubmission(exemple, { zztest_nom: "ZZTEST", q116_adresseZztest: "" });
    expect(errors.map((error) => error.path)).toContain("q116_adresseZztest");
  });
});
