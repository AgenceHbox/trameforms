// Où placer le widget ALTCHA et quel indicateur d'étape afficher, selon le type de rendu Formio.
// Un formulaire « wizard » (pages) et un formulaire simple (display=form) n'exposent pas la même
// API : un Webform simple n'a ni `pages` ni `isLastPage`, on ne les appelle donc jamais dessus.

type Queryable<T> = { querySelector(selector: string): T | null };

export type FormView<T> = {
  page?: number;
  pages?: unknown[];
  isLastPage?: () => boolean;
  element?: Queryable<T> | null;
};

export type Step = { current: number; total: number };

export const isWizardSchema = (schema: object) => (schema as { display?: unknown }).display === "wizard";

/** Indicateur « Étape x sur n » : seulement pour un wizard de plusieurs pages. */
export function stepOf(form: FormView<unknown>, wizard: boolean): Step | null {
  if (!wizard) return null;
  const total = form.pages?.length ?? 0;
  return total > 1 ? { current: (form.page ?? 0) + 1, total } : null;
}

/**
 * Élément devant lequel insérer le widget, ou null s'il ne doit pas être affiché.
 * Wizard : la barre de navigation de la dernière page. Formulaire simple : le bouton Envoyer.
 */
export function altchaAnchor<T>(form: FormView<T>, wizard: boolean): T | null {
  const root = form.element;
  if (!root) return null;
  if (wizard) {
    if (!form.isLastPage?.()) return null;
    return root.querySelector(".formio-wizard-nav-container");
  }
  return root.querySelector(".formio-component-submit");
}
