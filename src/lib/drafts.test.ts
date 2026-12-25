import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  assertFormioSchema,
  EmptyDraftError,
  EMPTY_SCHEMA,
  ensureDraft,
  InvalidSchemaError,
  NoDraftError,
  publishDraft,
  publishSchema,
  saveDraftSchema,
  StaleDraftError,
} from "./drafts";
import { SaasSchemaCodeError } from "./schema-code";
import { WIDGET_MANIFEST_SOURCES, parseWidgetRegistry, type RegisteredWidget } from "./widgets/registry";
import { countQuestions } from "./drafts";

describe("countQuestions", () => {
  const field = { type: "textfield", key: "a", input: true };
  it("compte les champs dans columns, table et panel imbriqué", () => {
    expect(countQuestions({ components: [{ type: "columns", columns: [{ components: [field] }, { components: [field] }] }] })).toBe(2);
    expect(countQuestions({ components: [{ type: "table", rows: [[{ components: [field] }]] }] })).toBe(1);
    expect(countQuestions({ components: [{ type: "panel", components: [{ type: "panel", components: [field] }] }] })).toBe(1);
  });
  it("compte un widget personnalisé non marqué input", () => {
    expect(countQuestions({ components: [{ type: "monwidget", key: "w" }] })).toBe(1);
  });
  it("ne compte ni mise en page, ni bouton, ni champ caché", () => {
    expect(
      countQuestions({
        components: [
          { type: "panel", key: "p", components: [] },
          { type: "button", key: "b", input: true },
          { type: "hidden", key: "h", input: true },
          { type: "htmlelement", key: "t" },
        ],
      }),
    ).toBe(0);
    expect(countQuestions(EMPTY_SCHEMA)).toBe(0);
  });
});

