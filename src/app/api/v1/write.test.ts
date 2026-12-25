import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/api-keys";
import { scopedArgs } from "@/lib/tenant/scope";
import { DEFAULT_WORKSPACE_ID, type TenantContext } from "@/lib/tenant/types";

// Routes de gestion de l'API : authentification, commandes et cloisonnement réels ; seule la base est
// remplacée par des tables en mémoire. `tenantDb` y applique le vrai `scopedArgs` et annule tout si le
// rappel échoue, comme une transaction. Données ZZTEST.
type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({
  mode: "self-hosted" as "self-hosted" | "saas",
  tables: {} as Record<string, Record<string, unknown>[]>,
  seq: 0,
}));

vi.mock("@/lib/mode", async (original) => ({ ...(await original<object>()), getMode: () => state.mode }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/db", () => ({
  db: {
    // resolve_api_key(préfixe) : la seule requête brute hors espace de ce chemin.
    $queryRaw: async (_sql: unknown, prefix: string) => state.tables.ApiKey.filter((key) => key.prefix === prefix),
    workspace: { findUnique: async ({ where }: { where: Row }) => state.tables.Workspace.find((w) => w.slug === where.slug) ?? null },
  },
}));

function matches(model: string, row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (model === "Delivery" && key === "submission") {
      const form = (expected as { form: { slug: string } }).form;
      return (row.submission as { form: { slug: string } }).form.slug === form.slug;
    }
    if (expected && typeof expected === "object" && "not" in expected) return row[key] !== (expected as { not: unknown }).not;
    return row[key] === expected;
  });
}

function apply(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value && typeof value === "object" && "increment" in value) row[key] = (row[key] as number) + (value as { increment: number }).increment;
    else if (value && typeof value === "object" && "push" in value) row[key] = [...(row[key] as unknown[]), (value as { push: unknown }).push];
    else row[key] = value;
  }
  row.updatedAt = new Date();
}

const DEFAULTS: Record<string, Row> = {
  Form: { status: "DRAFT", crmMapping: null, crmMappingRevision: 0 },
  FormVersion: { publishedAt: null },
};
const UNIQUE: Record<string, string[]> = { Form: ["workspaceId", "slug"], FormVersion: ["formId", "version"] };

