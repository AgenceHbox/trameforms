import { requireAdmin } from "@/lib/admin-dal";
import NewForm from "../../../../forms/new/NewForm";
import AdminShell from "../../../../shell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Nouveau formulaire" };

export default async function NewFormPage(props: PageProps<"/admin/w/[slug]/forms/new">) {
  const { slug } = await props.params;
  const session = await requireAdmin(slug);
  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <h1>Nouveau formulaire</h1>
      </div>
      <div className="tf-card-admin">
        <NewForm workspaceSlug={slug} />
      </div>
    </AdminShell>
  );
}
