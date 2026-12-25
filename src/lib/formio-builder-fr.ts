// Traduction française COMPLÈTE du builder Formio (bloquant B1).
//
// `formioFr` (src/lib/formio-fr.ts) ne couvre que le rendu public. Le builder, lui, rend les clés
// des gabarits (@formio/bootstrap/lib/cjs/templates/bootstrap5/), de WebformBuilder.js et des
// composants (@formio/bootstrap et @formio/js translations/en.js). Sans traduction, Formio affiche
// la clé brute (« searchFields », « dragAndDropComponent »…).
//
// Ce module fournit :
// 1. `formioBuilderFr` — dictionnaire établi par extraction EXHAUSTIVE de ces clés, pas au fil des
//    découvertes (test de couverture src/lib/formio-builder-fr.test.ts qui échoue si une clé manque) ;
// 2. `formioComponentNames` — noms français des composants standard + une ligne d'aide ;
// 3. `formioTabLabels` — onglets de la fenêtre de propriétés (clé → libellé) ;
// 4. la palette par intention (Questions courtes · Choix · Dates et heures · Fichiers et signature ·
//    Mise en page) et les fonctions qui l'appliquent aux composants du builder.
//
// Règles de la porte commune : vouvoiement, pas d'émoji, « (facultatif) » en toutes lettres,
// « Réponse » (jamais « Soumission »), « Envoyer » (jamais « Submit »). Les valeurs interpolées
// restent entre doubles accolades {{ … }}.

import { translateEditForm } from "./formio-edit-form-fr";

// ---------------------------------------------------------------------------
// 1. Dictionnaire des clés du builder.
// ---------------------------------------------------------------------------

