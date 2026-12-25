import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildMapping,
  describeTargetCatalog,
  editorIssues,
  fieldsFromSchema,
  isAllowedTargetPath,
  parseMapping,
  previewMapping,
  sampleSubmission,
  stateFromMapping,
  suggestTarget,
  targetOptionsFromDescribe,
  tMappingFr,
  transformForType,
  TARGET_CATALOG,
  type FormField,
} from "./twenty-mapping";

// Les deux suites (Next et apps/twenty) passent le même jeu de cas : la validation n'est pas copiée,
// elle vit dans le module pur partagé `apps/twenty/src/lib/mapping.ts` réexporté ici.
const fixture = JSON.parse(readFileSync(new URL("../../apps/twenty/fixtures/mapping.zztest.json", import.meta.url), "utf8"));
const sharedCases = JSON.parse(readFileSync(new URL("../../apps/twenty/fixtures/mapping-cases.zztest.json", import.meta.url), "utf8")).cases as {
  name: string;
  input: unknown;
  errors: string[];
}[];

describe("validation commune du mapping Twenty (jeu de cas partagé avec apps/twenty)", () => {
  it("accepte la fixture ZZTEST sans la modifier", () => {
    expect(parseMapping(fixture)).toEqual({ mapping: fixture, errors: [] });
  });

  it.each(sharedCases)("cas « $name »", ({ input, errors }) => {
    expect(parseMapping(input).errors).toEqual(errors);
  });

  it("refuse les champs système et les relations", () => {
    expect(isAllowedTargetPath("id")).toBe(false);
    expect(isAllowedTargetPath("createdAt")).toBe(false);
    expect(isAllowedTargetPath("companyId")).toBe(false);
    expect(isAllowedTargetPath("accountOwnerId")).toBe(false);
    expect(isAllowedTargetPath("emails.primaryEmail")).toBe(true);
    expect(isAllowedTargetPath("name.firstName")).toBe(true);
    expect(isAllowedTargetPath("domainName.primaryLinkUrl")).toBe(true);
  });
});

const FIELDS: FormField[] = [
  { key: "prenom", label: "Prénom", type: "textfield" },
  { key: "nom", label: "Nom", type: "textfield" },
  { key: "email", label: "E-mail", type: "email" },
  { key: "telephone", label: "Téléphone", type: "phoneNumber" },
  { key: "societe", label: "Société", type: "textfield" },
  { key: "site", label: "Site web", type: "url" },
];

describe("liste des questions (même lecture que le payload)", () => {
  it("lit les champs saisis dans l'ordre, y compris dans les colonnes, et ignore le bouton", () => {
    const schema = {
      components: [
        { key: "prenom", type: "textfield", input: true, label: "Prénom" },
        {
          key: "colonnes",
          type: "columns",
          input: false,
          columns: [{ components: [{ key: "email", type: "email", input: true, label: "E-mail" }] }],
        },
        { key: "submit", type: "button", input: true, label: "Envoyer" },
      ],
    };
    expect(fieldsFromSchema(schema)).toEqual([
      { key: "prenom", label: "Prénom", type: "textfield" },
      { key: "email", label: "E-mail", type: "email" },
    ]);
  });
});

describe("catalogue décrit par l'app Twenty (crm.describe, M5)", () => {
  it("describeTargetCatalog ne renvoie que des champs autorisés, avec chemin/libellé/type", () => {
    const catalog = describeTargetCatalog();
    const paths = [...catalog.person, ...catalog.company].map((field) => field.path);
    for (const reserved of ["id", "createdAt", "updatedAt", "deletedAt", "companyId", "accountOwnerId"]) {
      expect(paths).not.toContain(reserved);
    }
    expect(catalog.person).toContainEqual({ path: "emails.primaryEmail", label: "mapping.target.person.email", type: "email" });
    expect(catalog.company).toContainEqual({ path: "domainName.primaryLinkUrl", label: "mapping.target.company.website", type: "url" });
  });

  it("targetOptionsFromDescribe reconstruit un catalogue utilisable par l'éditeur (transformations déduites)", () => {
    const options = targetOptionsFromDescribe(describeTargetCatalog());
    expect(options.find((o) => o.id === "person:emails.primaryEmail")?.transform).toBe("lowercase");
    expect(options.find((o) => o.id === "company:domainName.primaryLinkUrl")?.transform).toBe("url");
    expect(options.find((o) => o.id === "person:name.firstName")?.transform).toBeUndefined();
    expect(transformForType("email")).toBe("lowercase");
    expect(transformForType("url")).toBe("url");
    expect(transformForType("text")).toBeUndefined();
  });
});

