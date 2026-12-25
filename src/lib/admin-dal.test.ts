import { describe, expect, it, vi } from "vitest";

// La base réelle et le hachage argon2id sont remplacés : on teste la logique pure de l'inscription et
// de l'acceptation d'invitation (les preuves sur PostgreSQL réel sont facultatives, cf. brief). La
// structure en une seule transaction est portée par le code (un unique `tx` pour toutes les écritures).
const queryRaw = vi.hoisted(() => vi.fn());
const workspaceFindUnique = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: { $queryRaw: queryRaw, workspace: { findUnique: workspaceFindUnique } } }));
vi.mock("./auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth/session")>()),
  hashPassword: vi.fn(async () => "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$MOCK"),
}));

import { hashToken } from "./auth/session";
import { planFor } from "./plans/demo-plans";
import {
  acceptInvitation,
  createAccountAndAcceptInvitation,
  createWorkspaceWithOwner,
  getInvitationResolution,
  isReservedWorkspaceSlug,
  normalizeEmail,
  resolveInvitation,
  signupPageState,
  validateSignupInput,
  type InvitationRow,
} from "./admin-dal";
import { QuotaExceededError } from "./quotas";
import type { TenantTx } from "./tenant/db";

const DEMO_FREE = planFor("demo-free");

function invitation(overrides: Partial<InvitationRow> = {}): InvitationRow {
  return {
    id: "inv-1",
    workspaceId: "ws-b",
    email: "invitee@example.fr",
    role: "ADMIN",
    expiresAt: new Date(Date.now() + 24 * 3600_000),
    acceptedAt: null,
    ...overrides,
  };
}

// --- Inscription -----------------------------------------------------------------------------------

describe("normalizeEmail / slugs réservés", () => {
  it("normalise en minuscules et sans espaces", () => {
    expect(normalizeEmail("  Alice@Example.FR  ")).toBe("alice@example.fr");
  });

  it("refuse les slugs réservés", () => {
    for (const slug of ["default", "www", "admin", "api", "f", "embed", "uploads", "static", "login", "signup", "invite", "account"]) {
      expect(isReservedWorkspaceSlug(slug)).toBe(true);
    }
    expect(isReservedWorkspaceSlug("mon-espace")).toBe(false);
  });
});

describe("validateSignupInput", () => {
  const valid = { email: "Alice@Example.FR", password: "123456789012", workspaceName: "  Mon Espace  ", workspaceSlug: "  mon-espace  " };

  it("normalise les champs et accepte une saisie valide", () => {
    const result = validateSignupInput(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.input.email).toBe("alice@example.fr");
      expect(result.input.workspaceName).toBe("Mon Espace");
      expect(result.input.workspaceSlug).toBe("mon-espace");
    }
  });

  it("refuse un mot de passe de moins de 12 caractères", () => {
    const result = validateSignupInput({ ...valid, password: "court" });
    expect(result).toEqual({ ok: false, error: "Le mot de passe doit faire au moins 12 caractères." });
  });

  it("refuse un slug réservé ou mal formé", () => {
    expect(validateSignupInput({ ...valid, workspaceSlug: "admin" })).toMatchObject({ ok: false });
    expect(validateSignupInput({ ...valid, workspaceSlug: "Mon Espace" })).toMatchObject({ ok: false });
    expect(validateSignupInput({ ...valid, workspaceSlug: "-tiret-en-tete" })).toMatchObject({ ok: false });
  });

  it("refuse un e-mail invalide", () => {
    expect(validateSignupInput({ ...valid, email: "pas-un-email" })).toMatchObject({ ok: false });
  });
});

describe("signupPageState", () => {
  it("self-hosted → 404 ; désactivé → 410 ; saas actif → formulaire", () => {
    expect(signupPageState("self-hosted", false)).toBe("not-found");
    expect(signupPageState("saas", true)).toBe("gone");
    expect(signupPageState("saas", false)).toBe("form");
  });
});