function fakeDb(ctx: TenantContext) {
  const model = (name: string) => {
    const rows = () => state.tables[name];
    const run = (operation: string, args: Row, action: (args: Row) => unknown) => {
      scopedArgs(name, operation, args, ctx);
      return action(args);
    };
    const find = (args: Row) => {
      let found = rows().filter((row) => matches(name, row, args.where as Row));
      const order = args.orderBy as { version?: string } | undefined;
      if (order?.version) found = [...found].sort((a, b) => (b.version as number) - (a.version as number));
      return found;
    };
    const first = async (args: Row) => run("findFirst", args, (scoped) => {
      const row = find(scoped)[0];
      if (!row || !args.include) return row ?? null;
      // Seule inclusion de ces routes : getPublishedForm (dernière version publiée).
      const published = state.tables.FormVersion.filter((v) => v.formId === row.id && v.publishedAt !== null);
      return { ...row, versions: published.sort((a, b) => (b.version as number) - (a.version as number)).slice(0, 1) };
    });
    return {
      findFirst: first,
      findUnique: first,
      findUniqueOrThrow: async (args: Row) => {
        const row = await first(args);
        if (!row) throw new Error("P2025");
        return row;
      },
      findMany: async (args: Row) => run("findMany", args, find),
      count: async (args: Row) => run("count", args, (scoped) => find(scoped).length),
      create: async (args: Row) => run("create", args, ({ data }) => {
        const row: Row = { id: `${name}-${++state.seq}`, updatedAt: new Date(), ...DEFAULTS[name], ...(data as Row) };
        const unique = UNIQUE[name];
        if (unique && rows().some((other) => unique.every((key) => other[key] === row[key]))) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        rows().push(row);
        return row;
      }),
      update: async (args: Row) => run("update", args, (scoped) => {
        const row = find(scoped)[0];
        if (!row) throw Object.assign(new Error("not found"), { code: "P2025" });
        apply(row, scoped.data as Row);
        return row;
      }),
      updateMany: async (args: Row) => run("updateMany", args, (scoped) => {
        const found = find(scoped);
        for (const row of found) apply(row, scoped.data as Row);
        return { count: found.length };
      }),
    };
  };
  const db = {
    form: model("Form"),
    formVersion: model("FormVersion"),
    delivery: model("Delivery"),
    auditLog: model("AuditLog"),
    apiKey: model("ApiKey"),
    workspace: { findUniqueOrThrow: async ({ where }: { where: Row }) => state.tables.Workspace.find((w) => w.id === where.id) },
    $executeRaw: async () => 1,
    // Comptage du quota « forms » (les autres requêtes brutes ne sont que des verrous).
    $queryRaw: async () => [{ n: state.tables.Form.filter((f) => f.workspaceId === ctx.workspaceId && f.status !== "ARCHIVED").length }],
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return db;
}

vi.mock("@/lib/tenant/db", () => ({
  tenantDb: async (ctx: TenantContext, fn: (db: unknown) => Promise<unknown>) => {
    const before = structuredClone(state.tables);
    try {
      return await fn(fakeDb(ctx));
    } catch (error) {
      state.tables = before;
      throw error;
    }
  },
}));

const forms = await import("./forms/route");
const form = await import("./forms/[slug]/route");
const draft = await import("./forms/[slug]/draft/route");
const publish = await import("./forms/[slug]/publish/route");
const unpublish = await import("./forms/[slug]/unpublish/route");
const restore = await import("./forms/[slug]/restore/route");
const mapping = await import("./forms/[slug]/mapping/route");
const deliveries = await import("./deliveries/route");
const retry = await import("./deliveries/[id]/retry/route");
const { WRITE_LIMIT_PER_MINUTE, MAX_WRITE_BODY_BYTES } = await import("./write");

const READ = ["forms:read", "submissions:read"];
const ALL = [...READ, "forms:write", "forms:publish", "deliveries:retry"];
const HOST = { a: "zztest-a.trameforms.example", b: "zztest-b.trameforms.example" };
const NOTICE = { controllerName: "ZZTEST SARL", privacyNotice: "Notice ZZTEST", privacyPolicyUrl: null };

function addKey(workspaceId: string, scopes: string[]): string {
  const { secret, prefix, hash } = generateApiKey();
  state.tables.ApiKey.push({ id: `key-${prefix}`, workspaceId, prefix, hash, scopes, revokedAt: null, expiresAt: null, lastUsedAt: new Date() });
  return secret;
}

function request(key: string, body?: unknown, options: { host?: string; url?: string } = {}) {
  const raw = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  return new NextRequest(options.url ?? "https://zztest.example/api/v1/x", {
    method: raw === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${key}`, host: options.host ?? HOST.a },
    body: raw,
  });
}
const at = (slug: string) => ({ params: Promise.resolve({ slug }) });
const byId = (id: string) => ({ params: Promise.resolve({ id }) });
const read = async (res: Response) => ({ status: res.status, ...(await res.json()) });

const question = (key: string, extra: Row = {}) => ({ type: "textfield", key, label: key, input: true, ...extra });
const schemaOf = (...components: Row[]) => ({ display: "form", components });

const audits = () => state.tables.AuditLog.map((entry) => `${entry.actorType}:${entry.action}`);
const versions = () => state.tables.FormVersion;

let key: string;
beforeEach(() => {
  state.mode = "self-hosted";
  state.tables = {
    Workspace: [
      { id: DEFAULT_WORKSPACE_ID, slug: "zztest-a", status: "ACTIVE", planCode: "self-hosted", ...NOTICE },
      { id: "ws-b", slug: "zztest-b", status: "ACTIVE", planCode: "demo-free", ...NOTICE },
    ],
    ApiKey: [], Form: [], FormVersion: [], Delivery: [], AuditLog: [],
  };
  key = addKey(DEFAULT_WORKSPACE_ID, ALL);
});

async function createPublished(slug = "zztest-contact") {
  const created = await read(await forms.POST(request(key, { title: "ZZTEST Contact", slug, schema: schemaOf(question("nom")) })));
  expect(created.status).toBe(201);
  const published = await read(await publish.POST(request(key, { draftId: created.data.draft.id }), at(slug)));
  expect(published.status).toBe(200);
  return created.data.draft.id as string;
}

describe("droit d'écriture distinct", () => {
  const calls: [string, string, (k: string) => Promise<Response>][] = [
    ["créer", "forms:write", (k) => forms.POST(request(k, { title: "ZZTEST" }))],
    ["renommer", "forms:write", (k) => form.PATCH(request(k, { title: "ZZTEST" }), at("zztest-contact"))],
    ["lister les brouillons", "forms:write", (k) => forms.GET(request(k, undefined, { url: "https://zztest.example/api/v1/forms?status=all" }))],
    ["lire le brouillon", "forms:write", (k) => draft.GET(request(k), at("zztest-contact"))],
    ["écrire le brouillon", "forms:write", (k) => draft.PUT(request(k, { schema: schemaOf() }), at("zztest-contact"))],
    ["lire le mapping", "forms:write", (k) => mapping.GET(request(k), at("zztest-contact"))],
    ["régler le mapping", "forms:write", (k) => mapping.PUT(request(k, { mapping: null }), at("zztest-contact"))],
    ["publier", "forms:publish", (k) => publish.POST(request(k, { draftId: "x" }), at("zztest-contact"))],
    ["dépublier", "forms:publish", (k) => unpublish.POST(request(k, {}), at("zztest-contact"))],
    ["remettre en ligne", "forms:publish", (k) => restore.POST(request(k, {}), at("zztest-contact"))],
    ["lister les transmissions", "deliveries:retry", (k) => deliveries.GET(request(k))],
    ["relancer", "deliveries:retry", (k) => retry.POST(request(k, {}), byId("d1"))],
  ];

  it.each(calls)("%s : refusé à une clé de lecture et sans %s", async (_name, scope, call) => {
    await createPublished();
    const before = structuredClone({ forms: state.tables.Form, versions: versions() });
    for (const scopes of [READ, ALL.filter((s) => s !== scope)]) {
      const res = await read(await call(addKey(DEFAULT_WORKSPACE_ID, scopes)));
      expect(res).toEqual({ status: 403, error: "Portée insuffisante." });
    }
    expect({ forms: state.tables.Form, versions: versions() }).toEqual(before);
    expect(audits()).toContain("api_key:api_key.auth_denied");
  });

  it("une clé de lecture lit toujours les formulaires publiés, et eux seuls", async () => {
    await createPublished();
    await forms.POST(request(key, { title: "ZZTEST brouillon" }));
    const res = await read(await forms.GET(request(addKey(DEFAULT_WORKSPACE_ID, READ))));
    expect(res.data.map((f: Row) => f.slug)).toEqual(["zztest-contact"]);
    expect(Object.keys(res.data[0]).sort()).toEqual(["slug", "title", "updatedAt"]);
  });
});

describe("création", () => {
  it("crée un brouillon jamais en ligne, trace la clé par son préfixe", async () => {
    const res = await read(await forms.POST(request(key, { title: " ZZTEST Été ", schema: schemaOf(question("nom")) })));
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ slug: "zztest-ete", title: "ZZTEST Été", status: "draft", publicPath: null, draft: { version: 1 } });
    expect(versions()).toMatchObject([{ version: 1, publishedAt: null, workspaceId: DEFAULT_WORKSPACE_ID }]);
    expect((await form.GET(request(key), at("zztest-ete"))).status).toBe(404);
    expect(state.tables.AuditLog).toMatchObject([
      { actorType: "api_key", actorId: key.slice(4, 12), action: "form.create", targetId: state.tables.Form[0].id },
    ]);
    expect(JSON.stringify(state.tables.AuditLog)).not.toContain(key);
  });

  it("lien déjà pris : 409, le formulaire existant est intact", async () => {
    await createPublished();
    const before = structuredClone({ forms: state.tables.Form, versions: versions() });
    const res = await read(await forms.POST(request(key, { title: "ZZTEST Autre", slug: "zztest-contact", schema: schemaOf(question("autre")) })));
    expect(res).toMatchObject({ status: 409, code: "slug_taken" });
    expect({ forms: state.tables.Form, versions: versions() }).toEqual(before);
  });

  it("sans lien demandé, en propose un libre", async () => {
    await createPublished("zztest-contact");
    const res = await read(await forms.POST(request(key, { title: "ZZTEST Contact" })));
    expect(res.data.slug).toBe("zztest-contact-2");
  });

  it.each([
    [{ title: "Z" }, 422, "invalid_title"],
    [{}, 400, "invalid_field"],
    [{ title: 12 }, 400, "invalid_field"],
    [{ title: "ZZTEST", slug: "Pas Valide" }, 422, "invalid_slug"],
    [{ title: "ZZTEST", schema: { display: "pdf", components: [] } }, 422, "invalid_schema"],
    [{ title: "ZZTEST", schema: "texte" }, 422, "invalid_schema"],
    [{ title: "ZZTEST", status: "PUBLISHED" }, 400, "unknown_field"],
    ["{pas du json", 400, "invalid_json"],
    ["[]", 400, "invalid_json"],
  ])("corps refusé %j → %i %s, rien n'est créé", async (body, status, code) => {
    expect(await read(await forms.POST(request(key, body)))).toMatchObject({ status, code });
    expect(state.tables.Form).toEqual([]);
    expect(state.tables.AuditLog).toEqual([]);
  });

  it("corps trop gros : 413", async () => {
    const res = await forms.POST(request(key, { title: "ZZTEST", slug: "x".repeat(MAX_WRITE_BODY_BYTES) }));
    expect(res.status).toBe(413);
  });
});

describe("brouillon et publication", () => {
  it("modifier un formulaire publié crée une nouvelle version, l'ancienne reste figée", async () => {
    const firstId = await createPublished();
    const v1 = structuredClone(versions()[0]);

    const saved = await read(await draft.PUT(request(key, { schema: schemaOf(question("nom"), question("ville")) }), at("zztest-contact")));
    expect(saved).toMatchObject({ status: 200, data: { status: "published", draft: { version: 2 } } });
    expect(saved.data.draft.id).not.toBe(firstId);
    // Tant que rien n'est publié, la page sert encore la version 1.
    expect((await read(await form.GET(request(key), at("zztest-contact")))).data.version).toBe(1);

    const published = await read(await publish.POST(request(key, { draftId: saved.data.draft.id }), at("zztest-contact")));
    expect(published.data).toMatchObject({ version: 2, status: "published", publicPath: "/f/zztest-contact" });
    expect(versions()[0]).toEqual(v1);
    expect(versions()).toHaveLength(2);
    expect(audits()).toEqual(["api_key:form.create", "api_key:form.publish", "api_key:form.draft_save", "api_key:form.publish"]);
  });

  it("n'écrase pas un brouillon ouvert sans son draftId", async () => {
    await createPublished();
    const first = await read(await draft.PUT(request(key, { schema: schemaOf(question("a")) }), at("zztest-contact")));
    const blind = await read(await draft.PUT(request(key, { schema: schemaOf(question("b")) }), at("zztest-contact")));
    expect(blind).toMatchObject({ status: 409, code: "draft_id_required" });

    const current = await read(await draft.GET(request(key), at("zztest-contact")));
    expect(current.data.draft).toEqual(first.data.draft);
    expect(current.data.published.version).toBe(1);
    const ok = await draft.PUT(request(key, { schema: schemaOf(question("b")), draftId: current.data.draft.id }), at("zztest-contact"));
    expect(ok.status).toBe(200);
  });

  it("une version publiée ne se réécrit ni ne se republie par son identifiant", async () => {
    const publishedId = await createPublished();
    const before = structuredClone(versions());
    expect(await read(await draft.PUT(request(key, { schema: schemaOf(question("x")), draftId: publishedId }), at("zztest-contact")))).toMatchObject({
      status: 409,
      code: "stale_draft",
    });
    expect(await read(await publish.POST(request(key, { draftId: publishedId }), at("zztest-contact")))).toMatchObject({ status: 409, code: "stale_draft" });
    expect(versions()).toEqual(before);
  });

  it("refuse de publier un formulaire vide ou sans draftId", async () => {
    const created = await read(await forms.POST(request(key, { title: "ZZTEST vide", slug: "zztest-vide" })));
    expect(await read(await publish.POST(request(key, { draftId: created.data.draft.id }), at("zztest-vide")))).toMatchObject({ status: 422, code: "empty_form" });
    expect(await read(await publish.POST(request(key, {}), at("zztest-vide")))).toMatchObject({ status: 400, code: "invalid_field" });
    expect(state.tables.Form[0].status).toBe("DRAFT");
  });

  it("dépublie puis remet en ligne la même version", async () => {
    await createPublished();
    expect((await read(await unpublish.POST(request(key, {}), at("zztest-contact")))).data).toMatchObject({ status: "archived", publicPath: null });
    expect((await form.GET(request(key), at("zztest-contact"))).status).toBe(404);
    expect((await unpublish.POST(request(key, {}), at("zztest-contact"))).status).toBe(200);

    expect((await read(await restore.POST(request(key, {}), at("zztest-contact")))).data.status).toBe("published");
    expect((await read(await form.GET(request(key), at("zztest-contact")))).data.version).toBe(1);
    expect(versions()).toHaveLength(1);
    // Le second « unpublish » n'a rien changé : il n'est pas tracé.
    expect(audits().filter((entry) => entry === "api_key:form.unpublish")).toHaveLength(1);
  });

  it("dépublier un brouillon : 409", async () => {
    await forms.POST(request(key, { title: "ZZTEST", slug: "zztest-b" }));
    expect(await read(await unpublish.POST(request(key, {}), at("zztest-b")))).toMatchObject({ status: 409, code: "not_published" });
  });

  it("renomme sans changer le lien ni créer de version", async () => {
    await createPublished();
    const res = await read(await form.PATCH(request(key, { title: "ZZTEST Nouveau" }), at("zztest-contact")));
    expect(res.data).toMatchObject({ slug: "zztest-contact", title: "ZZTEST Nouveau", status: "published" });
    expect(versions()).toHaveLength(1);
    expect(await read(await form.PATCH(request(key, { slug: "autre" }), at("zztest-contact")))).toMatchObject({ status: 400, code: "unknown_field" });
  });
});

describe("code exécutable dans un schéma", () => {
  const code = { validate: { custom: "valid = process.env.SECRET" } };

  it("refusé à la création et à la modification", async () => {
    expect(await read(await forms.POST(request(key, { title: "ZZTEST", schema: schemaOf(question("a", code)) })))).toMatchObject({
      status: 422,
      code: "code_not_allowed",
    });
    expect(state.tables.Form).toEqual([]);
    await createPublished();
    expect(await read(await draft.PUT(request(key, { schema: schemaOf(question("a", code)) }), at("zztest-contact")))).toMatchObject({ code: "code_not_allowed" });
    // Le brouillon ouvert pour l'occasion est annulé avec le reste.
    expect(versions()).toHaveLength(1);
  });

  // JSONLogic atteint `Function` par l'opérateur `_invoke` : un objet est du code, comme un texte.
  const logic = { _invoke: [{ _invoke: [{ var: "" }, "constructor.constructor", "return process.env"] }, "call"] };

  it.each<[string, Row]>([
    ["validate.json", { validate: { json: logic } }],
    ["validate.custom", { validate: { custom: logic } }],
    ["conditional.json", { conditional: { json: logic } }],
    ["calculateValue", { calculateServer: true, calculateValue: logic }],
    ["customDefaultValue", { customDefaultValue: logic }],
    ["data.custom", { type: "select", dataSrc: "custom", data: { custom: logic } }],
  ])("JSONLogic sous %s : refusé à la création et à la modification", async (_name, extra) => {
    const schema = schemaOf(question("a", extra));
    expect(await read(await forms.POST(request(key, { title: "ZZTEST", schema })))).toMatchObject({ status: 422, code: "code_not_allowed" });
    expect(state.tables.Form).toEqual([]);
    await createPublished();
    expect(await read(await draft.PUT(request(key, { schema }), at("zztest-contact")))).toMatchObject({ status: 422, code: "code_not_allowed" });
    expect(versions()).toHaveLength(1);
  });

  it.each<[string, Row]>([
    ["texte", code],
    ["JSONLogic", { validate: { json: { "==": [{ var: "data.a" }, "x"] } } }],
  ])("celui posé depuis l'éditeur (%s) est conservé quand l'API modifie le reste", async (_name, extra) => {
    await createPublished();
    versions()[0].schema = schemaOf(question("a", extra));
    const kept = await draft.PUT(request(key, { schema: schemaOf(question("a", extra), question("b")) }), at("zztest-contact"));
    expect(kept.status).toBe(200);
  });

  it("en saas, le code posé depuis l'éditeur (y compris _invoke) n'est plus conservé par l'API", async () => {
    // Version en base portant du code, posée « depuis l'éditeur » en self-hosted (avant la garde).
    await createPublished();
    versions()[0].schema = schemaOf(question("a", { validate: { json: logic } }));
    state.mode = "saas";
    vi.stubEnv("TRAMEFORMS_ROOT_DOMAIN", "trameforms.example");
    state.tables.Workspace[0].planCode = "demo-pro";
    // L'API modifie le reste en gardant le code : refusé en saas (conservé en self-hosted, test
    // au-dessus — la mécanique de détection ne dépend pas de la charge).
    expect(
      await read(await draft.PUT(request(key, { schema: schemaOf(question("a", { validate: { json: logic } }), question("b")) }), at("zztest-contact"))),
    ).toMatchObject({ status: 422, code: "code_not_allowed" });
    // Le brouillon ouvert pour l'occasion est annulé avec le reste.
    expect(versions()).toHaveLength(1);
  });

  it("en saas, publier un brouillon qui porte du code ou remettre en ligne une version codée est refusé", async () => {
    state.mode = "self-hosted";
    // Brouillon portant du code, posé « depuis l'éditeur ».
    const created = await read(await forms.POST(request(key, { title: "ZZTEST Codé", slug: "zztest-code", schema: schemaOf(question("a")) })));
    expect(created.status).toBe(201);
    versions()[0].schema = schemaOf(question("a", code));
    // Version publiée portant du code, puis archivée.
    await createPublished();
    versions()[1].schema = schemaOf(question("a", code));
    await unpublish.POST(request(key, {}), at("zztest-contact"));
    state.mode = "saas";
    vi.stubEnv("TRAMEFORMS_ROOT_DOMAIN", "trameforms.example");
    state.tables.Workspace[0].planCode = "demo-pro";
    expect(await read(await publish.POST(request(key, { draftId: created.data.draft.id }), at("zztest-code")))).toMatchObject({
      status: 422,
      code: "code_not_allowed",
    });
    expect(state.tables.Form[0].status).toBe("DRAFT");
    expect(versions()[0].publishedAt).toBeNull();
    expect(await read(await restore.POST(request(key, {}), at("zztest-contact")))).toMatchObject({ status: 422, code: "code_not_allowed" });
    expect(state.tables.Form[1].status).toBe("ARCHIVED");
  });

  it("en saas, un formulaire sans code se crée, se publie et se remet en ligne normalement", async () => {
    state.mode = "saas";
    vi.stubEnv("TRAMEFORMS_ROOT_DOMAIN", "trameforms.example");
    state.tables.Workspace[0].planCode = "demo-pro";
    await createPublished();
    await unpublish.POST(request(key, {}), at("zztest-contact"));
    expect(await read(await restore.POST(request(key, {}), at("zztest-contact")))).toMatchObject({ status: 200 });
    expect(state.tables.Form[0].status).toBe("PUBLISHED");
  });
});

describe("mapping", () => {
  const valid = { version: 1, person: { matchBy: "emails.primaryEmail", fields: { "emails.primaryEmail": { from: "email", transform: "lowercase" } } } };

  it("se règle, se lit et se retire sans créer de version", async () => {
    await createPublished();
    expect(await read(await mapping.PUT(request(key, { mapping: valid }), at("zztest-contact")))).toMatchObject({ status: 200, data: { mapping: valid, revision: 1 } });
    expect((await read(await mapping.GET(request(key), at("zztest-contact")))).data).toEqual({ slug: "zztest-contact", mapping: valid, revision: 1 });
    expect((await read(await mapping.PUT(request(key, { mapping: null }), at("zztest-contact")))).data).toMatchObject({ mapping: null, revision: 2 });
    expect(versions()).toHaveLength(1);
    expect(audits().filter((entry) => entry === "api_key:form.mapping")).toHaveLength(2);
  });

  it("invalide ou absent : refusé, l'ancien reste", async () => {
    await createPublished();
    await mapping.PUT(request(key, { mapping: valid }), at("zztest-contact"));
    const bad = { version: 1, person: { matchBy: "id", fields: { id: { from: "email" } } } };
    expect(await read(await mapping.PUT(request(key, { mapping: bad }), at("zztest-contact")))).toMatchObject({ status: 422, code: "invalid_mapping" });
    expect(await read(await mapping.PUT(request(key, {}), at("zztest-contact")))).toMatchObject({ status: 400, code: "invalid_field" });
    expect(state.tables.Form[0]).toMatchObject({ crmMapping: valid, crmMappingRevision: 1 });
  });
});

describe("transmissions", () => {
  const delivery = (id: string, workspaceId: string, status: string, targetUrl = "https://n8n.zztest.invalid/secret") => ({
    id, workspaceId, status, targetUrl, kind: "WEBHOOK", submissionId: `s-${id}`, attempts: 10, responseCode: 500,
    lastError: "connexion à n8n.zztest.invalid refusée", replaysAt: [], createdAt: new Date(), nextAttemptAt: new Date(), deliveredAt: null,
    submission: { form: { slug: "zztest-contact" } },
  });

  beforeEach(() => {
    state.tables.Delivery = [
      delivery("d1", DEFAULT_WORKSPACE_ID, "FAILED"),
      delivery("d2", DEFAULT_WORKSPACE_ID, "DELIVERED", "connector:twenty"),
      delivery("d3", "ws-b", "FAILED"),
    ];
  });

  it("liste les échecs de l'espace sans montrer la destination", async () => {
    const res = await read(await deliveries.GET(request(key)));
    expect(res.data.map((d: Row) => d.id)).toEqual(["d1"]);
    expect(res.data[0]).toMatchObject({ form: "zztest-contact", channel: "webhook", status: "failed" });
    expect(JSON.stringify(res)).not.toContain("n8n");
    const done = await read(await deliveries.GET(request(key, undefined, { url: "https://zztest.example/api/v1/deliveries?status=delivered" })));
    expect(done.data).toMatchObject([{ id: "d2", channel: "twenty" }]);
  });

  it("relance une seule fois, et seulement un échec de l'espace", async () => {
    expect(await read(await retry.POST(request(key, {}), byId("d1")))).toMatchObject({ status: 202, data: { id: "d1", status: "pending" } });
    expect(await read(await retry.POST(request(key, {}), byId("d1")))).toMatchObject({ status: 409, code: "not_failed" });
    expect(await read(await retry.POST(request(key, {}), byId("d2")))).toMatchObject({ status: 409, code: "not_failed" });
    expect(await read(await retry.POST(request(key, {}), byId("d3")))).toMatchObject({ status: 404, code: "not_found" });
    expect(state.tables.Delivery[2].status).toBe("FAILED");
    expect(state.tables.Delivery[0].replaysAt).toHaveLength(1);
    expect(audits()).toEqual(["api_key:delivery.retry"]);
  });
});

describe("limite d'écriture par clé", () => {
  it("au-delà : 429 avec Retry-After ; une autre clé n'est pas touchée", async () => {
    await createPublished();
    const busy = addKey(DEFAULT_WORKSPACE_ID, ALL);
    for (let i = 0; i < WRITE_LIMIT_PER_MINUTE; i++) {
      expect((await form.PATCH(request(busy, { title: `ZZTEST ${i}` }), at("zztest-contact"))).status).toBe(200);
    }
    const refused = await form.PATCH(request(busy, { title: "ZZTEST trop" }), at("zztest-contact"));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(state.tables.Form[0].title).toBe(`ZZTEST ${WRITE_LIMIT_PER_MINUTE - 1}`);
    expect((await form.PATCH(request(key, { title: "ZZTEST ok" }), at("zztest-contact"))).status).toBe(200);
  });
});

describe("mode saas", () => {
  let keyB: string;
  beforeEach(() => {
    vi.stubEnv("TRAMEFORMS_ROOT_DOMAIN", "trameforms.example");
    state.mode = "saas";
    state.tables.Workspace[0].planCode = "demo-pro";
    keyB = addKey("ws-b", ALL);
  });
  const inB = { host: HOST.b };

  it("chaque clé n'agit que dans son espace, même sur un lien identique", async () => {
    await createPublished();
    const created = await read(await forms.POST(request(keyB, { title: "ZZTEST B", slug: "zztest-contact", schema: schemaOf(question("b")) }, inB)));
    expect(created.status).toBe(201);
    const [formA, formB] = state.tables.Form;
    expect(formA).toMatchObject({ workspaceId: DEFAULT_WORKSPACE_ID, status: "PUBLISHED" });
    expect(formB).toMatchObject({ workspaceId: "ws-b", status: "DRAFT" });

    // Le brouillon de B, désigné depuis A : introuvable.
    expect(await read(await publish.POST(request(key, { draftId: created.data.draft.id }), at("zztest-contact")))).toMatchObject({ status: 409 });
    expect(formB.status).toBe("DRAFT");
    await form.PATCH(request(keyB, { title: "ZZTEST B2" }, inB), at("zztest-contact"));
    expect(state.tables.Form.map((f) => f.title)).toEqual(["ZZTEST Contact", "ZZTEST B2"]);
  });

  it("clé de B présentée sur l'hôte de A : 403, rien n'est écrit", async () => {
    const res = await forms.POST(request(keyB, { title: "ZZTEST intrus" }, { host: HOST.a }));
    expect(res.status).toBe(403);
    expect(state.tables.Form).toEqual([]);
  });

  it("information des répondants incomplète : publication et remise en ligne refusées", async () => {
    await createPublished();
    const saved = await read(await draft.PUT(request(key, { schema: schemaOf(question("b")) }), at("zztest-contact")));
    state.tables.Workspace[0].controllerName = null;
    expect(await read(await publish.POST(request(key, { draftId: saved.data.draft.id }), at("zztest-contact")))).toMatchObject({ status: 409, code: "notice_incomplete" });
    await unpublish.POST(request(key, {}), at("zztest-contact"));
    expect(await read(await restore.POST(request(key, {}), at("zztest-contact")))).toMatchObject({ status: 409, code: "notice_incomplete" });
    expect(state.tables.Form[0].status).toBe("ARCHIVED");
  });

  it("quota du plan : dépublier puis remettre en ligne ne permet pas de le dépasser", async () => {
    const make = (slug: string) => forms.POST(request(keyB, { title: "ZZTEST", slug, schema: schemaOf(question("a")) }, inB));
    const first = await read(await make("zztest-1"));
    await publish.POST(request(keyB, { draftId: first.data.draft.id }, inB), at("zztest-1"));
    await make("zztest-2");
    await make("zztest-3");
    expect(await read(await make("zztest-4"))).toMatchObject({ status: 403, code: "quota_exceeded" });

    await unpublish.POST(request(keyB, {}, inB), at("zztest-1"));
    expect((await make("zztest-4")).status).toBe(201);
    expect(await read(await restore.POST(request(keyB, {}, inB), at("zztest-1")))).toMatchObject({ status: 403, code: "quota_exceeded" });
    const saved = await read(await draft.PUT(request(keyB, { schema: schemaOf(question("z")) }, inB), at("zztest-1")));
    expect(await read(await publish.POST(request(keyB, { draftId: saved.data.draft.id }, inB), at("zztest-1")))).toMatchObject({ status: 403, code: "quota_exceeded" });
  });
});
