import { describe, expect, it } from "vitest";
import type { FormioSchema } from "./jotform/import";
import {
  DRAFT_MAX_DEPTH,
  DRAFT_MAX_ITEMS,
  prefillableKeys,
  PREFILL_MAX_VALUE_CHARS,
  prefillFromSearchParams,
  sanitizeDraftData,
} from "./prefill";

// Schéma de test : champs variés, sensibles, conteneurs et imbrication.
const schema: FormioSchema = {
  display: "form",
  components: [
    { type: "textfield", key: "nom", input: true, label: "Nom" },
    { type: "number", key: "age", input: true },
    { type: "select", key: "pays", input: true },
    { type: "checkbox", key: "ok", input: true },
    // Champs sensibles / non saisissables : jamais préremplis.
    { type: "file", key: "pj", input: true },
    { type: "hidden", key: "interne", input: true },
    { type: "password", key: "mdp", input: true },
    { type: "signature", key: "signature", input: true },
    { type: "button", key: "envoyer", input: true },
    { type: "htmlelement", key: "texte", content: "<p>…</p>" },
    // Mise en page et conteneurs de données.
    {
      type: "panel",
      key: "panneau",
      components: [
        { type: "textfield", key: "prenom", input: true },
        { type: "datagrid", key: "lignes", input: true, components: [{ type: "textfield", key: "cellule", input: true }] },
      ],
    },
    { type: "columns", key: "colonnes", columns: [{ components: [{ type: "textfield", key: "dans_colonne", input: true }] }] },
  ],
};

describe("prefillableKeys", () => {
  it("ne retient que les questions en surface, hors champs sensibles et conteneurs", () => {
    const keys = prefillableKeys(schema);
    expect([...keys].sort()).toEqual(["age", "dans_colonne", "nom", "ok", "pays", "prenom"]);
    for (const excluded of ["pj", "interne", "mdp", "signature", "envoyer", "texte", "panneau", "lignes", "cellule", "colonnes"]) {
      expect(keys.has(excluded)).toBe(false);
    }
  });
});

