import Link from "next/link";
import { requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { findWorkspaceNameById } from "@/lib/tenant/context";
import AdminShell from "../../shell";
import { starterState } from "../editor-model";
import { T } from "../messages";
import WidgetEditor from "../WidgetEditor";

export const dynamic = "force-dynamic";

export const metadata = { title: T.newTitle };

export default async function NewWidgetPage(props: PageProps<"/admin/widgets/new"> & { params: Promise<{ slug?: string }> }) {
  const { slug } = await props.params;
  const session = await requireAction("widgets:read", slug);
  if (!can(session.role, "widgets:write")) {
    return (
      <AdminShell session={session}>
        <div className="tf-state">
          <h1>{T.newForbiddenTitle}</h1>
          <p>{T.newForbidden}</p>
          <div className="tf-state-actions">
            <Link className="tf-btn" href={adminPath(slug, "/widgets")}>
              {T.backLabel}
            </Link>
          </div>
        </div>
      </AdminShell>
    );
  }
  // Auteur proposé : l'espace, jamais l'adresse e-mail du compte, qui partirait avec un widget exporté.
  const workspace = await findWorkspaceNameById(session.workspaceId);
  return (
    <AdminShell session={session}>
      <WidgetEditor workspaceSlug={slug} initial={starterState(workspace?.name ?? "")} canWrite />
    </AdminShell>
  );
}