// Faux client Prisma en mémoire : reproduit les filtres utilisés par drafts.ts et l'index unique
// partiel « un seul brouillon par formulaire ». $transaction rejoue l'atomicité : en cas d'erreur
// dans le rappel, les tables reprennent leur état d'avant la transaction.
type Row = Record<string, unknown>;
function fakeDb() {
  const forms: Row[] = [];
  const versions: Row[] = [];
  let seq = 0;
  const failures = { formUpdate: false };
  const match = (row: Row, where: Row) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const db = {
    forms,
    versions,
    failures,
    $transaction: async <T,>(callback: (tx: unknown) => Promise<T>): Promise<T> => {
      const snapshot = {
        forms: forms.map((row) => ({ ...row })),
        versions: versions.map((row) => ({ ...row })),
      };
      try {
        return await callback(db);
      } catch (error) {
        forms.splice(0, forms.length, ...snapshot.forms);
        versions.splice(0, versions.length, ...snapshot.versions);
        throw error;
      }
    },
    form: {
      findFirst: async ({ where }: { where: Row }) => forms.find((f) => match(f, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        if (forms.some((f) => f.slug === data.slug)) throw Object.assign(new Error("Unique"), { code: "P2002" });
        const row = {
          id: `f${++seq}`,
          status: "DRAFT",
          webhookUrl: null,
          thankYouUrl: null,
          payloadFormat: "NATIVE",
          legacyFormId: null,
          workspaceId: null,
          ...data,
        };
        forms.push(row);
        return row;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        if (failures.formUpdate) throw new Error("panne simulée de la base");
        const row = forms.find((f) => (where.id !== undefined ? f.id === where.id : f.slug === where.slug));
        if (!row) throw new Error("form introuvable");
        Object.assign(row, data);
        return row;
      },
    },
    formVersion: {
      findFirst: async ({ where, orderBy }: { where: Row; orderBy?: { version: string } }) => {
        let rows = versions.filter((v) => match(v, where));
        if (orderBy?.version === "desc") rows = [...rows].sort((a, b) => (b.version as number) - (a.version as number));
        return rows[0] ?? null;
      },
      create: async ({ data }: { data: Row }) => {
        if (
          (data.publishedAt ?? null) === null &&
          versions.some((v) => v.formId === data.formId && v.publishedAt === null)
        ) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        if (versions.some((v) => v.formId === data.formId && v.version === data.version)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row = { id: `v${++seq}`, publishedAt: null, createdAt: new Date(), ...data };
        versions.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = versions.filter((v) => match(v, where));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
    },
  };
  return db as unknown as PrismaClient & typeof db;
}

const schemaV1 = { display: "form", components: [{ type: "textfield", key: "nom", input: true }] };
const schemaV2 = { display: "wizard", components: [{ type: "panel", components: [{ type: "textfield", key: "ville", input: true }] }] };

// --- Épinglage des widgets à la publication (ADR 0002) ------------------------------------------
// Un schéma portant un widget « carte », et deux états du registre : 1.0.0 seule, puis 1.1.0
// ajoutée (mise à jour du registre). Données ZZTEST, manifestes réels clonés.
const carte100 = WIDGET_MANIFEST_SOURCES["hbox.carte@1.0.0"] as Record<string, unknown>;
const carte110 = { ...structuredClone(carte100), version: "1.1.0" };
const registreCarte = (versions: string[], sources: Record<string, unknown>): RegisteredWidget[] => {
  const { widgets, errors } = parseWidgetRegistry(
    {
      version: 1,
      widgets: versions.map((version) => ({
        id: "hbox.carte",
        version,
        type: "carte",
        manifeste: `widgets/hbox.carte/${version}/widget.json`,
      })),
    },
    sources,
  );
  expect(errors).toEqual([]);
  return widgets!;
};
const registreCarteV1 = registreCarte(["1.0.0"], { "hbox.carte@1.0.0": carte100 });
const registreCarteV2 = registreCarte(["1.0.0", "1.1.0"], { "hbox.carte@1.0.0": carte100, "hbox.carte@1.1.0": carte110 });

const schemaCarte = { display: "form", components: [{ type: "carte", key: "zztest_point", input: true }] };
const pinDe = (schema: unknown) =>
  (schema as { components: Array<Record<string, unknown>> }).components[0].trameformsWidget;

describe("assertFormioSchema", () => {
  it("accepte un schéma form ou wizard avec components", () => {
    expect(() => assertFormioSchema(EMPTY_SCHEMA)).not.toThrow();
    expect(() => assertFormioSchema(schemaV2)).not.toThrow();
  });

  it("refuse tout le reste", () => {
    for (const bad of [null, "form", [], { display: "pdf" }, { display: "form" }, { components: [] }]) {
      expect(() => assertFormioSchema(bad), JSON.stringify(bad)).toThrow(InvalidSchemaError);
    }
  });

  it("accepte le mode « une question par écran » et refuse un mode inconnu (I5)", () => {
    expect(() => assertFormioSchema({ ...schemaV1, presentation: "une-question" })).not.toThrow();
    expect(() => assertFormioSchema({ ...schemaV2, presentation: "classique" })).not.toThrow();
    for (const presentation of ["carrousel", 1, null]) {
      expect(() => assertFormioSchema({ ...schemaV1, presentation }), String(presentation)).toThrow(InvalidSchemaError);
    }
  });
});

describe("mode de présentation figé avec la version (I5)", () => {
  it("publie le mode « une question par écran » dans la version figée, conservé au brouillon suivant", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft.id, { ...schemaV1, presentation: "une-question" });
    const published = await publishDraft(db, form.id, draft.id);
    expect(published.schema).toMatchObject({ display: "form", presentation: "une-question" });
    // Le brouillon suivant repart du mode publié ; le changer ne touche pas la version figée.
    const next = await ensureDraft(db, form.id);
    expect(next.schema).toMatchObject({ presentation: "une-question" });
    await saveDraftSchema(db, form.id, next.id, schemaV1);
    expect(db.versions[0].schema).toMatchObject({ presentation: "une-question" });
    expect(db.versions[1].schema).not.toHaveProperty("presentation");
  });
});

describe("cycle brouillon/publication", () => {
  it("crée un premier brouillon vide, puis le réutilise sans doublon", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft = await ensureDraft(db, form.id);
    expect(draft.version).toBe(1);
    expect(draft.schema).toEqual(EMPTY_SCHEMA);
    expect(await ensureDraft(db, form.id)).toMatchObject({ id: draft.id });
    expect(db.versions).toHaveLength(1);
  });

  it("refuse de publier un brouillon sans question", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "vide", title: "Vide" } });
    const draft = await ensureDraft(db, form.id);
    await expect(publishDraft(db, form.id, draft.id)).rejects.toBeInstanceOf(EmptyDraftError);
    expect(db.forms[0].status).toBe("DRAFT");
  });

  it("édite le brouillon, publie, puis refuse toute réécriture de la version publiée", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft.id, schemaV1);

    const published = await publishDraft(db, form.id, draft.id);
    expect(published.publishedAt).toBeInstanceOf(Date);
    expect(db.forms[0].status).toBe("PUBLISHED");

    // Immutabilité : la version publiée n'est plus un brouillon, l'écriture est refusée et la
    // version publiée reste intacte.
    await expect(saveDraftSchema(db, form.id, draft.id, schemaV2)).rejects.toBeInstanceOf(StaleDraftError);
    expect(db.versions[0].schema).toEqual(schemaV1);

    // Publication répétée du même brouillon : refusée.
    await expect(publishDraft(db, form.id, draft.id)).rejects.toBeInstanceOf(StaleDraftError);
    expect(db.versions).toHaveLength(1);
  });

  it("refuse un identifiant inconnu sans brouillon ouvert (NoDraftError)", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    await expect(saveDraftSchema(db, form.id, "inconnu", schemaV1)).rejects.toBeInstanceOf(NoDraftError);
    await expect(publishDraft(db, form.id, "inconnu")).rejects.toBeInstanceOf(NoDraftError);
  });

  it("refuse le brouillon d'un autre formulaire", async () => {
    const db = fakeDb();
    const a = await db.form.create({ data: { slug: "a", title: "A" } });
    const b = await db.form.create({ data: { slug: "b", title: "B" } });
    const draftA = await ensureDraft(db, a.id);
    await ensureDraft(db, b.id);
    await expect(saveDraftSchema(db, b.id, draftA.id, schemaV2)).rejects.toBeInstanceOf(StaleDraftError);
    await expect(publishDraft(db, b.id, draftA.id)).rejects.toBeInstanceOf(StaleDraftError);
    expect(db.versions).toHaveLength(2);
    for (const v of db.versions) {
      expect(v.publishedAt).toBeNull();
      expect(v.schema).toEqual(EMPTY_SCHEMA);
    }
  });

  it("onglet périmé : n'écrase ni ne publie le brouillon successeur", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    // Onglet 1 et onglet 2 ouverts sur le brouillon v1.
    const staleDraft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, staleDraft.id, schemaV1);
    // Onglet 2 publie la v1, puis ouvre et édite le brouillon v2.
    await publishDraft(db, form.id, staleDraft.id);
    const successor = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, successor.id, schemaV2);

    // Onglet 1, resté sur la v1, enregistre puis publie : refusé, rien n'est touché.
    const staleSchema = { display: "form", components: [{ type: "email", key: "ancien" }] };
    await expect(saveDraftSchema(db, form.id, staleDraft.id, staleSchema)).rejects.toBeInstanceOf(StaleDraftError);
    await expect(publishDraft(db, form.id, staleDraft.id)).rejects.toBeInstanceOf(StaleDraftError);
    const current = db.versions.find((v) => v.id === successor.id);
    expect(current?.schema).toEqual(schemaV2);
    expect(current?.publishedAt).toBeNull();
    expect(db.versions.find((v) => v.id === staleDraft.id)?.schema).toEqual(schemaV1);
  });

  it("rollback : si le passage en « publié » échoue, la version n'est pas figée et la relance aboutit", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft.id, schemaV1);

    db.failures.formUpdate = true;
    await expect(publishDraft(db, form.id, draft.id)).rejects.toThrow("panne simulée");
    // Rien n'a été écrit : toujours un brouillon modifiable, formulaire non publié.
    expect(db.versions[0].publishedAt).toBeNull();
    expect(db.forms[0].status).toBe("DRAFT");
    await saveDraftSchema(db, form.id, draft.id, schemaV2);

    db.failures.formUpdate = false;
    const published = await publishDraft(db, form.id, draft.id);
    expect(published.version).toBe(1);
    expect(db.versions[0].publishedAt).toBeInstanceOf(Date);
    expect(db.versions[0].schema).toEqual(schemaV2);
    expect(db.forms[0].status).toBe("PUBLISHED");
  });

  it("repart d'une copie de la version publiée pour la version suivante", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft1 = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft1.id, schemaV1);
    await publishDraft(db, form.id, draft1.id);

    const draft2 = await ensureDraft(db, form.id);
    expect(draft2.version).toBe(2);
    expect(draft2.schema).toEqual(schemaV1); // copie, pas la version publiée elle-même
    await saveDraftSchema(db, form.id, draft2.id, schemaV2);
    await publishDraft(db, form.id, draft2.id);

    // La v1 est restée figée avec son schéma d'origine.
    expect(db.versions.find((v) => v.version === 1)?.schema).toEqual(schemaV1);
    expect(db.versions.find((v) => v.version === 2)?.schema).toEqual(schemaV2);
    expect(db.versions.every((v) => v.publishedAt !== null)).toBe(true);
  });

  it("publie le brouillon au-dessus d'une version publiée entre-temps par script", async () => {
    const db = fakeDb();
    await publishSchema(db, { slug: "contact", title: "Contact" }, schemaV1); // v1
    const form = db.forms[0] as { id: string };
    const draft = await ensureDraft(db, form.id); // v2, brouillon
    expect(draft.version).toBe(2);
    await publishSchema(db, { slug: "contact", title: "Contact" }, schemaV1, undefined, undefined, true); // v3, script
    await saveDraftSchema(db, form.id, draft.id, schemaV2);

    const published = await publishDraft(db, form.id, draft.id);
    expect(published.version).toBe(4); // sinon la v3 resterait la version servie
    const latest = [...db.versions].sort((a, b) => (b.version as number) - (a.version as number))[0];
    expect(latest.schema).toEqual(schemaV2);
    expect(db.versions.find((v) => v.version === 3)?.schema).toEqual(schemaV1);
  });
});

