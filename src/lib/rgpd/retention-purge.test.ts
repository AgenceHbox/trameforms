import { beforeEach, describe, expect, it, vi } from "vitest";

// La couche à tenant (tenantDb / liste des espaces) n'est pas chargée ici : on injecte une base
// simulée scopée par espace (comme la RLS), et on remplace les modules qui chargeraient la db réelle.
vi.mock("../tenant/db", () => ({ tenantDb: vi.fn() }));
vi.mock("../tenant/context", () => ({ listActiveWorkspaceIds: vi.fn() }));
vi.mock("../mode", () => ({ getMode: vi.fn(() => "self-hosted") }));
vi.mock("../uploads", async () => {
  const actual = await import("../uploads");
  return { ...actual, removeFile: vi.fn() };
});

const uploadsModule = await import("../uploads");
const removeFile = uploadsModule.removeFile as ReturnType<typeof vi.fn>;
const { tenantDb } = await import("../tenant/db");
const { listActiveWorkspaceIds } = await import("../tenant/context");
const { systemContext } = await import("../tenant/types");
const { getMode } = await import("../mode");
const {
  purgeGlobalRetention,
  purgeRetentionAll,
  purgeWorkspaceRetention,
  removeFilesBestEffort,
} = await import("./retention-purge");

const WS_A = "workspace-a";
const WS_B = "workspace-b";
const NOW = new Date("2027-01-31T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3_600_000);

// --- Évaluateur de `where` minimal (opérateurs utilisés par la purge) ----------------------------

function matchesValue(value: unknown, cond: unknown): boolean {
  if (cond === null) return value === null || value === undefined;
  if (typeof cond === "object" && cond !== null && !(cond instanceof Date)) {
    const c = cond as Record<string, unknown>;
    if ("in" in c) return (c.in as unknown[]).includes(value);
    if ("lt" in c) return value !== null && value !== undefined && (value as Date).getTime() < (c.lt as Date).getTime();
    if ("not" in c) return !matchesValue(value, c.not);
    return true;
  }
  return value === cond;
}

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [key, cond] of Object.entries(where)) {
    if (key === "OR") return (cond as Record<string, unknown>[]).some((w) => matches(row, w));
    if (key === "AND") return (cond as Record<string, unknown>[]).every((w) => matches(row, w));
    if (key === "NOT") return !matches(row, cond as Record<string, unknown>);
    if (!matchesValue(row[key], cond)) return false;
  }
  return true;
}

// --- Base simulée scopée par espace --------------------------------------------------------------

type SubmissionRow = {
  id: string;
  workspaceId: string;
  createdAt: Date;
  ipHash: string | null;
  userAgent: string | null;
  privacyNoticeHash: string | null;
};
type AttachmentRow = { id: string; workspaceId: string; submissionId: string; storageKey: string; storageLayout: "FLAT" | "WORKSPACE" };
type DeliveryRow = { id: string; workspaceId: string; submissionId: string; status: "PENDING" | "DELIVERED" | "FAILED"; createdAt: Date };
type InvitationRow = { id: string; workspaceId: string; email: string; expiresAt: Date; acceptedAt: Date | null };
type AuditLogRow = { id: string; workspaceId: string; action: string; targetId: string | null; createdAt: Date };
type SessionRow = { id: string; expiresAt: Date };
type AltchaRow = { signature: string; expiresAt: Date };

function makeStore() {
  return {
    workspaces: [] as { id: string; planCode: string }[],
    submissions: [] as SubmissionRow[],
    attachments: [] as AttachmentRow[],
    deliveries: [] as DeliveryRow[],
    invitations: [] as InvitationRow[],
    auditLogs: [] as AuditLogRow[],
    sessions: [] as SessionRow[],
    altchaReplay: [] as AltchaRow[],
    workspaceDeletions: [] as { id: string; completedAt: Date | null; cancelledAt: Date | null }[],
  };
}
type Store = ReturnType<typeof makeStore>;

function project(row: Record<string, unknown>, select: Record<string, boolean> | undefined): Record<string, unknown> {
  if (!select) return { ...row };
  return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]));
}

