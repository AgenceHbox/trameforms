// Fichier d'échange d'un widget (docs/widgets/fichier-de-widget.md) : constantes et textes français, sans
// accès à node ni à la base. Le navigateur s'en sert pour refuser un fichier trop gros avant l'envoi.

export const WIDGET_FILE_EXTENSION = ".trameforms-widget";
// Sous la limite d'un envoi à une action serveur (1 Mo) ; le code d'un widget est limité à 256 Ko.
export const MAX_WIDGET_FILE_BYTES = 800 * 1024;

export const WIDGET_FILE_MESSAGES = {
  empty: "Le fichier est vide.",
  too_large: `Le fichier dépasse la taille maximale (${MAX_WIDGET_FILE_BYTES / 1024} Ko).`,
  unreadable: "Ce fichier n'est pas un widget Trameforms, ou il est abîmé : son contenu est illisible.",
  not_a_widget: `Ce fichier n'est pas un widget Trameforms. Choisissez un fichier « ${WIDGET_FILE_EXTENSION} » produit par le bouton « Exporter ».`,
  newer_format: "Ce fichier a été produit par une version plus récente de Trameforms. Mettez votre instance à jour, puis recommencez.",
  newer_contract: "Ce widget demande une version plus récente de Trameforms. Mettez votre instance à jour, puis recommencez.",
  invalid_shape: "Le contenu du fichier n'a pas la forme attendue.",
  bad_checksum: "Le contenu du fichier ne correspond pas à son empreinte : il a été modifié ou abîmé après l'export. Demandez un nouvel export à son auteur.",
  same_version: "Cette version est déjà dans votre bibliothèque, à l'identique. Il n'y a rien à installer.",
  version_conflict: "Votre bibliothèque contient déjà cette version, avec un contenu différent. Une version existante n'est jamais remplacée : l'auteur doit exporter le widget sous un nouveau numéro.",
  key_taken: "Un widget créé dans cet espace porte déjà cet identifiant :",
  draft_open: "Une autre version de ce widget attend d'être activée. Activez-la, ou supprimez le widget, avant d'importer celle-ci. Version en attente :",
  older_version: "Votre bibliothèque contient déjà une version plus récente de ce widget :",
  changed: "Le fichier a changé depuis sa vérification. Choisissez-le de nouveau.",
  not_exportable: "Cette version ne peut pas être exportée : son contenu dépasse les limites du format.",
} as const;

export type WidgetFileErrorCode = keyof typeof WIDGET_FILE_MESSAGES;
