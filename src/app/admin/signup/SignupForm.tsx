"use client";

import { useActionState } from "react";
import { signup, type SignupState } from "./actions";

// `privacyPolicyUrl` : lien vers la politique de confidentialité de l'opérateur (https validée
// côté serveur, ADR 0001 §13) — la case d'acceptation est obligatoire au point de collecte.
export default function SignupForm({ privacyPolicyUrl }: { privacyPolicyUrl: string }) {
  const [state, action, pending] = useActionState<SignupState, FormData>(signup, undefined);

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
          autoComplete="new-password"
          minLength={12}
          required
        />
      </div>
      <div className="tf-field">
        <label htmlFor="workspaceName">Nom de l&rsquo;espace</label>
        <input className="tf-input" id="workspaceName" name="workspaceName" type="text" required />
      </div>
      <div className="tf-field">
        <label htmlFor="workspaceSlug">Identifiant (adresse)</label>
        <input
          className="tf-input"
          id="workspaceSlug"
          name="workspaceSlug"
          type="text"
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          placeholder="mon-espace"
          required
        />
      </div>
      <div className="tf-field">
        <label htmlFor="privacyConsent" className="tf-checkbox-label">
          <input id="privacyConsent" name="privacyConsent" type="checkbox" required />
          <span>
            J&rsquo;ai lu et j&rsquo;accepte la{" "}
            <a href={privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
              politique de confidentialité
            </a>
            .
          </span>
        </label>
      </div>
      <button className="tf-btn" type="submit" disabled={pending}>
        {pending ? "Création…" : "Créer mon espace"}
      </button>
    </form>
  );
}