export const formioBuilderFr: Record<string, string> = {
  // — Builder : palette, canevas, boutons d'action du champ.
  // Défauts de la table clé/valeur (« Propriétés personnalisées »), posés par le composant et non par le
  // formulaire d'édition.
  Key: "Clé",
  "Add Another": "Ajouter une ligne",
  // Fenêtre « Modifier le JSON » d'un champ, écrite dans WebformBuilder.js.
  "Component JSON": "Définition du champ (JSON)",
  "Edit the JSON for this component.": "Réservé aux personnes qui connaissent le format de Form.io.",
  "Full Schema": "Montrer aussi les réglages par défaut",
  dragAndDropComponent: "Glissez un champ ici ou utilisez « Ajouter »",
  searchFields: "Rechercher un champ",
  noMatchesFound: "Aucun champ ne correspond",
  component: "Champ",
  copy: "Dupliquer",
  edit: "Modifier",
  editJson: "Modifier le JSON",
  move: "Déplacer",
  pasteBelow: "Coller ci-dessous",
  confirmComponentRemove: "Voulez-vous vraiment supprimer ce champ ?",
  confirmComponentRemoveWithChildren:
    "Supprimer ce champ supprimera aussi tous ses sous-champs. Voulez-vous vraiment continuer ?",
  builderUniqueError: "Vous ne pouvez pas ajouter plus d'un composant {{componentKeyOrTitle}} à une même page.",
  addonSupportTypeError: "Le module {{label}} ne prend pas en charge le composant de type {{type}}",
  noDragInfoError: "Aucune information de glisser-déposer disponible pour l'élément déplacé ou son voisin.",
  loadingProjectSettingsError: "Impossible de charger les réglages du projet",
  sessionStorageSupportError: "Le stockage de session n'est pas pris en charge par ce navigateur.",
  save: "Enregistrer",
  saveBtnDescription: "Bouton Enregistrer. Cliquez pour enregistrer les modifications et revenir au formulaire.",
  cancelBtnDescription: "Bouton Annuler. Cliquez pour annuler les modifications et revenir au formulaire.",
  closeBtnDescription: "Bouton Fermer. Cliquez pour revenir au formulaire.",
  help: "Aide",
  preview: "Aperçu",
  showPreview: "Afficher l'aperçu",
  hidePreview: "Masquer l'aperçu",
  add: "Ajouter",
  delete: "Supprimer",
  revert: "Revenir en arrière",
  close: "Fermer",
  page: "Page",
  createPage: "Créer une page",
  actions: "Actions",
  "Advanced Logic Configured": "règle(s) de logique avancée",
  expand: "Déplier",
  collapse: "Replier",

  // — Fichiers : textes du composant File, partagés avec la page publique (formio-fr.ts).
  uploadPdfFile: "Téléverser un fichier PDF",
  dropToStart: "Déposez un PDF pour commencer, ou",
  waitPdfConverting: "Conversion du PDF. Veuillez patienter.",

  // — Grilles (DataGrid / EditGrid / table).
  addOrRemove: "Ajouter / retirer",
  addResource: "Ajouter une ressource",
  editGridRow: "Modifier la ligne",
  deleteGridRow: "Supprimer la ligne",
  noComponentsSetInGrid:
    "Aucun champ n'est configuré pour s'afficher dans le tableau. « Vue en tableau » doit être cochée pour que les champs s'affichent.",
  sortAscending: "Trier par ordre croissant",
  sortDescending: "Trier par ordre décroissant",
  filter: "Filtrer",
  clear: "Effacer",
  showItemsWithValue: "Afficher les éléments dont la valeur :",
  gridItemsPerPage: "Éléments par page :",
  gridAllItems: "Tous",
  recordsSelectedOnPage: "éléments de cette page sont sélectionnés.",
  recordsSelectedInTable: "éléments du tableau sont sélectionnés.",
  gridSelectAll: "Tout sélectionner",
  itemsInTable: "éléments dans le tableau.",
  clearSelection: "Effacer la sélection.",
  selected: "sélectionné",
  synchronizationFailed: "La synchronisation a échoué",
  unsavedRowsError: "Enregistrez toutes les lignes avant de continuer.",
  invalidRowsError: "Corrigez les lignes invalides avant de continuer.",
  invalidRowError: "Ligne invalide. Corrigez-la ou supprimez-la.",

  // — Sélection, formulaire imbriqué, divers composants.
  autocomplete: "saisie automatique",
  // « numeric only » / numericOnly et « or » : partagés avec la page publique (formio-fr.ts).
  clickToSetValue: "Cliquez pour définir la valeur",
  clickToSign: "Cliquez pour signer",
  surveyQuestion: "Question",
  surveyQuestionValue: "Valeur",
  nestedForm: "Formulaire imbriqué",
  noDataProvided: "Aucune donnée fournie",
  subformSubmissionLoadingError: "Impossible de charger la réponse du sous-formulaire {{submissionId}} :",
  noDelimiterSet:
    "Pour que le séparateur de milliers fonctionne, définissez le séparateur sur true dans le JSON du composant",
  noSiteKey: "Aucune clé de site n'est spécifiée dans les réglages du JSON du formulaire",
  failedToNormalize: "Échec de la normalisation de la valeur",
  failedToCompareItems: "Erreur lors de la comparaison des éléments",
  editorFocusError: "Un éditeur ne s'est pas correctement initialisé lors de la mise au point :",
  quillImageUploadFailed: "Le téléversement de l'image Quill a échoué",
  needConfigurationForQuill:
    "Les réglages de l'éditeur sont configurés pour CKEditor. Pour ce rendu, utilisez la configuration de l'éditeur Quill. Voir https://quilljs.com/docs/configuration pour plus d'informations.",
  videoPlayerNotFound: "Lecteur vidéo introuvable dans le modèle.",
  success: "Succès",
  wantToClearData: "Voulez-vous effacer les données ?",
  yesDelete: "Oui, supprimer",

  // — Validation et erreurs (clés du moteur utilisées aussi dans le builder).
  unique: "{{field}} doit être unique",
  array: "{{field}} doit être une liste",
  array_nonempty: "{{field}} doit être une liste non vide",
  nonarray: "{{field}} ne doit pas être une liste",
  invalidValueProperty: "Propriété de valeur invalide",
  stripe: "{{stripe}}",
  apiKey: "La clé API n'est pas unique : {{key}}",
  notUniqueKey: "La clé API n'est pas unique",
  checkEnteredParameters: "Veuillez vérifier les paramètres saisis",
  requestAborted: "La requête a été interrompue",
  formNotReady: "Formulaire non prêt. Utilisez la promesse form.ready",
  noFormElement: "Aucun élément DOM pour le formulaire.",
  newFormSchema:
    "Le schéma du formulaire provient d'une version plus récente ; mettez à jour le moteur de rendu. Certaines fonctionnalités peuvent ne pas fonctionner.",
  missingUrl: "Argument URL manquant",
  urlNotAttachedToBtn: "Ajoutez une URL à ce bouton.",
  pageNotFound: "Page introuvable",
  unknownTemplate: "Modèle inconnu : {{name}}",
  unknownComponent: "Composant inconnu : {{type}}",
  loadResourcesError: "Impossible de charger les ressources pour {{componentKey}}",
  noSelectDataConfiguration: "Le composant de sélection {{componentKey}} n'a pas de configuration de données.",

  // — Brouillons.
  saveDraftInstanceError: "Impossible d'enregistrer le brouillon car il n'y a pas d'instance formio.",
  saveDraftAuthError: "Impossible d'enregistrer le brouillon sans utilisateur authentifié.",
  saveDraftError: "Impossible d'enregistrer le brouillon.",
  restoreDraftInstanceError: "Impossible de restaurer le brouillon car il n'y a pas d'instance formio.",
  restoreDraftError: "Impossible de restaurer le brouillon.",

  // — ReCAPTCHA.
  reCaptchaTokenValidationError: "ReCAPTCHA : erreur de validation du jeton",
  reCaptchaTokenNotSpecifiedError: "ReCAPTCHA : jeton non spécifié dans la réponse",

  // — OAuth.
  noOAuthBtn: "Ajoutez le bouton OAuth à un formulaire pour qu'il fonctionne correctement",
  noOAuthConfiguration: "OAuth n'est pas configuré. Configurez oauth pour votre projet avant de continuer.",
  noOAuthFormUrl: "Attachez une URL d'API de formulaire à votre formulaire pour utiliser les boutons OAuth.",
  oAuthErrorsTitle: "L'erreur suivante s'est produite",
  oAuthStateError: "L'état OAuth ne correspond pas. Essayez de vous reconnecter.",
  oauthSessionExpired: "Tentative de connexion expirée ; réessayez. Actualisation…",

  // — Avertissements internes (console) : traduits pour qu'aucune clé brute ne fuite jamais.
  calculatedPathDeprecation: "component.calculatedPath est déconseillé, utilisez component.path à la place.",
  caretPositionSavingError: "Une erreur est survenue lors de l'enregistrement de la position du curseur",
  checkRowDeprecation: "Avertissement : la méthode checkRow a été remplacée par processRow",
  componentInvalidRowValidation: "Validation de ligne invalide pour {{componentKey}}",
  indexedDBSupportError: "Votre navigateur ne prend pas en charge la version actuelle d'indexedDB",
  iteratableRowsError: "Le getter #iteratableRows() n'est pas implémenté",
  renderTemplateFunctionDeprecation:
    "La fonction de rendu de modèle « render » de Form.io est déconseillée. Si vous devez rendre un modèle (A) dans un autre (B), passez le modèle A pré-compilé (this.renderTemplate('nom_A')) comme variable de contexte du modèle B",
  setPathError: "Il ne faut pas définir le chemin d'un composant.",
  whenReadyDeprecation: "La méthode whenReady() est déconseillée. Utilisez plutôt la propriété dataReady.",
};

