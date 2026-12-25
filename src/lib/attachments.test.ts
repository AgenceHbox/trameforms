import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemContext } from "./tenant/types";

vi.mock("./uploads", async () => {
  const actual = await import("./uploads");
  return { ...actual, removeFile: vi.fn() };
});

// Base simulée : lignes d'Attachment, soumissions et fichiers sur disque. Chaque opération évalue
// les conditions réellement passées par le code (aucune n'est implicite) et une transaction ne
// garde ses écritures que si elle se termine sans erreur.
type AttachmentRow = {
  id: string;
  storageKey: string;
  storageLayout: "FLAT" | "WORKSPACE";
  formId: string;
  fieldKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
  submissionId: string | null;
};
type AttachmentData = Omit<AttachmentRow, "submissionId">;
type Where = {
  id?: string | { in: string[] };
  submissionId?: string | null;
  createdAt?: { lt?: Date };
};
// Trace « restauration requise » telle que la purge la journalise (une ligne JSON).
type Trace = {
  attachment: Omit<AttachmentData, "createdAt"> & { createdAt: string };
  removeError: Record<string, unknown>;
  recreateError: Record<string, unknown>;
};

// La couche à tenant (tenantDb / liste des espaces) n'est pas exercée ici : on teste le cœur de la
// purge sur un client injecté. On la remplace pour éviter de charger la db réelle (DATABASE_URL).
vi.mock("./tenant/db", () => ({ tenantDb: vi.fn() }));
vi.mock("./tenant/context", () => ({ listActiveWorkspaceIds: vi.fn() }));

const WS = "00000000-0000-4000-8000-000000000001";
const CTX = systemContext(WS);
// Libération du quota : vérifiée par les tests, injectée comme en production (sqlQuotaTx(db).release).
const release = vi.fn(async () => 0);

const dbMock = {
  attachment: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
  },
  submission: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
};

