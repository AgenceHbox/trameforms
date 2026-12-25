// Textes français des écrans « Widgets » (liste, fiche, import, export), à l'écart du code pour permettre
// une autre langue. Catégories et refus du serveur : src/lib/widgets/library-messages.ts et
// widget-file-messages.ts.

import { WIDGET_FILE_EXTENSION } from "@/lib/widgets/widget-file-messages";
import type { LibraryState, LibraryTab } from "./library-view";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export const STATE_LABELS: Record<LibraryState, string> = {
  shipped: "Inclus",
  active: "Activé",
  disabled: "Désactivé",
  draft: "Brouillon",
  pending: "À activer",
};

export const TAB_LABELS: Record<LibraryTab, string> = {
  all: "Tous",
  mine: "Mes widgets",
  shipped: "Fournis avec Trameforms",
  imported: "Importés",
};

const PERMISSION_LABELS: Record<string, string> = {
  "network:fetch": "Communiquer avec des services extérieurs",
  "uploads:write": "Joindre un fichier à la réponse",
  "form:fields:read": "Lire d'autres réponses du même formulaire",
};

export const LIBRARY_TEXTS = {
  title: "Widgets",
  subtitle: "Champs spéciaux à ajouter à vos formulaires : ceux de Trameforms, les vôtres et ceux que l'on vous transmet.",
  create: "Créer un widget",
  import: "Importer un widget",
  readOnly: "Votre rôle permet de consulter et d'utiliser les widgets. Seuls un propriétaire ou un administrateur de l'espace peuvent les créer, les importer, les modifier ou les activer.",
  search: "Rechercher un widget",
  searchPlaceholder: "Ex. carte, compteur",
  filters: "Rechercher et filtrer les widgets",
  tabs: "Origine des widgets",
  categories: "Catégories",
  allCategories: "Toutes",
  by: "Par",
  count: (n: number) => plural(n, "widget affiché", "widgets affichés"),
  noMatch: { title: "Aucun widget ne correspond", body: "Essayez un autre mot ou une autre catégorie.", action: "Effacer les filtres" },
  noMine: { title: "Vous n'avez pas encore créé de widget", body: "Un widget est un champ que vous fabriquez pour un besoin précis : un compteur, un calcul, un choix illustré." },
  noImported: { title: "Aucun widget importé", body: `Un autre utilisateur de Trameforms peut vous transmettre un widget dans un fichier « ${WIDGET_FILE_EXTENSION} ».` },
  importAbove: "Utilisez le bouton « Importer un widget », en haut de la page.",
  noShipped: { title: "Aucun widget fourni", body: "Cette instance ne propose aucun widget livré avec Trameforms." },
};

export const ACCESS_TEXTS = {
  title: "Accès demandés",
  none: "Aucun. Ce widget ne contacte aucun service extérieur ; il ne connaît que ses réglages et sa propre réponse.",
  hosts: "Services contactés",
  hostsHelp: "Ces services peuvent recevoir l'adresse IP de vos répondants et ce qu'ils saisissent dans ce champ.",
  hosted: "Ce widget est hébergé ailleurs, à l'adresse ci-dessous. Son contenu peut changer sans prévenir, et la liste des services contactés n'engage que son auteur.",
  permission: (id: string) => PERMISSION_LABELS[id] ?? id,
  reason: (text: string) => `Raison donnée par l'auteur : ${text}`,
};

