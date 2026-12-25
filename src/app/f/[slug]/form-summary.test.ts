import { describe, expect, it } from "vitest";
import { formatValue, humanizeKey, pageStepName, summarizeSubmission } from "./form-summary";

describe("humanizeKey", () => {
  it("sépare le camelCase et remplace les tirets/underscores", () => {
    expect(humanizeKey("firstName")).toBe("First Name");
    expect(humanizeKey("date_de_naissance")).toBe("Date de naissance");
    expect(humanizeKey("nom-de-famille")).toBe("Nom de famille");
    expect(humanizeKey("nom")).toBe("Nom");
    expect(humanizeKey("  deja_nom  ")).toBe("Deja nom");
  });
});

describe("formatValue", () => {
  it("rend null pour les valeurs vides", () => {
    for (const v of [null, undefined, "", "   "]) expect(formatValue(v)).toBeNull();
  });

  it("rend les scalaires", () => {
    expect(formatValue("  Alice  ")).toBe("Alice");
    expect(formatValue(42)).toBe("42");
    expect(formatValue(0)).toBe("0");
    expect(formatValue(true)).toBe("true");
  });

  it("joint les tableaux", () => {
    expect(formatValue(["a", "b", null, "c"])).toBe("a, b, c");
    expect(formatValue([])).toBeNull();
  });

  it("lit les objets courants (nom, fichier, coordonnées)", () => {
    expect(formatValue({ name: "Paris" })).toBe("Paris");
    expect(formatValue({ originalName: "piece.pdf" })).toBe("piece.pdf");
    expect(formatValue({ formatted: "01/12/2026" })).toBe("01/12/2026");
    expect(formatValue({ lat: 48.8, lng: 2.3 })).toBe("48.8, 2.3");
    expect(formatValue({})).toBeNull();
  });

  it("rend null pour les valeurs « data: » (signature, pièce jointe encodée)", () => {
    expect(formatValue("data:image/png;base64,AAAA")).toBeNull();
    expect(formatValue("DATA:text/plain,hello")).toBeNull();
    expect(formatValue("  data:svg  ")).toBeNull();
  });
});

describe("summarizeSubmission", () => {
  const schema = {
    display: "form",
    components: [
      { type: "textfield", key: "nom", label: "Nom et prénom" },
      { type: "button", key: "submit", label: "Envoyer" },
      { type: "hidden", key: "source", label: "Source" },
      { type: "content", key: "intro", label: "Introduction" },
      { type: "panel", key: "p1", components: [{ type: "textfield", key: "email", label: "Adresse e-mail" }] },
      { type: "textfield", key: "sansLabel" },
      { type: "signature", key: "signature", input: false },
      { type: "password", key: "motdepasse", label: "Mot de passe" },
      { type: "textfield", key: "masque", input: false },
    ],
  };

  it("rend les champs saisis avec leur libellé, dans l'ordre, sans les boutons, mots de passe, signatures ni champs masqués", () => {
    const data = {
      nom: "Sandrine Lopes",
      source: "google",
      intro: "x",
      email: "s@ex.fr",
      sansLabel: "?",
      signature: "data:image/png;base64,AAAA",
      motdepasse: "secret",
      masque: "non",
      submit: "x",
    };
    const items = summarizeSubmission(schema, data);
    expect(items).toEqual([
      { label: "Nom et prénom", value: "Sandrine Lopes" },
      { label: "Adresse e-mail", value: "s@ex.fr" },
      { label: "Sans Label", value: "?" },
    ]);
  });

  it("exclut mot de passe et signature même s'ils sont saisis", () => {
    const s = {
      display: "form",
      components: [
        { type: "password", key: "pwd", label: "Mot de passe" },
        { type: "signature", key: "sign", label: "Signature" },
      ],
    };
    const items = summarizeSubmission(s, { pwd: "hunter2", sign: "data:image/png;base64,AAAA" });
    expect(items).toEqual([]);
  });

  it("exclut toute valeur commençant par « data: », même sur un champ texte", () => {
    const s = {
      display: "form",
      components: [{ type: "textfield", key: "fichier", label: "Fichier" }],
    };
    const items = summarizeSubmission(s, { fichier: "data:text/plain;base64,dGVzdA==" });
    expect(items).toEqual([]);
  });

  it("ignore une valeur vide et un doublon de clé", () => {
    const s = {
      display: "form",
      components: [
        { type: "textfield", key: "nom", label: "Nom" },
        { type: "textfield", key: "nom", label: "Nom (doublon)" },
        { type: "textfield", key: "vide", label: "Vide" },
      ],
    };
    const items = summarizeSubmission(s, { nom: "A", vide: "  " });
    expect(items).toEqual([{ label: "Nom", value: "A" }]);
  });

  it("affiche le libellé des options, jamais la valeur technique", () => {
    const s = {
      display: "form",
      components: [
        { type: "radio", key: "stage", label: "Stage", input: true, values: [{ value: "deux", label: "Les deux semaines" }] },
        { type: "select", key: "repas", label: "Repas", input: true, data: { values: [{ value: "veg", label: "Végétarien" }] } },
        { type: "selectboxes", key: "jours", label: "Jours", input: true, values: [{ value: "lun", label: "Lundi" }, { value: "mar", label: "Mardi" }] },
        { type: "selectboxes", key: "aucun", label: "Aucun", input: true, values: [{ value: "x", label: "X" }] },
        { type: "radio", key: "libre", label: "Libre", input: true, values: [{ value: "a", label: "A" }] },
      ],
    };
    const items = summarizeSubmission(s, { stage: "deux", repas: "veg", jours: { lun: true, mar: false }, aucun: { x: false }, libre: "autre" });
    expect(items).toEqual([
      { label: "Stage", value: "Les deux semaines" },
      { label: "Repas", value: "Végétarien" },
      { label: "Jours", value: "Lundi" },
      { label: "Libre", value: "autre" },
    ]);
  });

  it("affiche l'adresse du widget adresse en une ligne", () => {
    expect(formatValue({ adresse: "12 rue des Lilas", codePostal: "69001", ville: "Lyon", lat: 45.7, lng: 4.8 })).toBe("12 rue des Lilas, 69001 Lyon");
    expect(formatValue({ adresse: "Lieu-dit Les Pins" })).toBe("Lieu-dit Les Pins");
    expect(formatValue({ lat: 45.7, lng: 4.8 })).toBe("45.7, 4.8");
  });

  it("borne le récapitulatif à 12 lignes", () => {
    const s = { display: "form", components: Array.from({ length: 20 }, (_, i) => ({ type: "textfield", key: `k${i}`, label: `Champ ${i}` })) };
    const data = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, `v${i}`]));
    expect(summarizeSubmission(s, data)).toHaveLength(12);
    // Écran « Vérifiez et envoyez » (une question par écran) : toutes les réponses.
    expect(summarizeSubmission(s, data, Infinity)).toHaveLength(20);
  });
});

describe("pageStepName", () => {
  const pages = [
    { component: { title: "Vos coordonnées" } },
    { component: { label: "Votre inscription" } },
    { component: {} },
  ];

  it("lit le titre puis le libellé de la page", () => {
    expect(pageStepName(pages, 0)).toBe("Vos coordonnées");
    expect(pageStepName(pages, 1)).toBe("Votre inscription");
  });

  it("rend null quand la page n'a pas de nom", () => {
    expect(pageStepName(pages, 2)).toBeNull();
    expect(pageStepName(pages, 9)).toBeNull();
    expect(pageStepName(undefined, 0)).toBeNull();
  });
});
