import { requireAdmin } from "@/lib/admin-dal";
import { twentyDiagnosticsAll } from "@/lib/connectors/diagnostics";
import AdminShell from "../shell";
import ConnectionsPanel from "./ConnectionsPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connexions" };

export default async function ConnectionsPage() {
  const session = await requireAdmin();
  const report = await twentyDiagnosticsAll();
  const failures = report.recentFailures.map((failure) => ({
    id: failure.id,
    submissionId: failure.submissionId,
    status: failure.status as "PENDING" | "FAILED",
    attempts: failure.attempts,
    responseCode: failure.responseCode,
    lastError: failure.lastError,
    createdAt: failure.createdAt.toISOString(),
    formTitle: failure.submission.form.title,
  }));

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Connexions</h1>
          <p className="tf-page-sub">L&rsquo;envoi de vos réponses vers Twenty CRM : état, compteurs et relances.</p>
        </div>
      </div>
      <div className="tf-card-admin">
        <h2>Twenty CRM</h2>
        <dl className="tf-deflist">
          <dt>Connecteur</dt>
          <dd>{report.config.enabled ? "Activé" : "Désactivé"}{report.config.enabled && !report.config.configured ? " — configuration incomplète" : ""}</dd>
          <dt>Origine de l’adresse</dt>
          <dd className="tf-mono">{report.config.targetOrigin ?? "Non renseignée ou invalide"}</dd>
          <dt>Secret de signature</dt>
          <dd>{report.config.secretConfigured ? "Configuré" : "Absent"}{report.config.rotationInProgress ? " — rotation en cours" : ""}</dd>
        </dl>
        {report.config.urlError && <p className="tf-alert" role="alert">Configuration — {report.config.urlError}</p>}
      </div>
      <section className="tf-connection-stats" aria-label="Compteurs des livraisons Twenty">
        <div className="tf-card-admin"><strong>{report.deliveries.waiting}</strong><span>En attente</span></div>
        <div className="tf-card-admin"><strong>{report.deliveries.delivered}</strong><span>Livrées</span></div>
        <div className="tf-card-admin"><strong>{report.deliveries.retrying}</strong><span>Échecs avec nouvel essai</span></div>
        <div className="tf-card-admin"><strong>{report.deliveries.abandoned}</strong><span>Abandonnées</span></div>
      </section>
      <ConnectionsPanel abandoned={report.deliveries.abandoned} failures={failures} />
    </AdminShell>
  );
}
