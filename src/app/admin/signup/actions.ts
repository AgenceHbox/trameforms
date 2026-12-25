"use server";

// Action serveur de l'inscription publique (saas uniquement). La page est déjà 404 en self-hosted et
// 410 (message neutre) si `TRAMEFORMS_SIGNUP_DISABLED=1` ; l'action revérifie les deux (défense en
// profondeur, ADR 0001 §3). RGPD (ADR 0001 §13) : sans `TRAMEFORMS_PRIVACY_POLICY_URL` valide,
// l'inscription est refusée (échec fermé), et la case d'acceptation de la politique de
// confidentialité est exigée. Limitation de débit par empreinte d'IP, comme la connexion.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createWorkspaceWithOwner, establishSession, signupPageState, validateSignupInput } from "@/lib/admin-dal";
import { hashIp } from "@/lib/ip";
import { getMode } from "@/lib/mode";
import { createRateLimiter } from "@/lib/rate-limit";
import { parsePrivacyPolicyUrl, signupFormAvailable, validateSignupConsent } from "@/lib/signup-consent";
import { defaultContext } from "@/lib/tenant/types";
import { tenantDb } from "@/lib/tenant/db";

// 5 inscriptions par 10 minutes et par empreinte d'IP, en plus de la limitation Traefik.
const signupLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 });

export type SignupState = { error: string } | undefined;

export async function signup(_state: SignupState, formData: FormData): Promise<SignupState> {
  const signupDisabled = process.env.TRAMEFORMS_SIGNUP_DISABLED === "1";
  const privacyPolicyUrl = parsePrivacyPolicyUrl(process.env.TRAMEFORMS_PRIVACY_POLICY_URL);
  if (!signupFormAvailable(getMode(), signupDisabled, privacyPolicyUrl) || signupPageState(getMode(), signupDisabled) !== "form") {
    return { error: "Inscription indisponible." };
  }

  // Mention RGPD au point de collecte : la case d'acceptation est obligatoire (ADR 0001 §13).
  const consent = validateSignupConsent(formData.get("privacyConsent"));
  if (!consent.ok) return { error: consent.error };

  const key = hashIp(await headers()) ?? "inconnue";
  if (!signupLimiter(key)) return { error: "Trop d'essais. Réessayez dans quelques minutes." };

  const validation = validateSignupInput({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    workspaceName: String(formData.get("workspaceName") ?? ""),
    workspaceSlug: String(formData.get("workspaceSlug") ?? ""),
  });
  if (!validation.ok) return { error: validation.error };

  // Une seule transaction : User + Workspace (plan d'essai) + Subscription TRIALING + Membership OWNER.
  const result = await tenantDb(defaultContext(), (db) => createWorkspaceWithOwner(db, validation.input));

  if (!result.ok) {
    // E-mail déjà pris : message neutre (pas d'énumération de comptes).
    if (result.reason === "email_taken") return { error: "Impossible de créer le compte avec ces informations." };
    return { error: "Cet identifiant d'espace est déjà utilisé." };
  }

  await establishSession(result.userId);
  redirect(`/admin/w/${result.workspaceSlug}`);
}
