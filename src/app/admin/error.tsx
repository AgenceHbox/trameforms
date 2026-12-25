"use client";

// État d'erreur du segment admin (maquette piste C, structure UX §6) : message qui dit quoi
// faire, bouton « Réessayer » (reset de la frontière Suspense) et retour à la liste. Formulation
// générique : la frontière couvre toutes les pages du segment, pas seulement la liste.
export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="tf-admin-main">
      <div className="tf-state tf-state-error" role="alert">
        <h1 className="tf-state-title">La page n’a pas pu être chargée</h1>
        <p>Vérifiez votre connexion, puis réessayez. Vos formulaires et vos réponses ne sont pas perdus.</p>
        <div className="tf-state-actions">
          <button type="button" className="tf-btn" onClick={reset}>
            Réessayer
          </button>
          <a className="tf-btn tf-btn-secondary" href="/admin">
            Retour aux formulaires
          </a>
        </div>
      </div>
    </main>
  );
}
