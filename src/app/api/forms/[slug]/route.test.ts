import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/forms/[slug] : état de fermeture du schéma public. Seuls l'espace et la lecture du
// formulaire sont simulés ; la logique de fermeture (formClosure / closedMessage) est la vraie.
vi.mock("@/lib/tenant/context", () => ({
  getPublicTenantContext: vi.fn(async () => ({
    workspaceId: "00000000-0000-4000-8000-000000000001",
    mode: "self-hosted",
    actor: { type: "public" },
  })),
  requestHost: vi.fn(() => "localhost"),
}));
vi.mock("@/lib/tenant/db", () => ({
  tenantDb: vi.fn(async (_ctx: unknown, fn: (db: unknown) => unknown) => fn({})),
}));
vi.mock("@/lib/forms", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms")>();
  return { ...actual, getPublishedForm: vi.fn() };
});

const { getPublishedForm } = await import("@/lib/forms");
const { GET } = await import("./route");

const SCHEMA = { display: "form", components: [{ type: "textfield", key: "nom" }] };

// Le mock ne fournit que les champs lus par la route ; cast vers le type réel de getPublishedForm.
const asPublished = (value: unknown) => value as Awaited<ReturnType<typeof getPublishedForm>>;

function published(overrides: Partial<{ closeAt: Date | null; maxSubmissions: number | null; closedMessage: string | null; submissions: number }> = {}) {
  const { closeAt = null, maxSubmissions = null, closedMessage = null, submissions = 0 } = overrides;
  return asPublished({
    form: { title: "Contact", closeAt, maxSubmissions, closedMessage, _count: { submissions } },
    version: { version: 3, schema: SCHEMA },
  });
}

async function get(slug: string) {
  const response = await GET(new NextRequest(`http://localhost/api/forms/${slug}`), {
    params: Promise.resolve({ slug }),
  });
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.mocked(getPublishedForm).mockReset();
});

describe("GET /api/forms/[slug]", () => {
  it("sans réglage : renvoie le schéma, closed=false (inchangé)", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published());
    const { status, body } = await get("contact");
    expect(status).toBe(200);
    expect(body).toEqual({ title: "Contact", version: 3, schema: SCHEMA, closed: false });
  });

  it("fermé par date : état fermé, message, sans schéma", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published({ closeAt: new Date(0), closedMessage: "Fermé pour travaux." }));
    const { status, body } = await get("contact");
    expect(status).toBe(200);
    expect(body).toEqual({ closed: true, reason: "date", message: "Fermé pour travaux." });
    expect(body).not.toHaveProperty("schema");
  });

  it("fermé par limite : état fermé, message neutre par défaut", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published({ maxSubmissions: 2, submissions: 2 }));
    const { status, body } = await get("contact");
    expect(status).toBe(200);
    expect(body).toEqual({ closed: true, reason: "limit", message: "Ce formulaire est fermé." });
  });

  it("formulaire introuvable : 404", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(null);
    const { status } = await get("inconnu");
    expect(status).toBe(404);
  });
});
