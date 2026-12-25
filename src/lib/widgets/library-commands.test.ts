// Fonctions serveur de la bibliothèque (ADR 0003) : droits et contrôles faits avant toute lecture en
// base. Les effets en base (isolation, versions figées, suppression refusée, journal) sont prouvés sur
// un PostgreSQL réel : scripts/widget-library-check.ts.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "../tenant/types";
import type { WidgetInput } from "./library-commands";

const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("../tenant/db", () => ({ tenantDb }));

const commands = await import("./library-commands");
const { createWidget, WidgetCommandError } = commands;

const user = (role: "OWNER" | "ADMIN" | "EDITOR" | "VIEWER"): TenantContext =>
  ({ workspaceId: "ws-zztest", mode: "self-hosted", actor: { type: "user", userId: "u-zztest", role } }) as TenantContext;
const apiKey = (scopes: string[]): TenantContext =>
  ({ workspaceId: "ws-zztest", mode: "self-hosted", actor: { type: "api_key", keyId: "k-zztest", scopes } }) as unknown as TenantContext;

const input = (over: Partial<WidgetInput> & { key?: string } = {}) => ({
  key: "zztest.compteur",
  name: "ZZTEST Compteur",
  summary: "Compte des points.",
  category: "calculation",
  icon: "calculator",
  author: "ZZTEST",
  definition: { kind: "field" as const, settings: [], permissions: [], value: { schema: { type: "string", maxLength: 100 } } },
  source: { type: "inline" as const, html: "<p>ZZTEST</p>", css: "", js: "" },
  ...over,
});

const refusal = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  return error instanceof WidgetCommandError ? error.code : error;
};

beforeEach(() => {
  tenantDb.mockReset();
  tenantDb.mockResolvedValue("ok");
});

describe("droits", () => {
  const writes: [string, (ctx: TenantContext) => Promise<unknown>][] = [
    ["créer", (ctx) => createWidget(ctx, input())],
    ["enregistrer", (ctx) => commands.saveWidgetDraft(ctx, "zztest.compteur", input())],
    ["activer", (ctx) => commands.activateWidgetVersion(ctx, "zztest.compteur", "1.0.0")],
    ["désactiver", (ctx) => commands.disableWidget(ctx, "zztest.compteur")],
    ["supprimer", (ctx) => commands.deleteWidget(ctx, "zztest.compteur")],
  ];

  it.each(writes)("%s : propriétaire et administrateur seulement", async (_name, run) => {
    for (const ctx of [user("EDITOR"), user("VIEWER"), apiKey(["forms:read", "forms:write"])]) expect(await refusal(run(ctx))).toBe("forbidden");
    expect(tenantDb).not.toHaveBeenCalled();
    for (const ctx of [user("OWNER"), user("ADMIN")]) expect(await refusal(run(ctx))).toBeNull();
  });

  it("lecture : tout membre, ou une clé forms:read", async () => {
    for (const ctx of [user("VIEWER"), user("EDITOR"), apiKey(["forms:read"])]) expect(await refusal(commands.listWidgets(ctx))).toBeNull();
    expect(await refusal(commands.listWidgets(apiKey([])))).toBe("forbidden");
    expect(await refusal(commands.getWidget({ ...user("OWNER"), actor: { type: "public" } } as TenantContext, "zztest.compteur"))).toBe("forbidden");
  });
});

describe("contrôles à l'enregistrement", () => {
  it.each([
    ["invalid_key", { key: "Pas valable" }],
    ["reserved_key", { key: "hbox.carte" }],
    ["reserved_key", { key: "new" }],
    ["reserved_key", { key: "fiche" }],
    // Une fois encodée, l'adresse dépasse la limite : l'export la rendrait impossible à réimporter.
    ["invalid_link", { demoUrl: `https://zztest.example/${"é".repeat(1000)}` }],
    ["invalid_manifest", { definition: { kind: "display", permissions: [] } }],
    ["invalid_link", { demoUrl: "http://zztest.example/" }],
    ["invalid_link", { videoUrl: "javascript:alert(1)" }],
    ["invalid_screenshot", { screenshot: "https://zztest.example/capture.png" }],
    ["invalid_screenshot", { screenshot: "data:image/svg+xml;base64,PHN2Zz4=" }],
    // Annoncée PNG, mais son contenu ne l'est pas.
    ["invalid_screenshot", { screenshot: "data:image/png;base64,PHN2Zz4=" }],
    ["invalid_screenshot", { screenshot: `data:image/jpeg;base64,/9j/${"A".repeat(500_000)}` }],
    ["invalid_name", { name: " " }],
    ["invalid_category", { category: "inconnue" }],
    ["invalid_icon", { icon: "<svg>" }],
    ["invalid_version", { version: "1.0" }],
    ["invalid_source", { source: { type: "inline", html: "", css: "", js: " " } }],
    ["invalid_source", { source: { type: "inline", html: "a\u0000", css: "", js: "" } }],
    ["invalid_source", { source: { type: "inline", html: "\ud800", css: "", js: "" } }],
    ["source_too_large", { source: { type: "inline", html: "é".repeat(140_000), css: "", js: "" } }],
    ["invalid_url", { source: { type: "hosted", url: "http://zztest.example/" } }],
    ["invalid_manifest", { definition: { kind: "field", settings: [], permissions: [] } }],
    ["invalid_manifest", { definition: { kind: "display", settings: [], permissions: [{ id: "uploads:write", raison: "ZZTEST" }] } }],
    ["reserved_setting", { definition: { kind: "display", settings: [{ key: "logic", type: "string", label: "x" }], permissions: [] } }],
  ])("%s", async (code, over) => {
    expect(await refusal(createWidget(user("OWNER"), input(over as Partial<WidgetInput>)))).toBe(code);
    expect(tenantDb).not.toHaveBeenCalled();
  });
});
