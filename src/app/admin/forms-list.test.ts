import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Indicateur « Réponses à relancer » du tableau de bord : il doit compter exactement les réponses que
// montre la liste ouverte par son lien (?transmission=failed), donc les seules livraisons webhook.
// Base simulée (aucune donnée réelle) : chaque réponse ZZTEST porte ses livraisons.

type FakeDelivery = { status: string; kind: string };
const state = vi.hoisted(() => ({ submissions: [] as { formId: string; deliveries: { status: string; kind: string }[] }[] }));

const matches = (delivery: FakeDelivery, some: Partial<FakeDelivery>) =>
  (some.status === undefined || delivery.status === some.status) && (some.kind === undefined || delivery.kind === some.kind);

const db = {
  form: {
    findMany: async () => [
      {
        id: "form-zztest",
        title: "ZZTEST Contact",
        slug: "zztest-contact",
        status: "PUBLISHED",
        updatedAt: new Date("2026-12-20T10:00:00Z"),
        _count: { submissions: state.submissions.length },
        versions: [{ version: 1, publishedAt: new Date("2026-12-01T10:00:00Z") }],
        submissions: [],
      },
    ],
  },
  submission: {
    groupBy: async ({ where }: { where: { deliveries: { some: Partial<FakeDelivery> } } }) => {
      const failed = state.submissions.filter((s) => s.deliveries.some((d) => matches(d, where.deliveries.some)));
      return failed.length ? [{ formId: "form-zztest", _count: { _all: failed.length } }] : [];
    },
    count: async () => state.submissions.length,
  },
  formVisit: { groupBy: async () => [] },
};

vi.mock("@/lib/admin-dal", () => ({ requireAdmin: vi.fn(async () => ({ workspaceId: "ws-zztest" })) }));
vi.mock("@/lib/tenant/context", () => ({ adminTenantContext: vi.fn(() => ({ workspaceId: "ws-zztest" })) }));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: vi.fn(async (_ctx: unknown, fn: (client: typeof db) => unknown) => fn(db)) }));
vi.mock("./shell", () => ({ default: ({ children }: { children: unknown }) => children }));
vi.mock("./QuickCreate", () => ({ default: () => null }));
vi.mock("./FormsExplorer", () => ({
  default: ({ rows }: { rows: { failedDeliveries: number }[] }) => `échecs par ligne : ${rows[0].failedDeliveries}`,
}));

const { default: FormsList } = await import("./FormsList");
const render = async () => renderToStaticMarkup(await FormsList({}));

describe("FormsList : réponses à relancer", () => {
  beforeEach(() => {
    state.submissions = [];
  });

  it("un e-mail en échec seul ne compte pas : ni indicateur, ni lien vers une liste vide", async () => {
    state.submissions = [
      {
        formId: "form-zztest",
        deliveries: [
          { status: "DELIVERED", kind: "WEBHOOK" },
          { status: "FAILED", kind: "EMAIL_CONFIRMATION" },
          { status: "FAILED", kind: "EMAIL_ADMIN" },
        ],
      },
    ];
    const html = await render();
    expect(html).toContain("Aucune transmission en échec.");
    expect(html).not.toContain("transmission=failed");
    expect(html).toContain("échecs par ligne : 0");
  });

  it("une transmission webhook en échec compte et mène à la liste filtrée", async () => {
    state.submissions = [
      { formId: "form-zztest", deliveries: [{ status: "FAILED", kind: "WEBHOOK" }] },
      { formId: "form-zztest", deliveries: [{ status: "FAILED", kind: "EMAIL_ADMIN" }] },
    ];
    const html = await render();
    expect(html).toContain("/submissions?transmission=failed");
    expect(html).toContain("échecs par ligne : 1");
  });
});
