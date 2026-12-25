// Format du fichier d'échange (docs/widgets/fichier-de-widget.md) et contrôle complet d'un import, avant
// toute lecture en base. L'aller-retour entre deux espaces est prouvé sur un PostgreSQL réel :
// scripts/widget-library-check.ts.

import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "../tenant/types";
import { canonicalJson } from "./library-store";
import type { WidgetManifest } from "./manifest";
import { MAX_WIDGET_FILE_BYTES, WIDGET_FILE_MESSAGES } from "./widget-file-messages";
import { readWidgetFile, WidgetFileError, writeWidgetFile, type WidgetFileContent } from "./widget-file";

const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("../tenant/db", () => ({ tenantDb }));
const { exportWidget, importWidget, inspectWidgetFile } = await import("./library-exchange");
const { MAX_WIDGET_SCREENSHOT_BYTES, MAX_WIDGET_SOURCE_BYTES, WidgetCommandError } = await import("./library-commands");

const user = (role: "OWNER" | "ADMIN" | "EDITOR" | "VIEWER"): TenantContext =>
  ({ workspaceId: "ws-zztest", mode: "self-hosted", actor: { type: "user", userId: "u-zztest", role } }) as TenantContext;

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const content = (over: { card?: object; manifest?: object; source?: object } = {}): WidgetFileContent => ({
  card: {
    description: "ZZTEST long",
    category: "calculation",
    icon: "calculator",
    demoUrl: "https://zztest.example/demo",
    videoUrl: null,
    screenshot: PNG,
    accessible: true,
    ...over.card,
  },
  manifest: {
    id: "zztest.compteur",
    version: "1.0.0",
    contractVersion: "^1.1",
    runtime: "iframe",
    kind: "field",
    label: "ZZTEST Compteur",
    description: "Compte des points.",
    author: "ZZTEST",
    settings: [],
    permissions: [{ id: "network:fetch", hosts: ["zztest.example"], raison: "ZZTEST" }],
    value: { schema: { type: "string", maxLength: 10 } },
    ...over.manifest,
  } as unknown as WidgetManifest,
  source: { type: "inline", html: "<p>ZZTEST</p>", css: "", js: "", ...over.source } as WidgetFileContent["source"],
});

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
// Fichier à l'empreinte juste, quel que soit son contenu : ce que ferait un auteur malveillant.
const forged = (over: Parameters<typeof content>[0] = {}, top: object = {}) => {
  const inner = content(over);
  return bytes({ format: "trameforms-widget", formatVersion: 1, ...inner, checksum: createHash("sha256").update(canonicalJson(inner)).digest("hex"), ...top });
};

const code = async (run: () => unknown) => {
  try {
    await run();
    return "accepté";
  } catch (error) {
    if (error instanceof WidgetFileError || error instanceof WidgetCommandError) return error.code;
    throw error;
  }
};

beforeEach(() => {
  tenantDb.mockReset();
  tenantDb.mockResolvedValue(null);
});

