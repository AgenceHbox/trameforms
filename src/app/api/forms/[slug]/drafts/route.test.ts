import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// POST/GET /api/forms/[slug]/drafts : sauvegarde « Reprendre plus tard » (jeton signé renvoyé, données
// filtrées sur les champs autorisés du schéma publié) et reprise (?token=). Un jeton n'est valable que
// pour le formulaire de l'URL ; un brouillon expiré en base répond 410 et sa ligne est supprimée.

vi.mock("@/lib/tenant/context", () => ({
  getPublicTenantContext: vi.fn(async () => ({
    workspaceId: "00000000-0000-4000-8000-000000000001",
    mode: "self-hosted",
    actor: { type: "public" },
  })),
  requestHost: vi.fn(() => "localhost"),
}));

const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));

vi.mock("@/lib/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms")>();
  return { ...actual, getPublishedForm: vi.fn() };
});

const { getPublishedForm } = await import("@/lib/forms");
const { POST, GET } = await import("./route");
const { issueDraftToken, tokenHash, RESPONDENT_DRAFT_TTL_MS } = await import("@/lib/respondent-drafts");

type Row = { id: string; formId: string; workspaceId: string; tokenHash: string; data: unknown; expiresAt: Date };
const rows: Row[] = [];

const fakeDb = {
  formDraft: {
    create: async ({ data }: { data: Omit<Row, "id"> }) => {
      const row = { ...data, id: `draft-${rows.length + 1}` };
      rows.push(row);
      return row;
    },
    findFirst: async ({ where }: { where: Partial<Pick<Row, "tokenHash" | "formId">> }) =>
      rows.find((row) => (where.tokenHash === undefined || row.tokenHash === where.tokenHash) && (where.formId === undefined || row.formId === where.formId)) ?? null,
    delete: async ({ where }: { where: { id: string } }) => {
      const index = rows.findIndex((row) => row.id === where.id);
      if (index < 0) throw new Error("introuvable");
      return rows.splice(index, 1)[0];
    },
  },
};

const SCHEMA = {
  display: "form",
  components: [
    { type: "textfield", key: "nom", input: true, label: "Nom" },
    { type: "file", key: "pj", input: true },
    { type: "hidden", key: "interne", input: true },
  ],
};

function published(overrides: { maxSubmissions?: number | null; submissions?: number } = {}) {
  const { maxSubmissions = null, submissions = 0 } = overrides;
  return {
    form: {
      id: "form-1",
      slug: "contact",
      title: "Contact",
      status: "PUBLISHED",
      maxSubmissions,
      closeAt: null,
      _count: { submissions },
    },
    version: { id: "v1", version: 1, schema: SCHEMA },
  } as never;
}

function post(slug: string, body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest(`http://localhost/api/forms/${slug}/drafts`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug }) },
  );
}

function get(slug: string, token: string | null) {
  const query = token === null ? "" : `?token=${encodeURIComponent(token)}`;
  return GET(new NextRequest(`http://localhost/api/forms/${slug}/drafts${query}`, { headers: { "x-forwarded-for": "1.2.3.4" } }), {
    params: Promise.resolve({ slug }),
  });
}

beforeEach(() => {
  rows.length = 0;
  vi.stubEnv("RESPONDENT_DRAFT_SECRET", "secret-de-test");
  vi.stubEnv("ALTCHA_HMAC_KEY", "cle-hash-ip");
  vi.mocked(getPublishedForm).mockReset();
  vi.mocked(tenantDb).mockImplementation(async (_ctx: unknown, fn: (db: unknown) => Promise<unknown>) => fn(fakeDb));
});

describe("POST /api/forms/[slug]/drafts", () => {
  it("enregistre un brouillon et renvoie un jeton signé à TTL, données filtrées sur le schéma publié", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    const before = Date.now();
    const response = await post("contact", { data: { nom: "Inès", pj: [{ storageKey: "x" }], interne: "etat", inconnu: 1 } });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { token: string; expiresAt: string };
    expect(body.token.split(".")).toHaveLength(4);
    expect(body.token.startsWith("d1.")).toBe(true);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThanOrEqual(before + RESPONDENT_DRAFT_TTL_MS - 1_000);
    // Seule la clé autorisée est stockée ; jamais le champ fichier ni le champ caché.
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toEqual({ nom: "Inès" });
    expect(rows[0].tokenHash).toBe(tokenHash(body.token));
    expect(rows[0].formId).toBe("form-1");
  });

  it("404 si le formulaire n'est pas publié, 410 s'il est fermé", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(null);
    expect((await post("inconnu", { data: { nom: "x" } })).status).toBe(404);
    vi.mocked(getPublishedForm).mockResolvedValue(published({ maxSubmissions: 1, submissions: 1 }));
    expect((await post("contact", { data: { nom: "x" } })).status).toBe(410);
    expect(rows).toHaveLength(0);
  });

  it("400 corps JSON invalide, 413 corps trop volumineux", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    expect((await post("contact", "pas du json")).status).toBe(400);
    expect((await post("contact", "x".repeat(300_000))).status).toBe(413);
  });
});

describe("GET /api/forms/[slug]/drafts", () => {
  it("renvoie les données d'un brouillon valide (reprise)", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    const created = await post("contact", { data: { nom: "Inès" } });
    const { token } = (await created.json()) as { token: string };
    const response = await get("contact", token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: unknown; expiresAt: string };
    expect(body.data).toEqual({ nom: "Inès" });
    expect(typeof body.expiresAt).toBe("string");
  });

  it("aucune fuite inter-formulaires : le jeton d'un autre formulaire répond 404", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    const { token } = issueDraftToken();
    rows.push({
      id: "draft-x",
      formId: "form-AUTRE",
      workspaceId: "00000000-0000-4000-8000-000000000001",
      tokenHash: tokenHash(token),
      data: { nom: "autre" },
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect((await get("contact", token)).status).toBe(404);
  });

  it("jeton illisible ou sans paramètre : 400/404, aucune donnée", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    expect((await get("contact", null)).status).toBe(400);
    expect((await get("contact", "d1.aaa.bbb.ccc")).status).toBe(404);
    expect((await get("contact", "nimporte-quoi")).status).toBe(404);
  });

  it("brouillon expiré en base : 410 et la ligne est supprimée", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    const { token } = issueDraftToken(); // signature encore valable
    rows.push({
      id: "draft-exp",
      formId: "form-1",
      workspaceId: "00000000-0000-4000-8000-000000000001",
      tokenHash: tokenHash(token),
      data: { nom: "vieux" },
      expiresAt: new Date(Date.now() - 1_000),
    });
    expect((await get("contact", token)).status).toBe(410);
    expect(rows).toHaveLength(0);
  });

  it("404 si le formulaire n'est pas publié", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(null);
    const { token } = issueDraftToken();
    expect((await get("inconnu", token)).status).toBe(404);
  });
});

describe("limitation de débit", () => {
  it("429 au-delà de 30 sauvegardes par IP et par fenêtre", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    let last = 0;
    for (let i = 0; i < 31; i += 1) last = (await post("contact", { data: { nom: `n${i}` } })).status;
    expect(last).toBe(429);
  });
});
