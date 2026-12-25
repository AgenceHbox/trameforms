import { describe, expect, it } from "vitest";
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_SLUG } from "./types";
import { isIpLiteral, normalizeHost, resolvePublicWorkspace, subdomainForRoot } from "./resolve";

describe("normalizeHost", () => {
  it("minuscules, port retiré, point final retiré", () => {
    expect(normalizeHost("FORMULAIRES.Exemple.fr:443")).toBe("formulaires.exemple.fr");
    expect(normalizeHost("exemple.fr.")).toBe("exemple.fr");
  });

  it("IPv6 littérale entre crochets", () => {
    expect(normalizeHost("[::1]")).toBe("::1");
  });

  it("hôte absent ou invalide → null", () => {
    expect(normalizeHost(null)).toBeNull();
    expect(normalizeHost("")).toBeNull();
  });
});

describe("isIpLiteral", () => {
  it("détecte IPv4 et IPv6", () => {
    expect(isIpLiteral("127.0.0.1")).toBe(true);
    expect(isIpLiteral("10.0.0.1")).toBe(true);
    expect(isIpLiteral("::1")).toBe(true);
    expect(isIpLiteral("2001:db8::1")).toBe(true);
    expect(isIpLiteral("exemple.fr")).toBe(false);
  });
});

describe("subdomainForRoot", () => {
  it("sous-domaine strict", () => {
    expect(subdomainForRoot("acme.trameforms.example", "trameforms.example")).toBe("acme");
    expect(subdomainForRoot("trameforms.example", "trameforms.example")).toBeNull();
    expect(subdomainForRoot("evil-example.com", "trameforms.example")).toBeNull();
  });
});

describe("resolvePublicWorkspace", () => {
  const root = "trameforms.example";
  const slugs = new Map([
    ["acme", { workspaceId: "ws-acme", slug: "acme", status: "ACTIVE" }],
    ["paused", { workspaceId: "ws-paused", slug: "paused", status: "SUSPENDED" }],
  ]);
  const domains = new Map([
    ["custom.acme.com", { workspaceId: "ws-acme", slug: "acme", status: "ACTIVE", verifiedAt: new Date() }],
    ["unverified.acme.com", { workspaceId: "ws-acme", slug: "acme", status: "ACTIVE", verifiedAt: null }],
  ]);
  const lookup = {
    findBySlug: async (slug: string) => slugs.get(slug) ?? null,
    findDomainByHostname: async (hostname: string) => domains.get(hostname) ?? null,
  };

  it("self-hosted : toujours l'espace default, hôte ignoré", async () => {
    const result = await resolvePublicWorkspace({ host: "nimporte.quoi", mode: "self-hosted", rootDomain: null, lookup });
    expect(result).toEqual({ ok: true, workspaceId: DEFAULT_WORKSPACE_ID, slug: DEFAULT_WORKSPACE_SLUG });
  });

  it("saas : sous-domaine → espace", async () => {
    const result = await resolvePublicWorkspace({ host: "acme.trameforms.example", mode: "saas", rootDomain: root, lookup });
    expect(result).toEqual({ ok: true, workspaceId: "ws-acme", slug: "acme" });
  });

  it("saas : domaine personnalisé vérifié", async () => {
    const result = await resolvePublicWorkspace({ host: "custom.acme.com", mode: "saas", rootDomain: root, lookup });
    expect(result).toEqual({ ok: true, workspaceId: "ws-acme", slug: "acme" });
  });

  it("saas : domaine non vérifié → refusé", async () => {
    const result = await resolvePublicWorkspace({ host: "unverified.acme.com", mode: "saas", rootDomain: root, lookup });
    expect(result).toEqual({ ok: false, reason: "unverified" });
  });

  it("saas : hôte inconnu, espace suspendu, IP littérale → refusés", async () => {
    expect((await resolvePublicWorkspace({ host: "inconnu.trameforms.example", mode: "saas", rootDomain: root, lookup })).ok).toBe(false);
    expect((await resolvePublicWorkspace({ host: "paused.trameforms.example", mode: "saas", rootDomain: root, lookup }))).toEqual({ ok: false, reason: "suspended" });
    expect((await resolvePublicWorkspace({ host: "192.168.1.1", mode: "saas", rootDomain: root, lookup }))).toEqual({ ok: false, reason: "ip-literal" });
  });
});
