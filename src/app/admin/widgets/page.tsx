import Link from "next/link";
import { requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { adminTenantContext } from "@/lib/tenant/context";
import { listWidgets } from "@/lib/widgets/library-commands";
import { shippedWidgets } from "@/lib/widgets/shipped";
import AdminShell from "../shell";
import ImportWidget from "./ImportWidget";
import { LIBRARY_TEXTS } from "./library-texts";
import { libraryRows } from "./library-view";
import WidgetLibrary from "./WidgetLibrary";

export const dynamic = "force-dynamic";

export const metadata = { title: LIBRARY_TEXTS.title };

// Bibliothèque de widgets : même page sous /admin/widgets et /admin/w/<slug>/widgets.
export default async function WidgetsPage(props: { params: Promise<{ slug?: string }> }) {
  const { slug } = await props.params;
  const session = await requireAction("widgets:read", slug);
  const rows = libraryRows(await listWidgets(adminTenantContext(session)), shippedWidgets());
  const home = adminPath(slug, "/widgets");
  const canWrite = can(session.role, "widgets:write");
  const actions = canWrite && (
    <>
      <ImportWidget workspaceSlug={slug} home={home} />
      <Link className="tf-btn" href={`${home}/new`}>
        {LIBRARY_TEXTS.create}
      </Link>
    </>
  );

  return (
    <AdminShell session={session} wide>
      <div className="tf-page-head">
        <div>
          <h1>{LIBRARY_TEXTS.title}</h1>
          <p className="tf-page-sub">{LIBRARY_TEXTS.subtitle}</p>
        </div>
        {actions && <div className="tf-page-actions">{actions}</div>}
      </div>
      {!canWrite && <p className="tf-widget-note">{LIBRARY_TEXTS.readOnly}</p>}
      <WidgetLibrary rows={rows} home={home} canWrite={canWrite} />
    </AdminShell>
  );
}