describe("format", () => {
  it("relit ce qu'il écrit, à l'identique", () => {
    const text = writeWidgetFile(content());
    const { card, manifest, source } = readWidgetFile(bytes(text));
    expect({ card, manifest, source }).toEqual(content());
    expect(writeWidgetFile({ card, manifest, source } as unknown as WidgetFileContent)).toBe(text);
    expect(Object.keys(JSON.parse(text))).toEqual(["format", "formatVersion", "card", "manifest", "source", "checksum"]);
  });

  it("refuse d'écrire un fichier qu'il ne saurait pas relire", async () => {
    expect(await code(() => writeWidgetFile(content({ source: { js: "\u0001".repeat(200_000) } })))).toBe("not_exportable");
  });

  it("le code et la capture les plus lourds tiennent dans un fichier", async () => {
    const screenshot = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_WIDGET_SCREENSHOT_BYTES - 3)]).toString("base64")}`;
    const line = 'total("point", "zztest");\n';
    const js = line.repeat(Math.floor((MAX_WIDGET_SOURCE_BYTES - 100) / line.length));
    const text = writeWidgetFile(content({ card: { screenshot }, source: { js } }));
    expect(await code(() => inspectWidgetFile(user("OWNER"), bytes(text)))).toBe("accepté");
  });

  it.each([
    ["empty", new Uint8Array()],
    ["too_large", new Uint8Array(MAX_WIDGET_FILE_BYTES + 1)],
    ["unreadable", bytes("<html>")],
    ["unreadable", new Uint8Array([0x22, 0xff, 0x22])],
    ["unreadable", bytes(writeWidgetFile(content()).slice(0, -20))],
    ["not_a_widget", bytes("null")],
    ["not_a_widget", bytes({ id: "zztest" })],
    ["newer_format", forged({}, { formatVersion: 2, nouveau: true })],
    ["invalid_shape", forged({}, { formatVersion: "1" })],
    ["invalid_shape", forged({}, { workspaceId: "ws" })],
    ["invalid_shape", forged({ card: { icon: 3 } })],
    ["invalid_shape", forged({ card: { extra: "x" } })],
    ["invalid_shape", forged({ card: { demoUrl: undefined } })],
    ["invalid_shape", forged({ card: { videoUrl: 3 } })],
    ["invalid_shape", forged({ card: { screenshot: { data: PNG } } })],
    ["invalid_shape", forged({ card: { accessible: "oui" } })],
    ["invalid_shape", bytes(`{"format":"trameforms-widget","formatVersion":1,"card":{"description":"","category":"","icon":""},"source":{},"checksum":"","manifest":{"a":${"[".repeat(5000)}${"]".repeat(5000)}}}`)],
    ["bad_checksum", bytes(writeWidgetFile(content()).replace("<p>ZZTEST</p>", "<p>zztest</p>"))],
    ["bad_checksum", bytes(writeWidgetFile(content()).replace('"zztest.example"', '"ailleurs.example"'))],
    ["newer_contract", forged({ manifest: { contractVersion: "^1.2", nouveau: true } })],
    ["newer_contract", forged({ manifest: { contractVersion: "^2.0" } })],
  ])("%s", async (expected, file) => {
    expect(await code(() => readWidgetFile(file))).toBe(expected);
  });
});

describe("contrôle avant import", () => {
  it("résume le fichier, sans en rendre le code", async () => {
    const summary = await inspectWidgetFile(user("OWNER"), forged());
    expect(summary).toMatchObject({ key: "zztest.compteur", version: "1.0.0", name: "ZZTEST Compteur", updates: null, access: { hostedUrl: null, hosts: ["zztest.example"] } });
    expect(JSON.stringify(summary)).not.toContain("<p>");
  });

  it("garde un nom et une description piégés comme du texte", async () => {
    const label = "<img src=x onerror=alert(1)>";
    expect(await inspectWidgetFile(user("OWNER"), forged({ manifest: { label }, card: { description: "<script>alert(1)</script>" } }))).toMatchObject({
      name: label,
      description: "<script>alert(1)</script>",
    });
  });

  it.each([
    ["invalid_shape", { manifest: { $schema: "x" } }],
    ["invalid_shape", { manifest: { status: "specification" } }],
    ["invalid_shape", { manifest: { runtime: "component", entry: "src/x.js" } }],
    ["invalid_shape", { manifest: { label: " ZZTEST " } }],
    ["invalid_shape", { source: { secret: "x" } }],
    ["invalid_shape", { source: { type: "hosted", url: "https://zztest.example" } }],
    // Lien ou capture qu'il faudrait corriger : adresse non normalisée, vide au lieu de null, base64 relâché.
    ["invalid_shape", { card: { demoUrl: "https://ZZTEST.example/demo" } }],
    ["invalid_shape", { card: { videoUrl: "" } }],
    ["invalid_shape", { card: { screenshot: "data:image/png;base64,iVBORw0KGgp=" } }],
    ["invalid_link", { card: { demoUrl: "http://zztest.example/demo" } }],
    ["invalid_link", { card: { videoUrl: "javascript:alert(1)" } }],
    ["invalid_link", { card: { videoUrl: "https://moi:secret@zztest.example/" } }],
    ["invalid_screenshot", { card: { screenshot: "https://zztest.example/capture.png" } }],
    ["invalid_screenshot", { card: { screenshot: "data:image/svg+xml;base64,PHN2Zz4=" } }],
    ["invalid_screenshot", { card: { screenshot: "data:image/png;base64,PHN2Zz4=" } }],
    ["invalid_screenshot", { card: { screenshot: `data:image/jpeg;base64,/9j/${"A".repeat(420_000)}` } }],
    ["invalid_manifest", { manifest: { settings: "x" } }],
    ["invalid_manifest", { manifest: { settings: undefined } }],
    ["invalid_manifest", { manifest: { settings: [{ key: "a", label: "A", type: { toString: 1 } }] } }],
    ["invalid_manifest", { manifest: { settings: [{ key: "a", label: "A", type: ["string"] }] } }],
    ["invalid_manifest", { manifest: { contractVersion: { toString: 1 } } }],
    ["invalid_manifest", { manifest: { permissions: [{ id: "form:fields:read", raison: "x" }] } }],
    ["invalid_manifest", { manifest: { contractVersion: "1.1" } }],
    ["invalid_manifest", { manifest: { permissions: [{ id: "uploads:write", raison: "x" }] } }],
    ["invalid_manifest", { manifest: { permissions: [{ id: "network:fetch", hosts: ["a; script-src *"], raison: "x" }] } }],
    ["invalid_manifest", { manifest: { value: { schema: { type: "string", maxLength: 100, pattern: "^(a+)+$" } } } }],
    ["reserved_setting", { manifest: { settings: [{ key: "logic", type: "string", label: "x" }] } }],
    ["reserved_key", { manifest: { id: "hbox.carte" } }],
    ["reserved_key", { manifest: { id: "new" } }],
    ["reserved_key", { manifest: { id: "fiche" } }],
    ["invalid_manifest", { manifest: { id: "zztest.compteur.trop" } }],
    ["invalid_version", { manifest: { version: "01.0.0" } }],
    ["invalid_name", { manifest: { label: "x".repeat(81) } }],
    ["invalid_category", { card: { category: "constructor" } }],
    ["invalid_icon", { card: { icon: "<svg>" } }],
    ["invalid_url", { source: { type: "hosted", url: "javascript:alert(1)" } }],
    ["invalid_source", { source: { html: "", js: " " } }],
    ["invalid_source", { source: { js: "a\u0000" } }],
    ["source_too_large", { source: { js: "a".repeat(300_000) } }],
  ])("%s : %o", async (expected, over) => {
    expect(await code(() => inspectWidgetFile(user("OWNER"), forged(over)))).toBe(expected);
    expect(tenantDb).not.toHaveBeenCalled();
  });

  // Empreinte juste et une seule valeur déplacée : accepté ou refusé avec un message, jamais une exception
  // (`code` relance tout ce qui n'est pas un refus).
  it("aucune valeur inattendue ne fait planter le contrôle", async () => {
    const full = content({
      manifest: {
        settings: [
          { key: "ton", type: "select", label: "Ton", options: ["a", "b"], default: "a", help: "x", hideLabel: false, disabled: false },
          { key: "pas", type: "number", label: "Pas", default: 1, showIf: { key: "ton", equals: "a" } },
        ],
        value: { schema: { type: "object", additionalProperties: false, required: ["a"], properties: { a: { type: "string", maxLength: 9, pattern: "^a$" }, b: { enum: ["x"] } } } },
        multiplePerForm: true,
        required: false,
        defaultLabel: "ZZTEST",
        hideLabel: false,
        height: 100,
      },
    });
    const odd = [null, true, 0, -1.5, "", "x", "\ud800", [], [null], [[]], {}, { toString: 1 }, { length: 1 }, JSON.parse('{"__proto__":{"a":1}}')];
    const pathsOf = (value: unknown, path: string[] = []): string[][] =>
      typeof value === "object" && value !== null ? [path, ...Object.entries(value).flatMap(([key, item]) => pathsOf(item, [...path, key]))] : [path];
    const paths = pathsOf(full).filter((path) => path.length > 0);
    expect(paths.length).toBeGreaterThan(50);
    expect(await code(() => inspectWidgetFile(user("OWNER"), forged(full)))).toBe("accepté");
    for (const path of paths) {
      for (const value of [undefined, ...odd]) {
        const changed = structuredClone(full) as unknown as Record<string, unknown>;
        const parent = path.slice(0, -1).reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, changed);
        parent[path.at(-1)!] = value;
        const inner = JSON.parse(JSON.stringify(changed));
        const file = bytes({ format: "trameforms-widget", formatVersion: 1, ...inner, checksum: createHash("sha256").update(canonicalJson(inner)).digest("hex") });
        expect(await code(() => inspectWidgetFile(user("OWNER"), file)), `${path.join(".")} = ${JSON.stringify(value)}`).toEqual(expect.any(String));
      }
    }
  });

  it("propriétaire et administrateur seulement", async () => {
    for (const role of ["EDITOR", "VIEWER"] as const) {
      expect(await code(() => inspectWidgetFile(user(role), forged()))).toBe("forbidden");
      expect(await code(() => importWidget(user(role), forged(), "x"))).toBe("forbidden");
    }
    expect(tenantDb).not.toHaveBeenCalled();
  });

  it("n'installe pas un autre fichier que celui qui a été vérifié", async () => {
    const { checksum } = await inspectWidgetFile(user("OWNER"), forged());
    tenantDb.mockClear();
    expect(await code(() => importWidget(user("OWNER"), forged({ source: { js: "autre()" } }), checksum))).toBe("changed");
    expect(tenantDb).not.toHaveBeenCalled();
  });

  it("exporter ce qui vient d'être importé redonne le même fichier, présentation comprise", async () => {
    const rows: Record<string, Record<string, unknown>> = {};
    const table = (name: string) => ({
      findFirst: async () => rows[name] ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => (rows[name] = { activeVersion: null, publishedAt: null, ...data, id: `${name}-zztest` }),
    });
    const db = { widget: table("widget"), widgetVersion: table("widgetVersion"), auditLog: { create: async () => null } };
    tenantDb.mockImplementation((_ctx: TenantContext, run: (client: typeof db) => unknown) => run(db));
    const text = writeWidgetFile(content({ card: { videoUrl: "https://zztest.example/video?v=1" } }));
    const { checksum } = await inspectWidgetFile(user("OWNER"), bytes(text));
    await importWidget(user("OWNER"), bytes(text), checksum);
    expect(rows.widget).toMatchObject({ origin: "IMPORTED", demoUrl: "https://zztest.example/demo", videoUrl: "https://zztest.example/video?v=1", screenshot: PNG, accessible: true });
    expect((await exportWidget(user("OWNER"), "zztest.compteur")).text).toBe(text);
  });

  it("chaque refus a un message", () => {
    for (const message of Object.values(WIDGET_FILE_MESSAGES)) expect(message.length).toBeGreaterThan(10);
  });
});
