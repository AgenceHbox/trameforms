import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, listMemberships } from "@/lib/admin-dal";
import { can } from "@/lib/auth/authz";
import { getMode } from "@/lib/mode";
import AuthCard from "./AuthCard";
import FormsList from "./FormsList";

export const dynamic = "force-dynamic";

const ROLE_LABEL = { OWNER: "Propriétaire", ADMIN: "Administrateur", EDITOR: "Éditeur", VIEWER: "Lecture seule" } as const;

// Sélecteur d'espace (saas) : liste des appartenances de l'utilisateur. Un seul espace → redirection
// directe vers sa racine ; sinon un lien par espace (l'URL portera l'espace, ADR 0001 §12).
export default async function AdminHome() {
  if (getMode() === "saas") {
    const user = await getUser();
    if (!user) redirect("/admin/login");
    const memberships = await listMemberships(user.userId);
    // Seul un espace ACTIVE s'ouvre : rediriger vers un autre ramènerait ici, en boucle.
    if (memberships.length === 1 && memberships[0].workspace.status === "ACTIVE") {
      redirect(`/admin/w/${memberships[0].workspace.slug}`);
    }
    return (
      <AuthCard
        title={memberships.length === 0 ? "Aucun espace" : "Choisir un espace"}
        sub={
          memberships.length === 0
            ? "Votre compte n'est rattaché à aucun espace."
            : memberships.length > 1
              ? "Vous êtes membre de plusieurs espaces."
              : undefined
        }
        width="wide"
      >
        {memberships.length > 0 && (
          <div className="tf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Espace</th>
                  <th scope="col">Rôle</th>
                </tr>
              </thead>
              <tbody>
                {memberships.map(({ role, workspace }) => (
                  <tr key={workspace.id}>
                    <td>
                      {workspace.status === "ACTIVE" ? (
                        <Link href={`/admin/w/${workspace.slug}`}>{workspace.name}</Link>
                      ) : (
                        <>
                          {workspace.name}{" "}
                          <span className="tf-muted">
                            {workspace.status === "DELETING" ? "(suppression en cours)" : "(suspendu)"}
                          </span>
                          {workspace.status === "DELETING" && can(role, "workspace:delete") && (
                            <>
                              <br />
                              <Link href={`/admin/w/${workspace.slug}/deletion`}>Exporter ou annuler la suppression</Link>
                            </>
                          )}
                        </>
                      )}
                    </td>
                    <td>{ROLE_LABEL[role]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="tf-muted tf-card-foot">
          <Link href="/admin/account">Mon compte</Link>
        </p>
      </AuthCard>
    );
  }

  return <FormsList />;
}