describe("createWorkspaceWithOwner", () => {
  function tx() {
    const created = { users: [] as unknown[], workspaces: [] as unknown[], memberships: [] as unknown[], subscriptions: [] as unknown[] };
    const mock = {
      user: {
        findUnique: vi.fn(async () => null as unknown),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          created.users.push(data);
          return { id: "user-1", ...data };
        }),
      },
      workspace: {
        findUnique: vi.fn(async () => null as unknown),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          created.workspaces.push(data);
          return { id: "ws-1", ...data };
        }),
      },
      workspaceDeletion: { findFirst: vi.fn(async () => null as unknown) },
      subscription: {
        upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
          created.subscriptions.push(create);
          return create;
        }),
      },
      membership: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          created.memberships.push(data);
          return data;
        }),
      },
    };
    return { mock, created };
  }

  it("crée User + Workspace (plan d'essai) + Subscription TRIALING + Membership OWNER", async () => {
    const { mock, created } = tx();
    const result = await createWorkspaceWithOwner(mock as unknown as TenantTx, {
      email: "Alice@Example.FR",
      password: "123456789012",
      workspaceName: "Mon Espace",
      workspaceSlug: "mon-espace",
    });

    expect(result).toMatchObject({ ok: true, workspaceSlug: "mon-espace" });
    expect(mock.user.findUnique).toHaveBeenCalledWith({ where: { email: "alice@example.fr" }, select: { id: true } });
    expect(created.workspaces).toEqual([{ slug: "mon-espace", name: "Mon Espace", planCode: "demo-free" }]);
    expect(created.memberships).toEqual([{ workspaceId: "ws-1", userId: "user-1", role: "OWNER" }]);
    const sub = created.subscriptions[0] as Record<string, unknown>;
    expect(sub).toMatchObject({ planCode: "demo-free", status: "TRIALING" });
    expect((sub.currentPeriodStart as Date).getTime()).toBeLessThanOrEqual(Date.now());
    expect((sub.currentPeriodEnd as Date).getTime()).toBeGreaterThan((sub.currentPeriodStart as Date).getTime());
  });

  it("e-mail déjà pris → refus neutre, aucune écriture", async () => {
    const { mock, created } = tx();
    mock.user.findUnique.mockResolvedValueOnce({ id: "exists" });
    const result = await createWorkspaceWithOwner(mock as unknown as TenantTx, {
      email: "alice@example.fr",
      password: "123456789012",
      workspaceName: "Mon Espace",
      workspaceSlug: "mon-espace",
    });
    expect(result).toEqual({ ok: false, reason: "email_taken" });
    expect(created.workspaces).toHaveLength(0);
    expect(created.memberships).toHaveLength(0);
  });

  it("slug déjà pris → refus", async () => {
    const { mock } = tx();
    mock.workspace.findUnique.mockResolvedValueOnce({ id: "other" });
    const result = await createWorkspaceWithOwner(mock as unknown as TenantTx, {
      email: "alice@example.fr",
      password: "123456789012",
      workspaceName: "Mon Espace",
      workspaceSlug: "mon-espace",
    });
    expect(result).toEqual({ ok: false, reason: "slug_taken" });
  });

  it("slug d'un espace supprimé → refus (ses anciens liens ne mènent pas à un autre client)", async () => {
    const { mock, created } = tx();
    mock.workspaceDeletion.findFirst.mockResolvedValueOnce({ id: "suppression" });
    const result = await createWorkspaceWithOwner(mock as unknown as TenantTx, {
      email: "alice@example.fr",
      password: "123456789012",
      workspaceName: "Mon Espace",
      workspaceSlug: "mon-espace",
    });
    expect(result).toEqual({ ok: false, reason: "slug_taken" });
    expect(created.workspaces).toHaveLength(0);
  });
});

// --- Invitations -----------------------------------------------------------------------------------

