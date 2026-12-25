// Actions de l'éditeur de widgets : droits, espace de la session, cycle de vie et travail d'un autre jamais
// écrasé. Les vraies fonctions serveur tournent sur une petite base en mémoire, rangée par espace ; la RLS
// et les versions figées se prouvent sur PostgreSQL (scripts/widget-library-check.ts).

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/lib/tenant/types";

type Row = Record<string, unknown> & { id: string };
const mocks = vi.hoisted(() => ({ getSession: vi.fn(), revalidatePath: vi.fn(), tenantDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/admin-dal", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: mocks.tenantDb }));
vi.mock("@/lib/tenant/context", () => ({
  adminTenantContext: (session: { workspaceId: string; userId: string; role: string }) => ({
    workspaceId: session.workspaceId,
    mode: "self-hosted",
    actor: { type: "user", userId: session.userId, role: session.role },
  }),
}));

const { activateWidget, createWidgetDraft, deactivateWidget, saveWidget, startWidgetVersion } = await import("./actions");
const { starterState, widgetInput } = await import("./editor-model");
const { WIDGET_COMMAND_MESSAGES } = await import("@/lib/widgets/library-messages");
const { T } = await import("./messages");

const KEY = "zztest.compteur";
const input = (over: Parameters<typeof widgetInput>[0] | object = {}) =>
  widgetInput({ ...starterState("ZZTEST"), key: KEY, name: "ZZTEST Compteur", summary: "Compte des points.", ...over });

let tables: Record<"widget" | "widgetVersion", Row[]>;
let audit: string[];
let serial: number;

function table(rows: () => Row[]) {
  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([name, wanted]) => (wanted !== null && typeof wanted === "object" ? row[name] !== null : row[name] === wanted));
  const find = (where: Record<string, unknown>) => rows().filter((row) => matches(row, where));
  return {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      if (!where.workspaceId) throw new Error("requête sans espace");
      return structuredClone(find(where)[0] ?? null);
    },
    findMany: async ({ where }: { where: Record<string, unknown> }) => structuredClone(find(where)),
    create: async ({ data }: { data: object }) => {
      const row = { status: "DRAFT", activeVersion: null, publishedAt: null, demoUrl: null, videoUrl: null, screenshot: null, accessible: false, ...data, id: `r${++serial}` } as Row;
      rows().push(row);
      return row;
    },
    update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) =>
      Object.assign(find(where)[0], Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))),
  };
}

const signIn = (role: string, workspaceId = "ws-a") => mocks.getSession.mockResolvedValue({ userId: "u-zztest", role, workspaceId });
const errorOf = (result: Awaited<ReturnType<typeof saveWidget>>) => (result.ok ? null : result.error);
async function done(action: ReturnType<typeof saveWidget>) {
  const result = await action;
  if (!result.ok) throw new Error(result.error);
  return result.view;
}

beforeEach(() => {
  vi.clearAllMocks();
  tables = { widget: [], widgetVersion: [] };
  audit = [];
  serial = 0;
  const db = {
    widget: table(() => tables.widget),
    widgetVersion: table(() => tables.widgetVersion),
    auditLog: { create: async ({ data }: { data: { action: string; targetId: string } }) => audit.push(`${data.action} ${data.targetId}`) },
    $queryRaw: async () => [],
  };
  mocks.tenantDb.mockImplementation((_ctx: TenantContext, run: (client: typeof db) => unknown) => run(db));
  signIn("OWNER");
});