// « db » tel que le verrait `tenantDb(systemContext(ws))` : la clause `workspaceId` est injectée dans
// le `where` des modèles à tenant (couche applicative) et la lecture/écriture ne porte que sur les
// lignes de cet espace (RLS). Les tables globales (sessions, AltchaReplay, Workspace) ne sont pas
// scopées.
function scopedDb(store: Store, workspaceId: string) {
  const scoped = (where: Record<string, unknown> = {}) => ({ ...where, workspaceId });
  return {
    workspace: {
      findUniqueOrThrow: vi.fn().mockImplementation(async (args: { where: { id: string }; select: { planCode: boolean } }) => {
        const ws = store.workspaces.find((w) => w.id === args.where.id);
        if (!ws) throw new Error("workspace introuvable");
        return project(ws, args.select) as { planCode: string };
      }),
    },
    submission: {
      findMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown>; select?: Record<string, boolean>; take?: number }) => {
        const rows = store.submissions.filter((r) => matches(r, scoped(args.where))).slice(0, args.take ?? Infinity);
        return rows.map((r) => project(r, args.select));
      }),
      updateMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const idxs: number[] = [];
        store.submissions.forEach((r, i) => {
          if (matches(r, scoped(args.where))) {
            idxs.push(i);
            Object.assign(r, args.data);
          }
        });
        return { count: idxs.length };
      }),
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.submissions.length;
        store.submissions = store.submissions.filter((r) => !matches(r, scoped(args.where)));
        return { count: before - store.submissions.length };
      }),
    },
    attachment: {
      findMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown>; select?: Record<string, boolean> }) => {
        return store.attachments.filter((r) => matches(r, scoped(args.where))).map((r) => project(r, args.select));
      }),
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.attachments.length;
        store.attachments = store.attachments.filter((r) => !matches(r, scoped(args.where)));
        return { count: before - store.attachments.length };
      }),
    },
    delivery: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.deliveries.length;
        store.deliveries = store.deliveries.filter((r) => !matches(r, scoped(args.where)));
        return { count: before - store.deliveries.length };
      }),
    },
    invitation: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.invitations.length;
        store.invitations = store.invitations.filter((r) => !matches(r, scoped(args.where)));
        return { count: before - store.invitations.length };
      }),
    },
    auditLog: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.auditLogs.length;
        store.auditLogs = store.auditLogs.filter((r) => !matches(r, scoped(args.where)));
        return { count: before - store.auditLogs.length };
      }),
    },
    session: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.sessions.length;
        store.sessions = store.sessions.filter((r) => !matches(r, args.where));
        return { count: before - store.sessions.length };
      }),
    },
    altchaReplay: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.altchaReplay.length;
        store.altchaReplay = store.altchaReplay.filter((r) => !matches(r, args.where));
        return { count: before - store.altchaReplay.length };
      }),
    },
    workspaceDeletion: {
      deleteMany: vi.fn().mockImplementation(async (args: { where: Record<string, unknown> }) => {
        const before = store.workspaceDeletions.length;
        store.workspaceDeletions = store.workspaceDeletions.filter((r) => !matches(r, args.where));
        return { count: before - store.workspaceDeletions.length };
      }),
    },
  };
}

