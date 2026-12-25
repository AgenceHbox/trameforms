// Partie « espace » de « Mon compte » : clés API et usage d'UN espace à la fois. Le compte traverse les
// espaces, ces données non : l'appartenance et le rôle sont établis par `getSession()` (même garde que
// `/admin/w/<slug>/…`), puis tout est lu dans le contexte de cet espace (`tenantDb`).

import { getSession, listMemberships, type AdminSession } from "@/lib/admin-dal";
import { can } from "@/lib/auth/authz";
import { getMode } from "@/lib/mode";
import { planForOrNull } from "@/lib/plans/demo-plans";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { readUsage, visibleMetrics, type UsageGauge } from "@/lib/usage";

export type AccountMembership = Awaited<ReturnType<typeof listMemberships>>[number];

export type AccountSpaceResolution =
  | { status: "ok"; session: AdminSession }
  // Aucun espace utilisable (compte sans appartenance, espaces suspendus) : le reste du compte demeure.
  | { status: "none" }
  // Espace demandé par l'URL mais hors de portée : la page répond 404 sans dire s'il existe.
  | { status: "forbidden" };

// Espace affiché : celui de `?espace=<slug>`, sinon le premier espace actif de l'utilisateur. Le slug
// ne fait que désigner ; en self-hosted il n'y a que l'espace `default` et le paramètre est ignoré.
export async function resolveAccountSpace(
  memberships: AccountMembership[],
  requested: string | undefined,
): Promise<AccountSpaceResolution> {
  if (getMode() === "self-hosted") {
    const session = await getSession();
    return session ? { status: "ok", session } : { status: "none" };
  }
  const slug = requested ?? memberships.find((m) => m.workspace.status === "ACTIVE")?.workspace.slug;
  if (!slug) return { status: "none" };
  const session = await getSession(slug);
  if (session) return { status: "ok", session };
  return { status: requested ? "forbidden" : "none" };
}

export type AccountSpaceData = {
  // null : le rôle ne gère pas les clés API de l'espace (elles n'ont pas été lues).
  keys:
    | {
        id: string;
        name: string;
        prefix: string;
        scopes: string[];
        lastUsedAt: Date | null;
        expiresAt: Date | null;
        revokedAt: Date | null;
      }[]
    | null;
  // null : code de plan inconnu, aucune limite ne peut être affichée.
  usage: { planName: string; gauges: UsageGauge[] } | null;
};

export async function loadAccountSpace(session: AdminSession): Promise<AccountSpaceData> {
  const ctx = adminTenantContext(session);
  return tenantDb(ctx, async (db) => {
    const workspace = await db.workspace.findUniqueOrThrow({ where: { id: ctx.workspaceId }, select: { planCode: true } });
    const plan = planForOrNull(workspace.planCode);
    // `select` explicite : l'empreinte de la clé ne quitte jamais la base.
    const keys = can(session.role, "api_keys:manage")
      ? await db.apiKey.findMany({
          where: { workspaceId: ctx.workspaceId },
          select: { id: true, name: true, prefix: true, scopes: true, lastUsedAt: true, expiresAt: true, revokedAt: true },
          orderBy: { lastUsedAt: "desc" },
        })
      : null;
    const usage = plan
      ? {
          planName: plan.name,
          gauges: await readUsage(db, { workspaceId: ctx.workspaceId, plan, metrics: visibleMetrics(session.role) }),
        }
      : null;
    return { keys, usage };
  });
}