const uploadsModule = await import("./uploads");
const removeFile = uploadsModule.removeFile as ReturnType<typeof vi.fn>;
const { PENDING_TTL_MS } = uploadsModule;
const {
  AttachmentTaken,
  StrandedAttachmentError,
  linkAttachmentsToSubmission,
  purgeOrphanAttachments,
  restoreAttachment,
} = await import("./attachments");

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("purgeOrphanAttachments", () => {
  const now = new Date("2026-11-26T12:00:00.000Z");
  const cutoff = new Date(now.getTime() - PENDING_TTL_MS);
  const orphan: AttachmentData = {
    id: "att-1",
    storageKey: "key1",
    storageLayout: "FLAT",
    formId: "form-1",
    fieldKey: "q5_cv",
    fileName: "cv.pdf",
    mimeType: "application/pdf",
    sizeBytes: 10,
    createdAt: new Date("2026-11-24T00:00:00.000Z"),
  };
  const other: AttachmentData = { ...orphan, id: "att-2", storageKey: "key2", fileName: "lettre.pdf" };
  const linked = { where: { id: { in: [orphan.id] }, submissionId: null }, data: { submissionId: "submission-1" } };

  let attachmentRows: AttachmentRow[];
  let storedFiles: Set<string>;
  let submissionRows: Map<string, { id: string }>;

  function matches(row: AttachmentRow, where: Where): boolean {
    if (where.id !== undefined) {
      if (typeof where.id === "string" ? row.id !== where.id : !where.id.in.includes(row.id)) return false;
    }
    if (where.submissionId !== undefined && row.submissionId !== where.submissionId) return false;
    const { lt } = where.createdAt ?? {};
    if (lt && row.createdAt >= lt) return false;
    return true;
  }

  // Comme la vraie requête : seules les colonnes demandées par `select` sont renvoyées.
  function findAttachments({ where, select }: { where: Where; select?: Record<keyof AttachmentRow, boolean> }) {
    const rows = attachmentRows.filter((row) => matches(row, where));
    const columns = Object.keys(select ?? {}) as (keyof AttachmentRow)[];
    return rows.map((row) =>
      columns.length > 0
        ? Object.fromEntries(columns.map((column) => [column, row[column]]))
        : { ...row },
    );
  }

  function deleteAttachment({ where }: { where: Where }) {
    const index = attachmentRows.findIndex((row) => matches(row, where));
    if (index === -1) return { count: 0 };
    attachmentRows.splice(index, 1);
    return { count: 1 };
  }

  function linkRows({ where, data }: { where: Where; data: { submissionId: string } }) {
    const matching = attachmentRows.filter((row) => matches(row, where));
    for (const row of matching) row.submissionId = data.submissionId;
    return { count: matching.length };
  }

  // La base stocke ce qu'on lui donne : une date reçue en chaîne resterait une chaîne.
  function createAttachment({ data }: { data: Omit<AttachmentData, "createdAt"> & { createdAt: Date | string } }) {
    if (attachmentRows.some((row) => row.id === data.id || row.storageKey === data.storageKey)) {
      throw new Error("Unique constraint failed");
    }
    const created = { ...data, submissionId: null };
    attachmentRows.push(created as AttachmentRow);
    return { ...created };
  }

  function createSubmission({ data }: { data: { id: string } }) {
    if (submissionRows.has(data.id)) throw new Error("Unique constraint failed");
    const created = { ...data };
    submissionRows.set(data.id, created);
    return created;
  }

  // La transaction de la route de soumission : création de la soumission puis rattachement des
  // pièces citées, l'un sans l'autre jamais.
  function submit() {
    return dbMock.$transaction(async (tx: typeof dbMock) => {
      const created = await tx.submission.create({ data: { id: "submission-1" } });
      await linkAttachmentsToSubmission(tx, [orphan.id], "submission-1");
      return created;
    });
  }

  // Résultat d'une purge sans lever d'exception : la valeur renvoyée, ou l'erreur rejetée.
  function outcome(): Promise<{ value?: number; error?: unknown }> {
    return purgeOrphanAttachments(dbMock, CTX, now, release).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
  }

  // Ligne « restauration requise » journalisée par la purge, décodée.
  function loggedTrace(): Trace {
    const line = vi
      .mocked(console.error)
      .mock.calls.map(([message]) => String(message))
      .find((message) => message.includes("restauration requise"));
    if (line === undefined) throw new Error("trace « restauration requise » non journalisée");
    expect(line).not.toContain("\n");
    return JSON.parse(line.slice(line.indexOf("{")));
  }

  beforeEach(() => {
    attachmentRows = [{ ...orphan, submissionId: null }];
    storedFiles = new Set([orphan.storageKey]);
    submissionRows = new Map();

    vi.spyOn(console, "error").mockImplementation(() => {});
    removeFile.mockReset();
    release.mockReset();
    dbMock.attachment.findMany.mockReset();
    dbMock.attachment.deleteMany.mockReset();
    dbMock.attachment.create.mockReset();
    dbMock.attachment.updateMany.mockReset();
    dbMock.submission.create.mockReset();
    dbMock.$transaction.mockReset();

    removeFile.mockImplementation(async (_ctx: unknown, storageKey: string) => {
      storedFiles.delete(storageKey);
    });
    dbMock.attachment.findMany.mockImplementation(async (args: { where: Where }) => findAttachments(args));
    dbMock.attachment.deleteMany.mockImplementation(async (args: { where: Where }) => deleteAttachment(args));
    dbMock.attachment.create.mockImplementation(async (args: Parameters<typeof createAttachment>[0]) =>
      createAttachment(args),
    );
    dbMock.attachment.updateMany.mockImplementation(async (args: Parameters<typeof linkRows>[0]) => linkRows(args));
    dbMock.submission.create.mockImplementation(async (args: { data: { id: string } }) => createSubmission(args));
    dbMock.$transaction.mockImplementation(async (callback: (tx: typeof dbMock) => Promise<unknown>) => {
      const attachmentsBefore = structuredClone(attachmentRows);
      const submissionsBefore = new Map(submissionRows);
      try {
        return await callback(dbMock);
      } catch (error) {
        attachmentRows = attachmentsBefore;
        submissionRows = submissionsBefore;
        throw error;
      }
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("supprime le fichier quand la suppression DB gagne (count === 1)", async () => {
    expect(await purgeOrphanAttachments(dbMock, CTX, now, release)).toBe(1);
    expect(dbMock.attachment.deleteMany).toHaveBeenCalledWith({
      where: { id: orphan.id, submissionId: null, createdAt: { lt: cutoff } },
    });
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(removeFile).toHaveBeenCalledWith(CTX, orphan.storageKey, "FLAT");
    expect(dbMock.attachment.create).not.toHaveBeenCalled();
    expect(attachmentRows).toHaveLength(0);
    expect(storedFiles.has(orphan.storageKey)).toBe(false);
    // Le fichier réellement supprimé : les octets réservés sont libérés (jamais en dessous de zéro).
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith({ workspaceId: WS, metric: "storage_bytes", period: "lifetime", by: orphan.sizeBytes });
  });

  it("ne touche pas au fichier si le rattachement a gagné (count === 0)", async () => {
    // La purge a sélectionné la pièce ; elle est rattachée quand la suppression conditionnelle s'exécute.
    dbMock.attachment.findMany.mockResolvedValue([{ ...orphan }]);
    attachmentRows[0].submissionId = "submission-existing";
    let deleteCount = -1;
    dbMock.attachment.deleteMany.mockImplementation(async (args: { where: Where }) => {
      deleteCount = deleteAttachment(args).count;
      return { count: deleteCount };
    });
    expect(await purgeOrphanAttachments(dbMock, CTX, now, release)).toBe(0);
    expect(dbMock.attachment.deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteCount).toBe(0);
    expect(removeFile).not.toHaveBeenCalled();
    expect(dbMock.attachment.create).not.toHaveBeenCalled();
    expect(attachmentRows).toEqual([{ ...orphan, submissionId: "submission-existing" }]);
    expect(storedFiles.has(orphan.storageKey)).toBe(true);
  });

  it("recrée la ligne si unlink échoue après suppression DB", async () => {
    const removeError = new Error("EBUSY");
    removeFile.mockRejectedValue(removeError);
    expect(await purgeOrphanAttachments(dbMock, CTX, now, release)).toBe(0);
    expect(removeFile).toHaveBeenCalledWith(CTX, orphan.storageKey, "FLAT");
    expect(dbMock.attachment.create).toHaveBeenCalledTimes(1);
    expect(dbMock.attachment.create).toHaveBeenCalledWith({ data: { ...orphan, workspaceId: "00000000-0000-4000-8000-000000000001" } });
    expect(console.error).toHaveBeenCalledWith(
      `Purge des pièces jointes : échec de suppression du fichier ${orphan.storageKey} :`,
      removeError,
    );
    expect(attachmentRows).toEqual([{ ...orphan, submissionId: null, workspaceId: "00000000-0000-4000-8000-000000000001" }]);
    expect(storedFiles.has(orphan.storageKey)).toBe(true);
  });

  it("échoue explicitement sur un double échec : rien de compté, trace rejouable, fichier conservé", async () => {
    const removeError = Object.assign(new Error("EBUSY: device or resource busy, unlink"), { code: "EBUSY" });
    const recreateError = new Error("Can't reach database server");
    removeFile.mockRejectedValue(removeError);
    dbMock.attachment.create.mockRejectedValue(recreateError);

    const { error } = await outcome();

    // Erreur explicite : la pièce n'est pas comptée comme purgée, les deux échecs sont transmis.
    expect(error).toBeInstanceOf(StrandedAttachmentError);
    const failure = error as InstanceType<typeof StrandedAttachmentError>;
    expect(failure.purged).toBe(0);
    expect(failure.stranded).toEqual([{ attachment: orphan, removeError, recreateError }]);
    expect(failure.message).toContain(orphan.storageKey);
    expect(failure.message).toContain("restauration requise");
    // État final : le fichier est toujours sur disque, sa ligne n'a pas pu être recréée.
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(removeFile).toHaveBeenCalledWith(CTX, orphan.storageKey, "FLAT");
    expect(dbMock.attachment.create).toHaveBeenCalledTimes(1);
    expect(dbMock.attachment.create).toHaveBeenCalledWith({ data: { ...orphan, workspaceId: "00000000-0000-4000-8000-000000000001" } });
    expect(attachmentRows).toHaveLength(0);
    expect(storedFiles.has(orphan.storageKey)).toBe(true);
    // Aucun octet libéré : le fichier est resté sur disque, le quota reste réservé.
    expect(release).not.toHaveBeenCalled();
    // Erreurs signalées : l'échec de suppression, puis la trace de restauration.
    expect(console.error).toHaveBeenCalledWith(
      `Purge des pièces jointes : échec de suppression du fichier ${orphan.storageKey} :`,
      removeError,
    );
    const trace = loggedTrace();
    expect(trace.attachment).toEqual({ ...orphan, createdAt: orphan.createdAt.toISOString() });
    expect(trace.removeError).toMatchObject({ name: "Error", message: "EBUSY: device or resource busy, unlink", code: "EBUSY" });
    expect(trace.recreateError).toMatchObject({ name: "Error", message: "Can't reach database server" });
  });

  it("ne compte comme purgée, dans une passe en échec, que la pièce réellement supprimée", async () => {
    // La pièce en double échec arrive la première : les suivantes sont tout de même purgées.
    attachmentRows.push({ ...other, submissionId: null });
    storedFiles.add(other.storageKey);
    const removeError = new Error("EPERM");
    const recreateError = new Error("DB down");
    removeFile.mockImplementation(async (_ctx: unknown, storageKey: string) => {
      if (storageKey === orphan.storageKey) throw removeError;
      storedFiles.delete(storageKey);
    });
    dbMock.attachment.create.mockRejectedValue(recreateError);

    const { error } = await outcome();

    expect(error).toBeInstanceOf(StrandedAttachmentError);
    const failure = error as InstanceType<typeof StrandedAttachmentError>;
    expect(failure.purged).toBe(1);
    expect(failure.stranded).toEqual([{ attachment: orphan, removeError, recreateError }]);
    expect(failure.message).toContain(orphan.storageKey);
    expect(failure.message).not.toContain(other.storageKey);
    // L'autre pièce est purgée ; celle-ci est restée sur disque sans ligne.
    expect(removeFile).toHaveBeenCalledTimes(2);
    expect(attachmentRows).toHaveLength(0);
    expect([...storedFiles]).toEqual([orphan.storageKey]);
    expect(loggedTrace().attachment.id).toBe(orphan.id);
  });

  it("rejoue la purge une fois la ligne restaurée depuis la trace", async () => {
    removeFile.mockRejectedValueOnce(new Error("EBUSY"));
    dbMock.attachment.create.mockRejectedValueOnce(new Error("DB down"));
    expect((await outcome()).error).toBeInstanceOf(StrandedAttachmentError);

    // Reprise : la ligne est recréée depuis la trace journalisée.
    await restoreAttachment(dbMock, WS, loggedTrace().attachment);
    expect(attachmentRows).toEqual([{ ...orphan, submissionId: null, workspaceId: "00000000-0000-4000-8000-000000000001" }]);

    expect(await purgeOrphanAttachments(dbMock, CTX, now, release)).toBe(1);
    expect(removeFile).toHaveBeenCalledTimes(2);
    expect(attachmentRows).toHaveLength(0);
    expect(storedFiles.has(orphan.storageKey)).toBe(false);
  });

  it("concurrence : un rattachement gagnant conserve le fichier et la ligne rattachée", async () => {
    const deleteEntered = barrier();
    const allowDelete = barrier();
    let deleteCount = -1;
    let linkCount = -1;
    dbMock.attachment.deleteMany.mockImplementation(async (args: { where: Where }) => {
      deleteEntered.release();
      await allowDelete.promise;
      deleteCount = deleteAttachment(args).count;
      return { count: deleteCount };
    });
    dbMock.attachment.updateMany.mockImplementation(async (args: Parameters<typeof linkRows>[0]) => {
      linkCount = linkRows(args).count;
      return { count: linkCount };
    });

    // La purge a sélectionné l'orphelin et attend avant de supprimer sa ligne : la soumission
    // se commit pendant ce temps, puis seulement la suppression conditionnelle s'exécute.
    const purge = purgeOrphanAttachments(dbMock, CTX, now, release);
    await deleteEntered.promise;
    await expect(submit()).resolves.toEqual({ id: "submission-1" });
    allowDelete.release();

    expect(await purge).toBe(0);
    expect(dbMock.attachment.deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteCount).toBe(0);
    expect(dbMock.attachment.updateMany).toHaveBeenCalledTimes(1);
    expect(dbMock.attachment.updateMany).toHaveBeenCalledWith(linked);
    expect(linkCount).toBe(1);
    expect(attachmentRows).toEqual([{ ...orphan, submissionId: "submission-1" }]);
    expect([...submissionRows.keys()]).toEqual(["submission-1"]);
    expect(storedFiles.has(orphan.storageKey)).toBe(true);
    expect(removeFile).not.toHaveBeenCalled();
  });

  it("concurrence : une purge gagnante annule toute la transaction de soumission", async () => {
    const removeEntered = barrier();
    const allowRemove = barrier();
    let linkCount = -1;
    dbMock.attachment.updateMany.mockImplementation(async (args: Parameters<typeof linkRows>[0]) => {
      linkCount = linkRows(args).count;
      return { count: linkCount };
    });
    removeFile.mockImplementation(async (_ctx: unknown, storageKey: string) => {
      removeEntered.release();
      await allowRemove.promise;
      storedFiles.delete(storageKey);
    });

    // La purge a supprimé la ligne et attend avant de supprimer le fichier : la soumission
    // arrive pendant ce temps.
    const purge = purgeOrphanAttachments(dbMock, CTX, now, release);
    await removeEntered.promise;
    await expect(submit()).rejects.toBeInstanceOf(AttachmentTaken);
    allowRemove.release();

    expect(await purge).toBe(1);
    expect(dbMock.attachment.deleteMany).toHaveBeenCalledTimes(1);
    expect(dbMock.attachment.updateMany).toHaveBeenCalledTimes(1);
    expect(dbMock.attachment.updateMany).toHaveBeenCalledWith(linked);
    expect(linkCount).toBe(0);
    // Transaction annulée : ni soumission, ni ligne rattachée à un fichier supprimé.
    expect(submissionRows.size).toBe(0);
    expect(attachmentRows).toHaveLength(0);
    expect(removeFile).toHaveBeenCalledTimes(1);
    expect(removeFile).toHaveBeenCalledWith(CTX, orphan.storageKey, "FLAT");
    expect(storedFiles.has(orphan.storageKey)).toBe(false);
  });
});