describe("purgeWorkspaceRetention", () => {
  it("self-hosted sans durée fixée → aucune purge (aucune écriture)", async () => {
    const store = makeStore();
    store.submissions.push({ id: "s", workspaceId: WS_A, createdAt: daysAgo(400), ipHash: "h", userAgent: "ua", privacyNoticeHash: null });
    const db = scopedDb(store, WS_A);

    const { summary, removedStorageKeys } = await purgeWorkspaceRetention(db, WS_A, "unlimited", NOW);

    expect(summary).toEqual({
      purgedSubmissions: 0,
      purgedAttachments: 0,
      purgedDeliveries: 0,
      anonymizedSubmissions: 0,
      purgedInvitations: 0,
      purgedAuditLogs: 0,
    });
    expect(removedStorageKeys).toEqual([]);
    expect(store.submissions).toHaveLength(1);
    expect(db.submission.deleteMany).not.toHaveBeenCalled();
    expect(db.delivery.deleteMany).not.toHaveBeenCalled();
  });

  it("supprime les soumissions dues avec pièces (clés rendues) et livraisons, rien chez l'espace voisin", async () => {
    const store = makeStore();
    // Espace A : une soumission due (pièces + livraisons) et une conservée.
    store.submissions.push(
      { id: "due", workspaceId: WS_A, createdAt: daysAgo(40), ipHash: null, userAgent: null, privacyNoticeHash: null },
      { id: "keep", workspaceId: WS_A, createdAt: daysAgo(10), ipHash: null, userAgent: null, privacyNoticeHash: null },
    );
    store.attachments.push(
      { id: "a1", workspaceId: WS_A, submissionId: "due", storageKey: "key-due", storageLayout: "FLAT" },
      { id: "a2", workspaceId: WS_A, submissionId: "keep", storageKey: "key-keep", storageLayout: "FLAT" },
    );
    store.deliveries.push(
      { id: "d1", workspaceId: WS_A, submissionId: "due", status: "DELIVERED", createdAt: daysAgo(40) },
      { id: "d2", workspaceId: WS_A, submissionId: "keep", status: "DELIVERED", createdAt: daysAgo(10) },
    );
    // Espace B : une soumission tout aussi ancienne, qui doit rester intacte.
    store.submissions.push({ id: "b-due", workspaceId: WS_B, createdAt: daysAgo(40), ipHash: null, userAgent: null, privacyNoticeHash: null });
    store.attachments.push({ id: "b-a", workspaceId: WS_B, submissionId: "b-due", storageKey: "key-b", storageLayout: "FLAT" });
    store.deliveries.push({ id: "b-d", workspaceId: WS_B, submissionId: "b-due", status: "DELIVERED", createdAt: daysAgo(40) });

    const { summary, removedStorageKeys } = await purgeWorkspaceRetention(scopedDb(store, WS_A), WS_A, 30, NOW);

    expect(summary.purgedSubmissions).toBe(1);
    expect(summary.purgedAttachments).toBe(1);
    expect(removedStorageKeys).toEqual([{ storageKey: "key-due", storageLayout: "FLAT" }]);
    expect(store.submissions.map((s) => s.id).sort()).toEqual(["b-due", "keep"]);
    expect(store.attachments.map((a) => a.id).sort()).toEqual(["a2", "b-a"]);
    expect(store.deliveries.map((d) => d.id).sort()).toEqual(["b-d", "d2"]);
  });

  it("anonymise ipHash/userAgent après 30 jours sans supprimer la soumission (rétention longue)", async () => {
    const store = makeStore();
    store.submissions.push(
      { id: "old", workspaceId: WS_A, createdAt: daysAgo(31), ipHash: "hash", userAgent: "ua", privacyNoticeHash: null },
      { id: "recent", workspaceId: WS_A, createdAt: daysAgo(10), ipHash: "hash2", userAgent: "ua2", privacyNoticeHash: null },
    );
    const { summary } = await purgeWorkspaceRetention(scopedDb(store, WS_A), WS_A, 365, NOW);
    expect(summary.anonymizedSubmissions).toBe(1);
    expect(summary.purgedSubmissions).toBe(0);
    const old = store.submissions.find((s) => s.id === "old")!;
    const recent = store.submissions.find((s) => s.id === "recent")!;
    expect(old.ipHash).toBeNull();
    expect(old.userAgent).toBeNull();
    expect(recent.ipHash).toBe("hash2");
    expect(recent.userAgent).toBe("ua2");
  });

  it("livraisons selon statut : DELIVERED 30 j, FAILED 90 j, PENDING jamais", async () => {
    const store = makeStore();
    // Soumission conservée (rétention longue) qui porte les livraisons.
    store.submissions.push({ id: "s", workspaceId: WS_A, createdAt: daysAgo(5), ipHash: null, userAgent: null, privacyNoticeHash: null });
    store.deliveries.push(
      { id: "del-old", workspaceId: WS_A, submissionId: "s", status: "DELIVERED", createdAt: daysAgo(31) },
      { id: "del-new", workspaceId: WS_A, submissionId: "s", status: "DELIVERED", createdAt: daysAgo(10) },
      { id: "fail-old", workspaceId: WS_A, submissionId: "s", status: "FAILED", createdAt: daysAgo(91) },
      { id: "fail-new", workspaceId: WS_A, submissionId: "s", status: "FAILED", createdAt: daysAgo(10) },
      { id: "pend-old", workspaceId: WS_A, submissionId: "s", status: "PENDING", createdAt: daysAgo(400) },
    );
    const { summary } = await purgeWorkspaceRetention(scopedDb(store, WS_A), WS_A, 365, NOW);
    expect(summary.purgedDeliveries).toBe(2);
    expect(store.deliveries.map((d) => d.id).sort()).toEqual(["del-new", "fail-new", "pend-old"]);
  });

  it("invitations expirées ou acceptées depuis plus de 7 jours", async () => {
    const store = makeStore();
    store.invitations.push(
      { id: "exp", workspaceId: WS_A, email: "a@x.fr", expiresAt: daysAgo(8), acceptedAt: null },
      { id: "acc", workspaceId: WS_A, email: "b@x.fr", expiresAt: daysAgo(20), acceptedAt: daysAgo(8) },
      { id: "pending", workspaceId: WS_A, email: "c@x.fr", expiresAt: daysAgo(1), acceptedAt: null },
    );
    const { summary } = await purgeWorkspaceRetention(scopedDb(store, WS_A), WS_A, 30, NOW);
    expect(summary.purgedInvitations).toBe(2);
    expect(store.invitations.map((i) => i.id)).toEqual(["pending"]);
  });

  it("journal d'audit : 12 mois, en épargnant une notice encore citée", async () => {
    const store = makeStore();
    store.submissions.push({ id: "s", workspaceId: WS_A, createdAt: daysAgo(5), ipHash: null, userAgent: null, privacyNoticeHash: "notice-hash" });
    store.auditLogs.push(
      { id: "old-publish", workspaceId: WS_A, action: "form.publish", targetId: null, createdAt: daysAgo(400) },
      { id: "old-cited", workspaceId: WS_A, action: "workspace.notice", targetId: "notice-hash", createdAt: daysAgo(400) },
      { id: "old-uncited", workspaceId: WS_A, action: "workspace.notice", targetId: "autre", createdAt: daysAgo(400) },
      { id: "recent", workspaceId: WS_A, action: "form.publish", targetId: null, createdAt: daysAgo(10) },
    );
    const { summary } = await purgeWorkspaceRetention(scopedDb(store, WS_A), WS_A, 30, NOW);
    expect(summary.purgedAuditLogs).toBe(2);
    expect(store.auditLogs.map((a) => a.id).sort()).toEqual(["old-cited", "recent"]);
  });
});

