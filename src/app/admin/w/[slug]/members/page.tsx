import { requireAction } from "@/lib/admin-dal";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import AdminShell from "../../../shell";
import MembersPanel from "./MembersPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Membres" };

export default async function MembersPage(props: PageProps<"/admin/w/[slug]/members">) {
  const { slug } = await props.params;
  const session = await requireAction("members:manage", slug);
  const ctx = adminTenantContext(session);
  const [members, invitations] = await tenantDb(ctx, (db) =>
    Promise.all([
      db.membership.findMany({
        where: { workspaceId: ctx.workspaceId },
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, email: true } } },
      }),
      db.invitation.findMany({
        where: { workspaceId: ctx.workspaceId, acceptedAt: null },
        orderBy: { expiresAt: "asc" },
      }),
    ]),
  );

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <div>
          <h1>Membres</h1>
          <p className="tf-page-sub">Qui a accès à l&rsquo;espace, et avec quels droits.</p>
        </div>
      </div>
      <MembersPanel
        workspaceSlug={slug}
        currentUserId={session.userId}
        role={session.role}
        members={members.map((m) => ({ userId: m.userId, email: m.user.email, role: m.role }))}
        invitations={invitations.map((i) => ({ email: i.email, role: i.role, expiresAt: i.expiresAt }))}
      />
    </AdminShell>
  );
}
