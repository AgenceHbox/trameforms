import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/forms/[slug]/submissions : refus 410 d'un formulaire fermé, sans création de ligne. La
// fermeture est refusée AVANT la vérification ALTCHA et l'écriture : un formulaire fermé (date passée
// ou quota déjà atteint) ne crée jamais de soumission. La garde atomique de la limite (dans la
// transaction de création) est testée dans src/lib/forms.test.ts.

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

// ALTCHA franchi d'office : les tests ci-dessous ciblent ce qui vient après (validation du schéma).
vi.mock("@/lib/altcha", () => ({ verifyAltcha: vi.fn(async () => true) }));

const { getPublishedForm } = await import("@/lib/forms");
const { getPublicTenantContext } = await import("@/lib/tenant/context");
const { POST } = await import("./route");

// Le mock ne fournit que les champs lus par la route ; cast vers le type réel de getPublishedForm.
const asPublished = (value: unknown) => value as Awaited<ReturnType<typeof getPublishedForm>>;

function published(overrides: Partial<{ closeAt: Date | null; maxSubmissions: number | null; closedMessage: string | null; submissions: number }> = {}) {
  const { closeAt = null, maxSubmissions = null, closedMessage = null, submissions = 0 } = overrides;
  return asPublished({
    form: {
      id: "form-1",
      slug: "contact",
      title: "Contact",
      payloadFormat: "NATIVE",
      webhookEndpointId: null,
      webhookUrl: null,
      thankYouUrl: null,
      closeAt,
      maxSubmissions,
      closedMessage,
      _count: { submissions },
    },
    version: { id: "v1", version: 1, schema: { display: "form", components: [] } },
  });
}

async function post(slug: string, body: unknown = { data: { nom: "Inès" } }) {
  const response = await POST(
    new NextRequest(`http://localhost/api/forms/${slug}/submissions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug }) },
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.mocked(getPublishedForm).mockReset();
  tenantDb.mockReset();
  tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) => fn({}));
});

describe("POST /api/forms/[slug]/submissions", () => {
  it("refuse 410 (message neutre) un formulaire fermé par date, sans lire ALTCHA ni écrire", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(
      published({ closeAt: new Date(0), closedMessage: "Message personnalisé qui ne fuit pas." }),
    );
    const { status, body } = await post("contact");
    expect(status).toBe(410);
    expect(body.error).toBe("Ce formulaire est fermé."); // message neutre, pas le message personnalisé
    // La fermeture est décidée à la lecture, avant toute écriture : une seule lecture, aucune transaction.
    expect(tenantDb).toHaveBeenCalledTimes(1);
  });

  it("refuse 410 un formulaire dont le quota de réponses est déjà atteint", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(published({ maxSubmissions: 2, submissions: 2 }));
    const { status, body } = await post("contact");
    expect(status).toBe(410);
    expect(body.error).toBe("Ce formulaire est fermé.");
    expect(tenantDb).toHaveBeenCalledTimes(1);
  });

  it("formulaire introuvable : 404", async () => {
    vi.mocked(getPublishedForm).mockResolvedValue(null);
    const { status } = await post("inconnu");
    expect(status).toBe(404);
  });
});

describe("mode saas : le code du schéma n'est jamais exécuté par le serveur", () => {
  it("une version déjà en base qui porte du code est refusée (409 neutre) avant toute évaluation", async () => {
    vi.mocked(getPublicTenantContext).mockResolvedValueOnce({
      workspaceId: "ws-zztest",
      mode: "saas",
      actor: { type: "public" },
    });
    // Charge inoffensive : elle pose une marque si — et seulement si — le serveur l'exécute.
    const probe = globalThis as { __zztestProbe?: number };
    delete probe.__zztestProbe;
    const marque = "globalThis.__zztestProbe = (globalThis.__zztestProbe ?? 0) + 1; ";
    vi.mocked(getPublishedForm).mockResolvedValue(
      asPublished({
        form: {
          id: "form-1",
          slug: "contact",
          title: "Contact",
          payloadFormat: "NATIVE",
          webhookEndpointId: null,
          webhookUrl: null,
          thankYouUrl: null,
          closeAt: null,
          maxSubmissions: null,
          closedMessage: null,
          _count: { submissions: 0 },
        },
        version: {
          id: "v1",
          version: 1,
          schema: {
            display: "form",
            components: [{ type: "textfield", key: "a", label: "A", input: true, calculateServer: true, calculateValue: `${marque}value = 'z'` }],
          },
        },
      }),
    );
    // Information des répondants complète (exigée en saas avant la validation).
    tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) =>
      fn({
        workspace: {
          findUniqueOrThrow: async () => ({
            planCode: "demo-pro",
            controllerName: "ZZTEST SARL",
            privacyNotice: "Notice ZZTEST",
            privacyPolicyUrl: null,
          }),
        },
      }),
    );
    const { status, body } = await post("contact", { data: { a: "x" }, altcha: { reussite: true } });
    expect(status).toBe(409);
    expect(body.error).toBe("Ce formulaire n'accepte pas de soumission pour l'instant.");
    // La marque n'a jamais été posée : le code n'a pas été évalué, même une seule fois.
    expect(probe.__zztestProbe).toBeUndefined();
  });
});
