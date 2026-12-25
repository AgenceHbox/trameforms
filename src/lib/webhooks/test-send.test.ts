import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifySignatureHeader } from "../connectors/signature";
import type { TenantContext } from "../tenant/types";
import { encryptSecret } from "./crypto";
import { sendTestEvent, TEST_EVENT_TYPE } from "./test-send";

// Base SIMULÉE : `tenantDb` est remplacé par un double qui exécute le callback sur un faux client.
// Aucune DATABASE_URL, aucune connexion réelle, aucun appel réseau (l'envoi est un espion).
const state = vi.hoisted(() => ({
  endpoint: null as null | { id: string; url: string; enabled: boolean; secretCiphertext: string },
  audit: [] as Record<string, unknown>[],
}));

vi.mock("../tenant/db", () => ({
  tenantDb: async (_ctx: unknown, fn: (db: unknown) => Promise<unknown>) =>
    fn({
      webhookEndpoint: { findUnique: async () => state.endpoint },
      auditLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          state.audit.push(args.data);
          return args.data;
        },
      },
    }),
}));

const KEY = randomBytes(32).toString("base64");
const SECRET = "ZZTEST-secret-value";
const ctx: TenantContext = {
  workspaceId: "ws-zztest",
  mode: "saas",
  actor: { type: "user", userId: "user-zztest", role: "OWNER" },
};
const publicResolver = async () => ["93.184.216.34"];

function setEndpoint(over: Partial<NonNullable<typeof state.endpoint>> = {}) {
  state.endpoint = {
    id: "ep-zztest",
    url: "https://hooks.example.test/ZZTEST",
    enabled: true,
    secretCiphertext: encryptSecret(SECRET, KEY),
    ...over,
  };
}

beforeEach(() => {
  state.endpoint = null;
  state.audit = [];
});

