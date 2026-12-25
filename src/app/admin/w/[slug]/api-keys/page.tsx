import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import ApiKeysPanel from "./ApiKeysPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Clés API" };

export default async function ApiKeysPage(props: PageProps<"/admin/w/[slug]/api-keys">) {
  const { slug } = await props.params;
  const session = await requireAction("api_keys:manage", slug);
  const keys = await tenantDb(adminTenantContext(session), (db) =>
    db.apiKey.findMany({
      where: { workspaceId: session.workspaceId },
      orderBy: { lastUsedAt: "desc" },
    }),
  );

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Clés API</h1>
          <p className="tf-page-sub">Accès de vos outils à vos formulaires et réponses, limité aux droits cochés et révocable à tout moment.</p>
        </div>
      </div>
      <ApiKeysPanel
        workspaceSlug={slug}
        keys={keys.map((k) => ({
          id: k.id,
          name: k.name,
          prefix: k.prefix,
          scopes: k.scopes,
          lastUsedAt: k.lastUsedAt,
          expiresAt: k.expiresAt,
          revokedAt: k.revokedAt,
        }))}
      />
    </AdminShell>
  );
}