describe("prefillFromSearchParams", () => {
  it("filtre sur les clés autorisées et ignore les valeurs vides", () => {
    const prefill = prefillFromSearchParams(schema, "?nom=Inès&pj=x&interne=y&inconnu=z&age=");
    expect(prefill).toEqual({ nom: "Inès" });
  });

  it("accepte une chaîne de requête ou des URLSearchParams, dernière valeur l'emporte", () => {
    expect(prefillFromSearchParams(schema, "?nom=A&nom=B")).toEqual({ nom: "B" });
    expect(prefillFromSearchParams(schema, new URLSearchParams("nom=A&prenom=B"))).toEqual({ nom: "A", prenom: "B" });
    expect(prefillFromSearchParams(schema, "")).toEqual({});
  });

  describe("formulaire repris de Jotform : liens par nom de question", () => {
    const jotform = (key: string, type: string, extra: object = {}) => ({ key, type, input: true, properties: { jotformType: "x" }, ...extra });
    const options = [{ label: "Asthme", value: "Asthme" }, { label: "Aucun", value: "Aucun" }];
    const repris: FormioSchema = {
      display: "form",
      components: [
        jotform("q21_dossier", "textfield", { hidden: true }),
        jotform("q35_naissance", "day", { dayFirst: true }),
        jotform("q8_civilite", "select", { data: { values: [{ label: "Mme", value: "Mme" }] } }),
        jotform("q43_sante", "selectboxes", { values: options }),
        jotform("q50_piece", "file"),
        jotform("q1_double", "textfield"),
        jotform("q2_double", "textfield"),
        { key: "q3_natif", type: "textfield", input: true },
      ],
    };

    it("reprend le nom Jotform, la clé exacte l'emporte", () => {
      expect(prefillFromSearchParams(repris, "?dossier=123")).toEqual({ q21_dossier: "123" });
      expect(prefillFromSearchParams(repris, "?q21_dossier=A&dossier=B")).toEqual({ q21_dossier: "A" });
    });

    it("convertit dates et cases, ignore une option ou une date inconnue", () => {
      expect(prefillFromSearchParams(repris, "?naissance=2010-03-15&civilite=Mme&sante=Asthme%3BAucun")).toEqual({
        q35_naissance: "15/03/2010",
        q8_civilite: "Mme",
        q43_sante: { Asthme: true, Aucun: true },
      });
      expect(prefillFromSearchParams(repris, "?naissance=hier&civilite=Mlle&sante=inconnu")).toEqual({});
    });

    it("ignore fichiers, noms ambigus et champs non issus de Jotform", () => {
      expect(prefillFromSearchParams(repris, "?piece=x&double=y&natif=z")).toEqual({});
    });
  });

  it("tronque une valeur trop longue", () => {
    const long = "x".repeat(PREFILL_MAX_VALUE_CHARS + 100);
    const prefill = prefillFromSearchParams(schema, `?nom=${encodeURIComponent(long)}`);
    expect(prefill.nom).toHaveLength(PREFILL_MAX_VALUE_CHARS);
  });

  it("garde une valeur HTML comme une simple chaîne de données (aucune interprétation, aucun XSS)", () => {
    const hostile = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const prefill = prefillFromSearchParams(schema, `?nom=${encodeURIComponent(hostile)}`);
    expect(prefill.nom).toBe(hostile);
    expect(typeof prefill.nom).toBe("string");
  });

  it("ignore les clés qui ne sont pas des champs du schéma, y compris __proto__", () => {
    const prefill = prefillFromSearchParams(schema, "?__proto__=x&constructor=y&nom=A");
    expect(prefill).toEqual({ nom: "A" });
    expect(Object.prototype.hasOwnProperty.call(prefill, "__proto__")).toBe(false);
  });

  it("borne le nombre de paramètres retenus", () => {
    const query = Array.from({ length: 150 }, (_, i) => `nom=${i}`).join("&");
    const prefill = prefillFromSearchParams(schema, query);
    expect(Object.keys(prefill)).toEqual(["nom"]);
    expect(prefill.nom).toBe(String(99)); // 100 paramètres retenus au plus, la dernière valeur lue
  });
});

