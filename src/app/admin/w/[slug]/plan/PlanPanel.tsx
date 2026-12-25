"use client";

import { frenchDateFormat } from "@/lib/date-format";
import { useTransition } from "react";
import GaugeRow, { type Gauge } from "../../../UsageGauge";
import { cancelSubscription, changePlan } from "../../actions";

const dateFormat = frenchDateFormat({ dateStyle: "short" });

// Statuts d'abonnement (enum SubscriptionStatus) en français ; un statut inconnu reste affiché tel quel.
const STATUS_LABEL: Record<string, string> = {
  TRIALING: "Période d'essai",
  ACTIVE: "Actif",
  PAST_DUE: "Paiement en retard",
  CANCELED: "Résilié",
};

export default function PlanPanel({
  workspaceSlug,
  saas,
  planCode,
  planName,
  subscription,
  usage,
  demoPlans,
}: {
  workspaceSlug: string;
  saas: boolean;
  planCode: string;
  planName: string;
  subscription: { status: string; currentPeriodEnd: Date } | null;
  usage: {
    forms: Gauge;
    submissionsPerMonth: Gauge;
    members: Gauge;
    apiKeys: Gauge;
    webhookEndpoints: Gauge;
  };
  demoPlans: { code: string; name: string }[];
}) {
  const [busy, startTransition] = useTransition();

  return (
    <>
      <div className="tf-card-admin">
        <h2>Plan actuel</h2>
        <dl className="tf-deflist">
          <dt>Plan</dt>
          <dd>{planName}</dd>
          {subscription && (
            <>
              <dt>Statut</dt>
              <dd>{STATUS_LABEL[subscription.status] ?? subscription.status}</dd>
              <dt>Fin de période</dt>
              <dd>{dateFormat.format(subscription.currentPeriodEnd)}</dd>
            </>
          )}
        </dl>
        {saas && <p className="tf-badge tf-badge-draft">Plan de démonstration — aucun paiement réel</p>}
      </div>

      <div className="tf-card-admin">
        <h2>Usage</h2>
        <div className="tf-gauges">
          <GaugeRow label="Formulaires" gauge={usage.forms} />
          <GaugeRow label="Réponses (mois en cours)" gauge={usage.submissionsPerMonth} />
          <GaugeRow label="Membres" gauge={usage.members} />
          <GaugeRow label="Clés API" gauge={usage.apiKeys} />
          <GaugeRow label="Adresses de réception (webhooks)" gauge={usage.webhookEndpoints} />
        </div>
      </div>

      {saas && (
        <div className="tf-card-admin">
          <h2>Changer de plan (simulé)</h2>
          <p className="tf-help">
            La facturation est <strong>simulée</strong> : aucun appel à un fournisseur, aucune carte, aucun
            prélèvement. Le changement de plan met à jour les limites de l&rsquo;espace.
          </p>
          <div className="tf-plan-choices">
            {demoPlans.map((plan) => (
              <button
                key={plan.code}
                type="button"
                className="tf-btn tf-btn-secondary"
                disabled={busy || plan.code === planCode}
                onClick={() => {
                  if (window.confirm(`Passer à « ${plan.name} » ? (simulé, aucun paiement réel)`)) {
                    startTransition(() => { void changePlan(workspaceSlug, plan.code); });
                  }
                }}
              >
                {plan.code === planCode ? `${plan.name} (actuel)` : `Passer à ${plan.name}`}
              </button>
            ))}
          </div>
          {subscription && (
            <button
              type="button"
              className="tf-btn tf-btn-danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Résilier l'abonnement (simulé) ?")) startTransition(() => { void cancelSubscription(workspaceSlug); });
              }}
            >
              Résilier (simulé)
            </button>
          )}
        </div>
      )}
    </>
  );
}
