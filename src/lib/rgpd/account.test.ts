import { describe, expect, it, vi } from "vitest";
import { deleteAccountGlobal, deleteAccountInWorkspace } from "./account";

const NOW = new Date("2027-01-31T00:00:00Z");

describe("deleteAccountInWorkspace", () => {
  it("révoque les clés créées, pseudonymise l'audit (actorId NULL, deleted_user) et retire les invitations en attente", async () => {
    const apiKey = { updateMany: vi.fn().mockResolvedValue({ count: 2 }) };
    const auditLog = { updateMany: vi.fn().mockResolvedValue({ count: 5 }) };
    const invitation = { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const db = { apiKey, auditLog, invitation };

    const result = await deleteAccountInWorkspace(db, "ws-a", "user-1", "a@x.fr", NOW);

    expect(result).toEqual({ revokedApiKeys: 2, anonymizedAuditLogs: 5, deletedInvitations: 1 });
    expect(apiKey.updateMany).toHaveBeenCalledWith({ where: { createdById: "user-1" }, data: { revokedAt: NOW } });
    // L'actorId ne permet plus de retrouver l'utilisateur : NULL + type explicite.
    expect(auditLog.updateMany).toHaveBeenCalledWith({
      where: { actorType: "user", actorId: "user-1" },
      data: { actorId: null, actorType: "deleted_user" },
    });
    expect(invitation.deleteMany).toHaveBeenCalledWith({ where: { email: "a@x.fr", acceptedAt: null } });
  });
});

describe("deleteAccountGlobal", () => {
  it("retire appartenances, sessions puis l'utilisateur, dans cet ordre", async () => {
    const membership = { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) };
    const session = { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) };
    const user = { delete: vi.fn().mockResolvedValue({ id: "user-1" }) };
    const workspaceDeletion = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const db = { membership, session, user, workspaceDeletion };

    await deleteAccountGlobal(db, "user-1");

    expect(membership.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(session.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(user.delete).toHaveBeenCalledWith({ where: { id: "user-1" } });
    // Les preuves de suppression d'espace restent, sans plus désigner le compte.
    expect(workspaceDeletion.updateMany).toHaveBeenCalledWith({ where: { requestedById: "user-1" }, data: { requestedById: null } });
    // L'ordre est contraint par la FK (appartenances avant l'utilisateur).
    expect(membership.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(user.delete.mock.invocationCallOrder[0]);
  });
});
