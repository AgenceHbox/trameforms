// Affiché à la place d'un formulaire fermé (date passée ou quota de réponses atteint) : le message
// est du texte brut rendu en nœud de texte (jamais interprété comme HTML). Aucun widget ni rendu
// Formio : la page ne charge rien d'autre que ce constat.
export default function ClosedNotice({ message, contact }: { message: string; contact?: string | null }) {
  const c = contact?.trim() || null;
  return (
    <div className="tf-closed" role="status">
      <h1>Formulaire fermé</h1>
      <p>{message}</p>
      {c && <p className="tf-closed-contact">Pour toute question : {c}</p>}
    </div>
  );
}
