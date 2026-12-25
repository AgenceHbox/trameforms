import { frenchDateFormat } from "@/lib/date-format";
import { AUDIT_PAGE_SIZE as PAGE_SIZE, parseAuditFilters } from "@/lib/audit-filters";
import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Journal d'audit" };

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

// Page de journal d'audit avec filtres côté serveur (ADR 0001 §12).
// Filtres : action, type d'acteur, cible, période. Pagination. Borné et limité à l'espace.
// Convention Next 16 : `searchParams` est une prop de la page (Promise), distincte de `params`.
export default async function AuditPage(props: PageProps<"/admin/w/[slug]/audit">) {
  const { slug } = await props.params;
  const searchParams = await props.searchParams;
  const session = await requireAction("audit:read", slug);
  const ctx = adminTenantContext(session);

  const filters = parseAuditFilters(session.workspaceId, searchParams);
  const { action, actorType, targetId, startDate, endDate, page, where } = filters;
  const offset = (page - 1) * PAGE_SIZE;

  // Charger les entrées du journal avec pagination
  const [entries, total] = await Promise.all([
    tenantDb(ctx, (db) =>
      db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: PAGE_SIZE,
        skip: offset,
      }),
    ),
    tenantDb(ctx, (db) => db.auditLog.count({ where })),
  ]);

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  // Lister les actions et types d'acteurs uniques pour les filtres (borné à l'espace courant)
  const [actions, actorTypes] = await Promise.all([
    tenantDb(ctx, (db) =>
      db.auditLog.findMany({
        where: { workspaceId: session.workspaceId },
        distinct: ["action"],
        select: { action: true },
        orderBy: { action: "asc" },
        take: 100, // Limite pour éviter les résultats trop lourds
      }),
    ),
    tenantDb(ctx, (db) =>
      db.auditLog.findMany({
        where: { workspaceId: session.workspaceId },
        distinct: ["actorType"],
        select: { actorType: true },
        orderBy: { actorType: "asc" },
        take: 10, // Limite les types d'acteurs
      }),
    ),
  ]);

  // Construire l'URL avec les paramètres de filtre actuels
  const buildFilterUrl = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    if (action) params.set("action", action);
    if (actorType) params.set("actorType", actorType);
    if (targetId) params.set("targetId", targetId);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    Object.entries(overrides).forEach(([key, value]) => {
      if (value !== undefined) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
    });
    return `/admin/w/${slug}/audit?${params.toString()}`;
  };

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Journal d&rsquo;audit</h1>
          <p className="tf-page-sub">Qui a fait quoi dans l&rsquo;espace, et quand.</p>
        </div>
      </div>

      {/* Filtres */}
      <div className="tf-card-admin">
        <h2>Filtres</h2>
        <form method="GET" action={`/admin/w/${slug}/audit`}>
          <div className="tf-filters-grid">
            <div className="tf-field">
              <label htmlFor="action">Action</label>
              <select className="tf-input" id="action" name="action" defaultValue={action}>
                <option value="">Toutes les actions</option>
                {actions.map((a) => (
                  <option key={a.action} value={a.action}>{a.action}</option>
                ))}
              </select>
            </div>
            <div className="tf-field">
              <label htmlFor="actorType">Type d&rsquo;acteur</label>
              <select className="tf-input" id="actorType" name="actorType" defaultValue={actorType}>
                <option value="">Tous les types</option>
                {actorTypes.map((at) => (
                  <option key={at.actorType} value={at.actorType}>{at.actorType}</option>
                ))}
              </select>
            </div>
            <div className="tf-field">
              <label htmlFor="targetId">Cible (ID)</label>
              <input className="tf-input" id="targetId" name="targetId" type="text" defaultValue={targetId} placeholder="ID partiel…" />
            </div>
            <div className="tf-field">
              <label htmlFor="startDate">Date de début</label>
              <input className="tf-input" id="startDate" name="startDate" type="date" defaultValue={startDate} />
            </div>
            <div className="tf-field">
              <label htmlFor="endDate">Date de fin</label>
              <input className="tf-input" id="endDate" name="endDate" type="date" defaultValue={endDate} />
            </div>
          </div>
          <div className="tf-filters-actions">
            <button className="tf-btn" type="submit">
              Filtrer
            </button>
            <a className="tf-btn tf-btn-secondary" href={`/admin/w/${slug}/audit`}>
              Effacer les filtres
            </a>
          </div>
        </form>
      </div>

      {filters.error === "date_invalid" && (
        <p className="tf-alert" role="alert">
          La date de début doit précéder la date de fin : les dates ont été ignorées.
        </p>
      )}

      {/* Tableau des entrées, précédé du nombre de résultats du filtre */}
      <div className="tf-card-admin">
        <p className="tf-muted">
          {total} entrée{total !== 1 ? "s" : ""} trouvée{total !== 1 ? "s" : ""} (page {page}/{totalPages || 1})
        </p>
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Action</th>
                <th scope="col">Acteur</th>
                <th scope="col">Cible</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{dateFormat.format(entry.createdAt)}</td>
                  <td>
                    <span className="tf-mono">{entry.action}</span>
                  </td>
                  <td>
                    {entry.actorType}
                    {entry.actorId ? <span className="tf-muted"> ({entry.actorId.slice(0, 8)}…)</span> : null}
                  </td>
                  <td>
                    <span className="tf-mono">{entry.targetId ? entry.targetId.slice(0, 36) : "—"}</span>
                  </td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="tf-muted">
                    Aucune entrée correspondante.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="tf-pagination">
            <span className="tf-pagination-btn">
              {hasPrev ? (
                <a className="tf-btn tf-btn-secondary" href={buildFilterUrl({ page: String(page - 1) })}>
                  ← Précédente
                </a>
              ) : (
                <span className="tf-btn tf-btn-secondary" aria-disabled="true">
                  ← Précédente
                </span>
              )}
            </span>
            <span className="tf-pagination-info">
              Page {page} sur {totalPages}
            </span>
            <span className="tf-pagination-btn">
              {hasNext ? (
                <a className="tf-btn tf-btn-secondary" href={buildFilterUrl({ page: String(page + 1) })}>
                  Suivante →
                </a>
              ) : (
                <span className="tf-btn tf-btn-secondary" aria-disabled="true">
                  Suivante →
                </span>
              )}
            </span>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
