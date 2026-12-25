"use client";

import { useActionState } from "react";
import { login, type LoginState } from "../actions";

export default function LoginForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, undefined);

  if (!configured) {
    return (
      <p className="tf-alert" role="alert">
        Aucun compte administrateur : créez le premier compte avec{" "}
        <code>npx tsx scripts/migrate-admin-account.ts</code> après avoir renseigné{" "}
        <code>ADMIN_EMAIL</code>, <code>ADMIN_PASSWORD_HASH</code> et <code>SESSION_SECRET</code> dans
        l&rsquo;environnement du serveur.
      </p>
    );
  }

  return (
    <form action={action}>
      {state?.error && (
        <p className="tf-alert" role="alert">
          {state.error}
        </p>
      )}
      <div className="tf-field">
        <label htmlFor="email">Adresse e-mail</label>
        <input className="tf-input" id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div className="tf-field">
        <label htmlFor="password">Mot de passe</label>
        <input
          className="tf-input"
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <button className="tf-btn" type="submit" disabled={pending}>
        {pending ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
