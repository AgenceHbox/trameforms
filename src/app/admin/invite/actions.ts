"use server";

// Actions serveur de l'acceptation d'invitation (`/admin/invite?token=…`). Le jeton est le secret
// d'autorisation : la résolution est refaite côté serveur à chaque action (jamais confiée au client),
// la revendication est un UPDATE conditionnel (un jeton ne sert qu'une fois) et la limite de membres
// est vérifiée sous verrou consultatif dans la même transaction (ADR 0001 §8.2, §12).

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  acceptInvitation,
  authenticateUser,
  createAccountAndAcceptInvitation,
  establishSession,
  getInvitationResolution,
  getUser,
  type AcceptInvitationResult,
  type CreateAccountAcceptResult,
} from "@/lib/admin-dal";
import { hashIp } from "@/lib/ip";
import { getMode } from "@/lib/mode";
import { planFor } from "@/lib/plans/demo-plans";
import { QuotaExceededError } from "@/lib/quotas";
import { createRateLimiter } from "@/lib/rate-limit";
import { systemContext, tenantContext } from "@/lib/tenant/types";
import { tenantDb } from "@/lib/tenant/db";
import { sqlQuotaTx } from "@/lib/tenant/quotas-sql";

// 10 essais par 10 minutes et par empreinte d'IP (connexion + création de compte sur la page d'invitation).
const inviteLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });

export type InviteState = { error: string } | undefined;

const NEUTRAL_INVALID = "Ce lien d&rsquo;invitation est invalide, a expiré ou a déjà été utilisé.";

// Dépassement de la limite de membres → 402 (ADR 0001 §8.2) avec le nom de la limite ; toute autre
// erreur est propagée (elle ne doit pas être masquée).
function membersLimitError(error: unknown): InviteState {
  if (error instanceof QuotaExceededError) return { error: `Limite de membres atteinte (${error.limit}).` };
  throw error;
}

// Rejoint l'espace (utilisateur déjà connecté) : appartenance au rôle invité, jeton consommé, audit.
export async function acceptInvite(token: string, _state: InviteState, _formData: FormData): Promise<InviteState> {
  void _state;
  void _formData;
  const user = await getUser();
  if (!user) return { error: "Connectez-vous pour rejoindre cet espace." };

  const resolution = await getInvitationResolution(token);
  if (resolution.status === "invalid") return { error: NEUTRAL_INVALID };

  let result: AcceptInvitationResult;
  try {
    result = await tenantDb(
      tenantContext(resolution.workspace.id, getMode(), { type: "user", userId: user.userId, role: resolution.invitation.role }),
      async (db) => {
        const workspace = await db.workspace.findUniqueOrThrow({ where: { id: resolution.workspace.id }, select: { planCode: true } });
        return acceptInvitation(db, {
          invitation: resolution.invitation,
          workspaceSlug: resolution.workspace.slug,
          userId: user.userId,
          quota: sqlQuotaTx(db),
          plan: planFor(workspace.planCode),
          blocking: getMode() === "saas",
        });
      },
    );
  } catch (error) {
    return membersLimitError(error);
  }

  if (!result.ok) return { error: NEUTRAL_INVALID };
  redirect(`/admin/w/${result.workspaceSlug}`);
}

// Se connecte puis revient sur la page d'invitation (le jeton est conservé pour l'acceptation).
export async function loginForInvite(token: string, _state: InviteState, formData: FormData): Promise<InviteState> {
  const key = hashIp(await headers()) ?? "inconnue";
  if (!inviteLimiter(key)) return { error: "Trop d'essais. Réessayez dans quelques minutes." };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const user = await authenticateUser(email, password);
  if (!user) return { error: "Identifiants incorrects." };

  await establishSession(user.userId);
  redirect(`/admin/invite?token=${token}`);
}

// Crée un compte (User sans espace) puis accepte l'invitation, en une transaction : appartenance au
// rôle invité, jeton consommé, audit, puis session.
export async function createAccountAndAccept(token: string, _state: InviteState, formData: FormData): Promise<InviteState> {
  const key = hashIp(await headers()) ?? "inconnue";
  if (!inviteLimiter(key)) return { error: "Trop d'essais. Réessayez dans quelques minutes." };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Adresse e-mail invalide." };
  if (password.length < 12) return { error: "Le mot de passe doit faire au moins 12 caractères." };

  const resolution = await getInvitationResolution(token);
  if (resolution.status === "invalid") return { error: NEUTRAL_INVALID };

  let result: CreateAccountAcceptResult;
  try {
    result = await tenantDb(
      // L'utilisateur n'existe pas encore au moment de construire le contexte : acteur système. Le
      // rôle et l'utilisateur réels sont portés par l'invitation et le compte créés dans la transaction.
      systemContext(resolution.workspace.id, getMode()),
      async (db) => {
        const workspace = await db.workspace.findUniqueOrThrow({ where: { id: resolution.workspace.id }, select: { planCode: true } });
        return createAccountAndAcceptInvitation(db, {
          invitation: resolution.invitation,
          workspaceSlug: resolution.workspace.slug,
          email,
          password,
          quota: sqlQuotaTx(db),
          plan: planFor(workspace.planCode),
          blocking: getMode() === "saas",
        });
      },
    );
  } catch (error) {
    return membersLimitError(error);
  }

  if (!result.ok) {
    if (result.reason === "email_taken") return { error: "Un compte existe déjà avec cette adresse : connectez-vous." };
    return { error: NEUTRAL_INVALID };
  }

  await establishSession(result.userId);
  redirect(`/admin/w/${result.workspaceSlug}`);
}