describe("publishSchema (import/publish par script)", () => {
  it("crée le formulaire au premier appel, en version publiée", async () => {
    const db = fakeDb();
    const { form, version, created } = await publishSchema(
      db,
      { slug: "contact-exemple", title: "Contact Exemple", webhookUrl: "https://n8n.example/hook", legacyFormId: "200000000000001" },
      schemaV1,
    );
    expect(created).toBe(true);
    expect(form.status).toBe("PUBLISHED");
    expect(form.payloadFormat).toBe("JOTFORM_COMPAT");
    expect(version.version).toBe(1);
    expect(version.publishedAt).toBeInstanceOf(Date);
  });

  it("dépose un brouillon à la demande : statut DRAFT, version non publiée, compat Jotform", async () => {
    const db = fakeDb();
    const { form, version, created } = await publishSchema(
      db,
      { slug: "exemple-draft", title: "Exemple brouillon", legacyFormId: "200000000000001", draft: true },
      schemaV1,
    );
    expect(created).toBe(true);
    expect(form.status).toBe("DRAFT");
    expect(form.payloadFormat).toBe("JOTFORM_COMPAT");
    expect(version.publishedAt).toBeNull();
    expect(db.versions).toHaveLength(1);
  });

  it("un second appel en brouillon remplace le brouillon courant, sans nouvelle version", async () => {
    const db = fakeDb();
    const first = await publishSchema(db, { slug: "exemple-draft", title: "v1", draft: true }, schemaV1);
    const { form, version } = await publishSchema(db, { slug: "exemple-draft", title: "v2", draft: true }, schemaV2);
    expect(form.status).toBe("DRAFT");
    expect(db.forms).toHaveLength(1);
    expect(db.versions).toHaveLength(1);
    expect(version.id).toBe(first.version.id);
    expect(version.publishedAt).toBeNull();
    expect((version.schema as typeof schemaV2).display).toBe("wizard");
  });

  it("ne touche pas les réglages non fournis lors d'une republication (pas d'écrasement implicite)", async () => {
    const db = fakeDb();
    await publishSchema(
      db,
      { slug: "contact-exemple", title: "Contact Exemple", webhookUrl: "https://n8n.example/hook", legacyFormId: "200000000000001" },
      schemaV1,
    );
    // Republication sans --webhook ni --jotform-compat : webhook, format et formID conservés.
    const { form, version, created } = await publishSchema(db, { slug: "contact-exemple", title: "Contact Exemple v2" }, schemaV2, undefined, undefined, true);
    expect(created).toBe(false);
    expect(form.title).toBe("Contact Exemple v2");
    expect(form.webhookUrl).toBe("https://n8n.example/hook");
    expect(form.payloadFormat).toBe("JOTFORM_COMPAT");
    expect(form.legacyFormId).toBe("200000000000001");
    // Chaque publication est une nouvelle FormVersion ; la première reste figée.
    expect(version.version).toBe(2);
    expect(db.versions.find((v) => v.version === 1)?.schema).toEqual(schemaV1);
  });

  it("met à jour un réglage uniquement quand il est explicitement fourni", async () => {
    const db = fakeDb();
    await publishSchema(db, { slug: "s", title: "S", webhookUrl: "https://a" }, schemaV1);
    const { form } = await publishSchema(db, { slug: "s", title: "S", webhookUrl: "https://b" }, schemaV1, undefined, undefined, true);
    expect(form.webhookUrl).toBe("https://b");
  });

  it("refuse un slug existant sans autorisation explicite", async () => {
    const db = fakeDb();
    await publishSchema(db, { slug: "s", title: "S" }, schemaV1);
    await expect(publishSchema(db, { slug: "s", title: "S bis" }, schemaV2)).rejects.toThrow("--force");
    expect(db.versions).toHaveLength(1);
  });

  it("refuse un schéma invalide avant toute écriture", async () => {
    const db = fakeDb();
    await expect(publishSchema(db, { slug: "s", title: "S" }, { display: "form" })).rejects.toBeInstanceOf(
      InvalidSchemaError,
    );
    expect(db.forms).toHaveLength(0);
  });

  it("pose fermeture/limite/message sur Form sans créer de version supplémentaire (réglages, pas une FormVersion)", async () => {
    const db = fakeDb();
    const { form, version, created } = await publishSchema(
      db,
      { slug: "s", title: "S", closeAt: new Date("2026-12-24T18:00:00Z"), maxSubmissions: 5, closedMessage: "Fermé." },
      schemaV1,
    );
    expect(created).toBe(true);
    expect(form.closeAt).toEqual(new Date("2026-12-24T18:00:00Z"));
    expect(form.maxSubmissions).toBe(5);
    expect(form.closedMessage).toBe("Fermé.");
    // Une seule FormVersion : celle de la publication. Les réglages ne créent jamais de version.
    expect(db.versions).toHaveLength(1);
    expect(version.version).toBe(1);
  });

  it("conserve les réglages de fermeture non fournis lors d'une republication (pas d'écrasement implicite)", async () => {
    const db = fakeDb();
    await publishSchema(db, { slug: "s", title: "S", maxSubmissions: 5, closedMessage: "Fermé." }, schemaV1);
    const { form } = await publishSchema(db, { slug: "s", title: "S v2" }, schemaV2, undefined, undefined, true);
    expect(form.maxSubmissions).toBe(5);
    expect(form.closedMessage).toBe("Fermé.");
  });
});

