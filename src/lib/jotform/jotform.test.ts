import { describe, expect, it } from "vitest";
import { GEOCOMPLETE_TYPE } from "../geocomplete";
import { validateSubmission } from "../validate";
import { fromRawRequest, toRawRequest, toWebhookBody, jotformSubmissionId } from "./compat";
import { JOTFORM_COUNTRIES } from "./countries";
import { parseDynamicList } from "./dynamic-list";
import { importJotformForm, jotformComponents } from "./import";
import type { JotformQuestions } from "./types";

const q = (qid: string, order: number, type: string, name: string, extra: Record<string, string> = {}) => ({
  [qid]: { qid, order: String(order), type, name, text: name, ...extra },
});

describe("parseDynamicList", () => {
  it("aplatit l'arbre en chemins joints par \\r\\n", () => {
    const options = parseDynamicList("Demi-Pair\n  Australie\n  Irlande\nImmersion\n  Je ne sais pas\n");
    expect(options.map((o) => o.value)).toEqual([
      "Demi-Pair\r\nAustralie",
      "Demi-Pair\r\nIrlande",
      "Immersion\r\nJe ne sais pas",
    ]);
    expect(options[0].label).toBe("Demi-Pair — Australie");
  });

  it("gère trois niveaux et ignore les marqueurs * et .", () => {
    const options = parseDynamicList("Groupe B\n  *Option B2\n    .\n    B2-1\n    B2-2");
    expect(options.map((o) => o.value)).toEqual(["Groupe B\r\nOption B2\r\nB2-1", "Groupe B\r\nOption B2\r\nB2-2"]);
  });
});

describe("importJotformForm", () => {
  const questions: JotformQuestions = {
    ...q("1", 1, "control_radio", "programme_type", { options: "Partir|Venir", required: "Yes" }),
    ...q("2", 2, "control_pagebreak", "pb1"),
    ...q("3", 3, "control_fullname", "nom", { sublabels: "{'first': 'Prénom', 'last': 'Nom'}" }),
    ...q("4", 4, "control_datetime", "naissance"),
    ...q("5", 5, "control_pagebreak", "pb2"),
    ...q("6", 6, "control_textbox", "ville"),
    ...q("7", 7, "control_widget", "tel", { cfname: "Sélecteur de n° de téléphone international" }),
    ...q("8", 8, "control_button", "submit"),
  };

  it("garde les clés Jotform et découpe en pages", () => {
    const { schema, warnings } = importJotformForm(questions);
    expect(schema.display).toBe("wizard");
    expect(schema.components).toHaveLength(3);
    expect(jotformComponents(schema).map((c) => c.key)).toEqual([
      "q1_programme_type",
      "q3_nom",
      "q4_naissance",
      "q6_ville",
      "q7_tel",
    ]);
    expect(warnings).toEqual([]);
  });

  it("convertit conditions de champ et sauts de page", () => {
    const { schema } = importJotformForm(questions, {
      conditions: [
        {
          type: "field",
          link: "Any",
          terms: [{ field: "1", operator: "equals", value: "Venir" }],
          action: [{ visibility: "Show", field: "6" }],
        },
        {
          type: "page",
          link: "Any",
          terms: JSON.stringify([{ field: "1", operator: "equals", value: "Venir" }]),
          action: JSON.stringify([{ skipHide: "skipTo", skipTo: "page-3" }]),
        },
      ],
    });
    const ville = jotformComponents(schema).find((c) => c.key === "q6_ville")!;
    expect(ville.conditional).toEqual({
      show: true,
      conjunction: "any",
      conditions: [{ component: "q1_programme_type", operator: "isEqual", value: "Venir" }],
    });
    // Sauter de la page 1 à la page 3 masque la page 2.
    expect(schema.components[1].conditional).toMatchObject({ show: false });
    expect(schema.components[2].conditional).toBeUndefined();
  });
});

describe("particularités Jotform", () => {
  it("ne rend pas obligatoire un champ masqué", () => {
    const { schema } = importJotformForm(q("253", 1, "control_radio", "enCochant", { required: "Yes", hidden: "Yes" }));
    expect(schema.components[0]).toMatchObject({ hidden: true, validate: { required: false } });
  });

  it("traite une case à cocher sans option comme une case unique soumise [\"\"]", () => {
    const { schema } = importJotformForm(q("170", 1, "control_checkbox", "enCompletant", { required: "Yes" }));
    expect(schema.components[0].type).toBe("checkbox");
    const meta = { legacyFormId: "1", submittedAt: new Date(0) };
    expect(toRawRequest(schema, { q170_enCompletant: true }, meta).q170_enCompletant).toEqual([""]);
    expect(toRawRequest(schema, { q170_enCompletant: false }, meta).q170_enCompletant).toBe("");
  });
});

