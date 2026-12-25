import { describe, expect, it, vi } from "vitest";
import { attachmentArchiveName, eraseSubmissions, submissionsExportJson } from "./submissions";

describe("eraseSubmissions", () => {
  it("supprime pièces (clés rendues), livraisons et soumissions, et trace submission.erase sans recopie", async () => {
    const attachment = {
      findMany: vi.fn().mockResolvedValue([
        { storageKey: "k1", storageLayout: "FLAT" },
        { storageKey: "k2", storageLayout: "FLAT" },
      ]),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    };
    const delivery = { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) };
    const submission = { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) };
    const auditLog = { create: vi.fn().mockResolvedValue({ id: "audit-1" }) };
    const db = { attachment, delivery, submission, auditLog };

    const { erased, removedStorageKeys } = await eraseSubmissions(db, "ws-a", ["s1", "s2"], "actor-1");

    expect(erased).toBe(2);
    expect(removedStorageKeys).toEqual([
      { storageKey: "k1", storageLayout: "FLAT" },
      { storageKey: "k2", storageLayout: "FLAT" },
    ]);
    expect(attachment.deleteMany).toHaveBeenCalledWith({ where: { submissionId: { in: ["s1", "s2"] } } });
    expect(delivery.deleteMany).toHaveBeenCalledWith({ where: { submissionId: { in: ["s1", "s2"] } } });
    expect(submission.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s1", "s2"] } } });
    // Une entrée par soumission, sans recopie des données (targetId = identifiant seulement).
    expect(auditLog.create).toHaveBeenCalledTimes(2);
    expect(auditLog.create).toHaveBeenCalledWith({
      data: { workspaceId: "ws-a", actorType: "user", actorId: "actor-1", action: "submission.erase", targetId: "s1" },
    });
    expect(auditLog.create).toHaveBeenCalledWith({
      data: { workspaceId: "ws-a", actorType: "user", actorId: "actor-1", action: "submission.erase", targetId: "s2" },
    });
  });

  it("sélection vide → aucune écriture", async () => {
    const db = {
      attachment: { findMany: vi.fn(), deleteMany: vi.fn() },
      delivery: { deleteMany: vi.fn() },
      submission: { deleteMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const result = await eraseSubmissions(db, "ws-a", [], "actor-1");
    expect(result).toEqual({ erased: 0, removedStorageKeys: [] });
    expect(db.attachment.deleteMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });
});

describe("submissionsExportJson / attachmentArchiveName", () => {
  it("sérialise les données et métadonnées sans octets, avec un nom d'entrée sûr", () => {
    const doc = submissionsExportJson(
      [
        {
          formTitle: "Contact",
          formSlug: "contact",
          submissionId: "s1",
          externalId: "ext-1",
          createdAt: new Date("2027-01-01T00:00:00Z"),
          data: { email: "a@x.fr" },
          attachments: [{ fieldKey: "cv", fileName: "cv.pdf", mimeType: "application/pdf", sizeBytes: 10, storageKey: "key-1" }],
        },
      ],
      new Date("2027-01-31T00:00:00Z"),
    );
    const parsed = JSON.parse(doc) as { count: number; submissions: { data: { email: string }; attachments: unknown[] }[] };
    expect(parsed.count).toBe(1);
    expect(parsed.submissions[0].data.email).toBe("a@x.fr");
    expect(parsed.submissions[0].attachments).toHaveLength(1);

    expect(attachmentArchiveName({ storageKey: "key-1", fileName: "cv.pdf" })).toBe("pieces/key-1/cv.pdf");
  });
});
