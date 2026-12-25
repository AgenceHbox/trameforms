import Link from "next/link";
import { notFound } from "next/navigation";
import { frenchDateFormat } from "@/lib/date-format";
import { adminPath } from "@/lib/admin-path";
import { requireAdmin } from "@/lib/admin-dal";
import { can } from "@/lib/auth/authz";
import { pageNumbers } from "@/lib/pagination";
import { buildSubmissionFilter, failedWebhookDeliveriesFilter, parseDateRange, responseTransmission } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../shell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Réponses" };

const PAGE_SIZE = 50;
const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// Vue transverse « Réponses » (Phase 3, lot 3, structure UX §1) : la boîte de réception de TOUTES
// les réponses de l'espace, en plus de la vue par formulaire qui existe déjà. Mêmes gardes et
// mêmes aides de lecture que la vue par formulaire (requireAdmin + can, buildSubmissionFilter,
// responseTransmission, pagination) ; la recherche porte sur la référence (identifiant externe ou
// interne), les questions étant propres à chaque formulaire. Lecture seule : aucune logique
// métier touchée.
export default async function TransverseSubmissionsPage(
  props: PageProps<"/admin/submissions"> & { params: Promise<{ slug?: string }> },
) {
  const { slug } = await props.params;
  const session = await requireAdmin(slug);
  if (!can(session.role, "submissions:read")) notFound();
  const ctx = adminTenantContext(session);
  const home = adminPath(slug, "");
  const search = await props.searchParams;
  const q = first(search.q) ?? "";
  const du = first(search.du);
  const au = first(search.au);
  const requestedPage = Math.max(1, Number.parseInt(first(search.page) ?? "1", 10) || 1);

  const range = parseDateRange(du, au);
  // Colonnes de questions vides : la recherche transverse porte sur la référence uniquement.
  const filter = buildSubmissionFilter([], q, range.ok ? range.range : null);
  const failedOnly = first(search.transmission) === "failed";
  if (failedOnly) filter.deliveries = failedWebhookDeliveriesFilter();

  const total = range.ok ? await tenantDb(ctx, (db) => db.submission.count({ where: filter })) : 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const submissions = total
    ? await tenantDb(ctx, (db) =>
        db.submission.findMany({
          where: filter,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          include: {
            form: { select: { id: true, title: true } },
            _count: { select: { attachments: true } },
            // `kind` est sélectionné : responseTransmission distingue webhooks et e-mails (V2.1).
            deliveries: { select: { kind: true, status: true, attempts: true, deliveredAt: true } },
          },
        }),
      )
    : [];

  // Liens de pagination : ils conservent la recherche et le filtre de dates courants.
  const queryFor = (extra: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    if (failedOnly) params.set("transmission", "failed");
    if (q) params.set("q", q);
    if (du) params.set("du", du);
    if (au) params.set("au", au);
    for (const [key, value] of Object.entries(extra)) params.set(key, value);
    const s = params.toString();
    return s ? `?${s}` : "";
  };

  const hasFilters = Boolean(q || du || au || failedOnly);

  return (
    <AdminShell session={session} wide>
      <div className="tf-page-head">
        <div>
          <h1>Réponses</h1>
          <p className="tf-page-sub">Toutes les réponses de l’espace, tous formulaires confondus.</p>
        </div>
      </div>

      <form className="tf-card-admin tf-filters" method="GET" role="search">
        <div className="tf-filters-grid">
          <div className="tf-field">
            <label htmlFor="q">Référence</label>
            <input id="q" name="q" type="search" className="tf-input" defaultValue={q} />
          </div>
          <div className="tf-field">
            <label htmlFor="du">Du (UTC)</label>
            <input id="du" name="du" type="date" className="tf-input" defaultValue={du} />
          </div>
          <div className="tf-field">
            <label htmlFor="au">Au (UTC)</label>
            <input id="au" name="au" type="date" className="tf-input" defaultValue={au} />
          </div>
        </div>
        <label className="tf-failure-filter">
          <input type="checkbox" name="transmission" value="failed" defaultChecked={failedOnly} /> Transmissions en échec
          uniquement
        </label>
        <div className="tf-filters-actions">
          <button type="submit" className="tf-btn">
            Rechercher
          </button>
          {hasFilters && (
            <Link className="tf-btn tf-btn-secondary" href={`${home}/submissions`}>
              Effacer les filtres
            </Link>
          )}
        </div>
      </form>

      {range.ok ? null : (
        <p className="tf-alert" role="alert">
          {range.error}
        </p>
      )}

      <div className="tf-card-admin">
        {total === 0 ? (
          <p className="tf-muted">
            {hasFilters ? (
              "Aucune réponse pour ces filtres."
            ) : (
              <>
                Aucune réponse pour l&rsquo;instant. <Link href={home}>Voir les formulaires</Link>
              </>
            )}
          </p>
        ) : (
          <>
            <div className="tf-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Reçue le</th>
                    <th scope="col">Formulaire</th>
                    <th scope="col">Référence</th>
                    <th scope="col">Pièces jointes</th>
                    <th scope="col">Transmission</th>
                    <th scope="col">
                      <span className="tf-sr-only">Ouvrir</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((submission) => {
                    const transmission = responseTransmission(submission.deliveries);
                    const formPath = adminPath(slug, `/forms/${submission.formId}`);
                    return (
                      <tr key={submission.id}>
                        <td>
                          <Link href={`${formPath}/submissions/${submission.id}`}>{dateFormat.format(submission.createdAt)}</Link>
                        </td>
                        <td>
                          <Link href={`${formPath}/submissions`}>{submission.form.title}</Link>
                        </td>
                        <td className="tf-mono">{submission.externalId ?? submission.id}</td>
                        <td>{submission._count.attachments}</td>
                        <td>
                          <span className={`tf-badge ${transmission.tone === "error" ? "tf-badge-failed" : ""}`}>
                            {transmission.label}
                          </span>
                        </td>
                        <td>
                          <Link href={`${formPath}/submissions/${submission.id}`}>Ouvrir</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="tf-muted tf-legend" style={{ marginTop: "1rem" }}>
              {total} réponse{total > 1 ? "s" : ""}, tous formulaires confondus
              {hasFilters ? " pour ces filtres" : ""} · Transmission : « Transmise » = arrivée à destination ;
              « Échec » = au moins une destination à rejouer depuis la réponse ; « En attente » = le prochain
              essai est programmé.
            </p>
            {pages > 1 && (
              <nav className="tf-pagination" aria-label="Pages de réponses">
                {pageNumbers(page, pages).map((token, index) =>
                  token === "…" ? (
                    <span key={`ellipsis-${index}`} className="tf-pagination-ellipsis" aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <Link
                      key={token}
                      className="tf-pagination-btn"
                      href={`${home}/submissions${queryFor({ page: String(token) })}`}
                      aria-current={token === page ? "page" : undefined}
                    >
                      {token}
                    </Link>
                  ),
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
