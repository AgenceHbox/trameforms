import { notFound, redirect } from "next/navigation";
import { getUser, signupPageState } from "@/lib/admin-dal";
import { getMode } from "@/lib/mode";
import { parsePrivacyPolicyUrl, SIGNUP_PRIVACY_MENTION } from "@/lib/signup-consent";
import AuthCard from "../AuthCard";
import SignupForm from "./SignupForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Créer un espace" };

// Inscription publique : réservée au saas (ADR 0001 §3). En self-hosted → 404 ; si
// `TRAMEFORMS_SIGNUP_DISABLED=1` → 410 avec un message neutre. Aucun e-mail n'est envoyé ni vérifié.
// RGPD (ADR 0001 §13) : la mention et le lien vers la politique de confidentialité sont affichés au
// point de collecte ; sans `TRAMEFORMS_PRIVACY_POLICY_URL` valide (https, sans identifiants),
// l'inscription est indisponible (échec fermé : jamais de collecte sans le lien).
export default async function SignupPage() {
  if (await getUser()) redirect("/admin");

  const state = signupPageState(getMode(), process.env.TRAMEFORMS_SIGNUP_DISABLED === "1");
  if (state === "not-found") notFound();

  const privacyPolicyUrl = parsePrivacyPolicyUrl(process.env.TRAMEFORMS_PRIVACY_POLICY_URL);
  if (state === "gone" || privacyPolicyUrl === null) {
    // Intention HTTP 410 : la page existait mais l'inscription est désactivée par l'opérateur ou
    // la politique de confidentialité n'est pas configurée.
    return (
      <AuthCard title="Créer un espace">
        <p className="tf-alert" role="alert">
          L&rsquo;inscription est actuellement indisponible.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Créer un espace" sub="Votre espace Trameforms, avec un essai de démonstration." width="wide">
      <p className="tf-help">
        {SIGNUP_PRIVACY_MENTION}{" "}
        <a href={privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
          Politique de confidentialité
        </a>
        .
      </p>
      <SignupForm privacyPolicyUrl={privacyPolicyUrl} />
    </AuthCard>
  );
}
