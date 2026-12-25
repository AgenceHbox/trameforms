import { requireAction } from "@/lib/admin-dal";
import { getMode } from "@/lib/mode";
import { isNoticeComplete } from "@/lib/privacy-notice";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import PrivacyPanel from "./PrivacyPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Information des répondants" };

export default async function PrivacyPage(props: PageProps<"/admin/w/[slug]/privacy">) {
  const { slug } = await props.params;
  const session = await requireAction("privacy:manage", slug);
  const workspace = await tenantDb(adminTenantContext(session), (db) =>
    db.workspace.findUniqueOrThrow({
      where: { id: session.workspaceId },
      select: { controllerName: true, privacyNotice: true, privacyPolicyUrl: true },
    }),
  );
  const complete = isNoticeComplete({
    controllerName: workspace.controllerName,
    privacyNotice: workspace.privacyNotice,
    privacyPolicyUrl: workspace.privacyPolicyUrl,
  });

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Information des répondants</h1>
          <p className="tf-page-sub">Ce que vos répondants lisent sous chaque formulaire sur l&rsquo;usage de leurs données.</p>
        </div>
      </div>
      <PrivacyPanel
        workspaceSlug={slug}
        saas={getMode() === "saas"}
        complete={complete}
        initial={{
          controllerName: workspace.controllerName ?? "",
          privacyNotice: workspace.privacyNotice ?? "",
          privacyPolicyUrl: workspace.privacyPolicyUrl ?? "",
        }}
      />
    </AdminShell>
  );
}