describe("resolveInvitation", () => {
  const getWorkspace = vi.fn(async () => ({ name: "Espace B", slug: "espace-b" }));

  function lookupFor(row: InvitationRow | null) {
    return { findByTokenHash: vi.fn(async () => row) };
  }

  it("jeton valide → espace, nom et rôle, sans exposer le hash", async () => {
    const row = invitation();
    const result = await resolveInvitation("jeton-brut", lookupFor(row), getWorkspace);
    expect(result).toEqual({
      status: "valid",
      invitation: row,
      workspace: { id: "ws-b", slug: "espace-b", name: "Espace B" },
    });
  });

  it("jeton inconnu, expiré, déjà accepté ou rôle OWNER → refus sans fuite", async () => {
    const now = () => new Date(Date.now());
    expect(await resolveInvitation("x", lookupFor(null), getWorkspace, now)).toEqual({ status: "invalid" });
    expect(await resolveInvitation("x", lookupFor(invitation({ expiresAt: new Date(Date.now() - 1) })), getWorkspace, now)).toEqual({ status: "invalid" });
    expect(await resolveInvitation("x", lookupFor(invitation({ acceptedAt: new Date() })), getWorkspace, now)).toEqual({ status: "invalid" });
    expect(await resolveInvitation("x", lookupFor(invitation({ role: "OWNER" })), getWorkspace, now)).toEqual({ status: "invalid" });
    // Aucune fuite : le nom de l'espace n'est jamais résolu dans ces cas.
    expect(getWorkspace).not.toHaveBeenCalled();
  });
});

// Acceptation via le lookup RÉEL (`findInvitationByTokenHash`) : la base est remplacée au niveau du
// client brut, on vérifie que le jeton est haché puis résolu par la fonction SECURITY DEFINER
// `resolve_invitation_by_token_hash` (Invitation est sous RLS FORCE — lecture directe impossible
// sans `app.workspace_id`), puis que le nom de l'espace est lu (Workspace n'est pas sous RLS).
describe("getInvitationResolution (lookup réel)", () => {
  it("jeton valide → invitation résolue via la fonction SQL + espace nommé", async () => {
    const row = invitation({ role: "EDITOR" });
    queryRaw.mockResolvedValueOnce([{ ...row }]);
    workspaceFindUnique.mockResolvedValueOnce({ name: "Espace B", slug: "espace-b" });

    const result = await getInvitationResolution("jeton-brut-zztest");

    expect(result).toEqual({ status: "valid", invitation: row, workspace: { id: "ws-b", slug: "espace-b", name: "Espace B" } });
    const call = queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(call[0].join("")).toContain('FROM "resolve_invitation_by_token_hash"');
    expect(call.slice(1)).toEqual([hashToken("jeton-brut-zztest")]);
    // Un espace en cours de suppression ne se rejoint pas.
    expect(workspaceFindUnique).toHaveBeenCalledWith({ where: { id: "ws-b", status: "ACTIVE" }, select: { name: true, slug: true } });
  });

  it("jeton inconnu → invalid, sans résoudre l'espace (aucune fuite)", async () => {
    queryRaw.mockResolvedValueOnce([]);
    workspaceFindUnique.mockClear();

    const result = await getInvitationResolution("jeton-inconnu-zztest");

    expect(result).toEqual({ status: "invalid" });
    expect(workspaceFindUnique).not.toHaveBeenCalled();
  });
});

