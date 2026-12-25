import { describe, expect, it } from "vitest";
import { toRawRequest } from "./jotform/compat";
import { importJotformForm } from "./jotform/import";
import type { JotformCondition, JotformQuestions } from "./jotform/types";
import { templateValues } from "./mail/render";
import { submissionPdfRows } from "./submission-pdf";
import { buildSubmissionFilter, cellValue, choiceComponents, displayData, displayRules, failedWebhookDeliveriesFilter, firstQuestions, resolveChoices, responseQuestions, selectedColumns, parseDateRange, publishSummary, responseTransmission, submissionsToCsv, transmissionStatus, visibleAttachments } from "./submissions-view";
import { validateSubmission } from "./validate";

describe("firstQuestions", () => {
  const schema = {
    display: "form",
    components: [
      { key: "titre", type: "htmlelement", input: false, label: "Titre décoratif" },
      { key: "nom", type: "textfield", input: true, label: "Nom et prénom" },
      { key: "email", type: "email", input: true, label: "Adresse e-mail" },
      { key: "stage", type: "select", input: true, label: "Stage choisi" },
      { key: "note", type: "textarea", input: true, label: "Remarque" },
      { key: "submit", type: "button", input: true, label: "Envoyer" },
    ],
  };

  it("retourne les 3 premières questions, sans les blocs ni le bouton", () => {
    expect(firstQuestions(schema)).toEqual([
      { key: "nom", label: "Nom et prénom" },
      { key: "email", label: "Adresse e-mail" },
      { key: "stage", label: "Stage choisi" },
    ]);
  });

  it("respecte le nombre demandé", () => {
    expect(firstQuestions(schema, 2)).toHaveLength(2);
  });

  it("descend dans les conteneurs et colonnes", () => {
    const nested = {
      components: [
        { key: "groupe", type: "fieldset", input: false, label: "Groupe", components: [{ key: "a", type: "textfield", input: true, label: "A" }] },
        { key: "col", type: "columns", input: false, label: "Colonnes", columns: [{ components: [{ key: "b", type: "textfield", input: true, label: "B" }] }] },
        { key: "c", type: "textfield", input: true, label: "C" },
      ],
    };
    expect(firstQuestions(nested, 3).map((q) => q.key)).toEqual(["a", "b", "c"]);
  });

  it("propose un libellé lisible quand le champ n'a pas de label", () => {
    const unlabeled = { components: [{ key: "date_naissance", type: "datetime", input: true }] };
    expect(firstQuestions(unlabeled, 1)[0].label).toBe("Date naissance");
  });
});

describe("publishSummary", () => {
  it("compte les questions et détecte le bouton d'envoi", () => {
    const schema = {
      components: [
        { key: "nom", type: "textfield", input: true, label: "Nom" },
        { key: "email", type: "email", input: true, label: "E-mail" },
        { key: "titre", type: "htmlelement", input: false, label: "Titre" },
        { key: "submit", type: "button", input: true, action: "submit", label: "Envoyer" },
      ],
    };
    expect(publishSummary(schema)).toEqual({ fieldCount: 2, hasSubmitButton: true });
  });

  it("signale l'absence de bouton d'envoi", () => {
    expect(publishSummary({ components: [{ key: "nom", type: "textfield", input: true }] })).toEqual({
      fieldCount: 1,
      hasSubmitButton: false,
    });
  });
});

describe("transmissionStatus", () => {
  it("utilise le lexique « Transmission », jamais « Livraison »", () => {
    expect(transmissionStatus(null)).toEqual({ label: "—", tone: "none" });
    expect(transmissionStatus({ status: "DELIVERED", attempts: 1 })).toEqual({ label: "Transmise", tone: "ok" });
    expect(transmissionStatus({ status: "FAILED", attempts: 8 })).toEqual({ label: "Échec — 8 tentatives", tone: "error" });
    expect(transmissionStatus({ status: "FAILED", attempts: 1 })).toEqual({ label: "Échec — 1 tentative", tone: "error" });
    expect(transmissionStatus({ status: "PENDING", attempts: 2 })).toEqual({ label: "En attente", tone: "pending" });
  });
});

