import Link from "next/link";
import { frenchDateFormat } from "@/lib/date-format";
import { requireAdmin } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { failedWebhookDeliveriesFilter } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "./shell";
import FormsExplorer from "./FormsExplorer";
import QuickCreate from "./QuickCreate";
import { computeDashboardKpis, startOfMonthUtc, type DashboardFormRow } from "./dashboard-data";

const dateFormat = frenchDateFormat({ dateStyle: "full" });
const percent = (rate: number) => rate.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const count = (n: number) => n.toLocaleString("fr-FR");
const plural = (n: number, singular: string, pluralForm = `${singular}s`) => `${count(n)} ${n > 1 ? pluralForm : singular}`;

// Tableau de bord « /admin » (Phase 3, lot 3, piste C « Gazette ») : fidèle à la maquette
// piste-c-gazette/dashboard.html et à la structure UX §2/§5 — titre, 4 indicateurs du mois
// (réponses reçues, complétion moyenne avec sa base, formulaires publiés, réponses à relancer),
// recherche/filtres/tri et création rapide. Lectures seules : aucune logique métier touchée
// (mêmes requêtes qu'avant pour la liste et les échecs ; les visites du mois alimentent les
// indicateurs, agrégées par groupBy pour rester légères quel que soit le volume).
export default async function FormsList({ slug }: { slug?: string }) {
  const session = await requireAdmin(slug);
  const ctx = adminTenantContext(session);
  const home = adminPath(slug, "");

  // Date de référence calculée au plus près de la lecture, pas dans le corps du rendu
  // (règle react-hooks/purity sur `new Date()`).
  const { now, forms, failures, monthSubmissions, visitGroups } = await tenantDb(ctx, async (db) => {
    const now = new Date();
    const monthStart = startOfMonthUtc(now);
    const forms = await db.form.findMany({
      orderBy: { updatedAt: "desc" },
      include: {
        _count: { select: { submissions: true } },
        versions: { select: { version: true, publishedAt: true }, orderBy: { version: "desc" } },
        submissions: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    // Même filtre que la liste ouverte par le lien (?transmission=failed) : un e-mail en échec ne
    // compte pas, sinon l'indicateur annonce des réponses que la liste ne montre pas.
    const failures = await db.submission.groupBy({
      by: ["formId"],
      where: { deliveries: failedWebhookDeliveriesFilter() },
      _count: { _all: true },
    });
    const monthSubmissions = await db.submission.count({ where: { createdAt: { gte: monthStart } } });
    // Au plus deux lignes par formulaire (envoyé / non envoyé), quel que soit le volume de visites.
    const visitGroups = await db.formVisit.groupBy({
      by: ["formId", "submitted"],
      where: { createdAt: { gte: monthStart } },
      _count: { _all: true },
    });
    return { now, forms, failures, monthSubmissions, visitGroups };
  });

  const failedByForm = new Map(failures.map((row) => [row.formId, row._count._all]));
  const failedTotal = failures.reduce((sum, row) => sum + row._count._all, 0);
  const kpis = computeDashboardKpis({
    forms,
    monthSubmissions,
    visitGroups: visitGroups.map((group) => ({ formId: group.formId, submitted: group.submitted, count: group._count._all })),
    failedTotal,
  });

  const rows: DashboardFormRow[] = forms.map((form) => {
    const draft = form.versions.find((v) => v.publishedAt === null);
    return {
      id: form.id,
      title: form.title,
      slug: form.slug,
      status: form.status,
      draftVersion: draft ? draft.version : null,
      submissionsCount: form._count.submissions,
      lastSubmissionAt: form.submissions[0] ? form.submissions[0].createdAt.toISOString() : null,
      updatedAt: form.updatedAt.toISOString(),
      failedDeliveries: failedByForm.get(form.id) ?? 0,
      completion: kpis.completionByForm.get(form.id) ?? null,
    };
  });

  return (
    <AdminShell session={session} wide>
      <div className="tf-page-head">
        <div>
          <h1>Formulaires</h1>
          <p className="tf-page-sub">{dateFormat.format(now)}</p>
        </div>
        <div className="tf-page-actions">
          <QuickCreate workspaceSlug={slug} />
        </div>
      </div>

      <section className="tf-kpis" aria-labelledby="tf-kpis-title">
        <h2 id="tf-kpis-title" className="tf-sr-only">
          Indicateurs du mois en cours
        </h2>
        <dl className="tf-kpi tf-kpi-main">
          <dt>Réponses reçues ce mois-ci</dt>
          <dd className="tf-kpi-val">{count(kpis.monthSubmissions)}</dd>
          <dd className="tf-kpi-note">tous formulaires confondus</dd>
        </dl>
        <dl className="tf-kpi">
          <dt>Complétion moyenne</dt>
          <dd className="tf-kpi-val">{kpis.completion.rate === null ? "—" : percent(kpis.completion.rate)}</dd>
          <dd className="tf-kpi-note">{kpis.completion.label}</dd>
        </dl>
        <dl className="tf-kpi">
          <dt>Formulaires publiés</dt>
          <dd className="tf-kpi-val">
            {count(kpis.published)} <span className="tf-kpi-of">sur {count(kpis.total)}</span>
          </dd>
          <dd className="tf-kpi-note">
            {plural(kpis.drafts, "brouillon")}, {plural(kpis.archived, "archivé")}
          </dd>
        </dl>
        <dl className={kpis.failedTotal > 0 ? "tf-kpi tf-kpi-alert" : "tf-kpi"}>
          <dt>
            {kpis.failedTotal > 0 && (
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                <path
                  d="M8 2.2l6.2 11H1.8L8 2.2zM8 6.6v3.2M8 11.6v.1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            Réponses à relancer
          </dt>
          <dd className="tf-kpi-val">{count(kpis.failedTotal)}</dd>
          <dd className="tf-kpi-note">
            {kpis.failedTotal > 0 ? (
              <>
                Au moins une transmission a échoué.{" "}
                <Link href={`${home}/submissions?transmission=failed`}>Voir les réponses concernées</Link>
              </>
            ) : (
              "Aucune transmission en échec."
            )}
          </dd>
        </dl>
      </section>

      {rows.length === 0 ? (
        <section className="tf-state" aria-labelledby="tf-empty-title">
          <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">
            <rect x="9" y="6" width="30" height="36" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M16 16h16M16 23h16M16 30h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h2 id="tf-empty-title">Aucun formulaire pour le moment</h2>
          <p>Créez le premier : il sera prêt en quelques minutes, et vous pourrez le relier à votre CRM ensuite.</p>
          <div className="tf-state-actions">
            <QuickCreate workspaceSlug={slug} />
          </div>
        </section>
      ) : (
        <FormsExplorer rows={rows} home={home} workspaceSlug={slug} />
      )}
    </AdminShell>
  );
}
