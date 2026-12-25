import Link from "next/link";
import { notFound } from "next/navigation";
import { frenchDateFormat } from "@/lib/date-format";
import { getDeletingWorkspaceSession, requireAction } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { getMode } from "@/lib/mode";
import { WORKSPACE_DELETION_GRACE_DAYS } from "@/lib/retention";
import { findOpenDeletion } from "@/lib/rgpd/workspace-deletion";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { DEFAULT_WORKSPACE_ID } from "@/lib/tenant/types";
import AuthCard from "../../../AuthCard";
import AdminShell from "../../../shell";
import { PendingDeletionPanel, RequestDeletionForm } from "./DeletionPanels";

export const dynamic = "force-dynamic";

export const metadata = { title: "Supprimer l'espace" };

const dateFormat = frenchDateFormat({ dateStyle: "long" });

export default async function WorkspaceDeletionPage(props: PageProps<"/admin/w/[slug]/deletion">) {
  const { slug } = await props.params;
  // En self-hosted, l'espace unique est l'instance : il n'y a rien à supprimer ici.
  if (getMode() !== "saas") notFound();

  // Suppression déjà demandée : la navigation de l'espace est fermée, la page tient dans une carte seule.
  const deleting = await getDeletingWorkspaceSession(slug);
  if (deleting) {
    const deletion = await tenantDb(adminTenantContext(deleting), (db) => findOpenDeletion(db, deleting.workspaceId));
    const started = !deletion || deletion.purgeStartedAt !== null;
    return (
      <AuthCard title="Suppression de l'espace" sub={slug} width="wide">
        {started ? (
          <p>L&rsquo;effacement définitif a commencé. L&rsquo;export et l&rsquo;annulation ne sont plus possibles.</p>
        ) : (
          <>
            <p>
              Suppression demandée le {dateFormat.format(deletion.requestedAt)}. L&rsquo;espace est fermé : ses formulaires
              ne sont plus accessibles et plus aucune réponse n&rsquo;est transmise. Toutes ses données seront effacées à
              partir du <strong>{dateFormat.format(deletion.purgeAfter)}</strong>.
            </p>
            <PendingDeletionPanel workspaceSlug={slug} />
          </>
        )}
        <p className="tf-muted tf-card-foot">
          <Link href="/admin">← Mes espaces</Link>
        </p>
      </AuthCard>
    );
  }

  const session = await requireAction("workspace:delete", slug);
  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Supprimer l&rsquo;espace</h1>
          <p className="tf-page-sub">
            Fermeture immédiate, puis effacement définitif après {WORKSPACE_DELETION_GRACE_DAYS} jours.
          </p>
        </div>
      </div>
      <div className="tf-card-admin">
        {session.workspaceId === DEFAULT_WORKSPACE_ID ? (
          <p>L&rsquo;espace principal de l&rsquo;instance ne peut pas être supprimé.</p>
        ) : (
          <>
            <ul>
              <li>
                <strong>Tout de suite :</strong> les formulaires publics, les clés API, les webhooks et l&rsquo;accès des
                membres s&rsquo;arrêtent.
              </li>
              <li>
                <strong>Pendant {WORKSPACE_DELETION_GRACE_DAYS} jours :</strong> un propriétaire peut encore exporter les
                données ou annuler la suppression.
              </li>
              <li>
                <strong>Ensuite :</strong> formulaires, réponses, pièces jointes, journal d&rsquo;audit et réglages sont
                effacés, sans retour possible. Les comptes des membres restent.
              </li>
              <li>
                Les données déjà transmises à n8n ou à un CRM ne sont pas effacées de ces destinations : elles restent
                sous votre responsabilité.
              </li>
            </ul>
            <p>
              Vous pouvez <Link href={adminPath(slug, "/data")}>exporter l&rsquo;espace</Link> dès maintenant.
            </p>
            <RequestDeletionForm workspaceSlug={session.workspaceSlug} />
          </>
        )}
      </div>
    </AdminShell>
  );
}