describe("propositions automatiques (M6)", () => {
  it.each([
    [{ key: "email", label: "E-mail", type: "email" }, "person:emails.primaryEmail"],
    [{ key: "prenom", label: "Prénom", type: "textfield" }, "person:name.firstName"],
    [{ key: "nom", label: "Nom", type: "textfield" }, "person:name.lastName"],
    [{ key: "telephone", label: "Téléphone", type: "phoneNumber" }, "person:phones.primaryPhoneNumber"],
    [{ key: "societe", label: "Société", type: "textfield" }, "company:name"],
    [{ key: "site", label: "Site web", type: "url" }, "company:domainName.primaryLinkUrl"],
  ] as [FormField, string][])("propose « $0.label » vers la bonne destination", (field, expected) => {
    expect(suggestTarget(field)).toBe(expected);
  });
});

describe("état d'édition ⇄ mapping", () => {
  it("produit un mapping accepté par parseMapping, en conservant clés, transformations et règles", () => {
    const state = stateFromMapping(parseMapping(fixture).mapping, FIELDS);
    const rebuilt = buildMapping(state, TARGET_CATALOG)!;
    expect(parseMapping(rebuilt).errors).toEqual([]);
    expect(rebuilt.person).toMatchObject({
      matchBy: "emails.primaryEmail",
      fields: {
        "emails.primaryEmail": { from: "email", transform: "lowercase" },
        jobTitle: { from: "fonction", overwrite: "always" },
      },
    });
    expect(rebuilt.company).toMatchObject({
      matchBy: "name",
      linkPerson: true,
      fields: { "domainName.primaryLinkUrl": { from: "site", transform: "url", overwrite: "never" } },
    });
  });

  it("sans correspondance, rend null (l'app Twenty retombe sur son mapping de secours)", () => {
    const state = stateFromMapping(null, FIELDS);
    for (const row of Object.values(state.rows)) row.target = "";
    expect(buildMapping(state, TARGET_CATALOG)).toBeNull();
  });
});

describe("contrôles avant enregistrement", () => {
  it("signale une clé de rapprochement absente des champs remplis", () => {
    const state = stateFromMapping(null, FIELDS);
    state.rows.email.target = "";
    state.match.person = "emails.primaryEmail";
    const issues = editorIssues(tMappingFr, state, TARGET_CATALOG, FIELDS);
    expect(issues.some((issue) => issue.level === "error" && issue.message.includes("retrouver une Personne"))).toBe(true);
  });

  it("signale deux questions vers le même champ", () => {
    const state = stateFromMapping(null, FIELDS);
    state.rows.nom.target = "person:emails.primaryEmail";
    const issues = editorIssues(tMappingFr, state, TARGET_CATALOG, FIELDS);
    expect(issues.some((issue) => issue.level === "error" && issue.message.includes("remplissent le même champ"))).toBe(true);
  });

  it("déconseille le rapprochement par nom d'Entreprise (avertissement, pas une erreur)", () => {
    const state = stateFromMapping(null, FIELDS);
    state.match.company = "name";
    const issues = editorIssues(tMappingFr, state, TARGET_CATALOG, FIELDS);
    expect(issues.some((issue) => issue.level === "warning" && issue.message.includes("homonymes"))).toBe(true);
  });
});

describe("aperçu sur une soumission d'exemple ZZTEST", () => {
  it("génère une phrase de résultat et des valeurs d'exemple transformées", () => {
    const mapping = parseMapping(fixture).mapping!;
    const preview = previewMapping(tMappingFr, mapping, FIELDS, sampleSubmission(FIELDS), TARGET_CATALOG);
    expect(preview.summary).toContain("une Personne");
    expect(preview.summary).toContain("l'Entreprise");
    expect(preview.entities).toHaveLength(2);
    const person = preview.entities.find((entity) => entity.entity === "person")!;
    expect(person.matchValue).toBe("zztest.camille@example.org");
    const company = preview.entities.find((entity) => entity.entity === "company")!;
    expect(company.matchValue).toBe("ZZTEST SARL");
    // Le site, transformé en URL absolue par la règle « url », s'affiche bien ainsi dans l'aperçu.
    const siteLine = company.lines.find((line) => line.target === "Site web")!;
    expect(siteLine.value).toBe("https://zztest.example");
  });
});
