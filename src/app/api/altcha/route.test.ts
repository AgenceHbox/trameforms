import { solveChallenge, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyAltcha } from "@/lib/altcha";
import { DEFAULT_WORKSPACE_ID, tenantContext } from "@/lib/tenant/types";

// L'espace est résolu par l'hôte : la couche de résolution est remplacée (sa logique est testée
// dans src/lib/tenant/context.test.ts). La base injectée ne sert qu'à l'anti-rejeu de la vérification.
const tenant = vi.hoisted(() => ({ getPublicTenantContext: vi.fn(), requestHost: vi.fn() }));
const store = vi.hoisted(() => {
  const rows = new Set<string>();
  return {
    rows,
    altchaReplay: {
      async create({ data }: { data: { signature: string } }) {
        if (rows.has(data.signature)) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        rows.add(data.signature);
        return { signature: data.signature };
      },
    },
  };
});

vi.mock("@/lib/tenant/context", () => tenant);
vi.mock("@/lib/tenant/db", () => ({
  tenantDb: async (ctx: TenantContext, fn: (db: typeof store) => Promise<unknown>) => fn(store),
}));

import { GET } from "./route";
import type { TenantContext } from "@/lib/tenant/types";

const SPACE_A = "11111111-1111-4111-8111-111111111111";
const selfHosted: TenantContext = tenantContext(DEFAULT_WORKSPACE_ID, "self-hosted", { type: "public" });

beforeAll(() => {
  process.env.ALTCHA_HMAC_KEY = "secret-de-test";
});
beforeEach(() => {
  tenant.getPublicTenantContext.mockReset();
  tenant.requestHost.mockReset().mockImplementation((headers: Headers) => headers.get("host"));
  store.rows.clear();
});

async function get(url = "http://localhost/api/altcha") {
  // `NextRequest` ne dérive pas l'en-tête `host` de l'URL hors d'un serveur réel : on le pose
  // explicitement, comme le ferait le runtime Next à la réception de la requête.
  const req = new NextRequest(url, { headers: { host: new URL(url).host } });
  const res = await GET(req);
  return { req, res, body: (await res.json()) as Challenge };
}

describe("GET /api/altcha", () => {
  it("résout l'espace par l'hôte de la requête : en self-hosted, l'espace default", async () => {
    tenant.getPublicTenantContext.mockResolvedValue(selfHosted);
    const { req, res, body } = await get("http://forms.example/api/altcha");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(tenant.requestHost).toHaveBeenCalledWith(req.headers);
    expect(tenant.getPublicTenantContext).toHaveBeenCalledWith("forms.example");
    expect(body.signature).toMatch(/^[0-9a-f]{64}$/);
    expect(body.parameters.data).toEqual({ workspaceId: DEFAULT_WORKSPACE_ID });
    expect(body.parameters.expiresAt).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 599);
    expect(body.parameters.expiresAt).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 600);
  });

  it("signe l'espace de l'hôte dans le défi en saas", async () => {
    tenant.getPublicTenantContext.mockResolvedValue(tenantContext(SPACE_A, "saas", { type: "public" }));
    const { body } = await get("http://zztest-a.forms.example/api/altcha");
    expect(tenant.getPublicTenantContext).toHaveBeenCalledWith("zztest-a.forms.example");
    expect(body.parameters.data).toEqual({ workspaceId: SPACE_A });
  });

  it("?purpose=upload émet un défi léger marqué « upload », qu'une vérification n'accepte qu'une fois", async () => {
    tenant.getPublicTenantContext.mockResolvedValue(selfHosted);
    const { body: challenge } = await get("http://localhost/api/altcha?purpose=upload");
    expect(challenge.parameters.data).toEqual({ workspaceId: DEFAULT_WORKSPACE_ID, purpose: "upload" });
    const solution = await solveChallenge({ challenge, deriveKey });
    const payload = Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(true);
    expect(await verifyAltcha(payload, selfHosted, "upload")).toBe(false);
    expect(store.rows.size).toBe(1);
  }, 60_000);

  it("un paramètre purpose inconnu émet un défi de soumission", async () => {
    tenant.getPublicTenantContext.mockResolvedValue(selfHosted);
    const { body } = await get("http://localhost/api/altcha?purpose=autre");
    expect(body.parameters.data).toEqual({ workspaceId: DEFAULT_WORKSPACE_ID });
    expect(body.parameters.cost).toBe(5_000);
  });

  it("hôte sans espace en saas : aucun défi n'est émis", async () => {
    tenant.getPublicTenantContext.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(get("http://inconnu.example/api/altcha")).rejects.toThrow("404");
  });

  it("sans ALTCHA_HMAC_KEY : aucun défi n'est émis (jamais de défi non signé)", async () => {
    tenant.getPublicTenantContext.mockResolvedValue(selfHosted);
    const key = process.env.ALTCHA_HMAC_KEY;
    delete process.env.ALTCHA_HMAC_KEY;
    try {
      await expect(get()).rejects.toThrow("ALTCHA_HMAC_KEY manquante");
    } finally {
      process.env.ALTCHA_HMAC_KEY = key;
    }
  });
});