describe("responseTransmission", () => {
  it("un e-mail de confirmation en échec ne rend pas la réponse « non transmise » (V2.1)", () => {
    // Seul un e-mail : aucun webhook, donc aucune transmission à qualifier.
    expect(responseTransmission([{ status: "FAILED", attempts: 3, kind: "EMAIL_CONFIRMATION" }])).toEqual({ label: "—", tone: "none" });
    // Webhook transmis + e-mail en échec : la réponse reste « Transmise ».
    expect(
      responseTransmission([
        { status: "DELIVERED", attempts: 1, kind: "WEBHOOK" },
        { status: "FAILED", attempts: 2, kind: "EMAIL_ADMIN" },
      ]),
    ).toEqual({ label: "Transmise", tone: "ok" });
    // Webhook en échec + e-mail transmis : la réponse est bien en échec.
    expect(
      responseTransmission([
        { status: "FAILED", attempts: 5, kind: "WEBHOOK" },
        { status: "DELIVERED", attempts: 1, kind: "EMAIL_CONFIRMATION" },
      ]),
    ).toEqual({ label: "Échec — 5 tentatives", tone: "error" });
  });

  it("kind absent = webhook (appels historiques)", () => {
    expect(responseTransmission([{ status: "FAILED", attempts: 2 }])).toEqual({ label: "Échec — 2 tentatives", tone: "error" });
    expect(responseTransmission([{ status: "PENDING", attempts: 1 }, { status: "FAILED", attempts: 1, kind: "EMAIL_CONFIRMATION" }])).toEqual({
      label: "En attente",
      tone: "pending",
    });
  });
});

describe("failedWebhookDeliveriesFilter", () => {
  it("ne scope le filtre « en échec » qu'aux webhooks (jamais aux e-mails V2.1)", () => {
    expect(failedWebhookDeliveriesFilter()).toEqual({ some: { status: "FAILED", kind: "WEBHOOK" } });
  });
});

describe("cellValue", () => {
  it("rend « — » pour une valeur absente ou vide", () => {
    expect(cellValue({}, "nom")).toBe("—");
    expect(cellValue({ nom: "" }, "nom")).toBe("—");
  });

  it("affiche un texte, un nombre, un booléen", () => {
    expect(cellValue({ nom: "Petit" }, "nom")).toBe("Petit");
    expect(cellValue({ age: 42 }, "age")).toBe("42");
    expect(cellValue({ majeur: true }, "majeur")).toBe("true");
  });

  it("résume une liste et un objet à « name »", () => {
    expect(cellValue({ tags: ["a", "b"] }, "tags")).toBe("a, b");
    expect(cellValue({ stage: { name: "Découverte" } }, "stage")).toBe("Découverte");
  });
});

describe("resolveChoices", () => {
  const services = { key: "services", type: "selectboxes", values: [{ value: "seo", label: "Référencement" }, { value: "pub", label: "Publicité" }] };
  const choices = choiceComponents({
    components: [
      services,
      { key: "avis", type: "survey", questions: [{ value: "accueil", label: "Accueil" }], values: [{ value: "oui", label: "Satisfait" }] },
      { key: "projet", type: "container", components: [services] },
    ],
  });

  it("cases à cocher et questionnaire : libellés lus par cellValue, conteneur compris", () => {
    const data = resolveChoices({ services: { seo: true, pub: false }, avis: { accueil: "oui" }, projet: { services: { pub: true } } }, choices);
    expect(cellValue(data, "services")).toBe("Référencement");
    expect(cellValue(data, "avis")).toBe("Accueil : Satisfait");
    expect(cellValue(data, "projet.services")).toBe("Publicité");
  });

  it("aucune case cochée : « — » ; autres valeurs et version inconnue : inchangées", () => {
    expect(cellValue(resolveChoices({ services: { seo: false } }, choices), "services")).toBe("—");
    const data = { ville: { name: "Lyon" }, majeur: true };
    expect(resolveChoices(data, choices)).toEqual(data);
    expect(resolveChoices(data, undefined)).toBe(data);
  });
});