describe("sanitizeDraftData", () => {
  it("ne conserve que les clés autorisées du schéma, même présentes dans la saisie", () => {
    const data = sanitizeDraftData(schema, {
      nom: "Inès",
      pj: [{ storageKey: "abc", name: "f.pdf" }],
      interne: "etat",
      mdp: "secret",
      inconnu: "x",
      prenom: "Inès",
    });
    expect(data).toEqual({ nom: "Inès", prenom: "Inès" });
  });

  it("nettoie les valeurs : chaînes tronquées, profondeur et cardinalité bornées, le reste abandonné", () => {
    const deep = (depth: number): unknown => (depth === 0 ? { a: 1 } : { nest: deep(depth - 1) });
    const data = sanitizeDraftData(schema, {
      nom: "x".repeat(PREFILL_MAX_VALUE_CHARS + 10),
      age: Number.NaN,
      pays: Number.POSITIVE_INFINITY,
      ok: true,
      prenom: deep(DRAFT_MAX_DEPTH + 3),
      dans_colonne: Array.from({ length: DRAFT_MAX_ITEMS + 10 }, (_, i) => i),
    });
    expect(data.nom).toHaveLength(PREFILL_MAX_VALUE_CHARS);
    expect("age" in data).toBe(false);
    expect("pays" in data).toBe(false);
    expect(data.ok).toBe(true);
    // Profondeur bornée : la chaîne « nest » s'arrête avant DRAFT_MAX_DEPTH niveaux.
    let niveaux = 0;
    let courant: unknown = data.prenom;
    while (courant && typeof courant === "object" && "nest" in (courant as Record<string, unknown>)) {
      niveaux += 1;
      courant = (courant as Record<string, unknown>).nest;
    }
    expect(niveaux).toBeLessThan(DRAFT_MAX_DEPTH);
    expect((data.dans_colonne as unknown[]).length).toBe(DRAFT_MAX_ITEMS);
  });

  it("accepte les tableaux et objets JSON simples (cases à cocher multiples, sélections)", () => {
    const data = sanitizeDraftData(schema, { pays: ["FR", "BE"], nom: { prenom: "Inès" } });
    expect(data).toEqual({ pays: ["FR", "BE"], nom: { prenom: "Inès" } });
  });

  describe("tableaux et adresses", () => {
    const champ = (key: string, type = "textfield") => ({ key, type, input: true });
    const imbrique: FormioSchema = {
      display: "wizard",
      components: [
        {
          type: "panel",
          key: "page1",
          components: [
            {
              ...champ("fratrie", "datagrid"),
              tree: true, // posé par le builder Formio
              components: [
                champ("col1"),
                champ("col2", "day"),
                champ("choix", "selectboxes"),
                champ("pj", "file"),
                champ("interne", "hidden"),
                champ("mdp", "password"),
                champ("visa", "signature"),
              ],
            },
            { ...champ("adresse", "container"), tree: true, components: [champ("addr_line1"), champ("city"), champ("pj", "file")] },
            { ...champ("autre", "editgrid"), components: [champ("x")] },
          ],
        },
      ],
    };

    it("garde les lignes d'un tableau, réduites aux colonnes déclarées et non sensibles", () => {
      const ligne = { col1: "Zoé", col2: "01/02/2010", choix: { a: true } };
      const data = sanitizeDraftData(imbrique, {
        fratrie: [{ ...ligne, pj: [{ url: "x" }], interne: "x", mdp: "x", visa: "x", inconnu: "x" }, "parasite", null, { col1: "Max" }],
      });
      expect(data).toEqual({ fratrie: [ligne, { col1: "Max" }] });
    });

    it("borne le nombre de lignes et la longueur des cellules", () => {
      const { fratrie } = sanitizeDraftData(imbrique, {
        fratrie: Array.from({ length: DRAFT_MAX_ITEMS + 10 }, () => ({ col1: "x".repeat(PREFILL_MAX_VALUE_CHARS + 10) })),
      }) as { fratrie: { col1: string }[] };
      expect(fratrie).toHaveLength(DRAFT_MAX_ITEMS);
      expect(fratrie[0].col1).toHaveLength(PREFILL_MAX_VALUE_CHARS);
    });

    it("garde une adresse, réduite à ses sous-champs déclarés", () => {
      const data = sanitizeDraftData(imbrique, { adresse: { addr_line1: "1 rue ZZTEST", city: "Lyon", pj: "x", inconnu: "x" } });
      expect(data).toEqual({ adresse: { addr_line1: "1 rue ZZTEST", city: "Lyon" } });
    });

    it("ignore une valeur de mauvaise forme et les autres conteneurs", () => {
      expect(sanitizeDraftData(imbrique, { fratrie: "x", adresse: ["x"], autre: [{ x: 1 }] })).toEqual({});
      expect(sanitizeDraftData(imbrique, { fratrie: { col1: "x" }, adresse: "x" })).toEqual({});
    });

    it("ne les ouvre pas au préremplissage par URL", () => {
      expect(prefillFromSearchParams(imbrique, "?fratrie=x&adresse=y&col1=z&city=w")).toEqual({});
    });
  });

  it("renvoie un objet vide pour une entrée non objet", () => {
    for (const input of [null, undefined, 42, "texte", [1, 2], true]) {
      expect(sanitizeDraftData(schema, input)).toEqual({});
    }
  });

  it("une valeur hostile reste une chaîne de données, jamais du HTML interprété", () => {
    const hostile = "<script>alert(1)</script>";
    const data = sanitizeDraftData(schema, { nom: hostile });
    expect(data.nom).toBe(hostile);
  });
});
