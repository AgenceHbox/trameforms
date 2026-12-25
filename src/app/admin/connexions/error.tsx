"use client";

export default function ConnectionsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="tf-card-admin">
      <h1>Connexions indisponibles</h1>
      <p className="tf-alert" role="alert">L’état des connexions n’a pas pu être chargé.</p>
      <button className="tf-btn" type="button" onClick={reset}>Réessayer</button>
    </div>
  );
}