describe("submissionsToCsv", () => {
  it("produit un CSV avec BOM, en-tête et échappement", () => {
    const csv = submissionsToCsv(
      [
        { receivedAt: new Date("2026-12-11T14:02:00Z"), transmission: "Transmise", values: { nom: "Petit, Martin", email: "m@ex.fr" } },
      ],
      [
        { key: "nom", label: "Nom" },
        { key: "email", label: "E-mail" },
      ],
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"Petit, Martin"');
    expect(csv.split("\r\n")[0].replace("﻿", "")).toBe("Reçue le,Nom,E-mail,Transmission");
  });
});

describe("buildSubmissionFilter", () => {
  const columns = [
    { key: "nom", label: "Nom" },
    { key: "email", label: "E-mail" },
  ];

  it("sans recherche ni dates → filtre vide", () => {
    expect(buildSubmissionFilter(columns, undefined, null)).toEqual({});
  });

  it("recherche sur les colonnes ET la référence", () => {
    const where = buildSubmissionFilter(columns, "petit", null);
    expect(where.OR).toEqual([
      { data: { path: ["nom"], string_contains: "petit", mode: "insensitive" } },
      { data: { path: ["email"], string_contains: "petit", mode: "insensitive" } },
      { externalId: { contains: "petit", mode: "insensitive" } },
      { id: { contains: "petit", mode: "insensitive" } },
    ]);
  });

  it("borne les dates et coupe les espaces de la recherche", () => {
    const range = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-11T23:59:59.999Z") };
    const where = buildSubmissionFilter(columns, "  petit  ", range);
    expect(where.createdAt).toEqual({ gte: range.from, lte: range.to });
    expect((where.OR as Array<{ externalId: { contains: string } }>)[2].externalId.contains).toBe("petit");
  });

  it("sans colonne, la recherche ne porte que sur la référence", () => {
    const where = buildSubmissionFilter([], "abc123", null);
    expect(where.OR).toEqual([{ externalId: { contains: "abc123", mode: "insensitive" } }, { id: { contains: "abc123", mode: "insensitive" } }]);
  });

  it("ne cherche pas une colonne dans les versions où elle est exclue, seule ou par son conteneur", () => {
    const versions = [
      { id: "v2", schema: { components: [{ key: "code", type: "textfield" }, { key: "pro", type: "container", components: [{ key: "iban", type: "textfield" }] }] } },
      { id: "v1", schema: { components: [{ key: "code", type: "password" }, { key: "pro", type: "container", hidden: true, components: [] }] } },
    ];
    const rules = new Map(versions.map((version) => [version.id, displayRules(version.schema)]));
    const where = buildSubmissionFilter([{ key: "nom", label: "Nom" }, ...responseQuestions(versions)], "x", null, rules);
    expect((where.OR as unknown[]).slice(0, 3)).toEqual([
      { data: { path: ["nom"], string_contains: "x", mode: "insensitive" } },
      { data: { path: ["code"], string_contains: "x", mode: "insensitive" }, formVersionId: { notIn: ["v1"] } },
      { data: { path: ["pro", "iban"], string_contains: "x", mode: "insensitive" }, formVersionId: { notIn: ["v1"] } },
    ]);
  });
});

describe("champs cachés avec condition d'affichage", () => {
  const conditional = { show: true, conjunction: "all", conditions: [{ component: "choix", operator: "isEqual", value: "oui" }] };
  const text = (key: string, extra: Record<string, unknown> = {}) => ({ key, type: "textfield", input: true, label: key, ...extra });

  it("import Jotform : réponse et fichier montrés au répondant repris partout, payload n8n inchangé", () => {
    const { schema } = importJotformForm(
      {
        "1": { qid: "1", order: "1", type: "control_radio", name: "choix", text: "Choix", options: "Oui|Non" },
        "2": { qid: "2", order: "2", type: "control_textbox", name: "precision", text: "Précision", hidden: "Yes" },
        "3": { qid: "3", order: "3", type: "control_fileupload", name: "piece", text: "Pièce", hidden: "Yes" },
        "4": { qid: "4", order: "4", type: "control_textbox", name: "interne", text: "Interne", hidden: "Yes" },
      } as unknown as JotformQuestions,
      {
        conditions: ["2", "3"].map((field) => ({
          type: "field", link: "Any", terms: [{ field: "1", operator: "equals", value: "Oui" }], action: [{ field, visibility: "Show" }],
        })) as unknown as JotformCondition[],
      },
    );
    const answers = { q1_choix: "Oui", q2_precision: "ZZTEST-précision", q3_piece: [], q4_interne: "ZZTEST-interne" };
    const { data, errors } = validateSubmission(schema, answers);
    expect(errors).toEqual([]);

    expect(firstQuestions(schema, Infinity).map((q) => q.key)).toEqual(["q1_choix", "q2_precision", "q3_piece"]);
    const rules = displayRules(schema);
    expect([...rules.excluded]).toEqual(["q4_interne"]);
    expect(displayData(data, rules)).toMatchObject({ q2_precision: "ZZTEST-précision", q4_interne: "—" });
    expect(visibleAttachments([{ fieldKey: "q3_piece" }, { fieldKey: "q4_interne" }], rules.excluded)).toEqual([{ fieldKey: "q3_piece" }]);

    expect(submissionPdfRows(data, schema)).toContainEqual({ label: "Précision", value: "ZZTEST-précision" });
    const mail = templateValues({ data, formTitle: "ZZTEST", submittedAt: new Date(0), schema });
    expect(mail.reponses).toContain("- Précision : ZZTEST-précision");
    expect(JSON.stringify([submissionPdfRows(data, schema), mail])).not.toContain("ZZTEST-interne");

    // Le payload part de la donnée brute : champs cachés compris, avec ou sans condition.
    expect(toRawRequest(schema, data, { legacyFormId: "1", submittedAt: new Date(0) })).toMatchObject({
      q2_precision: "ZZTEST-précision", q4_interne: "ZZTEST-interne",
    });
    // Condition non remplie : le serveur vide la valeur, rien n'est à montrer.
    expect(validateSubmission(schema, { ...answers, q1_choix: "Non" }).data).not.toHaveProperty("q2_precision");
  });

  it("champs d'un bloc caché avec condition : repris, sauf ce qui reste sensible", () => {
    const schema = {
      components: [
        text("choix"),
        // Formio pose `clearOnHide: false` par défaut aux panneaux : sans effet sur leurs champs.
        { key: "p", type: "panel", input: false, hidden: true, clearOnHide: false, conditional, components: [
          text("vu"), text("cache", { hidden: true }), text("protege", { protected: true }), text("garde", { clearOnHide: false }),
          { key: "mdp", type: "password", input: true }, { key: "sign", type: "signature", input: true },
        ] },
        { key: "bloc", type: "panel", input: false, hidden: true, components: [text("dedans", { hidden: true, conditional })] },
      ],
    };
    expect([...displayRules(schema).excluded].sort()).toEqual(["bloc", "cache", "dedans", "garde", "mdp", "protege", "sign"]);
    expect(firstQuestions(schema, Infinity).map((q) => q.key)).toEqual(["choix", "vu"]);
  });

  it("restent exclus : condition vide, type sensible, valeur gardée sans avoir été montrée", () => {
    const schema = {
      components: [
        text("legacy", { hidden: true, conditional: { show: true, when: "choix", eq: "oui" } }),
        text("script", { hidden: true, customConditional: "show = data.choix === 'oui'" }),
        // Valeur par défaut du constructeur Formio : aucune condition.
        text("vide", { hidden: true, conditional: { show: null, when: null, eq: "" } }),
        text("sansTerme", { hidden: true, conditional: { ...conditional, conditions: [] } }),
        text("garde", { hidden: true, conditional, clearOnHide: false }),
        text("protege", { hidden: true, conditional, protected: true }),
        { key: "mdp", type: "password", hidden: true, conditional },
        { key: "sign", type: "signature", hidden: true, conditional },
        { key: "tech", type: "hidden", conditional },
      ],
    };
    expect([...displayRules(schema).excluded]).toEqual(["vide", "sansTerme", "garde", "protege", "mdp", "sign", "tech"]);
    expect(firstQuestions(schema, Infinity).map((q) => q.key)).toEqual(["legacy", "script"]);
  });
});

describe("parseDateRange", () => {
  it("borne vide → intervalle complet", () => {
    const r = parseDateRange(undefined, undefined);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.range.from).toBeUndefined();
  });

  it("interprète « au » comme fin de journée inclusive", () => {
    const r = parseDateRange("2026-12-01", "2026-12-11");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.range.from?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
      expect(r.range.to?.toISOString()).toBe("2026-12-11T23:59:59.999Z");
    }
  });

  it("refuse une date malformée et un ordre inversé", () => {
    expect(parseDateRange("12/12/2026", undefined)).toMatchObject({ ok: false });
    expect(parseDateRange("2026-12-11", "2026-12-01")).toMatchObject({ ok: false });
  });
});
it("déduplique le choix des colonnes et ignore les clés inconnues", () => {
  const questions = ["a","b","c","d"].map(key => ({ key, label: key }));
  expect(selectedColumns(questions, ["d","d","inconnue","b"])).toEqual([questions[3],questions[1]]);
  expect(selectedColumns(questions, [])).toEqual(questions.slice(0,3));
});
it("lit les valeurs imbriquées et écarte les champs protégés", () => {
  const schema = { components: [{ type: "container", key: "personne", components: [
    { type: "textfield", key: "nom" }, { key: "secret", protected: true },
  ] }] };
  expect(firstQuestions(schema)[0].key).toBe("personne.nom");
  expect(firstQuestions(schema)).toHaveLength(1);
  expect(cellValue({personne: { nom: "Martin" }}, "personne.nom")).toBe("Martin");
  expect(parseDateRange("2026-02-31", undefined).ok).toBe(false);
});
it("neutralise les formules CSV dans les libellés et les données", () => {
  const csv = submissionsToCsv([{ receivedAt: new Date(0), transmission: "—", values: { q: "=1+2" } }], [{key:"q", label:"@test"}]);
  expect(csv).toContain("'=1+2");
  expect(csv).toContain("'@test");
});