describe("purgeGlobalRetention", () => {
  it("supprime les sessions et rejeux ALTCHA expirés, et les suppressions closes depuis 12 mois", () => {
    const store = makeStore();
    store.workspaceDeletions.push(
      { id: "finie-ancienne", completedAt: daysAgo(400), cancelledAt: null },
      { id: "annulee-ancienne", completedAt: null, cancelledAt: daysAgo(400) },
      { id: "finie-recente", completedAt: daysAgo(10), cancelledAt: null },
      { id: "ouverte", completedAt: null, cancelledAt: null },
    );
    store.sessions.push({ id: "exp", expiresAt: daysAgo(1) }, { id: "valid", expiresAt: new Date(NOW.getTime() + 1000) });
    store.altchaReplay.push({ signature: "exp", expiresAt: daysAgo(1) }, { signature: "valid", expiresAt: new Date(NOW.getTime() + 1000) });

    return purgeGlobalRetention(scopedDb(store, WS_A), NOW).then((summary) => {
      expect(summary).toEqual({ purgedSessions: 1, purgedAltchaReplay: 1, purgedDeletionRecords: 2 });
      expect(store.workspaceDeletions.map((d) => d.id)).toEqual(["finie-recente", "ouverte"]);
      expect(store.sessions.map((s) => s.id)).toEqual(["valid"]);
      expect(store.altchaReplay.map((a) => a.signature)).toEqual(["valid"]);
    });
  });
});

