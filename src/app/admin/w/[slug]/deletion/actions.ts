"use server";

// Actions serveur de la suppression d'un espace (ADR 0001 §13), réservées à l'OWNER et au mode saas. La
// demande part d'un espace ACTIVE (`requireAction`) ; l'export et l'annulation, d'un espace DELETING
// (`getDeletingWorkspaceSession`), le reste de l'admin de l'espace étant alors fermé.

import { notFound, redirect } from "next/navigation";
import { getDeletingWorkspaceSession, requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { getMode } from "@/lib/mode";
import { cancelWorkspaceDeletion, findOpenDeletion, requestWorkspaceDeletion } from "@/lib/rgpd/workspace-deletion";
import { buildWorkspaceArchive, type WorkspaceArchive } from "@/lib/rgpd/workspace-export";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";

export type DeletionState = { error: string } | undefined;
export type DeletionExportResult = ({ ok: true } & WorkspaceArchive) | { ok: false; error: string };

const PURGE_STARTED = "L'effacement définitif a commencé : l'export et l'annulation ne sont plus possibles.";

export async function requestDeletion(slug: string, _state: DeletionState, formData: FormData): Promise<DeletionState> {
  if (getMode() !== "saas") notFound();
  const session = await requireAction("workspace:delete", slug);
  // Confirmation explicite : l'identifiant recopié, vérifié ici et pas seulement dans le navigateur.
  if (String(formData.get("confirmation") ?? "").trim() !== session.workspaceSlug) {
    return { error: `Recopiez l'identifiant de l'espace (${session.workspaceSlug}) pour confirmer.` };
  }
  const result = await tenantDb(adminTenantContext(session), (db) =>
    requestWorkspaceDeletion(db, { workspaceId: session.workspaceId, userId: session.userId }),
  );
  if (!result.ok) {
    if (result.reason === "default_workspace") return { error: "L'espace principal de l'instance ne peut pas être supprimé." };
    if (result.reason === "not_owner") return { error: "Seul un propriétaire peut supprimer l'espace." };
    return { error: "La suppression de cet espace est déjà demandée. Rechargez la page." };
  }
  redirect(adminPath(session.workspaceSlug, "/deletion"));
}

export async function cancelDeletion(slug: string, _state: DeletionState, _formData: FormData): Promise<DeletionState> {
  void _state;
  void _formData;
  const session = await getDeletingWorkspaceSession(slug);
  if (!session) return { error: "Aucune suppression à annuler. Rechargez la page." };
  const result = await tenantDb(adminTenantContext(session), (db) =>
    cancelWorkspaceDeletion(db, { workspaceId: session.workspaceId, userId: session.userId }),
  );
  if (!result.ok) {
    return { error: result.reason === "too_late" ? PURGE_STARTED : "Seul un propriétaire peut annuler la suppression." };
  }
  redirect(adminPath(session.workspaceSlug, ""));
}

export async function exportBeforeDeletion(slug: string): Promise<DeletionExportResult> {
  const session = await getDeletingWorkspaceSession(slug);
  if (!session) return { ok: false, error: "Cet espace n'est plus accessible. Rechargez la page." };
  const ctx = adminTenantContext(session);
  const deletion = await tenantDb(ctx, (db) => findOpenDeletion(db, session.workspaceId));
  // Une fois la purge commencée, l'archive serait incomplète sans le dire.
  if (!deletion || deletion.purgeStartedAt) return { ok: false, error: PURGE_STARTED };
  const archive = await buildWorkspaceArchive(ctx, session.workspaceSlug, session.email);
  await tenantDb(ctx, (db) =>
    db.auditLog.create({
      data: { workspaceId: session.workspaceId, actorType: "user", actorId: session.userId, action: "workspace.delete_export" },
    }),
  );
  return { ok: true, ...archive };
}