export const CARD_TEXTS = {
  back: "Tous les widgets",
  description: "Description",
  noDescription: "Pas de description détaillée.",
  demo: "Démonstration",
  video: "Vidéo",
  accessibility: "Accessibilité",
  accessible: "Utilisable au clavier et avec un lecteur d'écran, d'après son auteur. Trameforms ne l'a pas vérifié.",
  screenshot: (name: string) => `Capture d'écran de ${name}`,
  newTab: "(nouvel onglet)",
  sheet: "Fiche",
  author: "Auteur",
  category: "Catégorie",
  origin: "Origine",
  origins: { mine: "Créé dans cet espace", shipped: "Fourni avec Trameforms", imported: "Importé depuis un fichier" },
  key: "Identifiant",
  version: "Version",
  noVersion: "Aucune version activée",
  shippedNote: "Ce widget est livré avec Trameforms : il évolue avec les mises à jour et ne se modifie pas ici.",
  importedNote: "Ce widget vient d'un tiers. N'activez que des widgets dont vous connaissez la provenance.",
  accessOf: (version: string) => `Accès demandés par la version ${version}`,
  altered: "Le contenu de la version en service ne correspond plus à son empreinte. Elle n'est plus affichée dans les formulaires.",
  pending: (version: string) => `La version ${version} attend d'être activée.`,
  versions: "Versions",
  versionStates: { current: "En service", previous: "Ancienne version", draft: "À activer", stopped: "Désactivée" },
  exportVersion: "Exporter",
  exportNote: "Le fichier contient le code du widget et ses réglages par défaut, sans aucune réponse. Vérifiez que le code ne contient ni clé ni mot de passe avant de le transmettre.",
  uses: "Formulaires qui l'utilisent",
  noUses: "Aucun formulaire n'utilise ce widget.",
  usePublished: "Publié",
  useDraft: "Brouillon",
};

export const ACTION_TEXTS = {
  title: "Actions",
  activate: (version: string) => `Activer la version ${version}`,
  disable: "Désactiver",
  duplicate: "Dupliquer",
  edit: "Modifier",
  export: "Exporter",
  remove: "Supprimer",
  cancel: "Annuler",
  close: "Fermer",
  busy: "En cours…",
  failed: "L'action n'a pas abouti. Vérifiez votre connexion, puis réessayez.",
  activated: "Widget activé. Il peut être ajouté aux formulaires.",
  disabled: "Widget désactivé. Les formulaires déjà publiés continuent de l'afficher.",
  activateTitle: (name: string, version: string) => `Activer « ${name} » ${version} ?`,
  activateBody: "Le widget pourra être ajouté aux formulaires de l'espace. Les formulaires déjà publiés gardent la version qu'ils utilisent.",
  activateImported: "Son code vient d'un tiers et n'a pas été vérifié par Trameforms. Il s'exécutera dans un cadre isolé, chez vos répondants.",
  removeTitle: (name: string) => `Supprimer « ${name} » ?`,
  removeBody: "Le widget et toutes ses versions seront effacés. Cette action est définitive ; exportez-le d'abord si vous voulez le garder.",
  removeDrafts: "Ces brouillons l'utilisent et ne pourront plus être publiés avec lui :",
  removeBlockedTitle: "Ce widget ne peut pas être supprimé",
  removeBlockedBody: "Une version publiée de ces formulaires en dépend :",
  removeBlockedHint: "Désactivez-le plutôt : il ne sera plus proposé, et ces formulaires continueront de fonctionner.",
};

export const IMPORT_TEXTS = {
  title: "Importer un widget",
  file: "Fichier du widget",
  help: `Choisissez un fichier « ${WIDGET_FILE_EXTENSION} », ou déposez-le ici. Il est contrôlé sans exécuter son code.`,
  checking: "Contrôle du fichier…",
  one: "Déposez un seul fichier à la fois.",
  summary: "Vérifiez avant d'installer",
  thirdParty: "Ce code vient d'un tiers. Trameforms a contrôlé la forme du fichier, pas ce que fait le widget ni l'identité de son auteur. N'installez que ce dont vous connaissez la provenance.",
  updates: (name: string, version: string | null) => (version ? `Met à jour « ${name} », actuellement en version ${version}.` : `Ajoute une version à « ${name} », jamais activé.`),
  authorChanged: (author: string) => `L'auteur annoncé n'est plus le même : c'était « ${author} ».`,
  disabledNote: "Le widget sera installé sans être activé. Vous l'activerez ensuite depuis sa fiche.",
  other: "Choisir un autre fichier",
  install: "Installer sans activer",
  installing: "Installation…",
  done: (name: string, version: string) => `« ${name} » ${version} est installé. Il n'est pas encore activé.`,
  open: "Ouvrir la fiche",
};
