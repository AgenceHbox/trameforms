import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Base simulée en mémoire, commune à tous les espaces : si une requête oubliait `workspaceId`, l'espace
// voisin serait touché. Les fichiers sont réels (dossier temporaire). La RLS, les clés étrangères et les
// transactions sont prouvées sur PostgreSQL par scripts/rgpd-retention-proof.ts.
vi.mock("../tenant/db", () => ({ tenantDb: vi.fn() }));
vi.mock("../mode", () => ({ getMode: vi.fn(() => "saas") }));

const { tenantDb } = await import("../tenant/db");
const { getMode } = await import("../mode");
const { DEFAULT_WORKSPACE_ID } = await import("../tenant/types");
const {
  cancelWorkspaceDeletion,
  PURGE_BATCH,
  PURGE_ORDER,
  PURGED_WITH_WORKSPACE,
  purgeDeletedWorkspace,
  purgeDeletedWorkspacesAll,
  requestWorkspaceDeletion,
} = await import("./workspace-deletion");

type Row = Record<string, unknown>;
type Tx = Parameters<typeof requestWorkspaceDeletion>[0];

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOW = new Date("2027-01-01T00:00:00Z");
const later = (days: number) => new Date(NOW.getTime() + days * 24 * 3_600_000);

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, cond]) => {
    const value = row[key] ?? null;
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as { in?: unknown[]; lte?: Date };
      if (c.in) return c.in.includes(value);
      if (c.lte) return value !== null && (value as Date) <= c.lte;
      throw new Error(`opérateur non simulé : ${JSON.stringify(cond)}`);
    }
    return value === cond;
  });
}

let tables: Record<string, Row[]>;
let deleteError: { model: string } | null;

function delegate(model: string) {
  const rows = () => (tables[model] ??= []);
  const apply = (row: Row, data: Row) => {
    for (const [key, value] of Object.entries(data)) {
      const increment = (value as { increment?: number } | null)?.increment;
      row[key] = increment === undefined ? value : ((row[key] as number) ?? 0) + increment;
    }
  };
  const find = (where: Row) => rows().filter((row) => matches(row, where));
  return {
    findMany: async ({ where, take }: { where: Row; take?: number }) => find(where).slice(0, take).map((row) => ({ ...row })),
    findFirst: async ({ where }: { where: Row }) => find(where)[0] ?? null,
    findUnique: async ({ where }: { where: Row }) =>
      find((where.workspaceId_userId as Row | undefined) ?? where)[0] ?? null,
    findUniqueOrThrow: async ({ where }: { where: Row }) => find(where)[0],
    create: async ({ data }: { data: Row }) => {
      const row = { id: `${model}-${rows().length + 1}`, ...data };
      rows().push(row);
      return row;
    },
    update: async ({ where, data }: { where: Row; data: Row }) => apply(find(where)[0], data),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = find(where);
      found.forEach((row) => apply(row, data));
      return { count: found.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      if (deleteError?.model === model) throw new Error("base coupée");
      const found = new Set(find(where));
      tables[model] = rows().filter((row) => !found.has(row));
      return { count: found.size };
    },
  };
}

const db = new Proxy({} as Record<string, unknown>, {
  get: (_target, model: string) => (model === "$executeRaw" ? async () => 0 : delegate(model)),
}) as unknown as Tx;

const deletionOf = (workspaceId: string) => tables.workspaceDeletion.filter((row) => row.workspaceId === workspaceId);
const statusOf = (workspaceId: string) => tables.workspace.find((row) => row.id === workspaceId)?.status;
const rowsOf = (workspaceId: string) =>
  [...PURGE_ORDER, ...PURGED_WITH_WORKSPACE].filter((model) => tables[model].some((row) => row.workspaceId === workspaceId));

let uploads: string;

