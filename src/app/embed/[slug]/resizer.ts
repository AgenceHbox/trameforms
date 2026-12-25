// Redimensionnement de la route d'intégration : la hauteur du contenu est annoncée à la page hôte
// (window.parent) pour qu'elle dimensionne l'iframe (docs/embed.md). Logique sans accès direct au
// navigateur — l'environnement est injecté (tests sans DOM) ; le composant EmbedResizer fournit
// celui de la page.

export const RESIZE_MESSAGE_TYPE = "trameforms:resize";

// Hauteur maximale que la page hôte applique (extrait copié depuis l'admin) : sa mise en page
// survit à une valeur aberrante du cadre.
export const RESIZE_MAX_HEIGHT = 20_000;

// Message unique envoyé à la page hôte : un type de message et une hauteur en pixels entiers.
// Rien d'autre — jamais une valeur de champ ni un état de soumission.
export type ResizeMessage = { type: typeof RESIZE_MESSAGE_TYPE; height: number };

export function resizeMessage(height: number): ResizeMessage | null {
  if (!Number.isFinite(height) || height <= 0) return null;
  return { type: RESIZE_MESSAGE_TYPE, height: Math.ceil(height) };
}

export type ResizerEnvironment = {
  // Fenêtre à prévenir ; null (page ouverte hors d'un cadre) : rien n'est envoyé.
  parent: { postMessage(message: ResizeMessage, targetOrigin: string): void } | null;
  // Hauteur du contenu, en pixels (fractionnaires avant arrondi).
  measure: () => number;
  // Appelle `callback` à chaque changement de la mise en page ; `disconnect` arrête l'observation.
  observe: (callback: () => void) => { disconnect: () => void };
};

// Annonce la hauteur dès le chargement, puis à chaque changement (étape du formulaire, erreurs,
// remerciement, champs conditionnels, largeur du cadre) ; une hauteur inchangée n'est pas
// répétée. Retourne la fonction d'arrêt.
export function startResizer(env: ResizerEnvironment): () => void {
  const parent = env.parent;
  if (!parent) return () => {};

  let last: number | null = null;
  const post = (force: boolean) => {
    const message = resizeMessage(env.measure());
    if (!message || (!force && message.height === last)) return;
    last = message.height;
    // Toute origine : le message ne porte que la hauteur, il n'y a rien à en protéger.
    parent.postMessage(message, "*");
  };

  post(true);
  const observer = env.observe(() => post(false));
  return () => observer.disconnect();
}
