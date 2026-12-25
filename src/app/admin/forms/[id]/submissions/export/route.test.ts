import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Session et base remplacées : on teste le câblage de l'export (droit exigé, libellés de la version à
// laquelle chaque réponse a répondu) sans PostgreSQL ni cookie réel.
const requireAction = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-dal", () => ({ requireAction }));
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));
vi.mock("@/lib/db", () => ({ db: {} }));

const { GET } = await import("./route");

const version = (id: string, label: string) => ({
  id,
  schema: {
    components: [
      { key: "services", type: "selectboxes", input: true, label: "Services", values: [{ value: "seo", label }, { value: "pub", label: "Publicité" }] },
      { key: "avis", type: "survey", input: true, label: "Avis", questions: [{ value: "accueil", label: "Accueil" }], values: [{ value: "oui", label: "Satisfait" }] },
    ],
  },
});

const submission = (id: string, formVersionId: string) => ({
  id,
  formVersionId,
  createdAt: new Date("2026-12-18T09:26:00Z"),
  data: { services: { seo: true, pub: false }, avis: { accueil: "oui" } },
  deliveries: [],
});

describe("GET /admin/forms/[id]/submissions/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAction.mockResolvedValue({ userId: "u1", email: "admin@zztest.invalid", workspaceId: "ws-1", workspaceSlug: "default", role: "ADMIN" });
    tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) =>
      fn({
        form: { findUnique: async () => ({ id: "form-1", slug: "zztest", versions: [version("v2", "Référencement"), version("v1", "SEO")] }) },
        submission: { findMany: async () => [submission("s2", "v2"), submission("s1", "v1")] },
      }),
    );
  });

  it("cases à cocher et questionnaire : libellés de la version répondue, jamais « true, false »", async () => {
    const params = { params: Promise.resolve({ id: "form-1" }) };
    const res = await GET(new NextRequest("https://forms.zztest.invalid/export"), params as unknown as Parameters<typeof GET>[1]);
    const [header, ...lines] = (await res.text()).replace("\uFEFF", "").split("\r\n");
    expect(header).toBe("Reçue le,Services,Avis,Transmission");
    expect(lines).toEqual([
      "2026-12-18T09:26:00.000Z,Référencement,Accueil : Satisfait,—",
      "2026-12-18T09:26:00.000Z,SEO,Accueil : Satisfait,—",
    ]);
    expect(requireAction).toHaveBeenCalledWith("submissions:export", undefined);
  });

  it("champ sensible dans la version répondue, colonne ordinaire dans la suivante : « — », grille comprise", async () => {
    const versions = [
      { id: "v2", schema: { components: [{ key: "code", type: "textfield", label: "Code" }, { key: "lignes", type: "textfield", label: "Lignes" }] } },
      {
        id: "v1",
        schema: {
          components: [
            { key: "code", type: "password", label: "Code" },
            { key: "lignes", type: "datagrid", label: "Lignes", components: [{ key: "nom", type: "textfield" }, { key: "secret", type: "password" }] },
          ],
        },
      },
    ];
    const base = { createdAt: new Date("2026-12-18T09:26:00Z"), deliveries: [] };
    const submissions = [
      { ...base, id: "s2", formVersionId: "v2", data: { code: "ZZTEST-public", lignes: "libre" } },
      { ...base, id: "s1", formVersionId: "v1", data: { code: "ZZTEST-secret", lignes: [{ nom: "Durand", secret: "ZZTEST-secret" }] } },
      // Version absente de la lecture : rien n'est affiché.
      { ...base, id: "s0", formVersionId: "v0", data: { code: "ZZTEST-secret" } },
    ];
    tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) =>
      fn({ form: { findUnique: async () => ({ id: "form-1", slug: "zztest", versions }) }, submission: { findMany: async () => submissions } }),
    );
    const params = { params: Promise.resolve({ id: "form-1" }) };
    const res = await GET(new NextRequest("https://forms.zztest.invalid/export"), params as unknown as Parameters<typeof GET>[1]);
    expect((await res.text()).split("\r\n").slice(1)).toEqual([
      "2026-12-18T09:26:00.000Z,ZZTEST-public,libre,—",
      "2026-12-18T09:26:00.000Z,—,Durand,—",
      "2026-12-18T09:26:00.000Z,—,—,—",
    ]);
  });
});
