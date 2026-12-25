"use client";

import { useActionState } from "react";
import { MAX_EMAIL_LENGTH } from "@/lib/auth/credentials";
import { updateEmail, type AccountState } from "./actions";
import StateAlert from "./StateAlert";

export default function ProfileForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(updateEmail, undefined);

  return (
    <form action={action} className="tf-account-form">
      <StateAlert state={state} />
      <div className="tf-field">
        <label htmlFor="account-email">Nouvelle adresse e-mail</label>
        <input
          className="tf-input"
          id="account-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder={email}
          maxLength={MAX_EMAIL_LENGTH}
          aria-describedby="account-email-help"
          required
        />
        <p className="tf-help" id="account-email-help">
          C&rsquo;est l&rsquo;adresse avec laquelle vous vous connectez. Vérifiez-la bien : aucun e-mail de
          confirmation n&rsquo;est envoyé.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="account-email-password">Mot de passe actuel</label>
        <input
          className="tf-input"
          id="account-email-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <button className="tf-btn" type="submit" disabled={pending}>
        {pending ? "Enregistrement…" : "Changer l’adresse e-mail"}
      </button>
    </form>
  );
}
