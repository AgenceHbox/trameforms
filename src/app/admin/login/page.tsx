import { redirect } from "next/navigation";
import { getUser, hasAdminAccount } from "@/lib/admin-dal";
import AuthCard from "../AuthCard";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Connexion" };

export default async function LoginPage() {
  // Déjà connecté : rien à faire ici.
  if (await getUser()) redirect("/admin");
  const configured = await hasAdminAccount();
  return (
    <AuthCard title="Connexion" sub="Administration de vos formulaires">
      <LoginForm configured={configured} />
    </AuthCard>
  );
}
