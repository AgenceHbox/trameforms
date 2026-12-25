"use client";

import { useActionState } from "react";
import { acceptInvite, createAccountAndAccept, loginForInvite, type InviteState } from "./actions";

const ROLE_LABEL = { OWNER: "Propriétaire", ADMIN: "Administrateur", EDITOR: "Éditeur", VIEWER: "Lecture seule" } as const;

export default function InviteAccept({
  token,
  workspaceName,
  role,
  email,
  user,
}: {
  token: string;
  workspaceName: string;
  role: string;
  email: string;
  user: { userId: string; email: string } | null;
}) {
  const [acceptState, acceptAction, acceptPending] = useActionState<InviteState, FormData>(
    acceptInvite.bind(null, token),
    undefined,
  );
  const [loginState, loginAction, loginPending] = useActionState<InviteState, FormData>(
    loginForInvite.bind(null, token),
    undefined,
  );
  const [createState, createAction, createPending] = useActionState<InviteState, FormData>(
    createAccountAndAccept.bind(null, token),
    undefined,
  );

  const roleLabel = ROLE_LABEL[role as keyof typeof ROLE_LABEL];

  return (
    <>
      <p className="tf-login-sub">
        Vous êtes invité(e) à rejoindre <strong>{workspaceName}</strong> en tant que {roleLabel}.
      </p>

      {user ? (
        <form action={acceptAction}>
          {acceptState?.error && (
            <p className="tf-alert" role="alert">
              {acceptState.error}
            </p>
          )}
          <button className="tf-btn" type="submit" disabled={acceptPending}>
            {acceptPending ? "Rejoint…" : "Rejoindre"}
          </button>
        </form>
      ) : (
        <>
          <section className="tf-card-admin">
            <h2>Se connecter</h2>
            <form action={loginAction}>
              {loginState?.error && (
                <p className="tf-alert" role="alert">
                  {loginState.error}
                </p>
              )}
              <div className="tf-field">
                <label htmlFor="login-email">Adresse e-mail</label>
                <input className="tf-input" id="login-email" name="email" type="email" autoComplete="username" required />
              </div>
              <div className="tf-field">
                <label htmlFor="login-password">Mot de passe</label>
                <input className="tf-input" id="login-password" name="password" type="password" autoComplete="current-password" required />
              </div>
              <button className="tf-btn" type="submit" disabled={loginPending}>
                {loginPending ? "Connexion…" : "Se connecter"}
              </button>
            </form>
          </section>

          <section className="tf-card-admin">
            <h2>Créer un compte</h2>
            <form action={createAction}>
              {createState?.error && (
                <p className="tf-alert" role="alert">
                  {createState.error}
                </p>
              )}
              <div className="tf-field">
                <label htmlFor="create-email">Adresse e-mail</label>
                <input className="tf-input" id="create-email" name="email" type="email" defaultValue={email} autoComplete="username" required />
              </div>
              <div className="tf-field">
                <label htmlFor="create-password">Mot de passe</label>
                <input
                  className="tf-input"
                  id="create-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                />
              </div>
              <button className="tf-btn" type="submit" disabled={createPending}>
                {createPending ? "Création…" : "Créer un compte et rejoindre"}
              </button>
            </form>
          </section>
        </>
      )}
    </>
  );
}
