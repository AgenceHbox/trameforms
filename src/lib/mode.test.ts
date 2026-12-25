import { describe, expect, it } from "vitest";
import { assertSaasAvailable, assertSaasConfig, assertSaasUploadsReady, parseMode, publicUrlHostname, validateStartup } from "./mode";
import { DEFAULT_WORKSPACE_ID } from "./tenant/types";

describe("parseMode", () => {
  it("absent ou vide → self-hosted (défaut, aucun changement)", () => {
    expect(parseMode(undefined)).toBe("self-hosted");
    expect(parseMode("")).toBe("self-hosted");
    expect(parseMode("   ")).toBe("self-hosted");
  });

  it("accepte self-hosted et saas", () => {
    expect(parseMode("self-hosted")).toBe("self-hosted");
    expect(parseMode("saas")).toBe("saas");
    expect(parseMode(" saas ")).toBe("saas");
  });

  it("refuse toute autre valeur (pas de repli silencieux)", () => {
    expect(() => parseMode("saaS")).toThrow(/TRAMEFORMS_MODE invalide/);
    expect(() => parseMode("multi")).toThrow(/TRAMEFORMS_MODE invalide/);
  });
});

describe("assertSaasConfig", () => {
  const complete = {
    TRAMEFORMS_ROOT_DOMAIN: "trameforms.example",
    TRAMEFORMS_ENCRYPTION_KEY: "AAAA".repeat(8), // 32 octets
    SESSION_SECRET: "secret",
    ALTCHA_HMAC_KEY: "altcha",
    OUTBOX_RUN_TOKEN: "token",
    BILLING_PROVIDER: "simulated",
  } as Record<string, string | undefined>;

  it("exige chaque variable saas et le fournisseur simulé", () => {
    expect(() => assertSaasConfig(complete)).not.toThrow();
    for (const key of Object.keys(complete)) {
      const partial = { ...complete, [key]: "" };
      expect(() => assertSaasConfig(partial)).toThrow(/configuration incomplète/);
    }
  });

  it("refuse un fournisseur de facturation non simulé", () => {
    expect(() => assertSaasConfig({ ...complete, BILLING_PROVIDER: "stripe" })).toThrow(/simulated/);
  });
});

describe("assertSaasAvailable", () => {
  it("le mode saas reste fermé tant que les critères §11 restants ne sont pas câblés", () => {
    expect(() => assertSaasAvailable()).toThrow(/indisponible dans cette version/);
  });
});

describe("validateStartup", () => {
  const completeSaas = {
    TRAMEFORMS_MODE: "saas",
    TRAMEFORMS_ROOT_DOMAIN: "x.example",
    TRAMEFORMS_ENCRYPTION_KEY: "AAAA".repeat(8),
    SESSION_SECRET: "s",
    ALTCHA_HMAC_KEY: "a",
    OUTBOX_RUN_TOKEN: "t",
    BILLING_PROVIDER: "simulated",
  } as Record<string, string | undefined>;

  it("self-hosted : aucune variable supplémentaire exigée (comportement inchangé)", () => {
    expect(validateStartup({})).toBe("self-hosted");
  });

  it("saas : configuration incomplète rejetée d'abord", () => {
    expect(() => validateStartup({ TRAMEFORMS_MODE: "saas" })).toThrow(/configuration incomplète/);
  });

  it("saas : configuration complète mais isolation non livrée → démarrage refusé (échec fermé)", () => {
    expect(() => validateStartup(completeSaas)).toThrow(/indisponible dans cette version/);
  });
});

describe("publicUrlHostname", () => {
  it("extrait l'hôte en minuscules, sans port ni point final", () => {
    expect(publicUrlHostname("https://Forms.Example.com")).toBe("forms.example.com");
    expect(publicUrlHostname("https://forms.example.com:443")).toBe("forms.example.com");
    expect(publicUrlHostname("https://forms.example.com.")).toBe("forms.example.com");
  });

  it("rend null quand l'URL manque ou est invalide", () => {
    expect(publicUrlHostname(null)).toBeNull();
    expect(publicUrlHostname(undefined)).toBeNull();
    expect(publicUrlHostname("")).toBeNull();
    expect(publicUrlHostname("pas-une-url")).toBeNull();
  });
});

describe("assertSaasUploadsReady", () => {
  const domain = { workspaceId: DEFAULT_WORKSPACE_ID, verifiedAt: new Date("2026-12-07T00:00:00Z") };
  const check = (overrides: Partial<Parameters<typeof assertSaasUploadsReady>[0]> = {}) => ({
    countFlatAttachments: async () => 0,
    findDomainByHostname: async () => domain,
    owningWorkspaceId: DEFAULT_WORKSPACE_ID,
    publicUrl: "https://forms.example.com",
    ...overrides,
  });

  it("passe quand aucune pièce FLAT ne subsiste et que l'hôte est un domaine vérifié de l'espace", async () => {
    await expect(assertSaasUploadsReady(check())).resolves.toBeUndefined();
  });

  it("refuse tant qu'une pièce FLAT subsiste, en nommant la commande", async () => {
    await expect(assertSaasUploadsReady(check({ countFlatAttachments: async () => 3 }))).rejects.toThrow(
      /migrate-uploads\.ts --to workspace/,
    );
  });

  it("refuse quand FORMS_PUBLIC_URL manque ou est invalide", async () => {
    await expect(assertSaasUploadsReady(check({ publicUrl: null }))).rejects.toThrow(/FORMS_PUBLIC_URL/);
    await expect(assertSaasUploadsReady(check({ publicUrl: "pas-une-url" }))).rejects.toThrow(/FORMS_PUBLIC_URL/);
  });

  it("refuse quand l'hôte n'est pas un domaine vérifié", async () => {
    await expect(assertSaasUploadsReady(check({ findDomainByHostname: async () => null }))).rejects.toThrow(/domaine vérifié/);
    await expect(
      assertSaasUploadsReady(check({ findDomainByHostname: async () => ({ workspaceId: DEFAULT_WORKSPACE_ID, verifiedAt: null }) })),
    ).rejects.toThrow(/domaine vérifié/);
  });

  it("refuse quand l'hôte appartient à un autre espace", async () => {
    await expect(
      assertSaasUploadsReady(check({ findDomainByHostname: async () => ({ workspaceId: "autre-espace", verifiedAt: new Date() }) })),
    ).rejects.toThrow(/autre espace/);
  });
});
