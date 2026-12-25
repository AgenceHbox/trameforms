// Widget « Liste classable » (hbox.liste-classable) : logique sans DOM, partagée par le composant
// Formio (navigateur, src/app/f/[slug]/liste-classable-component.ts), la validation serveur
// (src/lib/validate.ts) et les tests. Contrat : ADR 0002, manifeste
// widgets/hbox.liste-classable/1.0.0/widget.json.
//
// Reproduit le widget Jotform « Liste classable » : le répondant ordonne une liste d'options avec
// des boutons Monter / Descendre. La valeur soumise est { ordre } où ordre joint les options par
// une barre verticale (le sous-ensemble value.schema du contrat v1 n'accepte pas « items »).

export const LISTE_CLASSABLE_TYPE = "listeClassable";

// Séparateur de la valeur soumise : les options sont jointes par une barre verticale. Une option
// ne peut donc pas contenir ce caractère (le pattern du value.schema le refuse à la soumission).
export const LISTE_CLASSABLE_SEPARATEUR = "|";

// Longueur maximale de la valeur soumise (miroir du maxLength du manifeste).
export const LISTE_CLASSABLE_MAX_LENGTH = 4000;

// Réglage déclaratif « options » du composant : une option par ligne. Les lignes vides sont
// ignorées, les espaces de bord de chaque ligne sont retirés ; les espaces internes sont conservés.
export function listeClassableOptions(component: Record<string, unknown>): string[] {
  const raw = typeof component.options === "string" ? component.options : "";
  return raw
    .split(/\r?\n/)
    .map((option) => option.trim())
    .filter((option) => option !== "");
}

// Valeur soumise : { ordre } où ordre est les options jointes par une barre verticale.
export type ListeClassableValue = { ordre: string };

export function serializeListeClassable(options: readonly string[]): ListeClassableValue {
  return { ordre: options.join(LISTE_CLASSABLE_SEPARATEUR) };
}

// Relit une valeur soumise : la liste d'options ordonnées, ou null si la forme est invalide.
// Accepte aussi la forme chaîne JSON (relecture défensive d'une soumission) et refuse une option
// vide (segment vide) ainsi qu'une valeur trop longue.
export function parseListeClassableOrdre(raw: unknown): string[] | null {
  let candidate = raw;
  if (typeof candidate === "string") {
    if (candidate.trim() === "") return null;
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) return null;
  const ordre = (candidate as Record<string, unknown>).ordre;
  if (typeof ordre !== "string") return null;
  if (ordre === "") return [];
  if ([...ordre].length > LISTE_CLASSABLE_MAX_LENGTH) return null;
  const options = ordre.split(LISTE_CLASSABLE_SEPARATEUR);
  if (options.some((option) => option === "")) return null;
  return options;
}

// L'ordre soumis est-il exactement une permutation des options réglées ? Mêmes éléments, sans
// option inconnue, sans doublon : c'est ce qui permet de refuser côté serveur une option qui
// n'était pas dans les réglages.
export function estPermutation(ordre: readonly string[], options: readonly string[]): boolean {
  if (ordre.length !== options.length) return false;
  const restantes = [...options];
  for (const option of ordre) {
    const index = restantes.indexOf(option);
    if (index === -1) return false;
    restantes.splice(index, 1);
  }
  return true;
}

export const LISTE_CLASSABLE_INFORMATION =
  "Classez les options dans l'ordre de votre choix avec les boutons Monter et Descendre.";
export const LISTE_CLASSABLE_MONTER = "Monter";
export const LISTE_CLASSABLE_DESCENDRE = "Descendre";
