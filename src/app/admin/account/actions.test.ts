import { beforeEach, describe, expect, it, vi } from "vitest";

const CURRENT = "mot-de-passe-actuel";
const NEXT = "nouveau-mot-de-passe";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  currentSessionTokenHash: vi.fn(),
  establishSession: vi.fn(),
  destroySession: vi.fn(),
  user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  session: { deleteMany: vi.fn() },
  membership: { findMany: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
  auditLog: { findMany: vi.fn(), updateMany: vi.fn() },
  apiKey: { updateMany: vi.fn() },
  invitation: { deleteMany: vi.fn() },
  workspaceDeletion: { updateMany: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/admin-dal", () => ({
  getUser: mocks.getUser,
  currentSessionTokenHash: mocks.currentSessionTokenHash,
  establishSession: mocks.establishSession,
  destroySession: mocks.destroySession,
}));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: async (_ctx: unknown, fn: (db: unknown) => unknown) => fn(mocks) }));
// Hachage remplacé (argon2id est testé dans session.test.ts) : l'empreinte est « hash:<mot de passe> ».
vi.mock("@/lib/auth/session", () => ({
  hashPassword: async (password: string) => `hash:${password}`,
  verifyPassword: async (password: string, stored: string) => stored === `hash:${password}`,
}));

const { changePassword, deleteAccount, exportAccount, revokeOtherSessions, revokeSession, updateEmail } = await import("./actions");

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const passwordForm = (over: Record<string, string> = {}) =>
  form({ currentPassword: CURRENT, newPassword: NEXT, confirmPassword: NEXT, ...over });

// Un utilisateur par test : la limite d'essais est tenue par compte, en mémoire du module.
let userId = "";
let serial = 0;

beforeEach(() => {
  vi.clearAllMocks();
  userId = `user-${++serial}`;
  mocks.getUser.mockResolvedValue({ userId, email: "a@x.fr" });
  mocks.currentSessionTokenHash.mockResolvedValue("empreinte-courante");
  mocks.user.findUnique.mockResolvedValue({ passwordHash: `hash:${CURRENT}` });
  mocks.user.update.mockResolvedValue({});
  mocks.user.updateMany.mockResolvedValue({ count: 1 });
  mocks.session.deleteMany.mockResolvedValue({ count: 1 });
});

describe("sans session", () => {
  it("chaque action refuse et n'écrit rien", async () => {
    mocks.getUser.mockResolvedValue(null);
    const refused = { error: "Non connecté." };
    await expect(updateEmail(undefined, form({ email: "b@x.fr", password: CURRENT }))).resolves.toEqual(refused);
    await expect(changePassword(undefined, passwordForm())).resolves.toEqual(refused);
    await expect(revokeSession("s-1")).resolves.toEqual(refused);
    await expect(revokeOtherSessions()).resolves.toEqual(refused);
    await expect(exportAccount()).resolves.toMatchObject({ ok: false });
    await expect(deleteAccount()).resolves.toMatchObject({ ok: false });
    expect(mocks.user.update).not.toHaveBeenCalled();
    expect(mocks.user.updateMany).not.toHaveBeenCalled();
    expect(mocks.user.delete).not.toHaveBeenCalled();
    expect(mocks.session.deleteMany).not.toHaveBeenCalled();
  });
});

describe("updateEmail", () => {
  it("normalise l'adresse et n'écrit que sur le compte de la session", async () => {
    await expect(updateEmail(undefined, form({ email: " B@X.fr ", password: CURRENT, userId: "autre" }))).resolves.toMatchObject({
      message: expect.stringContaining("b@x.fr"),
    });
    expect(mocks.user.update).toHaveBeenCalledExactlyOnceWith({ where: { id: userId }, data: { email: "b@x.fr" } });
  });

  it("refuse un mauvais mot de passe, une adresse invalide ou inchangée", async () => {
    await expect(updateEmail(undefined, form({ email: "b@x.fr", password: "faux" }))).resolves.toEqual({ error: "Mot de passe incorrect." });
    await expect(updateEmail(undefined, form({ email: "pas-un-email", password: CURRENT }))).resolves.toHaveProperty("error");
    await expect(updateEmail(undefined, form({ email: "A@x.fr", password: CURRENT }))).resolves.toHaveProperty("error");
    expect(mocks.user.update).not.toHaveBeenCalled();
  });

  it("adresse d'un autre compte : message neutre ; toute autre erreur est propagée", async () => {
    mocks.user.update.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(updateEmail(undefined, form({ email: "pris@x.fr", password: CURRENT }))).resolves.toEqual({
      error: "Cette adresse ne peut pas être utilisée.",
    });
    mocks.user.update.mockRejectedValueOnce(new Error("base indisponible"));
    await expect(updateEmail(undefined, form({ email: "b@x.fr", password: CURRENT }))).rejects.toThrow("base indisponible");
  });
});