// ---------------------------------------------------------------------------
// 2. Noms français des composants standard + une ligne d'aide.
// ---------------------------------------------------------------------------

export type BuilderComponentName = { title: string; help: string };

export const formioComponentNames: Record<string, BuilderComponentName> = {
  textfield: { title: "Texte court", help: "Nom, ville, une ligne" },
  textarea: { title: "Texte long", help: "Message, plusieurs lignes" },
  email: { title: "E-mail", help: "Adresse vérifiée au format" },
  phoneNumber: { title: "Téléphone", help: "Clavier numérique sur mobile" },
  number: { title: "Nombre", help: "Chiffres uniquement" },
  password: { title: "Mot de passe", help: "Saisie masquée" },
  url: { title: "Adresse web", help: "Lien vers une page" },

  radio: { title: "Choix unique", help: "Une seule réponse possible" },
  selectboxes: { title: "Cases à cocher", help: "Plusieurs réponses possibles" },
  select: { title: "Liste déroulante", help: "Beaucoup d'options" },
  checkbox: { title: "Case à cocher", help: "Oui / non" },
  survey: { title: "Questionnaire à points", help: "Plusieurs questions sur une échelle" },
  tags: { title: "Mots-clés", help: "Plusieurs mots libres" },
  address: { title: "Adresse (autre service)", help: "Demande un service de recherche à configurer" },
  currency: { title: "Montant", help: "Valeur en euros" },

  datetime: { title: "Date et heure", help: "Calendrier et horloge" },
  time: { title: "Heure", help: "Horloge" },
  day: { title: "Jour, mois, année", help: "Trois listes déroulantes" },

  file: { title: "Fichier", help: "Justificatif, photo" },
  signature: { title: "Signature", help: "Dessin au doigt ou à la souris" },

  panel: { title: "Titre de section", help: "Sépare les groupes de questions" },
  fieldset: { title: "Groupe de champs", help: "Plusieurs champs réunis" },
  columns: { title: "Colonnes", help: "Champs côte à côte" },
  table: { title: "Tableau", help: "Grille de champs" },
  tabs: { title: "Onglets", help: "Plusieurs pages dans le formulaire" },
  container: { title: "Conteneur", help: "Bloc de champs" },
  well: { title: "Encadré", help: "Bloc avec fond" },
  content: { title: "Texte mis en forme", help: "Paragraphe, lien, image" },
  htmlelement: { title: "Élément HTML", help: "Code personnalisé" },
  button: { title: "Bouton", help: "Action personnalisée" },
  hidden: { title: "Champ masqué", help: "Valeur invisible" },
  datagrid: { title: "Tableau répétable", help: "Plusieurs lignes de champs" },
  editgrid: { title: "Grille modifiable", help: "Lignes ajoutées au besoin" },
  datamap: { title: "Paires clé-valeur", help: "Liste de couples" },
  form: { title: "Formulaire imbriqué", help: "Un autre formulaire" },
  unknown: { title: "Composant personnalisé", help: "Type inconnu" },
};