describe("normalisation du libellé d'envoi (B2)", () => {
  const schemaSubmit = {
    display: "form",
    components: [
      { type: "button", action: "submit", label: "Submit", key: "submit" },
      { type: "textfield", key: "nom", input: true },
    ],
  };
  const labelDe = (schema: unknown) => (schema as { components: Array<{ label: string }> }).components[0].label;

  it("ensureDraft normalise la copie reprise d'une version encore stockée avec « Submit »", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    // Version historique figée portant encore « Submit » (jamais réenregistrée).
    await db.formVersion.create({
      data: { formId: form.id, workspaceId: null, version: 1, schema: schemaSubmit, publishedAt: new Date() },
    });
    const draft = await ensureDraft(db, form.id);
    expect(labelDe(draft.schema)).toBe("Envoyer");
  });

  it("publishDraft normalise le brouillon hérité avant de figer la version", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    // Brouillon hérité portant « Submit », jamais réenregistré.
    await db.formVersion.create({
      data: { formId: form.id, workspaceId: null, version: 1, schema: schemaSubmit, publishedAt: null },
    });
    const draft = (await db.formVersion.findFirst({ where: { formId: form.id, publishedAt: null } })) as { id: string };
    const published = await publishDraft(db, form.id, draft.id);
    expect(labelDe(published.schema)).toBe("Envoyer");
    expect(labelDe(db.versions[0].schema)).toBe("Envoyer");
  });
});

