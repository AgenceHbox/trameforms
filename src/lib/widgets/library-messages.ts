// Textes français de la bibliothèque de widgets, à l'écart du code pour permettre une autre langue.

import type { WidgetCategory } from "./library";

export const WIDGET_CATEGORY_LABELS: Record<WidgetCategory, string> = {
  text: "Texte",
  choice: "Choix",
  datetime: "Date et heure",
  media: "Images et médias",
  location: "Lieu et adresse",
  calculation: "Calcul",
  display: "Affichage",
  integration: "Services externes",
  other: "Autre",
};

// Refus des fonctions serveur (library-commands.ts), par code.
export const WIDGET_COMMAND_MESSAGES = {
  forbidden: "Votre rôle ne permet pas cette action sur les widgets.",
  not_found: "Widget introuvable.",
  invalid_key: "Identifiant invalide : lettres minuscules, chiffres et tirets, en une ou deux parties séparées par un point (ex. perso.compteur).",
  reserved_key: "Cet identifiant est réservé à Trameforms, choisissez-en un autre.",
  key_taken: "Cet identifiant est déjà utilisé par un widget de l'espace.",
  invalid_name: "Le nom doit faire entre 2 et 80 caractères.",
  invalid_summary: "La description courte doit faire entre 2 et 160 caractères.",
  invalid_description: "La description longue ne peut pas dépasser 4000 caractères.",
  invalid_category: "Catégorie inconnue.",
  invalid_icon: "Icône invalide.",
  invalid_author: "L'auteur doit faire entre 1 et 120 caractères.",
  invalid_link: "Les adresses de démonstration et de vidéo doivent commencer par https:// et ne contenir ni identifiant ni mot de passe.",
  invalid_screenshot: "La capture doit être une image PNG, JPEG ou WebP de 300 Ko au plus.",
  invalid_source: "Le code du widget est incomplet ou illisible.",
  source_too_large: "Le code du widget dépasse la taille maximale (256 Ko).",
  invalid_url: "L'adresse du widget doit commencer par https:// et ne contenir ni identifiant ni mot de passe.",
  invalid_manifest: "La définition du widget est invalide.",
  reserved_setting: "Ces noms de paramètre sont réservés, choisissez-en d'autres :",
  invalid_version: "Le numéro de version doit être de la forme 1.2.3 et supérieur à la dernière version activée.",
  stale_draft: "Ce widget a été modifié ailleurs depuis l'ouverture de cette page. Rechargez-la avant de continuer.",
  version_not_found: "Cette version du widget n'existe pas.",
  in_use: "Ce widget est utilisé par un formulaire publié : désactivez-le au lieu de le supprimer.",
} as const;

export type WidgetCommandCode = keyof typeof WIDGET_COMMAND_MESSAGES;

// Refus à la publication d'un formulaire (pinning.ts).
export const WIDGET_PIN_MESSAGES = {
  unavailable: (label: string) => `« ${label} » utilise un widget introuvable ou désactivé dans cet espace`,
  once: (name: string) => `le widget « ${name} » ne peut figurer qu'une fois dans un formulaire`,
  nested: (label: string) => `« ${label} » : ce widget ne peut pas être placé dans un tableau ou un conteneur de données`,
};

// Éditeur de formulaire (src/app/admin/forms/[id]).
export const WIDGET_EDITOR_MESSAGES = {
  group: "Bibliothèque de widgets",
  fallbackName: "Widget",
  settingsTab: "Widget",
  settingsButton: "Réglages du widget…",
  version: (version: string) => `Version ${version}, figée à la publication du formulaire.`,
  noSettings: "Ce widget n'a pas de paramètre à régler.",
  hosts: (hosts: string[]) => `Services externes joints par ce widget : ${new Intl.ListFormat("fr").format(hosts)}.`,
  static: "Contenu affiché seulement : aucune réponse n'est enregistrée.",
  alreadyPlaced: "Déjà dans le formulaire",
  once: (name: string) => `Le widget « ${name} » ne peut figurer qu'une fois dans un formulaire.`,
  disabled: "Ce widget est désactivé dans la bibliothèque. Réactivez-le ou retirez-le avant de publier le formulaire.",
  unknown: "Ce widget n'est plus dans la bibliothèque de l'espace. Retirez-le avant de publier le formulaire.",
};

// Page publique (library-widget-component.ts).
export const WIDGET_FIELD_MESSAGES = {
  unavailable: "Ce champ est momentanément indisponible.",
  slow: "Ce champ met du temps à se charger. Vérifiez votre connexion ou rechargez la page.",
  invalid: "La réponse de ce champ n'a pas le format attendu et sera refusée à l'envoi.",
  // Widget hébergé ailleurs : rien n'est demandé à son hébergeur avant ce choix.
  hostedNotice: "Ce champ est fourni par un service externe. Il ne s'affiche que si vous le demandez.",
  hostedAnswered: "Votre réponse est déjà enregistrée. Affichez le champ pour la voir ou la modifier.",
  hostedLoad: "Afficher ce champ",
  // Hébergeur du widget et services qu'il interroge : la même phrase vaut pour les deux.
  hosted: (hosts: string[]) =>
    `Ce champ fait appel à ${new Intl.ListFormat("fr").format(hosts)}, qui ${hosts.length > 1 ? "peuvent" : "peut"} recevoir votre adresse IP et ce que vous y saisissez.`,
};
