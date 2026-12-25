// Actions de la bibliothèque : refus lisibles, espace pris de la session, fichier borné avant lecture.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRole } from "@/lib/tenant/types";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), tenantDb: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/admin-dal", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: mocks.tenantDb }));

const actions = await import("./library-actions");
const { MAX_WIDGET_FILE_BYTES, WIDGET_FILE_MESSAGES } = await import("@/lib/widgets/widget-file-messages");
const { WIDGET_COMMAND_MESSAGES } = await import("@/lib/widgets/library-messages");
const { widgetChecksum } = await import("@/lib/widgets/library-store");

const as = (role: MemberRole) => mocks.requireAdmin.mockImplementation(async (slug: string) => ({ userId: "u-zztest", email: "", workspaceId: `ws-${slug}`, workspaceSlug: slug, role }));
const upload = (content: BlobPart) => {
  const data = new FormData();
  data.set("file", new File([content], "zztest.trameforms-widget"));
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  as("OWNER");
});

describe("actions de la bibliothèque", () => {
  it.each(["EDITOR", "VIEWER"] as const)("refuse toute écriture à %s, avec une explication", async (role) => {
    as(role);
    const results = [
      await actions.activateWidgetAction("a", "zztest.x", "1.0.0", "vue"),
      await actions.disableWidgetAction("a", "zztest.x"),
      await actions.deleteWidgetAction("a", "zztest.x"),
      await actions.duplicateWidgetAction("a", "zztest.x"),
      await actions.inspectWidgetFileAction("a", upload("{}")),
      await actions.importWidgetAction("a", upload("{}")),
    ];
    for (const result of results) expect(result).toEqual({ ok: false, error: "Votre rôle ne permet pas cette action sur les widgets." });
    expect(mocks.tenantDb).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("travaille dans l'espace de la session, puis rafraîchit la bibliothèque", async () => {
    mocks.tenantDb.mockResolvedValue({ key: "zztest.x", version: "1.0.0", versionId: "v" });
    expect(await actions.activateWidgetAction("b", "zztest.x", "1.0.0", "vue")).toMatchObject({ ok: true });
    expect(mocks.tenantDb.mock.calls[0][0]).toMatchObject({ workspaceId: "ws-b" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/w/b/widgets", "layout");
  });

  it("n'active que le contenu montré dans la confirmation", async () => {
    const manifest = {
      id: "zztest.compteur",
      version: "1.0.0",
      contractVersion: "^1.1",
      runtime: "iframe",
      kind: "field",
      label: "ZZTEST",
      description: "ZZTEST",
      author: "ZZTEST",
      settings: [],
      permissions: [],
      value: { schema: { type: "string", maxLength: 10 } },
    };
    const source = { type: "inline", html: "<p>ZZTEST</p>", css: "", js: "" } as const;
    const checksum = widgetChecksum(manifest, source);
    const update = vi.fn();
    const db = {
      widget: { findFirst: async () => ({ id: "w", key: "zztest.compteur", status: "DRAFT", activeVersion: null }), update },
      widgetVersion: { findFirst: async () => ({ id: "v", version: "1.0.0", manifest, source, checksum, publishedAt: null }), update },
      auditLog: { create: vi.fn() },
      $queryRaw: async () => [],
    };
    mocks.tenantDb.mockImplementation((_ctx: unknown, run: (client: typeof db) => unknown) => run(db));

    // Brouillon changé ailleurs depuis l'affichage, puis appel forgé sans empreinte.
    const stale = { ok: false, error: WIDGET_COMMAND_MESSAGES.stale_draft };
    expect(await actions.activateWidgetAction("a", "zztest.compteur", "1.0.0", "ancienne")).toEqual(stale);
    expect(await actions.activateWidgetAction("a", "zztest.compteur", "1.0.0", undefined as unknown as string)).toEqual(stale);
    expect(update).not.toHaveBeenCalled();

    expect(await actions.activateWidgetAction("a", "zztest.compteur", "1.0.0", checksum)).toEqual({ ok: true, key: "zztest.compteur", version: "1.0.0", versionId: "v" });
    expect(update).toHaveBeenCalledWith({ where: { id: "w" }, data: { status: "ACTIVE", activeVersion: "1.0.0" } });
  });

  it("refuse un fichier absent, trop gros ou étranger", async () => {
    expect(await actions.inspectWidgetFileAction(undefined, new FormData())).toEqual({ ok: false, error: WIDGET_FILE_MESSAGES.empty });
    expect(await actions.inspectWidgetFileAction(undefined, upload("x".repeat(MAX_WIDGET_FILE_BYTES + 1)))).toEqual({ ok: false, error: WIDGET_FILE_MESSAGES.too_large });
    expect(await actions.importWidgetAction(undefined, upload("<html>"))).toEqual({ ok: false, error: WIDGET_FILE_MESSAGES.unreadable });
  });

  it("ne transforme pas une panne en refus", async () => {
    mocks.tenantDb.mockRejectedValue(new Error("base injoignable"));
    await expect(actions.disableWidgetAction(undefined, "zztest.x")).rejects.toThrow("base injoignable");
  });
});
