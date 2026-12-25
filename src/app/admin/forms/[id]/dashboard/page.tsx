import Link from "next/link";
import { frenchDateFormat } from "@/lib/date-format";
import { adminPath } from "@/lib/admin-path";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-dal";
import { abandonFunnel, completionByWindow, formatDuration, medianFillSeconds, wizardPageTitles, type WindowCompletion } from "@/lib/dashboard";
import { FORM_VISIT_RETENTION_DAYS, formVisitCutoff } from "@/lib/form-visits";
import { journeyTimeline } from "@/lib/journey";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Analytique" };

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });
const percent = (rate: number) => rate.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 });

// Jauge en anneau de la charte Aurore : piste en --field (contraste AA non-texte ≥ 3:1), arc en
// dégradé de marque, valeur au centre. Le taux n'est jamais affiché sans sa base (libellé sous
// l'anneau : « 42 envois sur 310 démarrages »).
function AnneauCompletion({ window }: { window: WindowCompletion }) {
  const R = 54;
  const C = 2 * Math.PI * R;
  const rate = window.completion.rate;
  const dash = rate === null ? 0 : rate * C;
  const gradId = `tf-deg-${window.days}`;
  return (
    <div className="tf-anneau">
      <div className="tf-anneau-cercle">
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label={`${window.windowLabel} : ${rate === null ? "aucun démarrage" : `${percent(rate)} de complétion`} — ${window.completion.label}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" style={{ stopColor: "var(--accent)" }} />
              <stop offset="100%" style={{ stopColor: "var(--second)" }} />
            </linearGradient>
          </defs>
          <circle className="tf-anneau-track" cx="60" cy="60" r={R} />
          <circle className="tf-anneau-valeur" cx="60" cy="60" r={R} stroke={`url(#${gradId})`} strokeDasharray={`${dash} ${C}`} transform="rotate(-90 60 60)" />
        </svg>
        <div className="tf-anneau-centre">
          <b>{rate === null ? "—" : percent(rate)}</b>
          <span>{window.days} j</span>
        </div>
      </div>
      <p className="tf-anneau-libelle">{window.completion.label}</p>
    </div>
  );
}

export default async function DashboardPage(props: PageProps<"/admin/forms/[id]/dashboard"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await props.params;
  const session = await requireAdmin(slug);
  const ctx = adminTenantContext(session);
  const formPath = adminPath(slug, `/forms/${id}`);

  const form = await tenantDb(ctx, (db) =>
    db.form.findUnique({
      where: { id },
      select: { id: true, title: true, versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1, select: { schema: true } } },
    }),
  );
  if (!form) notFound();

  const schema = (form.versions[0]?.schema ?? { components: [] }) as object;

  // La date de référence et la borne de rétention sont calculées au plus près de la lecture (comme
  // les autres requêtes), pas dans le corps du rendu (règle react-hooks/purity sur `new Date()`).
  // On lit toute la rétention des visites (90 j) : les fenêtres 7/30/90 en sont des vues agrégées.
  const { now, visits } = await tenantDb(ctx, async (db) => {
    const now = new Date();
    const visits = await db.formVisit.findMany({
      where: { formId: id, createdAt: { gte: formVisitCutoff(now) } },
      select: { maxPage: true, pageCount: true, submitted: true, createdAt: true, updatedAt: true },
    });
    return { now, visits };
  });

  const windows = completionByWindow(visits, now);
  const total = windows.find((w) => w.days === FORM_VISIT_RETENTION_DAYS) ?? windows[windows.length - 1];
  const funnel = abandonFunnel(visits, wizardPageTitles(schema));
  const median = medianFillSeconds(visits);

  // Frise du trajet : une réponse en échec de transmission d'abord (la promesse rendue, avec le
  // nombre de tentatives), sinon la réponse la plus récente.
  const failedSample = await tenantDb(ctx, (db) =>
    db.submission.findFirst({
      where: { formId: id, deliveries: { some: { status: "FAILED" } } },
      orderBy: { createdAt: "desc" },
      include: { deliveries: { orderBy: { createdAt: "desc" } } },
    }),
  );
  const sample =
    failedSample ??
    (await tenantDb(ctx, (db) =>
      db.submission.findFirst({
        where: { formId: id },
        orderBy: { createdAt: "desc" },
        include: { deliveries: { orderBy: { createdAt: "desc" } } },
      }),
    ));

  const timeline = sample
    ? journeyTimeline(sample)
    : [];

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Analytique</h1>
          <p className="tf-page-sub">
            <Link href={formPath}>{form.title}</Link> · visites des {FORM_VISIT_RETENTION_DAYS} derniers jours (purge
            automatique)
          </p>
        </div>
        <div className="tf-page-actions">
          <Link className="tf-btn tf-btn-secondary" href={`${formPath}/dashboard/export`}>
            Export CSV agrégé
          </Link>
          <Link className="tf-btn tf-btn-secondary" href={`${formPath}/submissions`}>
            Réponses
          </Link>
        </div>
      </div>

      <div className="tf-chiffres">
        <div className="tf-chiffre">
          <div className="tf-chiffre-valeur">{total.starts}</div>
          <div className="tf-chiffre-libelle">Démarrages ({total.days} derniers jours)</div>
        </div>
        <div className="tf-chiffre">
          <div className="tf-chiffre-valeur">{total.submits}</div>
          <div className="tf-chiffre-libelle">Envois complets ({total.completion.label})</div>
        </div>
        <div className="tf-chiffre">
          <div className="tf-chiffre-valeur">{formatDuration(median)}</div>
          <div className="tf-chiffre-libelle">Temps médian de remplissage (démarrage → envoi)</div>
        </div>
      </div>

      <div className="tf-card-admin">
        <h2>Taux de complétion par fenêtre</h2>
        <div className="tf-anneaux">
          {windows.map((window) => (
            <AnneauCompletion key={window.days} window={window} />
          ))}
        </div>
        <p className="tf-muted tf-card-foot">
          Cohorte de démarrages : chaque parcours compte dans la fenêtre de sa première visite.
        </p>
      </div>

      <div className="tf-card-admin">
        <h2>Entonnoir par page</h2>
        {funnel.length === 0 ? (
          <p className="tf-muted">Aucune visite enregistrée sur la période.</p>
        ) : (
          <div className="tf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col" style={{ width: "25%" }}>
                    Arrivées
                  </th>
                  <th scope="col">Abandons sur cette page</th>
                  <th scope="col" style={{ width: "30%" }}>
                    Répartition
                  </th>
                </tr>
              </thead>
              <tbody>
                {funnel.map((row) => (
                  <tr key={row.page}>
                    <td>
                      {row.page} · {row.label}
                    </td>
                    <td>
                      <div
                        className="tf-barre-arrivees"
                        role="img"
                        aria-label={`${row.arrivals} arrivées sur ${total.starts} démarrages, soit ${Math.round(row.retention * 100)} %`}
                      >
                        <span style={{ width: `${Math.round(row.retention * 100)}%` }} />
                      </div>
                      {row.arrivals}
                    </td>
                    <td>
                      {row.abandons} sur {row.arrivals}
                    </td>
                    <td>
                      <div
                        className="tf-barre-abandon"
                        role="img"
                        aria-label={`${row.abandons} abandons sur ${row.arrivals} arrivées, soit ${Math.round(row.share * 100)} %`}
                      >
                        <span style={{ width: `${Math.round(row.share * 100)}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="tf-muted tf-card-foot">
          Dernière page atteinte des parcours sans envoi. Un parcours encore ouvert peut se terminer plus tard.
        </p>
      </div>

      <div className="tf-card-admin">
        <h2>Trajet d&rsquo;une réponse</h2>
        {sample ? (
          <>
            <p className="tf-muted">
              <Link href={`${formPath}/submissions/${sample.id}`}>Ouvrir la réponse du {dateFormat.format(sample.createdAt)}</Link>
            </p>
            <ol className="tf-frise">
              {timeline.map((event, index) => (
                <li key={index} className={event.tone === "error" ? "tf-frise-error" : undefined}>
                  {event.label} {event.at && <time className="tf-frise-time" dateTime={event.at.toISOString()}>· {dateFormat.format(event.at)}</time>}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="tf-muted">Aucune réponse pour l&rsquo;instant.</p>
        )}
      </div>
    </AdminShell>
  );
}