describe("épinglage des widgets à la publication (ADR 0002)", () => {
  it("publishDraft épingle le widget sur la version courante, sans muter le brouillon saisi", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft.id, schemaCarte);
    expect(pinDe(schemaCarte)).toBeUndefined(); // le brouillon saisi ne porte aucune référence

    const published = await publishDraft(db, form.id, draft.id, undefined, registreCarteV1);
    expect(pinDe(published.schema)).toEqual({ id: "hbox.carte", version: "1.0.0" });
    expect(pinDe(db.versions[0].schema)).toEqual({ id: "hbox.carte", version: "1.0.0" });
    expect(pinDe(schemaCarte)).toBeUndefined(); // l'original n'a pas été muté (copie, jamais en place)
  });

  it("une version publiée garde sa référence après une mise à jour du registre ; la publication admin suivante adopte la version courante", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "contact", title: "Contact" } });
    const draft1 = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft1.id, schemaCarte);
    await publishDraft(db, form.id, draft1.id, undefined, registreCarteV1); // v1 figée en 1.0.0

    // Le registre s'enrichit d'une 1.1.0 : une nouvelle publication admin adopte la version courante.
    const draft2 = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft2.id, schemaCarte);
    await publishDraft(db, form.id, draft2.id, undefined, registreCarteV2);

    expect(pinDe(db.versions.find((v) => v.version === 1)?.schema)).toEqual({ id: "hbox.carte", version: "1.0.0" });
    expect(pinDe(db.versions.find((v) => v.version === 2)?.schema)).toEqual({ id: "hbox.carte", version: "1.1.0" });
  });

  it("publishSchema (script/import) épingle aussi, et republier remplace la référence par la version courante", async () => {
    const db = fakeDb();
    const { version: v1 } = await publishSchema(db, { slug: "contact-exemple", title: "Exemple" }, schemaCarte, undefined, registreCarteV1);
    expect(pinDe(v1.schema)).toEqual({ id: "hbox.carte", version: "1.0.0" });

    // Registre mis à jour, republication par script : la référence copiée est remplacée.
    const { version: v2 } = await publishSchema(db, { slug: "contact-exemple", title: "Exemple" }, schemaCarte, undefined, registreCarteV2, true);
    expect(pinDe(v2.schema)).toEqual({ id: "hbox.carte", version: "1.1.0" });
    expect(pinDe(db.versions.find((v) => v.version === 1)?.schema)).toEqual({ id: "hbox.carte", version: "1.0.0" });
  });
});