// ---------------------------------------------------------------------------
// 3. Onglets de la fenêtre de propriétés (clé → libellé français).
// ---------------------------------------------------------------------------

export const formioTabLabels: Record<string, string> = {
  display: "Affichage",
  data: "Données",
  validation: "Validation",
  api: "API",
  conditional: "Affichage conditionnel",
  logic: "Logique",
  layout: "Mise en page",
  file: "Fichier",
  day: "Jour",
  month: "Mois",
  year: "Année",
  time: "Heure",
  date: "Date",
  form: "Formulaire",
  templates: "Modèles",
  provider: "Fournisseur",
  html: "Contenu",
};

// ---------------------------------------------------------------------------
// 4. Palette par intention.
// ---------------------------------------------------------------------------

export type IntentionGroup = {
  key: string;
  title: string;
  weight: number;
  default?: boolean;
  components: string[];
};

export const BUILDER_INTENTION_GROUPS: readonly IntentionGroup[] = [
  {
    key: "questionsCourtes",
    title: "Questions courtes",
    weight: 0,
    default: true,
    components: ["textfield", "textarea", "email", "phoneNumber", "number", "password", "url"],
  },
  {
    key: "choix",
    title: "Choix",
    weight: 10,
    components: ["radio", "selectboxes", "select", "checkbox", "survey", "tags", "address", "currency"],
  },
  {
    key: "datesHeures",
    title: "Dates et heures",
    weight: 20,
    components: ["datetime", "time", "day"],
  },
  {
    key: "fichiersSignature",
    title: "Fichiers et signature",
    weight: 30,
    components: ["file", "signature"],
  },
  {
    key: "miseEnPage",
    title: "Mise en page",
    weight: 40,
    components: [
      "panel",
      "fieldset",
      "columns",
      "table",
      "tabs",
      "container",
      "well",
      "content",
      "htmlelement",
      "button",
      "hidden",
      "datagrid",
      "editgrid",
      "datamap",
      "form",
      "unknown",
    ],
  },
];

const DEFAULT_FORMIO_GROUPS = ["basic", "advanced", "layout", "data", "premium"] as const;

/** Groupe d'intention d'un type de composant, ou `undefined` s'il n'est pas réorganisé. */
export function intentionGroupFor(type: string): string | undefined {
  for (const group of BUILDER_INTENTION_GROUPS) {
    if (group.components.includes(type)) return group.key;
  }
  return undefined;
}

/**
 * Option `builder` de Formio : remplace les groupes par défaut (Basic/Advanced/…) par la palette
 * par intention, et conserve les groupes supplémentaires (ex. les widgets Trameforms).
 */
export function builderOption(extraGroups: Record<string, unknown> = {}): Record<string, unknown> {
  const groups: Record<string, unknown> = {};
  for (const group of DEFAULT_FORMIO_GROUPS) groups[group] = false;
  for (const group of BUILDER_INTENTION_GROUPS) {
    groups[group.key] = {
      title: group.title,
      weight: group.weight,
      ...(group.default ? { default: true } : {}),
    };
  }
  return { ...groups, ...extraGroups };
}