beforeEach(async () => {
  uploads = await mkdtemp(path.join(os.tmpdir(), "trameforms-deletion-"));
  process.env.UPLOAD_DIR = uploads;
  deleteError = null;
  tables = {
    workspaceDeletion: [],
    workspace: [
      { id: A, slug: "zztest-a", status: "ACTIVE" },
      { id: B, slug: "zztest-b", status: "ACTIVE" },
      { id: DEFAULT_WORKSPACE_ID, slug: "default", status: "ACTIVE" },
    ],
  };
  for (const model of [...PURGE_ORDER, ...PURGED_WITH_WORKSPACE]) {
    tables[model] = [A, B].map((workspaceId) => ({ id: `${model}-${workspaceId}`, workspaceId }));
  }
  tables.membership = [
    { workspaceId: A, userId: "owner", role: "OWNER" },
    { workspaceId: A, userId: "admin", role: "ADMIN" },
    { workspaceId: B, userId: "owner", role: "OWNER" },
    { workspaceId: DEFAULT_WORKSPACE_ID, userId: "owner", role: "OWNER" },
  ];
  for (const workspaceId of [A, B]) {
    await mkdir(path.join(uploads, workspaceId));
    await writeFile(path.join(uploads, workspaceId, "zztest"), "ZZTEST");
  }
  vi.mocked(getMode).mockReturnValue("saas");
  vi.mocked(tenantDb).mockImplementation((async (_ctx: unknown, fn: (tx: Tx) => unknown) => fn(db)) as never);
});

afterEach(async () => {
  delete process.env.UPLOAD_DIR;
  vi.restoreAllMocks();
  await rm(uploads, { recursive: true, force: true });
});

const request = (workspaceId = A, userId = "owner") => requestWorkspaceDeletion(db, { workspaceId, userId, now: NOW });

describe("demande et annulation", () => {
  it("ferme l'espace, fixe l'échéance à 30 jours et trace la demande", async () => {
    await expect(request()).resolves.toEqual({ ok: true, purgeAfter: later(30) });
    expect(statusOf(A)).toBe("DELETING");
    expect(statusOf(B)).toBe("ACTIVE");
    expect(deletionOf(A)).toMatchObject([{ workspaceSlug: "zztest-a", requestedById: "owner", purgeAfter: later(30) }]);
    expect(tables.auditLog.at(-1)).toMatchObject({ workspaceId: A, actorId: "owner", action: "workspace.delete_request" });
  });

  it("refuse un administrateur, l'espace principal et une seconde demande", async () => {
    await expect(request(A, "admin")).resolves.toEqual({ ok: false, reason: "not_owner" });
    await expect(request(DEFAULT_WORKSPACE_ID)).resolves.toEqual({ ok: false, reason: "default_workspace" });
    expect(tables.workspaceDeletion).toEqual([]);
    await request();
    await expect(request()).resolves.toEqual({ ok: false, reason: "not_active" });
    expect(tables.workspaceDeletion).toHaveLength(1);
  });

  it("l'annulation rouvre l'espace, et rien n'est purgé ensuite", async () => {
    await request();
    await expect(cancelWorkspaceDeletion(db, { workspaceId: A, userId: "admin" })).resolves.toEqual({ ok: false, reason: "not_owner" });
    await expect(cancelWorkspaceDeletion(db, { workspaceId: A, userId: "owner", now: later(5) })).resolves.toEqual({ ok: true });
    expect(statusOf(A)).toBe("ACTIVE");
    expect(tables.auditLog.at(-1)).toMatchObject({ workspaceId: A, action: "workspace.delete_cancel" });
    await expect(purgeDeletedWorkspacesAll(later(60))).resolves.toEqual({ purgedWorkspaces: 0, failedWorkspaces: 0 });
    expect(await readdir(path.join(uploads, A))).toHaveLength(1);
  });
});