describe("parcours de l'éditeur", () => {
  it("créer, enregistrer, activer, nouvelle version, désactiver", async () => {
    const created = await done(createWidgetDraft(undefined, KEY, input()));
    expect(created).toMatchObject({ key: KEY, status: "DRAFT", activeVersion: null, shown: { version: "1.0.0", isDraft: true, hosts: [], hosted: false }, publishedForms: [] });

    const saved = await done(saveWidget(undefined, KEY, input({ hosts: "api.zztest.example" }), created.revision));
    // Les hôtes à montrer avant l'activation viennent de ce qui est enregistré.
    expect(saved.shown).toMatchObject({ version: "1.0.0", hosts: ["api.zztest.example"] });

    const active = await done(activateWidget(undefined, KEY, "1.0.0", saved.shown!.checksum));
    expect(active).toMatchObject({ status: "ACTIVE", activeVersion: "1.0.0", shown: { isDraft: false } });

    const next = await done(startWidgetVersion(undefined, KEY));
    expect(next).toMatchObject({ status: "ACTIVE", activeVersion: "1.0.0", shown: { version: "1.1.0", isDraft: true } });
    expect(widgetInput(next.state!)).toEqual(widgetInput(active.state!));
    // Un brouillon déjà ouvert est rendu tel quel.
    expect((await done(startWidgetVersion(undefined, KEY))).shown).toEqual(next.shown);
    expect(tables.widgetVersion).toHaveLength(2);

    expect(await done(deactivateWidget(undefined, KEY))).toMatchObject({ status: "DISABLED", activeVersion: "1.0.0" });
    expect(audit).toEqual([`widget.create ${KEY}`, `widget.activate ${KEY}@1.0.0`, `widget.disable ${KEY}`]);
    expect(mocks.revalidatePath).toHaveBeenLastCalledWith("/admin/widgets", "layout");
  });

  it("n'écrase ni n'active ce qu'un autre a changé entre-temps", async () => {
    const opened = await done(createWidgetDraft(undefined, KEY, input()));
    await done(saveWidget(undefined, KEY, input({ html: "<p>Autre onglet</p>" }), opened.revision));
    const before = structuredClone(tables);
    expect(errorOf(await saveWidget(undefined, KEY, input({ html: "<p>Moi</p>" }), opened.revision))).toBe(WIDGET_COMMAND_MESSAGES.stale_draft);
    expect(errorOf(await activateWidget(undefined, KEY, "1.0.0", opened.shown!.checksum))).toBe(WIDGET_COMMAND_MESSAGES.stale_draft);
    expect(tables).toEqual(before);
  });

  it.each([
    ["catégorie", { category: "datetime" }],
    ["icône", { icon: "star" }],
    ["description", { description: "Autre onglet" }],
    ["lien", { demoUrl: "https://zztest.example/demo" }],
    ["capture", { screenshot: "data:image/png;base64,iVBORw0KGgo=" }],
    ["accessible", { accessible: true }],
  ])("n'écrase pas la fiche changée ailleurs : %s", async (_name, over) => {
    const opened = await done(createWidgetDraft(undefined, KEY, input()));
    const other = await done(saveWidget(undefined, KEY, input(over), opened.revision));
    // Le code du brouillon est le même : seule la fiche a bougé.
    expect(other.shown!.checksum).toBe(opened.shown!.checksum);
    expect(errorOf(await saveWidget(undefined, KEY, input(), opened.revision))).toBe(WIDGET_COMMAND_MESSAGES.stale_draft);
    expect(await done(saveWidget(undefined, KEY, input(), other.revision))).toMatchObject({ revision: opened.revision });
  });
});

describe("refus", () => {
  const attempts: [string, () => ReturnType<typeof saveWidget>][] = [
    ["créer", () => createWidgetDraft("a", "zztest.autre", input())],
    ["enregistrer", () => saveWidget("a", KEY, input(), "x")],
    ["activer", () => activateWidget("a", KEY, "1.0.0", "x")],
    ["désactiver", () => deactivateWidget("a", KEY)],
  ];

  it.each(attempts)("%s : un éditeur et un lecteur sont refusés, sans toucher à la base", async (_name, attempt) => {
    for (const role of ["EDITOR", "VIEWER"]) {
      signIn(role);
      expect(errorOf(await attempt())).toBe(WIDGET_COMMAND_MESSAGES.forbidden);
    }
    expect(mocks.tenantDb).not.toHaveBeenCalled();
  });

  it("nouvelle version : un éditeur est refusé et rien n'est créé", async () => {
    const { shown } = await done(createWidgetDraft(undefined, KEY, input()));
    await done(activateWidget(undefined, KEY, "1.0.0", shown!.checksum));
    signIn("EDITOR");
    expect(errorOf(await startWidgetVersion(undefined, KEY))).toBe(WIDGET_COMMAND_MESSAGES.forbidden);
    expect(tables.widgetVersion).toHaveLength(1);
  });

  it("un autre espace ne trouve pas le widget", async () => {
    await done(createWidgetDraft("a", KEY, input()));
    const before = structuredClone(tables);
    signIn("OWNER", "ws-b");
    for (const [name, attempt] of [...attempts.slice(1), ["nouvelle version", () => startWidgetVersion("b", KEY)] as const]) {
      expect(errorOf(await attempt()), name).toBe(WIDGET_COMMAND_MESSAGES.not_found);
    }
    expect(tables).toEqual(before);
  });

  it("session expirée : un message, pas de redirection", async () => {
    mocks.getSession.mockResolvedValue(null);
    for (const [, attempt] of attempts) expect(errorOf(await attempt())).toBe(T.sessionExpired);
    expect(mocks.tenantDb).not.toHaveBeenCalled();
  });

  it("une saisie falsifiée est refusée avec un message", async () => {
    expect(errorOf(await createWidgetDraft(undefined, KEY, null as never))).toBe(WIDGET_COMMAND_MESSAGES.invalid_name);
    // « new » est l'adresse de l'écran de création.
    expect(errorOf(await createWidgetDraft(undefined, "new", input()))).toBe(WIDGET_COMMAND_MESSAGES.reserved_key);
    // Le numéro de version et l'origine ne se choisissent pas depuis l'éditeur.
    const { shown } = await done(createWidgetDraft(undefined, KEY, { ...input(), version: "9.0.0", origin: "IMPORTED" } as never));
    expect(shown!.version).toBe("1.0.0");
    expect(tables.widget[0].origin).toBe("CREATED");
  });
});