describe("sendTestEvent", () => {
  it("expose le type d'événement de test", () => {
    expect(TEST_EVENT_TYPE).toBe("trameforms.test.v1");
  });

  it("signe l'événement au format RÉEL des livraisons (t=<unix>,v1=<hex>) et trace le succès", async () => {
    setEndpoint();
    const send = vi.fn(async () => ({ status: 200, ok: true, redirected: false }));
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.reason).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);

    const [url, target, request] = send.mock.calls[0] as unknown as [URL, { host: string; hostHeader: string }, { body: string; headers: Record<string, string> }];
    expect(url.hostname).toBe("hooks.example.test");
    expect(target.host).toBe("93.184.216.34"); // cible épinglée, pas de re-résolution
    expect(target.hostHeader).toBe("hooks.example.test");

    const body = JSON.parse(request.body);
    expect(Object.keys(body).sort()).toEqual(["endpointId", "timestamp", "type", "workspaceId"]);
    expect(body).toMatchObject({ type: "trameforms.test.v1", workspaceId: "ws-zztest", endpointId: "ep-zztest" });

    // Le vérificateur de PRODUCTION (celui des vraies livraisons) accepte l'en-tête du test.
    const header = request.headers["X-Trameforms-Signature"];
    expect(verifySignatureHeader({ header, rawBody: request.body, secrets: [SECRET] })).toMatchObject({ ok: true });
    // Un autre secret ne correspond pas.
    expect(verifySignatureHeader({ header, rawBody: request.body, secrets: ["ZZTEST-other-secret"] })).toEqual({
      ok: false,
      reason: "mismatch",
    });
    // L'en-tête d'horodatage est bien le `t` de la signature.
    expect(header).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(header.split(",")[0]).toBe(`t=${request.headers["X-Trameforms-Timestamp"]}`);
    expect(request.body).not.toContain(SECRET);

    expect(state.audit).toEqual([
      { workspaceId: "ws-zztest", actorType: "user", actorId: "user-zztest", action: "webhook.test", targetId: "endpoint:ep-zztest" },
    ]);
  });

  it("garde SSRF : en saas, une URL qui résout vers le réseau privé est refusée, rien n'est envoyé, l'échec est tracé à part", async () => {
    setEndpoint();
    const send = vi.fn();
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: async () => ["10.0.0.5"], send });

    expect(result).toEqual({ ok: false, status: null, latencyMs: null, reason: "ssrf_private" });
    expect(JSON.stringify(result)).not.toContain("10.0.0.5");
    expect(send).not.toHaveBeenCalled();
    expect(state.audit).toEqual([
      { workspaceId: "ws-zztest", actorType: "user", actorId: "user-zztest", action: "webhook.test_failed", targetId: "endpoint:ep-zztest:ssrf_private" },
    ]);
    expect(JSON.stringify(state.audit)).not.toContain("hooks.example.test");
  });

  it("garde SSRF : en self-hosted, le réseau privé est autorisé", async () => {
    setEndpoint();
    const send = vi.fn(async () => ({ status: 204, ok: true, redirected: false }));
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "self-hosted", encryptionKey: KEY, resolver: async () => ["10.0.0.5"], send });
    expect(result.ok).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("garde SSRF : http refusé hors hôtes tolérés (raison fermée)", async () => {
    setEndpoint({ url: "http://hooks.example.test/ZZTEST" });
    const send = vi.fn();
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });
    expect(result).toMatchObject({ ok: false, reason: "https_required" });
    expect(send).not.toHaveBeenCalled();
    expect(state.audit[0]).toMatchObject({ action: "webhook.test_failed", targetId: "endpoint:ep-zztest:https_required" });
  });

  it("hôte introuvable : raison fermée, aucune adresse renvoyée", async () => {
    setEndpoint();
    const send = vi.fn();
    const result = await sendTestEvent(ctx, "ep-zztest", {
      mode: "saas",
      encryptionKey: KEY,
      resolver: async () => {
        throw new Error("ENOTFOUND");
      },
      send,
    });
    expect(result).toEqual({ ok: false, status: null, latencyMs: null, reason: "host_not_found" });
    expect(send).not.toHaveBeenCalled();
  });

  it("réponse HTTP en erreur : statut renvoyé, raison « http », échec tracé avec le code", async () => {
    setEndpoint();
    const send = vi.fn(async () => ({ status: 500, ok: false, redirected: false }));
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });
    expect(result).toMatchObject({ ok: false, status: 500, reason: "http" });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(state.audit).toEqual([
      { workspaceId: "ws-zztest", actorType: "user", actorId: "user-zztest", action: "webhook.test_failed", targetId: "endpoint:ep-zztest:http-500" },
    ]);
  });

  it("redirection : raison « redirect », jamais suivie", async () => {
    setEndpoint();
    const send = vi.fn(async () => ({ status: 302, ok: false, redirected: true }));
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });
    expect(result).toMatchObject({ ok: false, status: 302, reason: "redirect" });
    expect(state.audit[0]).toMatchObject({ action: "webhook.test_failed", targetId: "endpoint:ep-zztest:redirect" });
  });

  it("erreur réseau : raison « network », le message brut ne franchit pas la frontière", async () => {
    setEndpoint();
    const send = vi.fn(async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:443");
    });
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });
    expect(result).toMatchObject({ ok: false, status: null, reason: "network" });
    expect(JSON.stringify(result)).not.toContain("10.0.0.5");
    expect(state.audit[0]).toMatchObject({ action: "webhook.test_failed", targetId: "endpoint:ep-zztest:network" });
  });

  it("délai dépassé : raison « timeout »", async () => {
    setEndpoint();
    const send = vi.fn(async () => {
      throw new Error("Délai d'envoi dépassé");
    });
    const result = await sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, resolver: publicResolver, send });
    expect(result).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("jette si le point est introuvable, désactivé, ou si la clé manque (aucun envoi, aucun tracé)", async () => {
    const send = vi.fn();
    await expect(sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, send })).rejects.toThrow(/introuvable/);
    setEndpoint({ enabled: false });
    await expect(sendTestEvent(ctx, "ep-zztest", { mode: "saas", encryptionKey: KEY, send })).rejects.toThrow(/désactivé/);
    setEndpoint();
    const saved = process.env.TRAMEFORMS_ENCRYPTION_KEY;
    delete process.env.TRAMEFORMS_ENCRYPTION_KEY;
    try {
      await expect(sendTestEvent(ctx, "ep-zztest", { mode: "saas", send })).rejects.toThrow(/manquant/);
    } finally {
      if (saved !== undefined) process.env.TRAMEFORMS_ENCRYPTION_KEY = saved;
    }
    expect(send).not.toHaveBeenCalled();
    expect(state.audit).toHaveLength(0);
  });
});