// ---------------------------------------------------------------------------
// 5. Fonctions appliquées au registre de composants du builder.
// ---------------------------------------------------------------------------

type ComponentClass = {
  builderInfo?: { title: string; icon?: string; group?: string; documentation?: string; weight?: number; schema?: unknown };
  editForm?: (...extend: unknown[]) => { components: unknown[] };
};

export type BuilderComponents = {
  components: Record<string, unknown>;
  baseEditForm?: (...extend: unknown[]) => { components: unknown[] };
};

/**
 * Traduit, en place, les onglets d'un formulaire de propriétés (structure `{ type: 'tabs' }`).
 * Pure et sans DOM : testable. Les onglets sont repérés par leur `key` (robuste, indépendant du
 * libellé anglais stocké).
 */
export function translateEditFormTabs(components: unknown[]): unknown[] {
  for (const item of components) {
    if (!item || typeof item !== "object") continue;
    const node = item as Record<string, unknown>;
    if (node.type === "tabs" && Array.isArray(node.components)) {
      for (const tab of node.components) {
        const tabNode = tab as Record<string, unknown>;
        if (typeof tabNode.key === "string" && formioTabLabels[tabNode.key]) {
          tabNode.label = formioTabLabels[tabNode.key];
        }
      }
    }
    if (Array.isArray(node.components)) {
      translateEditFormTabs(node.components as unknown[]);
    }
  }
  return components;
}

/**
 * Form.io place le curseur dans « Libellé » à l'ouverture, ce qui bascule sur l'onglet Affichage et cache
 * celui du widget. Le focus d'ouverture est donné à la fenêtre elle-même (superviseEditDialog).
 */
function dropAutofocus(components: unknown[]): void {
  for (const item of components) {
    if (!item || typeof item !== "object") continue;
    const node = item as Record<string, unknown>;
    if (node.key !== "autofocus") delete node.autofocus;
    if (Array.isArray(node.components)) dropAutofocus(node.components);
  }
}

/**
 * Localise le registre de composants du builder :
 * - noms français et groupe d'intention des composants standard (via `builderInfo`) ;
 * - onglets et réglages traduits (via `baseEditForm`, partagé par tous les composants).
 * Les widgets Trameforms (enregistrés ensuite par registerBuilderWidgets) conservent leur groupe.
 */
export function localizeBuilderComponents(Components: BuilderComponents): void {
  const wrapEditForm =
    (editForm: (...extend: unknown[]) => { components: unknown[] }) =>
    (...extend: unknown[]) => {
      const form = editForm(...extend);
      translateEditFormTabs(form.components);
      translateEditForm(form.components);
      dropAutofocus(form.components);
      return form;
    };

  // Onglets : `baseEditForm` construit le formulaire des composants standard à onglets dédiés ;
  // `component.editForm` (hérité par `field`) sert de base aux widgets enregistrés ensuite.
  if (Components.baseEditForm) {
    Components.baseEditForm = wrapEditForm(Components.baseEditForm);
  }
  const componentBase = Components.components.component as ComponentClass | undefined;
  if (componentBase?.editForm) {
    const base = componentBase.editForm;
    Object.defineProperty(componentBase, "editForm", {
      configurable: true,
      writable: true,
      value: wrapEditForm(base),
    });
  }

  // Listes déroulantes : le bouton « × » porte un nom anglais, écrit dans Choices.js.
  const select = (Components.components.select as { prototype?: { choicesOptions?: () => object } } | undefined)?.prototype;
  if (select?.choicesOptions) {
    const original = select.choicesOptions;
    select.choicesOptions = function () {
      return { removeItemIconText: "Retirer", removeItemLabelText: "Retirer cette valeur", ...original.call(this) };
    };
  }

  // Noms et groupes : pour chaque composant standard, on réécrit le getter `builderInfo`.
  for (const [type, name] of Object.entries(formioComponentNames)) {
    const Component = Components.components[type] as ComponentClass | undefined;
    if (!Component || !Component.builderInfo) continue;
    const original = Component.builderInfo;
    const group = intentionGroupFor(type);
    Object.defineProperty(Component, "builderInfo", {
      configurable: true,
      get: () => ({
        ...original,
        title: name.title,
        help: name.help,
        ...(group ? { group } : {}),
      }),
    });
  }
}
