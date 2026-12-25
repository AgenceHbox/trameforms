// Facturation simulée (ADR 0001 §8.3) : la seule implémentation de `BillingProvider`. Elle écrit
// `Subscription` et `AuditLog` et n'appelle aucun réseau, n'ouvre aucun compte fournisseur, ne gère
// aucune clé. `BILLING_PROVIDER` n'accepte que `simulated`.

import { isDemoPlan } from "../plans/demo-plans";

export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";

export type SubscriptionRow = {
  workspaceId: string;
  provider: "SIMULATED";
  planCode: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
};

export type BillingTx = {
  upsertSubscription(workspaceId: string, data: Partial<SubscriptionRow>): Promise<SubscriptionRow>;
  // Met à jour `Workspace.planCode` dans la MÊME transaction que la souscription : c'est lui que lisent
  // les jauges et les quotas (source de vérité unique), pas `Subscription.planCode`.
  updateWorkspacePlan(workspaceId: string, planCode: string): Promise<void>;
  audit(entry: { workspaceId: string; actorType: string; actorId?: string | null; action: string; targetId?: string | null }): Promise<void>;
};

export interface BillingProvider {
  changePlan(workspaceId: string, planCode: string): Promise<SubscriptionRow>;
  cancel(workspaceId: string): Promise<SubscriptionRow>;
  renew(workspaceId: string): Promise<SubscriptionRow>;
}

// Borne maximale d'une période de démonstration : 30 jours, comme une période d'essai réaliste.
export const SIMULATED_PERIOD_DAYS = 30;

function periodEnd(start: Date): Date {
  return new Date(start.getTime() + SIMULATED_PERIOD_DAYS * 24 * 3_600_000);
}

export class SimulatedBillingProvider implements BillingProvider {
  constructor(private readonly tx: BillingTx) {}

  async changePlan(workspaceId: string, planCode: string): Promise<SubscriptionRow> {
    // Échec fermé : seuls les plans de démonstration sont souscriptibles. Un code inconnu, « self-hosted »
    // ou tout code hors `DEMO_PLANS` est refusé — jamais de repli vers un plan illimité (ADR 0001 §8.1).
    if (!isDemoPlan(planCode)) {
      throw new Error(`Plan non souscriptible : « ${planCode} »`);
    }
    const now = new Date();
    const row = await this.tx.upsertSubscription(workspaceId, {
      provider: "SIMULATED",
      planCode,
      status: "ACTIVE",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd(now),
    });
    // Source de vérité unique : le plan de l'espace (lu par les quotas et les jauges) change en même
    // temps que la souscription, atomiquement. Sans cela, un changement de plan ne modifie aucune
    // limite effective.
    await this.tx.updateWorkspacePlan(workspaceId, planCode);
    await this.tx.audit({ workspaceId, actorType: "user", action: "subscription.plan_change", targetId: planCode });
    return row;
  }

  async cancel(workspaceId: string): Promise<SubscriptionRow> {
    const row = await this.tx.upsertSubscription(workspaceId, { status: "CANCELED" });
    await this.tx.audit({ workspaceId, actorType: "user", action: "subscription.cancel" });
    return row;
  }

  async renew(workspaceId: string): Promise<SubscriptionRow> {
    const now = new Date();
    const row = await this.tx.upsertSubscription(workspaceId, {
      status: "ACTIVE",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd(now),
    });
    await this.tx.audit({ workspaceId, actorType: "system", action: "subscription.renew" });
    return row;
  }
}
