import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// La session et la base sont remplacées : on teste le câblage de la route (garde can() via
// requireAction, appartenance au formulaire, réponse PDF) sans PostgreSQL ni cookie réel.
const requireAction = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-dal", () => ({ requireAction }));
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));
vi.mock("@/lib/db", () => ({ db: {} }));

const { GET } = await import("./route");

const session = { userId: "u1", email: "admin@example.fr", workspaceId: "ws-1", workspaceSlug: "default", role: "ADMIN" as const };

const schema = {
  display: "form",
  components: [
    { key: "nom", type: "textfield", input: true, label: "Nom et prénom" },
    { key: "pj", type: "file", input: true, label: "Pièce jointe" },
  ],
};

const submissionRow = {
  id: "sub-1",
  formId: "form-1",
  externalId: "1234567890123456789",
  createdAt: new Date("2026-12-18T09:26:00Z"),
  data: { nom: "Durand", pj: [{ name: "devis-zztest.pdf" }] },
  form: {
    id: "form-1",
    title: "Formulaire ZZTEST",
    slug: "form-zztest",
    workspace: { id: "ws-default-0001", name: "Exemple ZZTEST", theme: null },
  },
  formVersion: { version: 2, schema },
  attachments: [{ fileName: "devis-zztest.pdf", mimeType: "application/pdf", sizeBytes: 2048, fieldKey: "pj" }],
};

function req() {
  return new NextRequest("https://forms.example/admin/forms/form-1/submissions/sub-1/pdf");
}
const params = (extra: Record<string, string> = {}) => ({
  params: Promise.resolve({ id: "form-1", submissionId: "sub-1", slug: undefined, ...extra }),
});

function mockDb(row: unknown) {
  tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => unknown) =>
    fn({ submission: { findUnique: async () => row } }),
  );
}

const bin = (bytes: Uint8Array): string => Buffer.from(bytes).toString("latin1");

describe("GET /admin/forms/[id]/submissions/[submissionId]/pdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAction.mockResolvedValue(session);
  });

  it("200 : PDF valide, en-tête PDF et libellés résolus depuis la FormVersion figée", async () => {
    mockDb(submissionRow);
    const res = await GET(req(), params() as unknown as Parameters<typeof GET>[1]);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="reponse-form-zztest-1234567890123456789.pdf"');
    const body = new Uint8Array(await res.arrayBuffer());
    const raw = bin(body);
    expect(raw.startsWith("%PDF-1.4")).toBe(true);
    expect(raw.trimEnd().endsWith("%%EOF")).toBe(true);
    // libellé résolu depuis le schéma figé + valeur + pièce jointe listée par nom
    expect(raw).toContain(Buffer.from("Nom et pr", "latin1").toString("latin1")); // é encodé CP1252 (0xE9)
    expect(raw).toContain("Durand");
    expect(raw).toContain("devis-zztest.pdf");
  });

  it("assainit le nom de fichier de téléchargement (slug hostile issu du script publish-form)", async () => {
    mockDb({ ...submissionRow, form: { ...submissionRow.form, slug: 'zz"te\\st\r\nX' } });
    const res = await GET(req(), params() as unknown as Parameters<typeof GET>[1]);
    expect(res.status).toBe(200);
    // jamais de guillemet, antislash, CR/LF ou non-ASCII dans l'en-tête
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="reponse-zz-te-st-X-1234567890123456789.pdf"');
  });

  it("garde d'autorisation : requireAction appelé avec « submissions:read » et le slug de l'URL", async () => {
    mockDb(submissionRow);
    await GET(req(), params({ slug: "exemple" }) as unknown as Parameters<typeof GET>[1]);
    expect(requireAction).toHaveBeenCalledWith("submissions:read", "exemple");
  });

  it("propage le 404 quand le rôle n'a pas submissions:read (requireAction lève notFound)", async () => {
    requireAction.mockRejectedValue(Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }));
    mockDb(submissionRow);
    await expect(GET(req(), params() as unknown as Parameters<typeof GET>[1])).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("404 : soumission d'un autre formulaire (pas de consultation croisée)", async () => {
    mockDb({ ...submissionRow, formId: "form-autre" });
    await expect(GET(req(), params() as unknown as Parameters<typeof GET>[1])).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("404 : soumission introuvable", async () => {
    mockDb(null);
    await expect(GET(req(), params() as unknown as Parameters<typeof GET>[1])).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("la matrice can() autorise submissions:read à tous les rôles membre (cohérent avec la page de détail)", async () => {
    const { can } = await import("@/lib/auth/authz");
    for (const role of ["VIEWER", "EDITOR", "ADMIN", "OWNER"] as const) {
      expect(can(role, "submissions:read")).toBe(true);
    }
  });
});