describe("removeFilesBestEffort", () => {
  beforeEach(() => {
    removeFile.mockReset();
  });

  it("retire chaque fichier et journalise (sans lever) un échec", async () => {
    removeFile.mockImplementation(async (_ctx: unknown, storageKey: string) => {
      if (storageKey === "boom") throw new Error("EBUSY");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = systemContext(WS_A, "self-hosted");
    const files: { storageKey: string; storageLayout: "FLAT" | "WORKSPACE" }[] = [
      { storageKey: "a", storageLayout: "FLAT" },
      { storageKey: "boom", storageLayout: "FLAT" },
      { storageKey: "b", storageLayout: "FLAT" },
    ];
    await expect(removeFilesBestEffort(ctx, files)).resolves.toBeUndefined();
    expect(removeFile).toHaveBeenCalledTimes(3);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("purgeRetentionAll", () => {
  beforeEach(() => {
    vi.mocked(tenantDb).mockReset();
    vi.mocked(listActiveWorkspaceIds).mockReset();
    vi.mocked(getMode).mockReset();
    removeFile.mockReset();
    removeFile.mockResolvedValue(undefined);
  });

  it("self-hosted → aucune purge, aucun appel de tenantDb", async () => {
    vi.mocked(getMode).mockReturnValue("self-hosted");
    const summary = await purgeRetentionAll(NOW);
    expect(summary).toEqual({
      purgedSubmissions: 0,
      purgedAttachments: 0,
      purgedDeliveries: 0,
      anonymizedSubmissions: 0,
      purgedInvitations: 0,
      purgedAuditLogs: 0,
      purgedSessions: 0,
      purgedAltchaReplay: 0,
      purgedDeletionRecords: 0,
    });
    expect(tenantDb).not.toHaveBeenCalled();
    expect(listActiveWorkspaceIds).not.toHaveBeenCalled();
  });

  it("saas : purge A dans son contexte, B (rétention longue) intact, fichiers retirés après commit", async () => {
    vi.mocked(getMode).mockReturnValue("saas");
    vi.mocked(listActiveWorkspaceIds).mockResolvedValue([WS_A, WS_B]);

    const store = makeStore();
    store.workspaces.push({ id: WS_A, planCode: "demo-free" }, { id: WS_B, planCode: "demo-pro" });
    store.submissions.push(
      { id: "a-due", workspaceId: WS_A, createdAt: daysAgo(40), ipHash: null, userAgent: null, privacyNoticeHash: null },
      { id: "b-due", workspaceId: WS_B, createdAt: daysAgo(40), ipHash: null, userAgent: null, privacyNoticeHash: null },
    );
    store.attachments.push({ id: "a1", workspaceId: WS_A, submissionId: "a-due", storageKey: "key-a", storageLayout: "WORKSPACE" });

    // tenantDb ouvre une transaction scopée par espace : A (rétention 30 j) purge, B (rétention 365 j)
    // conserve. La purge de A ne voit jamais les lignes de B.
    vi.mocked(tenantDb).mockImplementation(async (ctx, fn) => {
      return fn(scopedDb(store, ctx.workspaceId) as unknown as Parameters<typeof fn>[0]);
    });

    const summary = await purgeRetentionAll(NOW);

    expect(summary.purgedSubmissions).toBe(1);
    expect(store.submissions.map((s) => s.id)).toEqual(["b-due"]); // B intact
    // Le fichier de A est retiré après le commit, via removeFile (un seul, celui de A).
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(removeFile).toHaveBeenCalledWith(systemContext(WS_A, "saas"), "key-a", "WORKSPACE");
    // Deux contextes système (un par espace) + un contexte global (sessions/AltchaReplay).
    expect(tenantDb).toHaveBeenCalledTimes(3);
  });
});