describe("acceptInvitation", () => {
  function acceptTx(opts: { claimCount?: number; existingMembership?: boolean; quotaCount?: number } = {}) {
    const writes = { memberships: [] as unknown[], audits: [] as unknown[], claimed: [] as unknown[] };
    const mock = {
      invitation: {
        updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          writes.claimed.push(data);
          return { count: opts.claimCount ?? 1 };
        }),
      },
      membership: {
        findUnique: vi.fn(async () => (opts.existingMembership ? { role: "EDITOR" } : null)),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          writes.memberships.push(data);
          return data;
        }),
      },
      auditLog: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          writes.audits.push(data);
          return data;
        }),
      },
    };
    const quota = { countUnderLock: vi.fn(async () => opts.quotaCount ?? 0) };
    return { mock, quota, writes };
  }

  const base = { workspaceSlug: "espace-b", userId: "user-2", quota: undefined as never, plan: DEMO_FREE, blocking: true };

  it("crée l'appartenance au rôle invité (jamais OWNER), pose acceptedAt et trace l'audit", async () => {
    const { mock, quota, writes } = acceptTx();
    const result = await acceptInvitation(mock as unknown as TenantTx, {
      ...base,
      invitation: invitation({ role: "ADMIN" }),
      quota,
    });
    expect(result).toEqual({ ok: true, workspaceId: "ws-b", workspaceSlug: "espace-b" });
    expect(writes.memberships).toEqual([{ workspaceId: "ws-b", userId: "user-2", role: "ADMIN" }]);
    expect(writes.claimed).toEqual([expect.objectContaining({ acceptedAt: expect.any(Date) })]);
    expect(writes.audits).toEqual([
      expect.objectContaining({ workspaceId: "ws-b", actorType: "user", actorId: "user-2", action: "membership.invite_accept", targetId: "inv-1" }),
    ]);
  });

  it("refuse un rôle OWNER (défense en profondeur)", async () => {
    const { mock, quota, writes } = acceptTx();
    const result = await acceptInvitation(mock as unknown as TenantTx, {
      ...base,
      invitation: invitation({ role: "OWNER" }),
      quota,
    });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(writes.memberships).toHaveLength(0);
  });

  it("un jeton déjà accepté (concurrence) → refus, aucune appartenance", async () => {
    const { mock, quota, writes } = acceptTx({ claimCount: 0 });
    const result = await acceptInvitation(mock as unknown as TenantTx, {
      ...base,
      invitation: invitation(),
      quota,
    });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(writes.memberships).toHaveLength(0);
  });

  it("respecte la limite de membres : dépasse → QuotaExceededError « members » (402)", async () => {
    const { mock, quota, writes } = acceptTx({ quotaCount: 2 }); // limite demo-free = 2
    await expect(
      acceptInvitation(mock as unknown as TenantTx, { ...base, invitation: invitation(), quota }),
    ).rejects.toMatchObject({ name: "QuotaExceededError" });
    await expect(
      acceptInvitation(mock as unknown as TenantTx, { ...base, invitation: invitation(), quota }),
    ).rejects.toSatisfy((e: unknown) => e instanceof QuotaExceededError && e.metric === "members" && e.limit === 2);
    expect(writes.memberships).toHaveLength(0);
  });

  it("ne duplique pas un membre existant", async () => {
    const { mock, quota, writes } = acceptTx({ existingMembership: true });
    const result = await acceptInvitation(mock as unknown as TenantTx, {
      ...base,
      invitation: invitation(),
      quota,
    });
    expect(result).toMatchObject({ ok: true });
    expect(writes.memberships).toHaveLength(0);
  });
});

describe("createAccountAndAcceptInvitation", () => {
  it("crée le compte puis l'appartenance dans la même transaction", async () => {
    const created = { users: [] as unknown[] };
    const mock = {
      user: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          created.users.push(data);
          return { id: "user-3", ...data };
        }),
      },
      invitation: { updateMany: vi.fn(async () => ({ count: 1 })) },
      membership: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      },
      auditLog: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data) },
    };
    const quota = { countUnderLock: vi.fn(async () => 0) };

    const result = await createAccountAndAcceptInvitation(mock as unknown as TenantTx, {
      invitation: invitation(),
      workspaceSlug: "espace-b",
      email: "Alice@Example.FR",
      password: "123456789012",
      quota,
      plan: DEMO_FREE,
      blocking: true,
    });
    expect(result).toMatchObject({ ok: true, workspaceSlug: "espace-b" });
    expect(created.users).toEqual([expect.objectContaining({ email: "alice@example.fr" })]);
  });

  it("compte déjà existant → refus", async () => {
    const mock = {
      user: { findUnique: vi.fn(async () => ({ id: "exists" })), create: vi.fn() },
      invitation: { updateMany: vi.fn() },
      membership: { findUnique: vi.fn(), create: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const quota = { countUnderLock: vi.fn() };
    const result = await createAccountAndAcceptInvitation(mock as unknown as TenantTx, {
      invitation: invitation(),
      workspaceSlug: "espace-b",
      email: "alice@example.fr",
      password: "123456789012",
      quota,
      plan: DEMO_FREE,
      blocking: true,
    });
    expect(result).toEqual({ ok: false, reason: "email_taken" });
    expect(mock.user.create).not.toHaveBeenCalled();
  });
});