describe("sélecteurs de pays", () => {
  const countryPicker = (extra: Record<string, string> = {}) =>
    q("260", 1, "control_widget", "nationalite", {
      cfname: "Country Picker",
      required: "Yes",
      country: "Aucune",
      submit: "Whole country name",
      ...extra,
    });

  it("reprend la liste exacte du widget Jotform, sans fichier externe", () => {
    const { schema, warnings } = importJotformForm(countryPicker());
    const select = schema.components[0];
    const values = (select.data as { values: { label: string; value: string }[] }).values;
    expect(warnings).toEqual([]);
    expect(select).toMatchObject({ type: "select", dataSrc: "values", validate: { required: true, onlyAvailableItems: true } });
    expect(JSON.stringify(select)).not.toContain("countries.json");
    expect(values).toHaveLength(JOTFORM_COUNTRIES.length);
    expect(values.length).toBe(243);
    expect(values[0]).toEqual({ label: "Afghanistan", value: "Afghanistan" });
    // Libellés propres au widget, à ne pas « corriger ».
    for (const name of ["Côte d'Ivoire", "France, Metropolitan", "São Tomé and Príncipe", "Swaziland", "The Bahamas", "Faeroe Islands"]) {
      expect(values).toContainEqual({ label: name, value: name });
    }
    expect(select.defaultValue).toBeUndefined();
  });

  it("soumet le code pays si le widget est réglé sur « Abbreviation »", () => {
    const { schema } = importJotformForm(countryPicker({ submit: "Abbreviation", country: "France" }));
    const values = (schema.components[0].data as { values: { label: string; value: string }[] }).values;
    expect(values).toContainEqual({ label: "France", value: "FR" });
    expect(schema.components[0].defaultValue).toBe("FR");
  });

  it("transmet le nom anglais tel quel dans le payload Jotform", () => {
    const { schema } = importJotformForm({
      ...countryPicker(),
      ...q("262", 2, "control_widget", "autresNationalites", { cfname: "Country Picker", submit: "Whole country name" }),
    });
    const meta = { legacyFormId: "1", submittedAt: new Date(0) };
    const raw = toRawRequest(schema, { q260_nationalite: "Côte d'Ivoire" }, meta);
    expect(raw.q260_nationalite).toBe("Côte d'Ivoire");
    expect(raw.q262_autresNationalites).toBe("");
    expect(toRawRequest(schema, fromRawRequest(schema, raw), meta)).toEqual(raw);
  });

  it("refuse côté serveur un pays absent de la liste", () => {
    const { schema } = importJotformForm(countryPicker());
    expect(validateSubmission(schema, { q260_nationalite: "Spain" }).errors).toEqual([]);
    expect(validateSubmission(schema, { q260_nationalite: "Espagne" }).errors.map((e) => e.path)).toEqual(["q260_nationalite"]);
    expect(validateSubmission(schema, {}).errors.map((e) => e.path)).toEqual(["q260_nationalite"]);
  });
});

describe("widget GeoComplete", () => {
  // Réglages repris d'un export Exemple (structure seulement) ; clé factice à la forme d'une clé Google.
  const cleZztest = `AIza${"Z".repeat(35)}`;
  const geo = (extra: Record<string, string> = {}) =>
    q("116", 1, "control_widget", "adresseCandidat", {
      cfname: "GeoComplete",
      finalSrc: "/form-widgets/geo-complete",
      frameSrc: "/form-widgets/geo-complete",
      required: "Yes",
      placeholder: "",
      allowedCountry: "À l'échelle mondiale",
      apiKey: cleZztest,
      ...extra,
    });
  const adresse = "1 rue du Test, 87000 Limoges, France";

  it("produit le widget hbox.geocomplete avec la clé Jotform et les réglages du widget", () => {
    const { schema, warnings } = importJotformForm(geo({ placeholder: "Votre adresse", allowedCountry: "UK" }));
    const [component] = jotformComponents(schema);
    expect(component).toMatchObject({
      key: "q116_adresseCandidat",
      type: GEOCOMPLETE_TYPE,
      validate: { required: true },
      placeholder: "Votre adresse",
      allowedCountry: "UK",
      googleMapsKey: cleZztest,
      properties: { jotformQid: "116", jotformType: "control_widget", jotformWidget: "GeoComplete" },
    });
    expect(warnings).toEqual([]);
  });

  it("reconnaît aussi le widget à son adresse ; zone « monde » quelle que soit la langue", () => {
    const { schema } = importJotformForm(geo({ cfname: "Saisie d'adresse" }));
    const [component] = jotformComponents(schema);
    expect(component.type).toBe(GEOCOMPLETE_TYPE);
    expect(component.allowedCountry).toBe("Worldwide");
    expect(component.placeholder).toBeUndefined();
  });

  it("n'emporte pas une clé masquée et le signale", () => {
    const { schema, warnings } = importJotformForm(geo({ apiKey: "REDACTED" }));
    expect(jotformComponents(schema)[0].googleMapsKey).toBe("");
    expect(warnings).toEqual([expect.stringContaining("q116_adresseCandidat : clé Google du widget GeoComplete absente ou masquée")]);
  });

  it("garde le payload Jotform : chaîne simple, vide si non rempli, aller-retour sans perte", () => {
    const { schema } = importJotformForm(geo());
    const meta = { legacyFormId: "1", submittedAt: new Date(0) };
    const raw = toRawRequest(schema, { q116_adresseCandidat: adresse }, meta);
    expect(raw.q116_adresseCandidat).toBe(adresse);
    expect(toRawRequest(schema, {}, meta).q116_adresseCandidat).toBe("");
    expect(toRawRequest(schema, fromRawRequest(schema, raw), meta)).toEqual(raw);
  });

  it("valide côté serveur : obligatoire, chaîne d'une ligne bornée", () => {
    const { schema } = importJotformForm(geo());
    expect(validateSubmission(schema, {}).errors.map((e) => e.path)).toEqual(["q116_adresseCandidat"]);
    expect(validateSubmission(schema, { q116_adresseCandidat: { adresse } }).errors.map((e) => e.path)).toEqual(["q116_adresseCandidat"]);
    expect(validateSubmission(schema, { q116_adresseCandidat: "x".repeat(501) }).errors.map((e) => e.path)).toEqual(["q116_adresseCandidat"]);
    const ok = validateSubmission(schema, { q116_adresseCandidat: adresse });
    expect(ok.errors).toEqual([]);
    expect(ok.data.q116_adresseCandidat).toBe(adresse);
  });
});

