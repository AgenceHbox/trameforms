import { describe, expect, it, vi } from "vitest";
import { DEFAULT_WORKSPACE_ID } from "./types";
import { adminTenantContext, findInvitationByTokenHash, getPublicTenantContext, requestHost } from "./context";
import type { WorkspaceLookup } from "./resolve";

// La résolution saas (notFound) et la db réelle sont remplacées : on teste la construction du
// contexte, pas l'accès en base (prouvé sur PostgreSQL réel par scripts/rls-isolation-check.ts et
// scripts/saas-integration-check.ts).
const notFound = vi.hoisted(() => vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
}));
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/lib/db", () => ({ db: { $queryRaw: queryRaw } }));

const lookup: WorkspaceLookup = {
  findBySlug: async (slug) => (slug === "acme" ? { workspaceId: "ws-acme", slug: "acme", status: "ACTIVE" } : null),
  findDomainByHostname: async () => null,
};

describe("requestHost", () => {
  it("lit Host par défaut", () => {
    const headers = { get: (name: string) => (name === "host" ? "exemple.fr" : null) };
    expect(requestHost(headers)).toBe("exemple.fr");
  });

  it("avec TRUST_PROXY=1, lit X-Forwarded-Host (premier segment)", () => {
    process.env.TRUST_PROXY = "1";
    try {
      const headers = { get: (name: string) => (name === "x-forwarded-host" ? "acme.exemple.fr, autres" : "exemple.fr") };
      expect(requestHost(headers)).toBe("acme.exemple.fr");
    } finally {
      delete process.env.TRUST_PROXY;
    }
  });

  it("sans X-Forwarded-Host derrière proxy, retombe sur Host", () => {
    process.env.TRUST_PROXY = "1";
    try {
      const headers = { get: (name: string) => (name === "host" ? "exemple.fr" : null) };
      expect(requestHost(headers)).toBe("exemple.fr");
    } finally {
      delete process.env.TRUST_PROXY;
    }
  });
});

describe("getPublicTenantContext", () => {
  it("self-hosted : espace default, hôte ignoré (régression)", async () => {
    const ctx = await getPublicTenantContext("nimporte.quoi", { mode: "self-hosted" });
    expect(ctx).toEqual({ workspaceId: DEFAULT_WORKSPACE_ID, mode: "self-hosted", actor: { type: "public" } });
  });

  it("saas : sous-domaine → espace de l'hôte", async () => {
    const ctx = await getPublicTenantContext("acme.trameforms.example", {
      mode: "saas",
      rootDomain: "trameforms.example",
      lookup,
    });
    expect(ctx.workspaceId).toBe("ws-acme");
    expect(ctx.actor).toEqual({ type: "public" });
  });

  it("saas : hôte inconnu → 404 (notFound), jamais un contexte partiel", async () => {
    notFound.mockClear();
    await expect(
      getPublicTenantContext("inconnu.trameforms.example", { mode: "saas", rootDomain: "trameforms.example", lookup }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });
});

describe("adminTenantContext", () => {
  it("acteur user, espace et rôle de l'appartenance", () => {
    const ctx = adminTenantContext({ userId: "u1", email: "a@b.fr", workspaceId: "ws-a", workspaceSlug: "ws-a", role: "ADMIN" });
    expect(ctx).toEqual({ workspaceId: "ws-a", mode: "self-hosted", actor: { type: "user", userId: "u1", role: "ADMIN" } });
  });
});

describe("findInvitationByTokenHash", () => {
  it("passe par la fonction SECURITY DEFINER resolve_invitation_by_token_hash (Invitation est sous RLS FORCE)", async () => {
    const expiresAt = new Date("2026-12-25T00:00:00.000Z");
    const row = { id: "inv-1", workspaceId: "ws-a", email: "invite@example.fr", role: "EDITOR", expiresAt, acceptedAt: null };
    queryRaw.mockResolvedValueOnce([row]);

    const result = await findInvitationByTokenHash("hash-zztest");

    expect(result).toEqual(row);
    // La lecture ne touche jamais la table directement : requête paramétrée sur la fonction SQL.
    const call = queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(call[0].join("")).toContain('FROM "resolve_invitation_by_token_hash"');
    expect(call.slice(1)).toEqual(["hash-zztest"]);
  });

  it("empreinte inconnue → null (la fonction ne renvoie aucune ligne)", async () => {
    queryRaw.mockResolvedValueOnce([]);
    await expect(findInvitationByTokenHash("hash-inconnu")).resolves.toBeNull();
  });
});
