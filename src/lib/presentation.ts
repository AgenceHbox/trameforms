// Mode de présentation de la page publique (Trameforms 2027, I5).
//
// Le mode fait partie du SCHÉMA de la version : une version publiée garde le mode avec lequel elle
// a été publiée (version figée), et changer de mode passe par un nouveau brouillon. Il se choisit
// dans le builder (G9 : plus à la création, où la décision arrivait trop tôt).
//
// - « Une seule page » : display « form », pas de champ `presentation` ;
// - « Plusieurs étapes » : display « wizard », pas de champ `presentation` ;
// - « Une question par écran » : `presentation: "une-question"`, display conservé — les étapes
//   d'un wizard (ou les panneaux d'un formulaire simple) donnent leur nom à la progression.

export const UNE_QUESTION = "une-question";
export const CLASSIQUE = "classique";

export type Presentation = typeof CLASSIQUE | typeof UNE_QUESTION;
export type Layout = "form" | "wizard" | typeof UNE_QUESTION;

export const LAYOUT_OPTIONS: ReadonlyArray<{ value: Layout; label: string }> = [
  { value: "form", label: "Une seule page" },
  { value: "wizard", label: "Plusieurs étapes" },
  { value: UNE_QUESTION, label: "Une question par écran" },
];

export const LAYOUT_HELP: Record<Layout, string> = {
  form: "Toutes les questions sur une seule page.",
  wizard: "Une étape à la fois ; chaque étape porte un nom.",
  [UNE_QUESTION]: "Une question à la fois, pensé pour le téléphone. Les étapes ou panneaux nomment la progression.",
};

type WithPresentation = { display?: unknown; presentation?: unknown };

export function presentationOf(schema: unknown): Presentation {
  if (!schema || typeof schema !== "object") return CLASSIQUE;
  return (schema as WithPresentation).presentation === UNE_QUESTION ? UNE_QUESTION : CLASSIQUE;
}

export const isQuestionMode = (schema: unknown) => presentationOf(schema) === UNE_QUESTION;

// Choix affiché dans le builder pour un schéma donné.
export function layoutOf(schema: unknown): Layout {
  if (isQuestionMode(schema)) return UNE_QUESTION;
  return (schema as WithPresentation | null)?.display === "wizard" ? "wizard" : "form";
}

// Copie du schéma avec le choix du builder appliqué. Jamais de mutation : le schéma d'origine
// peut être celui d'une version (référence partagée avec le builder).
export function applyLayout<T extends object>(schema: T, layout: Layout): T {
  const copy = { ...schema } as T & WithPresentation;
  if (layout === UNE_QUESTION) {
    copy.presentation = UNE_QUESTION;
    if (copy.display !== "wizard") copy.display = "form";
    return copy;
  }
  delete copy.presentation;
  copy.display = layout;
  return copy;
}

// Garde du champ `presentation` avant écriture : absent, « classique » ou « une-question ».
export function presentationError(schema: object): string | null {
  const value = (schema as WithPresentation).presentation;
  if (value === undefined || value === CLASSIQUE || value === UNE_QUESTION) return null;
  return `« presentation » doit valoir "${CLASSIQUE}" ou "${UNE_QUESTION}"`;
}