describe("toRawRequest", () => {
  const { schema } = importJotformForm({
    ...q("8", 1, "control_radio", "programme_type", { options: "Partir à l'étranger|Venir en France" }),
    ...q("140", 2, "control_fullname", "nomCompletcandidat"),
    ...q("14", 3, "control_datetime", "date_naissance_candidat"),
    ...q("255", 4, "control_widget", "numeroDe179", { cfname: "Sélecteur de n° de téléphone international" }),
    ...q("170", 5, "control_checkbox", "enCompletant", { options: "J'accepte" }),
    ...q("38", 6, "control_textbox", "prenom_venir"),
    ...q("184", 7, "control_datetime", "dateDarriveeFrance"),
  });

  it("reproduit les formats Jotform et remplit les parcours masqués à vide", () => {
    const raw = toRawRequest(
      schema,
      {
        q8_programme_type: "Partir à l'étranger",
        q140_nomCompletcandidat: { first: "Zoé", last: "Zztest" },
        q14_date_naissance_candidat: "14/05/2009",
        q255_numeroDe179: "0644000001",
        q170_enCompletant: { "J'accepte": true },
      },
      { legacyFormId: "200000000000001", submittedAt: new Date(1787236289466) },
    );
    expect(raw).toMatchObject({
      q8_programme_type: "Partir à l'étranger",
      q140_nomCompletcandidat: { first: "Zoé", last: "Zztest" },
      q14_date_naissance_candidat: { day: "14", month: "05", year: "2009" },
      q255_numeroDe179: "0644000001",
      q170_enCompletant: ["J'accepte"],
      q38_prenom_venir: "",
      q184_dateDarriveeFrance: { day: "", month: "", year: "" },
      submitDate: "1787236289466",
      path: "/submit/200000000000001",
    });
  });

  it("fait l'aller-retour Jotform → Formio → Jotform sans perte", () => {
    const meta = { legacyFormId: "200000000000001", submittedAt: new Date(0) };
    const original = toRawRequest(
      schema,
      {
        q8_programme_type: "Venir en France",
        q140_nomCompletcandidat: { first: "Inès", last: "Zztest" },
        q184_dateDarriveeFrance: "01/09/2027",
        q170_enCompletant: { "J'accepte": true },
      },
      meta,
    );
    expect(toRawRequest(schema, fromRawRequest(schema, original), meta)).toEqual(original);
  });

  it("emballe le corps du webhook comme recette_formulaire.py", () => {
    const body = toWebhookBody({
      legacyFormId: "200000000000001",
      formTitle: "Exemple Formulaire contact",
      submissionId: jotformSubmissionId(1787236289466),
      ip: "127.0.0.1",
      rawRequest: { q8_programme_type: "Venir en France" },
    });
    expect(body.submissionID).toMatch(/^\d{19}$/);
    expect(JSON.parse(body.rawRequest)).toEqual({ q8_programme_type: "Venir en France" });
    expect(body.type).toBe("WEB");
  });
});
