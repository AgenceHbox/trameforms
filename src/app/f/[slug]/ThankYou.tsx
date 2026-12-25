import type { Ref } from "react";

// Page de remerciement intégrée, affichée après l'envoi quand le formulaire n'a pas de redirection
// (`thankYouUrl`). Partagée par la page publique et l'aperçu de l'administration : ce que l'admin
// voit est ce que verra le répondant. Message et délai sont du texte brut rendu en nœud de texte
// (jamais interprété comme HTML) ; les retours à la ligne sont conservés par la feuille de style.
export default function ThankYou({
  message,
  delay,
  recap = [],
  titleRef,
}: {
  message: string | null;
  delay: string | null;
  recap?: Array<{ label: string; value: string }>;
  // Le titre reçoit le focus après l'envoi : le bouton qui le portait vient de disparaître.
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const text = message?.trim() || null;
  const announced = delay?.trim() || null;
  return (
    <div className="tf-done" role="status" aria-live="polite">
      <div className="tf-done-icon" aria-hidden="true">
        ✓
      </div>
      <h1 ref={titleRef} tabIndex={-1}>
        Merci, votre demande est bien arrivée.
      </h1>
      {text && <p className="tf-done-message">{text}</p>}
      {announced && <p className="tf-done-delay">{announced}</p>}
      {recap.length > 0 && (
        <div className="tf-recap" aria-labelledby="tf-recap-title">
          <h2 id="tf-recap-title">Récapitulatif</h2>
          <dl className="tf-recap-list">
            {recap.map((item, index) => (
              <div key={`${item.label}-${index}`} className="tf-recap-row">
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <p className="tf-done-close">Vous pouvez fermer cette page.</p>
    </div>
  );
}
