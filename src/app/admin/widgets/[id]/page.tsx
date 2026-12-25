import { cache } from "react";
import { notFound } from "next/navigation";
import { getSession, requireAction } from "@/lib/admin-dal";
import { can } from "@/lib/auth/authz";
import { adminTenantContext } from "@/lib/tenant/context";
import type { AdminSession } from "@/lib/admin-dal";
import { WidgetCommandError } from "@/lib/widgets/library-commands";
import AdminShell from "../../shell";
import { loadWidgetView } from "../editor-view";
import { T } from "../messages";
import WidgetEditor from "../WidgetEditor";

export const dynamic = "force-dynamic";

type Props = PageProps<"/admin/widgets/[id]"> & { params: Promise<{ slug?: string }> };

// `[id]` est l'identifiant du widget (« perso.compteur »). Lu une fois pour le titre et la page. Un widget
// d'un autre espace est introuvable, comme un widget qui n'existe pas.
const load = cache(async (session: AdminSession, key: string) => {
  try {
    return await loadWidgetView(adminTenantContext(session), key);
  } catch (error) {
    if (error instanceof WidgetCommandError && error.code === "not_found") return null;
    throw error;
  }
});

export async function generateMetadata(props: Props) {
  const { slug, id } = await props.params;
  const session = await getSession(slug);
  const view = session && (await load(session, id));
  return { title: view ? view.name : "Widget" };
}

export default async function WidgetPage(props: Props) {
  const { slug, id } = await props.params;
  const session = await requireAction("widgets:read", slug);
  const view = await load(session, id);
  if (!view) notFound();
  return (
    <AdminShell session={session}>
      {view.state ? (
        <WidgetEditor key={view.key} workspaceSlug={slug} initial={view.state} view={view} canWrite={can(session.role, "widgets:write")} />
      ) : (
        <>
          <h1>{view.name}</h1>
          <p className="tf-alert" role="alert">
            {T.unreadable}
          </p>
        </>
      )}
    </AdminShell>
  );
}
