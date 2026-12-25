import type { NextRequest } from "next/server";
import { purgeExpiredAltchaReplaysAll } from "@/lib/altcha";
import { purgeOrphanAttachmentsAll } from "@/lib/attachments";
import { purgeFormVisitsAll } from "@/lib/form-visits";
import { runDueDeliveries } from "@/lib/outbox";
import { purgeRetentionAll } from "@/lib/rgpd/retention-purge";
import { purgeDeletedWorkspacesAll } from "@/lib/rgpd/workspace-deletion";
import { purgeExpiredDraftsAll } from "@/lib/respondent-drafts";

// Rejoue les livraisons en attente et purge les pièces jointes jamais rattachées (plus de 24 h),
// à tour de rôle par espace (acteur `system`, aucune dérogation de RLS), puis applique la purge de
// conservation RGPD (ADR 0001 §13).
// Appelé par un cron avec `Authorization: Bearer <OUTBOX_RUN_TOKEN>`.
export async function POST(req: NextRequest) {
  const token = process.env.OUTBOX_RUN_TOKEN;
  if (!token || req.headers.get("authorization") !== `Bearer ${token}`) {
    return Response.json({ error: "Non autorisé" }, { status: 401 });
  }
  const results = await runDueDeliveries();
  const purgedAttachments = await purgeOrphanAttachmentsAll().catch((error) => {
    console.error("Purge des pièces jointes :", error);
    return null;
  });
  const purgedRetention = await purgeRetentionAll().catch((error) => {
    console.error("Purge de conservation (RGPD) :", error);
    return null;
  });
  await purgeFormVisitsAll().catch((error) => console.error("Purge des visites :", (error as { code?: unknown })?.code ?? "UNKNOWN"));
  await purgeExpiredAltchaReplaysAll().catch((error) => console.error("Purge anti-rejeu ALTCHA :", (error as { code?: unknown })?.code ?? "UNKNOWN"));
  // Brouillons répondants expirés (TTL) : purge par espace, comme les visites.
  const purgedDrafts = await purgeExpiredDraftsAll().catch((error) => {
    console.error("Purge des brouillons répondants :", (error as { code?: unknown })?.code ?? "UNKNOWN");
    return null;
  });
  // Espaces dont les 30 jours de grâce sont échus (ADR 0001 §13) ; reprend une purge interrompue.
  const deletedWorkspaces = await purgeDeletedWorkspacesAll().catch((error) => {
    console.error("Suppression des espaces :", error);
    return null;
  });
  return Response.json({ results, purgedAttachments, purgedRetention, purgedDrafts, deletedWorkspaces });
}
