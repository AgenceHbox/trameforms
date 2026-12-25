// Adaptateur de transaction du fournisseur de facturation simulé (ADR 0001 §8.3) : branche
// `SimulatedBillingProvider` sur le client de transaction scopé d'un espace. La souscription et
// l'entrée d'audit sont écrites dans la MÊME transaction que l'appelant (le changement de plan est
// atomique). `Subscription` n'est pas un modèle à tenant (l'espace est sa clé primaire) ; `AuditLog`
// l'est : la couche à tenant impose et vérifie `workspaceId` (aucune écriture croisée possible).

import type { Prisma } from "@/generated/prisma/client";
import type { BillingTx } from "./simulated";

export function tenantBillingTx(tx: Prisma.TransactionClient, workspaceId: string): BillingTx {
  return {
    async upsertSubscription(_workspaceId, data) {
      return tx.subscription.upsert({
        where: { workspaceId },
        create: {
          workspaceId,
          provider: "SIMULATED",
          planCode: data.planCode ?? "demo-free",
          status: data.status ?? "TRIALING",
          currentPeriodStart: data.currentPeriodStart ?? new Date(),
          currentPeriodEnd: data.currentPeriodEnd ?? new Date(),
        },
        update: {
          ...(data.planCode !== undefined ? { planCode: data.planCode } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.currentPeriodStart !== undefined ? { currentPeriodStart: data.currentPeriodStart } : {}),
          ...(data.currentPeriodEnd !== undefined ? { currentPeriodEnd: data.currentPeriodEnd } : {}),
        },
      });
    },
    async updateWorkspacePlan(_workspaceId, planCode) {
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { planCode },
      });
    },
    async audit(entry) {
      await tx.auditLog.create({
        data: {
          workspaceId: entry.workspaceId,
          actorType: entry.actorType,
          actorId: entry.actorId ?? null,
          action: entry.action,
          targetId: entry.targetId ?? null,
        },
      });
    },
  };
}
