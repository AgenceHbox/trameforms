"use client";

import { startTransition, useActionState, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { setArchived, updateSettings, type FormState } from "../../actions";

type Initial = {
  title: string;
  slug: string;
  webhookUrl: string;
  webhookEndpointId: string;
  thankYouUrl: string;
  thankYouMessage: string;
  thankYouDelay: string;
  payloadFormat: string;
  legacyFormId: string;
  // Fermeture et limite de réponses (réglages, pas une FormVersion) :
  // - closeAt : « YYYY-MM-DDTHH:MM » en UTC, vide = pas de fermeture automatique ;
  // - maxSubmissions : nombre, vide = illimité ;
  // - closedMessage : texte brut, vide = message neutre par défaut.
  closeAt: string;
  maxSubmissions: string;
  closedMessage: string;
  closedContact: string;
  // Réglages e-mail (envoi via l'outbox, en arrière-plan) :
  // - confirmation au répondant, vers le champ e-mail désigné du formulaire ;
  // - notification à l'administrateur. Sujet et modèle en texte brut (variables {{…}}).
  emailConfirmEnabled: boolean;
  emailConfirmFieldKey: string;
  emailConfirmSubject: string;
  emailConfirmBody: string;
  emailAdminEnabled: boolean;
  emailAdminAddress: string;
  emailAdminSubject: string;
  emailAdminBody: string;
  emailAdminPdf: string; // EmailPdfMode : none, link ou attachment
};

// Modèles proposés par défaut (texte brut, variables {{…}}) : l'admin les voit et peut les adapter.
export const DEFAULT_CONFIRM_SUBJECT = "Confirmation de votre réponse — {{formulaire}}";
export const DEFAULT_CONFIRM_BODY =
  "Bonjour,\n\nNous avons bien reçu votre réponse au formulaire « {{formulaire}} », envoyée le {{date}}.\n\nElle sera traitée dans les meilleurs délais.\n\nCordialement,";
export const DEFAULT_ADMIN_SUBJECT = "Nouvelle réponse — {{formulaire}}";
export const DEFAULT_ADMIN_BODY = "Une nouvelle réponse a été envoyée au formulaire « {{formulaire}} » le {{date}}.\n\nRéponses :\n{{reponses}}";

export default function SettingsForm({
  workspaceSlug,
  formId,
  initial,
  endpoints,
  emailFields,
  emailVariables,
  mailProblem,
  previewHref,
  archived,
  stateLabel,
}: {
  workspaceSlug?: string;
  formId: string;
  initial: Initial;
  endpoints: { id: string; url: string; enabled: boolean }[];
  emailFields: { key: string; label: string }[];
  emailVariables: { key: string; label: string }[];
  // Ce qui empêche l'envoi des e-mails sur l'instance (mailRelayProblem), null si le relais est prêt.
  mailProblem: string | null;
  previewHref: string;
  archived: boolean;
  stateLabel?: string | null;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateSettings.bind(null, workspaceSlug, formId), undefined);
  const [archivePending, startArchive] = useTransition();
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // React remet les champs à leur valeur initiale après une action de formulaire, même refusée : l'envoi passe
  // par une transition pour garder la saisie quand un réglage est invalide. `action` reste posé pour
  // un envoi avant l'hydratation.
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  };

  return (
    <form action={action} onSubmit={onSubmit}>
      {stateLabel && (
        <p className="tf-help" style={{ fontWeight: 600, marginBottom: "1rem" }}>
          État d&rsquo;ouverture : {stateLabel}
        </p>
      )}
      <div className="tf-field">
        <label htmlFor="settings-title">Titre</label>
        <input className="tf-input" id="settings-title" name="title" defaultValue={initial.title} required maxLength={120} />
      </div>
      <div className="tf-field">
        <label htmlFor="settings-slug">Identifiant (non modifiable)</label>
        <input className="tf-input" id="settings-slug" value={initial.slug} disabled />
        <p className="tf-help">L&rsquo;identifiant fait partie de l&rsquo;URL publique /f/{initial.slug}.</p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-endpoint">Adresse de réception (destination des transmissions)</label>
        <select className="tf-input" id="settings-endpoint" name="webhookEndpointId" defaultValue={initial.webhookEndpointId}>
          <option value="">Aucune destination</option>
          {endpoints.map((endpoint) => (
            <option key={endpoint.id} value={endpoint.id}>
              {endpoint.url}
              {endpoint.enabled ? "" : " (désactivé)"}
            </option>
          ))}
        </select>
        <p className="tf-help">
          Choisir une adresse de réception signe les transmissions avec son secret chiffré (jamais le secret
          partagé). Une adresse désactivée ne produit aucune transmission.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-webhook">Webhook n8n (URL historique)</label>
        <input
          className="tf-input"
          id="settings-webhook"
          name="webhookUrl"
          type="url"
          defaultValue={initial.webhookUrl}
          placeholder="https://…"
          aria-describedby="settings-webhook-help"
        />
        <p className="tf-help" id="settings-webhook-help">
          Utilisée seulement si aucune adresse de réception n&rsquo;est choisie. Vide = pas de transmission.
          L&rsquo;URL n&rsquo;est jamais exposée au navigateur des visiteurs.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-thankyou">Page de remerciement (redirection)</label>
        <input
          className="tf-input"
          id="settings-thankyou"
          name="thankYouUrl"
          type="url"
          defaultValue={initial.thankYouUrl}
          placeholder="https://…"
        />
        <p className="tf-help">
          Si une adresse est renseignée, elle remplace la page de remerciement intégrée : le message et le délai
          ci-dessous ne sont alors pas affichés.{" "}
          <Link href={`${previewHref}#remerciement`}>Voir la page de remerciement enregistrée</Link>
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-thankyou-message">Message de remerciement</label>
        <textarea
          className="tf-input"
          id="settings-thankyou-message"
          name="thankYouMessage"
          rows={3}
          maxLength={500}
          defaultValue={initial.thankYouMessage}
        />
        <p className="tf-help">Texte brut affiché après l&rsquo;envoi (500 caractères au plus). Vide = aucune phrase ajoutée.</p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-thankyou-delay">Délai de réponse annoncé (facultatif)</label>
        <input
          className="tf-input"
          id="settings-thankyou-delay"
          name="thankYouDelay"
          maxLength={200}
          defaultValue={initial.thankYouDelay}
          placeholder="Exemple : L’équipe vous répond sous 48 heures ouvrées."
        />
        <p className="tf-help">Affiché seulement s&rsquo;il est renseigné.</p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-format">Format du contenu envoyé</label>
        <select className="tf-input" id="settings-format" name="payloadFormat" defaultValue={initial.payloadFormat}>
          <option value="NATIVE">Format Trameforms</option>
          <option value="JOTFORM_COMPAT">Compatible Jotform (workflows n8n existants)</option>
        </select>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-legacy">Identifiant Jotform d&rsquo;origine (formID)</label>
        <input
          className="tf-input"
          id="settings-legacy"
          name="legacyFormId"
          defaultValue={initial.legacyFormId}
          inputMode="numeric"
        />
      </div>

      <hr style={{ margin: "1.5rem 0" }} />
      <h3 style={{ marginBottom: "0.5rem" }}>Fermeture et limite de réponses</h3>
      <div className="tf-field">
        <label htmlFor="settings-close-at">Fermer le</label>
        <input
          className="tf-input"
          id="settings-close-at"
          name="closeAt"
          type="datetime-local"
          defaultValue={initial.closeAt}
        />
        <p className="tf-help">
          Date et heure de fermeture automatique, exprimées en <strong>heure UTC</strong> (fuseau
          explicite). Laisser vide = pas de fermeture automatique. À l&rsquo;heure dite, la page publique
          affiche le message de fermeture et n&rsquo;accepte plus de réponses.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-max-submissions">Nombre maximal de réponses</label>
        <input
          className="tf-input"
          id="settings-max-submissions"
          name="maxSubmissions"
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          defaultValue={initial.maxSubmissions}
        />
        <p className="tf-help">
          Laisser vide = nombre illimité. Dès que ce nombre est atteint, le formulaire est fermé (le
          comptage est vérifié dans la transaction d&rsquo;enregistrement, des réponses simultanées ne le
          dépassent jamais).
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-closed-message">Message de fermeture</label>
        <textarea
          className="tf-input"
          id="settings-closed-message"
          name="closedMessage"
          rows={3}
          maxLength={500}
          defaultValue={initial.closedMessage}
        />
        <p className="tf-help">
          Texte brut (500 caractères au plus), jamais interprété comme HTML. Affiché à la place du
          formulaire quand il est fermé ; vide = message neutre par défaut.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-closed-contact">Contact affiché à la fermeture (facultatif)</label>
        <input
          className="tf-input"
          id="settings-closed-contact"
          name="closedContact"
          maxLength={200}
          defaultValue={initial.closedContact}
          placeholder="Exemple : contact@exemple.fr"
        />
        <p className="tf-help">Affiché sous le message de fermeture, en texte brut.</p>
      </div>
      <hr style={{ margin: "1.5rem 0" }} />
      <h3 style={{ marginBottom: "0.5rem" }}>E-mails</h3>
      <p className="tf-help">
        Envoyés en arrière-plan via la file d&rsquo;envoi (outbox) : la réponse du répondant n&rsquo;attend jamais
        l&rsquo;envoi, et un relais indisponible ne fait pas échouer la réponse. Le relais e-mail (Brevo) se
        configure au niveau de l&rsquo;instance.
      </p>
      {mailProblem && (
        <p className="tf-alert">
          Aucun e-mail ne peut partir pour le moment. {mailProblem} Les réglages ci-dessous restent modifiables ; les
          e-mails des nouvelles réponses seront notés en échec tant que ce point n&rsquo;est pas corrigé.
        </p>
      )}
      <details className="tf-variables">
        <summary>Variables utilisables dans les sujets et les messages</summary>
        <ul>
          {emailVariables.map((variable) => (
            <li key={variable.key}>
              <code>{`{{${variable.key}}}`}</code> : {variable.label}
            </li>
          ))}
        </ul>
      </details>
      <div className="tf-field">
        <label htmlFor="settings-email-confirm-enabled">
          <input
            type="checkbox"
            id="settings-email-confirm-enabled"
            name="emailConfirmEnabled"
            value="on"
            defaultChecked={initial.emailConfirmEnabled}
          />{" "}
          Envoyer un e-mail de confirmation au répondant
        </label>
        <p className="tf-help">
          L&rsquo;e-mail part à l&rsquo;adresse du champ e-mail désigné ci-dessous ; si ce champ est vide, aucun
          e-mail n&rsquo;est envoyé.
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-confirm-field">Champ e-mail du répondant</label>
        <select
          className="tf-input"
          id="settings-email-confirm-field"
          name="emailConfirmFieldKey"
          defaultValue={initial.emailConfirmFieldKey}
        >
          <option value="">Choisir un champ e-mail…</option>
          {emailFields.map((field) => (
            <option key={field.key} value={field.key}>
              {field.label} ({field.key})
            </option>
          ))}
        </select>
        {emailFields.length === 0 && (
          <p className="tf-help">Aucun champ de type e-mail dans la dernière version du formulaire.</p>
        )}
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-confirm-subject">Sujet de la confirmation</label>
        <input
          className="tf-input"
          id="settings-email-confirm-subject"
          name="emailConfirmSubject"
          maxLength={200}
          defaultValue={initial.emailConfirmSubject || DEFAULT_CONFIRM_SUBJECT}
        />
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-confirm-body">Message de confirmation</label>
        <textarea
          className="tf-input"
          id="settings-email-confirm-body"
          name="emailConfirmBody"
          rows={6}
          maxLength={5000}
          defaultValue={initial.emailConfirmBody || DEFAULT_CONFIRM_BODY}
        />
        <p className="tf-help">
          Texte brut : <code>{"{{cle_du_champ}}"}</code> insère la valeur du champ,{" "}
          <code>{"{{formulaire}}"}</code>, <code>{"{{date}}"}</code> et <code>{"{{reponses}}"}</code> aussi. Le texte
          n&rsquo;est jamais interprété comme du HTML : les valeurs des répondants sont échappées à l&rsquo;envoi.
          L&rsquo;e-mail ne contient que les champs désignés ici (jamais l&rsquo;adresse IP ni le navigateur).
        </p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-admin-enabled">
          <input
            type="checkbox"
            id="settings-email-admin-enabled"
            name="emailAdminEnabled"
            value="on"
            defaultChecked={initial.emailAdminEnabled}
          />{" "}
          Prévenir l&rsquo;administrateur par e-mail à chaque réponse
        </label>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-admin-address">Adresse de notification</label>
        <input
          className="tf-input"
          id="settings-email-admin-address"
          name="emailAdminAddress"
          type="email"
          maxLength={254}
          defaultValue={initial.emailAdminAddress}
          placeholder="admin@exemple.fr"
        />
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-admin-subject">Sujet de la notification</label>
        <input
          className="tf-input"
          id="settings-email-admin-subject"
          name="emailAdminSubject"
          maxLength={200}
          defaultValue={initial.emailAdminSubject || DEFAULT_ADMIN_SUBJECT}
        />
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-admin-body">Message de la notification</label>
        <textarea
          className="tf-input"
          id="settings-email-admin-body"
          name="emailAdminBody"
          rows={6}
          maxLength={5000}
          defaultValue={initial.emailAdminBody || DEFAULT_ADMIN_BODY}
        />
        <p className="tf-help">Mêmes variables que la confirmation. « {"{{reponses}}"} » liste les champs remplis et leurs valeurs (hors grilles).</p>
      </div>
      <div className="tf-field">
        <label htmlFor="settings-email-admin-pdf">PDF de la réponse</label>
        <select
          className="tf-input"
          id="settings-email-admin-pdf"
          name="emailAdminPdf"
          defaultValue={initial.emailAdminPdf}
          aria-describedby="settings-email-admin-pdf-help"
        >
          <option value="none">Aucun</option>
          <option value="link">Lien vers le PDF (connexion requise)</option>
          <option value="attachment">PDF joint à l&rsquo;e-mail</option>
        </select>
        <p className="tf-help" id="settings-email-admin-pdf-help">
          Le lien ne s&rsquo;ouvre qu&rsquo;avec un compte de l&rsquo;administration. Le PDF joint contient toutes les
          réponses et reste dans la boîte de réception, même si la réponse est supprimée ici. Dans les deux cas, les
          mots de passe, les signatures et les champs masqués ou protégés n&rsquo;y figurent pas.
        </p>
      </div>
      {/* Résultat à côté du bouton : en tête de ce long formulaire, il resterait hors de l'écran. */}
      {state?.error && (
        <p className="tf-alert" role="alert">
          {state.error}
        </p>
      )}
      <p className={state?.message ? "tf-alert tf-alert-ok" : "tf-sr-only"} role="status">
        {state?.message ?? ""}
      </p>
      <button className="tf-btn" type="submit" disabled={pending}>
        {pending ? "Enregistrement…" : "Enregistrer les réglages"}
      </button>

      <hr style={{ margin: "1.5rem 0" }} />
      {archiveError && (
        <p className="tf-alert" role="alert">
          {archiveError}
        </p>
      )}
      <button
        type="button"
        className="tf-btn tf-btn-secondary"
        disabled={archivePending}
        onClick={() =>
          startArchive(async () => {
            const result = await setArchived(workspaceSlug, formId, !archived);
            setArchiveError(result?.error ?? null);
          })
        }
      >
        {archived ? "Réactiver le formulaire" : "Archiver le formulaire"}
      </button>
      <p className="tf-help">
        {archived
          ? "La réactivation rend le formulaire public s'il a une version publiée."
          : "L'archivage retire la page publique (404) sans toucher aux versions ni aux soumissions."}
      </p>
    </form>
  );
}
