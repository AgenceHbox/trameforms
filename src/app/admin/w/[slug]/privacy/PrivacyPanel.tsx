"use client";

import { useState } from "react";
import { useActionState } from "react";
import { MAX_NOTICE_LENGTH } from "@/lib/privacy-notice";
import { updatePrivacyNotice, type WorkspaceState } from "../../actions";

export default function PrivacyPanel({
  workspaceSlug,
  saas,
  complete,
  initial,
}: {
  workspaceSlug: string;
  saas: boolean;
  complete: boolean;
  initial: { controllerName: string; privacyNotice: string; privacyPolicyUrl: string };
}) {
  const [state, action, pending] = useActionState<WorkspaceState, FormData>(
    updatePrivacyNotice.bind(null, workspaceSlug),
    undefined,
  );
  const [notice, setNotice] = useState(initial.privacyNotice);

  return (
    <>
      {saas && !complete && (
        <p className="tf-alert" role="alert">
          Notice à compléter avant publication : indiquez le responsable du traitement et au moins un
          texte d&rsquo;information ou un lien vers votre politique de confidentialité. Tant qu&rsquo;elle
          manque, la publication est refusée.
        </p>
      )}
      <div className="tf-card-admin">
        <form action={action}>
          {state?.error && (
            <p className="tf-alert" role="alert">
              {state.error}
            </p>
          )}
          {state?.message && (
            <p className="tf-alert tf-alert-ok" role="status">
              {state.message}
            </p>
          )}
          <div className="tf-field">
            <label htmlFor="privacy-controller">Responsable du traitement</label>
            <input className="tf-input" id="privacy-controller" name="controllerName" defaultValue={initial.controllerName} maxLength={200} />
          </div>
          <div className="tf-field">
            <label htmlFor="privacy-notice">Texte d&rsquo;information</label>
            <textarea
              className="tf-input"
              id="privacy-notice"
              name="privacyNotice"
              rows={6}
              maxLength={MAX_NOTICE_LENGTH}
              defaultValue={initial.privacyNotice}
              onChange={(event) => setNotice(event.target.value)}
            />
            <p className="tf-help">
              {notice.length} / {MAX_NOTICE_LENGTH} caractères. Texte brut, jamais interprété comme HTML.
            </p>
          </div>
          <div className="tf-field">
            <label htmlFor="privacy-policy-url">Lien vers la politique de confidentialité (https)</label>
            <input
              className="tf-input"
              id="privacy-policy-url"
              name="privacyPolicyUrl"
              type="url"
              defaultValue={initial.privacyPolicyUrl}
              placeholder="https://…"
            />
          </div>
          <button className="tf-btn" type="submit" disabled={pending}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </form>
      </div>

      <div className="tf-card-admin">
        <h2>Aperçu (tel qu&rsquo;affiché sous le formulaire)</h2>
        <div className="tf-notice-preview">
          <strong>Information sur vos données</strong>
          <p>Responsable du traitement : {initial.controllerName || "—"}</p>
          {initial.privacyNotice && <p className="tf-pre-wrap">{initial.privacyNotice}</p>}
          {initial.privacyPolicyUrl ? (
            <p>
              <a href={initial.privacyPolicyUrl}>Politique de confidentialité</a>
            </p>
          ) : (
            <p className="tf-muted">Aucun lien renseigné.</p>
          )}
        </div>
      </div>
    </>
  );
}
