import Link from "next/link";
import { frenchDateFormat } from "@/lib/date-format";
import { adminPath } from "@/lib/admin-path";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-dal";
import { can } from "@/lib/auth/authz";
import { pageNumbers } from "@/lib/pagination";
import { buildSubmissionFilter, cellValue, displayData, displayRules, failedWebhookDeliveriesFilter, responseQuestions, selectedColumns, parseDateRange, responseTransmission } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Réponses" };

const PAGE_SIZE = 50;
const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SubmissionsPage(props: PageProps<"/admin/forms/[id]/submissions"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await props.params;
  const session = await requireAdmin(slug);
  const ctx = adminTenantContext(session);
  const formPath = adminPath(slug, `/forms/${id}`);
  const search = await props.searchParams;
  const q = first(search.q) ?? "";
  const du = first(search.du);
  const au = first(search.au);
  const requestedPage = Math.max(1, Number.parseInt(first(search.page) ?? "1", 10) || 1);

  const form = await tenantDb(ctx, (db) =>
    db.form.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        slug: true,
        versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, select: { id: true, schema: true } },
      },
    }),
  );
  if (!form) notFound();

  const questions = responseQuestions(form.versions);
  // Champs exclus et libellés des choix : ceux de la version à laquelle on a répondu.
  const rules = new Map(form.versions.map((version) => [version.id, displayRules(version.schema)]));
  const columns = selectedColumns(questions, [search.col ?? []].flat());

  const range = parseDateRange(du, au);
  const filter = buildSubmissionFilter(questions, q, range.ok ? range.range : null, rules);
  const failedOnly = first(search.transmission) === "failed";
  if (failedOnly) filter.deliveries = failedWebhookDeliveriesFilter();

  const where = { ...filter, formId: id };
  const total = range.ok ? await tenantDb(ctx, db => db.submission.count({ where })) : 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const submissions = total ? await tenantDb(ctx, db =>
    db.submission.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          _count: { select: { attachments: true } },
          // `kind` est sélectionné : responseTransmission distingue webhooks et e-mails (V2.1).
          deliveries: { select: { kind: true, status: true, attempts: true, deliveredAt: true } },
        },
    }),
  ) : [];
  const exportable = can(session.role, "submissions:export");

  // Liens de pagination et d'export : ils conservent la recherche et le filtre de dates courants.
  const queryFor = (extra: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    for (const column of columns) params.append("col", column.key);
    if (failedOnly) params.set("transmission", "failed");
    if (q) params.set("q", q);
    if (du) params.set("du", du);
    if (au) params.set("au", au);
    for (const [key, value] of Object.entries(extra)) params.set(key, value);
    const s = params.toString();
    return s ? `?${s}` : "";
  };

  const hasFilters = Boolean(q || du || au || failedOnly);
  const publicUrl = `/f/${form.slug}`;

  return (
    <AdminShell session={session} wide>
      <div className="tf-page-head">
        <h1>
          Réponses — <Link href={formPath}>{form.title}</Link>
        </h1>
        <div className="tf-page-actions">
          <Link className="tf-btn tf-btn-secondary" href={formPath}>
            Retour au formulaire
          </Link>
        </div>
      </div>

      <form className="tf-card-admin tf-filters" method="GET" role="search">
        <div className="tf-filters-grid">
          <div className="tf-field">
            <label htmlFor="q">Nom, e-mail ou référence</label>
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
        {questions.length > 0 && <details className="tf-columns">
          <summary>Personnaliser les colonnes</summary>
          <div className="tf-filters-grid">
            {[0, 1, 2].map(index => <label key={index}>Colonne {index + 1}
              <select name="col" className="tf-input" defaultValue={columns[index]?.key ?? ""}>
                <option value="">Aucune</option>
                {questions.map(question => <option key={question.key} value={question.key}>{question.label}</option>)}
              </select>
            </label>)}
          </div>
        </details>}
        <label className="tf-failure-filter"><input type="checkbox" name="transmission" value="failed" defaultChecked={failedOnly} /> Transmissions en échec uniquement</label>
        <div className="tf-filters-actions">
          <button type="submit" className="tf-btn">
            Rechercher
          </button>
          {hasFilters && (
            <Link className="tf-btn tf-btn-secondary" href={`${formPath}/submissions`}>
              Effacer les filtres
            </Link>
          )}
          {exportable && range.ok && (
            <a className="tf-btn tf-btn-secondary" href={`${formPath}/submissions/export${queryFor()}`} download>Exporter en CSV</a>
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
            {hasFilters ? "Aucune réponse pour ces filtres." : <>Aucune réponse pour l&rsquo;instant. <Link href={publicUrl}>Voir le formulaire</Link></>}
          </p>
        ) : (
          <>
            <div className="tf-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Reçue le</th>
                    {columns.map((column) => (
                      <th scope="col" key={column.key}>
                        {column.label}
                      </th>
                    ))}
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
                    const data = displayData(submission.data, rules.get(submission.formVersionId));
                    return (
                      <tr key={submission.id}>
                        <td>
                          <Link href={`${formPath}/submissions/${submission.id}`}>
                            {dateFormat.format(submission.createdAt)}
                          </Link>
                        </td>
                        {columns.map((column) => (
                          <td key={column.key}>{cellValue(data, column.key)}</td>
                        ))}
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
              {total} réponse{total > 1 ? "s" : ""}
              {hasFilters ? " pour ces filtres" : ""} · Transmission : « Transmise » = arrivée à
              destination ; « Échec » = au moins une destination à rejouer depuis la réponse ; « En attente » =
              le prochain essai est programmé.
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
                      href={`${formPath}/submissions${queryFor({ page: String(token) })}`}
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
