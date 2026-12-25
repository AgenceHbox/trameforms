import { requireAdmin } from "@/lib/admin-dal";
import AdminShell from "../../shell";
import NewForm from "./NewForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Nouveau formulaire" };

export default async function NewFormPage() {
  const session = await requireAdmin();
  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <h1>Nouveau formulaire</h1>
      </div>
      <div className="tf-card-admin">
        <NewForm />
      </div>
    </AdminShell>
  );
}
