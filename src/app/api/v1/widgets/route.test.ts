import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authenticateApiKey = vi.hoisted(() => vi.fn());
const paletteWidgets = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/api-auth", () => ({ authenticateApiKey }));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: vi.fn() }));
vi.mock("@/lib/widgets/library-commands", () => ({ paletteWidgets }));

const { GET } = await import("./route");
const ctx = { workspaceId: "ws-zztest" };
const req = (query = "") => new NextRequest(`https://acme.trameforms.example/api/v1/widgets${query}`);
const types = async () => ((await (await GET(req())).json()).data as { type: string }[]).map((widget) => widget.type);

describe("GET /api/v1/widgets", () => {
  beforeEach(() => {
    authenticateApiKey.mockResolvedValue({ ok: true, ctx });
    paletteWidgets.mockReset().mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("liste les widgets de l'instance, sans module extra par défaut", async () => {
    vi.stubEnv("TRAMEFORMS_EXTRA_WIDGETS", "");
    expect(await types()).toEqual(["adresse", "carte", "signatureDessin", "listeClassable", "geocomplete"]);
    expect(authenticateApiKey).toHaveBeenCalledWith(expect.anything(), { requiredScope: "forms:read" });
  });


  it("ajoute les widgets actifs de l'espace de la clé, après ceux de l'instance", async () => {
    vi.stubEnv("TRAMEFORMS_EXTRA_WIDGETS", "");
    paletteWidgets.mockResolvedValue([{ type: "widgetBibliotheque", id: "zztest.compteur" }]);
    expect((await types()).at(-1)).toBe("widgetBibliotheque");
    expect(paletteWidgets).toHaveBeenCalledWith(ctx, { includeDisabled: false });
  });

  it("ajoute les widgets désactivés sur demande, et refuse un autre état", async () => {
    expect((await GET(req("?status=all"))).status).toBe(200);
    expect(paletteWidgets).toHaveBeenCalledWith(ctx, { includeDisabled: true });
    const res = await GET(req("?status=draft"));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "invalid_field" });
  });

  it("refuse une clé invalide", async () => {
    authenticateApiKey.mockResolvedValue({ ok: false, status: 401, error: "Clé API révoquée." });
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Clé API révoquée." });
  });
});
