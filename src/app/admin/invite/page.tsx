import { getUser, getInvitationResolution } from "@/lib/admin-dal";
import AuthCard from "../AuthCard";
import InviteAccept from "./InviteAccept";

export const dynamic = "force-dynamic";

export const metadata = { title: "Invitation" };

// Acceptation d'invitation (ADR 0001 §12). Le jeton est résolu côté serveur ; un jeton invalide,
// expiré ou déjà accepté affiche un message neutre (aucune fuite sur l'espace ni l'adresse). La page
// n'exige pas d'être connecté : elle propose de se connecter (jeton conservé) ou de créer un compte.
export default async function InvitePage(props: PageProps<"/admin/invite">) {
  const { token } = await props.searchParams;
  const rawToken = typeof token === "string" ? token : "";

  const resolution = await getInvitationResolution(rawToken);
  if (resolution.status === "invalid") {
    return (
      <AuthCard title="Invitation">
        <p className="tf-alert" role="alert">
          Ce lien d&rsquo;invitation est invalide, a expiré ou a déjà été utilisé.
        </p>
      </AuthCard>
    );
  }

  const user = await getUser();

  return (
    <AuthCard title="Invitation" width="wide">
      <InviteAccept
        token={rawToken}
        workspaceName={resolution.workspace.name}
        role={resolution.invitation.role}
        email={resolution.invitation.email}
        user={user}
      />
    </AuthCard>
  );
}