describe("changePassword", () => {
  it("remplace l'empreinte vérifiée, ferme toutes les sessions puis en ouvre une neuve", async () => {
    await expect(changePassword(undefined, passwordForm())).resolves.toHaveProperty("message");
    expect(mocks.user.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: userId, passwordHash: `hash:${CURRENT}` },
      data: { passwordHash: `hash:${NEXT}` },
    });
    expect(mocks.session.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { userId } });
    expect(mocks.establishSession).toHaveBeenCalledExactlyOnceWith(userId);
    expect(mocks.session.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(mocks.establishSession.mock.invocationCallOrder[0]);
  });

  it("refuse un mot de passe actuel faux, ou un compte sans mot de passe", async () => {
    await expect(changePassword(undefined, passwordForm({ currentPassword: "faux" }))).resolves.toEqual({
      error: "Mot de passe actuel incorrect.",
    });
    mocks.user.findUnique.mockResolvedValue({ passwordHash: null });
    await expect(changePassword(undefined, passwordForm())).resolves.toHaveProperty("error");
    expect(mocks.user.updateMany).not.toHaveBeenCalled();
    expect(mocks.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deux changements simultanés : le second échoue sans toucher aux sessions", async () => {
    mocks.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(changePassword(undefined, passwordForm())).resolves.toHaveProperty("error");
    expect(mocks.session.deleteMany).not.toHaveBeenCalled();
    expect(mocks.establishSession).not.toHaveBeenCalled();
  });

  it("limite les essais à 5 par compte, e-mail et mot de passe confondus", async () => {
    for (let i = 0; i < 4; i++) await changePassword(undefined, passwordForm({ currentPassword: "faux" }));
    await updateEmail(undefined, form({ email: "b@x.fr", password: "faux" }));
    await expect(changePassword(undefined, passwordForm())).resolves.toEqual({ error: "Trop d'essais. Réessayez dans quelques minutes." });
    expect(mocks.user.updateMany).not.toHaveBeenCalled();

    // Le compteur d'un compte ne bloque pas les autres.
    mocks.getUser.mockResolvedValue({ userId: `${userId}-autre`, email: "c@x.fr" });
    await expect(changePassword(undefined, passwordForm())).resolves.toHaveProperty("message");
  });
});

describe("sessions", () => {
  it("ne déconnecte qu'une session du même utilisateur, jamais la courante", async () => {
    await expect(revokeSession("s-2")).resolves.toHaveProperty("message");
    expect(mocks.session.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "s-2", userId, tokenHash: { not: "empreinte-courante" } },
    });
  });

  it("session d'un autre compte ou inconnue : introuvable", async () => {
    mocks.session.deleteMany.mockResolvedValue({ count: 0 });
    await expect(revokeSession("s-d-un-autre")).resolves.toEqual({ error: "Session introuvable." });
  });

  it("déconnecte toutes les autres sessions du compte", async () => {
    await expect(revokeOtherSessions()).resolves.toHaveProperty("message");
    expect(mocks.session.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { userId, tokenHash: { not: "empreinte-courante" } } });
  });
});

describe("export et suppression (conservés)", () => {
  it("exporte le compte sans empreinte de mot de passe", async () => {
    mocks.user.findUniqueOrThrow.mockResolvedValue({ id: userId, email: "a@x.fr", createdAt: new Date(0) });
    mocks.membership.findMany.mockResolvedValue([{ workspaceId: "ws-a", role: "OWNER" }]);
    mocks.auditLog.findMany.mockResolvedValue([{ workspaceId: "ws-a", action: "form.publish", createdAt: new Date(0) }]);
    const result = await exportAccount();
    expect(result).toMatchObject({ ok: true, fileName: "trameforms-compte-a@x.fr.json" });
    if (result.ok) {
      expect(JSON.parse(result.content)).toMatchObject({ email: "a@x.fr", memberships: [{ workspaceId: "ws-a" }] });
      expect(result.content).not.toContain("passwordHash");
    }
  });

  it("refuse la suppression au dernier propriétaire d'un espace, l'accepte sinon", async () => {
    mocks.membership.findMany.mockResolvedValue([{ workspaceId: "ws-a", role: "OWNER" }]);
    mocks.membership.count.mockResolvedValue(1);
    await expect(deleteAccount()).resolves.toMatchObject({ ok: false });
    expect(mocks.user.delete).not.toHaveBeenCalled();

    mocks.membership.count.mockResolvedValue(2);
    for (const model of [mocks.apiKey.updateMany, mocks.auditLog.updateMany, mocks.invitation.deleteMany]) {
      model.mockResolvedValue({ count: 0 });
    }
    await expect(deleteAccount()).resolves.toMatchObject({ ok: true });
    expect(mocks.user.delete).toHaveBeenCalledExactlyOnceWith({ where: { id: userId } });
    expect(mocks.destroySession).toHaveBeenCalledOnce();
  });
});