describe("purge", () => {
  it("ne touche à rien pendant la grâce, ni en self-hosted", async () => {
    await request();
    await expect(purgeDeletedWorkspacesAll(later(29))).resolves.toEqual({ purgedWorkspaces: 0, failedWorkspaces: 0 });
    vi.mocked(getMode).mockReturnValue("self-hosted");
    await expect(purgeDeletedWorkspacesAll(later(31))).resolves.toEqual({ purgedWorkspaces: 0, failedWorkspaces: 0 });
    expect(statusOf(A)).toBe("DELETING");
    expect(deletionOf(A)[0].purgeStartedAt ?? null).toBeNull();
  });

  it("efface les lignes et les fichiers de A seulement, et garde la preuve", async () => {
    tables.submission.push(...Array.from({ length: PURGE_BATCH }, (_, i) => ({ id: `s-${i}`, workspaceId: A })));
    const before = rowsOf(B);
    await request();
    await expect(purgeDeletedWorkspacesAll(later(31))).resolves.toEqual({ purgedWorkspaces: 1, failedWorkspaces: 0 });

    expect(rowsOf(A)).toEqual([]);
    expect(statusOf(A)).toBeUndefined();
    expect(rowsOf(B)).toEqual(before);
    expect(statusOf(B)).toBe("ACTIVE");
    expect(await readdir(uploads)).toEqual([B]);
    expect(deletionOf(A)).toMatchObject([{ purgedSubmissions: PURGE_BATCH + 1, purgedAttachments: 1, completedAt: expect.any(Date) }]);
  });

  it("interrompue en cours de route : non annulable, puis reprise avec des compteurs exacts", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await request();
    deleteError = { model: "form" };
    await expect(purgeDeletedWorkspacesAll(later(31))).resolves.toEqual({ purgedWorkspaces: 0, failedWorkspaces: 1 });
    expect(statusOf(A)).toBe("DELETING");
    expect(deletionOf(A)[0].completedAt ?? null).toBeNull();
    await expect(cancelWorkspaceDeletion(db, { workspaceId: A, userId: "owner" })).resolves.toEqual({ ok: false, reason: "too_late" });

    deleteError = null;
    await expect(purgeDeletedWorkspacesAll(later(32))).resolves.toEqual({ purgedWorkspaces: 1, failedWorkspaces: 0 });
    expect(rowsOf(A)).toEqual([]);
    expect(deletionOf(A)).toMatchObject([{ purgedSubmissions: 1, purgedAttachments: 1, completedAt: expect.any(Date) }]);
    // Un passage de plus n'a plus rien à faire.
    await expect(purgeDeletedWorkspace(A, later(33))).resolves.toBe(false);
  });

  it("retire aussi une pièce restée à plat, hors du dossier de l'espace", async () => {
    const storageKey = "K".repeat(32);
    await writeFile(path.join(uploads, storageKey), "ZZTEST");
    Object.assign(tables.attachment[0], { storageKey, storageLayout: "FLAT" });
    await request();
    await purgeDeletedWorkspace(A, later(31));
    expect(await readdir(uploads)).toEqual([B]);
  });

  it("refuse un espace dont le statut n'est pas DELETING", async () => {
    await request();
    tables.workspace[0].status = "ACTIVE";
    await expect(purgeDeletedWorkspace(A, later(31))).rejects.toThrow("purge refusée");
    expect(rowsOf(A)).not.toEqual([]);
    expect(await readdir(path.join(uploads, A))).toHaveLength(1);
  });
});

// Garde : une table ajoutée au schéma avec un `workspaceId` doit être purgée, ou exclue ici en conscience.
it("la purge couvre tous les modèles du schéma qui portent workspaceId", async () => {
  const schema = await readFile(path.resolve(__dirname, "../../../prisma/schema.prisma"), "utf8");
  const models = [...schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)]
    .filter(([, , body]) => /^\s+workspaceId\s/m.test(body))
    .map(([, name]) => name[0].toLowerCase() + name.slice(1));
  expect(models.length).toBeGreaterThan(10);
  expect(models.filter((name) => name !== "workspaceDeletion").sort()).toEqual([...PURGE_ORDER, ...PURGED_WITH_WORKSPACE].sort());
});