describe("code exécutable en mode saas", () => {
  // Charge inoffensive : du code qui ne fait que poser une valeur, et le JSONLogic `_invoke` qui
  // mène au constructeur Function (voir schema-code.test.ts).
  const coded = { display: "form", components: [{ type: "textfield", key: "a", input: true, validate: { custom: "valid = true" } }] };
  const logic = { _invoke: [{ _invoke: [{ var: "" }, "constructor.constructor", "return true"] }, "call"] };
  const codedLogic = { display: "form", components: [{ type: "textfield", key: "a", input: true, calculateServer: true, calculateValue: logic }] };

  it("saveDraftSchema refuse tout code en saas, y compris JSONLogic _invoke, et n'écrit rien", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "zztest-saas", title: "ZZTEST" } });
    const draft = await ensureDraft(db, form.id);
    await expect(saveDraftSchema(db, form.id, draft.id, coded, "saas")).rejects.toBeInstanceOf(SaasSchemaCodeError);
    await expect(saveDraftSchema(db, form.id, draft.id, codedLogic, "saas")).rejects.toBeInstanceOf(SaasSchemaCodeError);
    expect(db.versions[0].schema).toEqual(EMPTY_SCHEMA);
    // En self-hosted (défaut), le même schéma passe : comportement inchangé.
    await expect(saveDraftSchema(db, form.id, draft.id, coded)).resolves.toBeUndefined();
  });

  it("publishDraft ne publie jamais un brouillon qui porte du code en saas (version déjà en base)", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "zztest-saas2", title: "ZZTEST" } });
    const draft = await ensureDraft(db, form.id);
    await saveDraftSchema(db, form.id, draft.id, coded); // posé en self-hosted, avant la garde
    await expect(publishDraft(db, form.id, draft.id, undefined, undefined, "saas")).rejects.toBeInstanceOf(SaasSchemaCodeError);
    expect(db.versions[0].publishedAt).toBeNull();
    expect(db.forms[0].status).toBe("DRAFT");
    // En self-hosted, la publication passe.
    await expect(publishDraft(db, form.id, draft.id)).resolves.toMatchObject({ publishedAt: expect.any(Date) });
  });

  it("publishSchema (import) refuse un schéma qui porte du code en saas, avant toute écriture", async () => {
    const db = fakeDb();
    await expect(
      publishSchema(db, { slug: "zztest-import", title: "ZZTEST" }, codedLogic, undefined, undefined, false, "saas"),
    ).rejects.toBeInstanceOf(SaasSchemaCodeError);
    expect(db.forms).toHaveLength(0);
    expect(db.versions).toHaveLength(0);
    // En self-hosted (défaut), l'import passe.
    await expect(publishSchema(db, { slug: "zztest-import", title: "ZZTEST" }, codedLogic)).resolves.toMatchObject({ created: true });
  });

  it("en saas, un schéma sans code s'enregistre et se publie normalement", async () => {
    const db = fakeDb();
    const form = await db.form.create({ data: { slug: "zztest-saas3", title: "ZZTEST" } });
    const draft = await ensureDraft(db, form.id);
    await expect(saveDraftSchema(db, form.id, draft.id, schemaV1, "saas")).resolves.toBeUndefined();
    await expect(publishDraft(db, form.id, draft.id, undefined, undefined, "saas")).resolves.toMatchObject({ publishedAt: expect.any(Date) });
  });
});
