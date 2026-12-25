import { FORM_SLUG_PATTERN } from "./form-slug";

// Duplication d'un formulaire : logique pure (validation + champs copiés), testable sans base.
// Ne sont JAMAIS copiés : soumissions, destination de webhook, référence vers un secret, identifiant Jotform.

// La copie démarre toujours en version 1 (aucune version ni soumission du formulaire source).
export const DUPLICATE_INITIAL_VERSION = 1;

export type DuplicateInput = { title: string; slug: string };
export type DuplicateValidation =
  | { ok: true; title: string; slug: string }
  | { ok: false; field: "title" | "slug"; error: string };

export function validateDuplicateInput(input: DuplicateInput): DuplicateValidation {
  const title = input.title.trim();
  const slug = input.slug.trim();
  if (title.length < 2 || title.length > 120) {
    return { ok: false, field: "title", error: "Le nom de la copie doit faire entre 2 et 120 caractères." };
  }
  if (!slug) return { ok: false, field: "slug", error: "Indiquez un nouveau lien public pour la copie." };
  if (slug.length > 80 || !FORM_SLUG_PATTERN.test(slug)) {
    return { ok: false, field: "slug", error: "Le lien public ne peut contenir que des lettres minuscules, des chiffres et des tirets." };
  }
  return { ok: true, title, slug };
}

export function slugTakenMessage(slug: string): string {
  return `Le lien « ${slug} » est déjà utilisé. Choisissez-en un autre.`;
}

// Erreur de disponibilité du lien, reliée au champ « lien public » dans l'interface (aria-invalid +
// aria-describedby). C'est le refus « slug déjà pris » renvoyé par l'action serveur.
export function slugTakenError(slug: string): { error: string; field: "slug" } {
  return { error: slugTakenMessage(slug), field: "slug" };
}

// Réglages réutilisables du formulaire source, recopiés dans la copie. Le type ne porte que ce qui
// est copié : ni `submissions`, ni `versions`, ni `webhookEndpoint` (secret) n'y figurent.
export type DuplicateSource<P> = {
  thankYouUrl: string | null;
  thankYouMessage: string | null;
  thankYouDelay: string | null;
  payloadFormat: P;
  closeAt: Date | null;
  maxSubmissions: number | null;
  closedMessage: string | null;
};

// Données de création du formulaire copié. Volontairement remis à zéro : destination de livraison
// (webhookUrl / webhookEndpointId), e-mails (emailSettings : une copie n'écrit à personne tant que
// l'admin ne l'a pas demandé) et identifiant Jotform (legacyFormId).
export function buildDuplicateData<P>(source: DuplicateSource<P>, workspaceId: string, input: { title: string; slug: string }) {
  return {
    workspaceId,
    slug: input.slug,
    title: input.title,
    status: "DRAFT" as const,
    thankYouUrl: source.thankYouUrl,
    thankYouMessage: source.thankYouMessage,
    thankYouDelay: source.thankYouDelay,
    payloadFormat: source.payloadFormat,
    legacyFormId: null,
    closeAt: source.closeAt,
    maxSubmissions: source.maxSubmissions,
    closedMessage: source.closedMessage,
    webhookUrl: null,
    webhookEndpointId: null,
  };
}

// Première version de la copie : version 1, même schéma que la version source (brouillon sinon
// dernière publiée). Aucune soumission n'est rattachée. Générique sur le type du schéma pour rester
// compatible avec le InputJsonValue attendu par Prisma sans perdre d'information.
export function buildDuplicateVersion<S>(workspaceId: string, formId: string, schema: S) {
  return { workspaceId, formId, version: DUPLICATE_INITIAL_VERSION, schema };
}
