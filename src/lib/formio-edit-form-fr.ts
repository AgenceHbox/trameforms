// Fenêtre de réglages d'un champ (éditeur) en français.
//
// Form.io écrit ces textes en dur dans ses formulaires d'édition (components/*/editForm/*.js) : ils ne
// passent par aucune clé de traduction. Les ajouter au dictionnaire du builder traduirait aussi les libellés
// saisis par le client dans son propre formulaire (« Name », « Date »…). Ils sont donc traduits ici, dans la
// structure du formulaire d'édition seulement (voir localizeBuilderComponents).
//
// Le test formio-edit-form-fr.test.ts relit tous les formulaires d'édition installés et échoue si un texte
// affiché n'est pas traduit : à revoir à chaque montée de version de @formio/js.
//
// Un texte contenant du HTML est traduit morceau par morceau, balises et exemples de code intacts.

const LABELS: Record<string, string> = {
  // — Affichage.
  Label: "Libellé",
  "Label Position": "Position du libellé",
  "Label Width": "Largeur du libellé",
  "Label Margin": "Marge du libellé",
  "Options Label Position": "Position du libellé des options",
  "Inputs Label Position": "Position du libellé des cases",
  "Field Label": "Libellé du champ",
  "Hide Label": "Masquer le libellé",
  "Hide Input Labels": "Masquer les libellés des cases",
  "Show Label in DataGrid": "Afficher le libellé dans le tableau répétable",
  Placeholder: "Exemple affiché dans le champ vide",
  "Day Placeholder": "Texte affiché quand le jour est vide",
  "Month Placeholder": "Texte affiché quand le mois est vide",
  "Year Placeholder": "Texte affiché quand l'année est vide",
  Tooltip: "Info-bulle",
  Prefix: "Préfixe",
  Suffix: "Suffixe",
  Title: "Titre",
  Legend: "Légende",
  Content: "Contenu",
  "Panel Title": "Titre de la section",
  "Footer Label": "Texte sous la zone",
  "Widget Type": "Type de saisie",
  "Widget Settings": "Réglages de la saisie",
  "Select a widget": "Choisissez un type de saisie",
  "Choices.js options": "Options Choices.js",
  "Flatpickr options": "Options Flatpickr",
  "Display Mask": "Masque d'affichage",
  "Input Mask": "Masque de saisie",
  "Input Masks": "Masques de saisie",
  "Input Mask Placeholder Char": "Caractère affiché dans le masque vide",
  "Apply Mask On": "Appliquer le masque",
  "Allow Multiple Masks": "Autoriser plusieurs masques",
  Mask: "Masque",
  "Text Input with Mask": "Texte avec masque",
  "Custom CSS Class": "Classe CSS personnalisée",
  "CSS Class": "Classe CSS",
  "Row CSS Class": "Classe CSS de la ligne",
  "Container Custom Class": "Classe CSS du conteneur",
  "Tab Index": "Ordre de tabulation (tabindex)",
  Autocomplete: "Remplissage automatique (autocomplete)",
  "Allow Manual Input": "Autoriser la saisie au clavier",
  Hidden: "Masqué",
  "Initial Focus": "Placer le curseur ici à l'ouverture",
  "Allow Spellcheck": "Activer le correcteur orthographique",
  Disabled: "Désactivé",
  "Table View": "Afficher dans la liste des réponses",
  "Modal Edit": "Modifier dans une fenêtre",
  "Hide Input": "Masquer la saisie",
  "Show Word Counter": "Afficher le nombre de mots",
  "Show Character Counter": "Afficher le nombre de caractères",
  "Auto Expand": "Agrandir automatiquement",
  "Text Case": "Majuscules et minuscules",
  "Mixed (Allow upper and lower case)": "Libre (majuscules et minuscules)",
  Uppercase: "Majuscules",
  "Upper Case": "Majuscules",
  Lowercase: "Minuscules",
  "Lower Case": "Minuscules",
  "Truncate Multiple Spaces": "Supprimer les espaces en trop",
  "Inline Layout": "Sur une seule ligne",
  "Vertical Layout": "Disposition verticale",
  "Input Type": "Type de case",
  "Type of input": "Type de case",
  "Radio Key": "Clé du choix unique",
  "Radio Value": "Valeur du choix unique",
  Shortcut: "Raccourci clavier",
  "Shortcut Buttons": "Boutons de raccourci",
  Collapsible: "Repliable",
  "Initially Collapsed": "Replié à l'ouverture",
  Theme: "Couleur",
  Default: "Par défaut",
  Primary: "Principale",
  Secondary: "Secondaire",
  Info: "Information",
  Success: "Succès",
  Danger: "Danger",
  Warning: "Avertissement",
  Size: "Taille",
  Small: "Petite",
  Medium: "Moyenne",
  Large: "Grande",
  "Left Icon": "Icône à gauche",
  "Right Icon": "Icône à droite",
  "Block Button": "Bouton sur toute la largeur",
  "Disable on Form Invalid": "Désactiver tant que le formulaire est incomplet",
  "Show Validations": "Afficher les erreurs de saisie",
  Action: "Action",
  Submit: "Envoyer",
  "Save in state": "Enregistrer dans un état",
  "Save As": "Enregistrer dans l'état",
  submitted: "envoyé",
  Reset: "Réinitialiser",
  OAuth: "Connexion OAuth",
  "OAuth Provider": "Service de connexion OAuth",
  "POST to URL": "Envoyer vers une adresse web",
  "Button URL": "Adresse web du bouton",
  "Button Event": "Événement du bouton",
  "Button Key": "Clé du bouton",
  "Button Click": "Clic sur le bouton",
  "Button Custom Logic": "Code du bouton",
  "Type of event": "Type d'événement",
  "Form Load": "Ouverture du formulaire",
  Headers: "En-têtes",
  Header: "En-tête",
  "Add Header": "Ajouter un en-tête",
  "Column Properties": "Réglages des colonnes",
  "Add Column": "Ajouter une colonne",
  Width: "Largeur",
  Offset: "Décalage",
  Push: "Pousser",
  Pull: "Tirer",
  "Auto adjust columns": "Ajuster les colonnes automatiquement",
  "Hide Column when Children Hidden": "Masquer la colonne quand ses champs sont masqués",
  "Number of Rows": "Nombre de lignes",
  "Number of Columns": "Nombre de colonnes",
  Rows: "Lignes",
  "Enter the amount of rows": "Nombre de lignes",
  "Column Headers": "En-têtes des colonnes",
  "Enter header names for the columns": "Nom de chaque colonne",
  "Clone Row Components": "Recopier les champs de la première ligne",
  "Cell Alignment": "Alignement des cellules",
  Striped: "Lignes alternées",
  Bordered: "Bordures",
  Hover: "Surlignage au survol",
  Condensed: "Tableau compact",
  "Equal column width": "Colonnes de même largeur",
  Tabs: "Onglets",
  "HTML Tag": "Balise HTML",
  "HTML Element Tag": "Balise de l'élément HTML",
  Attributes: "Attributs",
  Attribute: "Attribut",
  "Add Attribute": "Ajouter un attribut",
  "Refresh On Change": "Actualiser à chaque changement",
  "Add Another Text": "Texte du bouton d'ajout",
  "Add Another Position": "Position du bouton d'ajout",
  "Add Another": "Ajouter une ligne",
  "Disable Adding / Removing Rows": "Bloquer l'ajout et le retrait de lignes",
  "Conditional Add Button": "Condition d'affichage du bouton d'ajout",
  "Allow Reorder": "Autoriser le changement d'ordre",
  "Default Open Rows": "Lignes ouvertes par défaut",
  "Open First Row when Empty": "Ouvrir la première ligne si le tableau est vide",
  "Initialize Empty": "Commencer sans ligne",
  "Save Row Text": "Texte du bouton d'enregistrement de la ligne",
  "Remove Row Text": "Texte du bouton de retrait de la ligne",
  "Display as Modal": "Ouvrir dans une fenêtre",
  "Display EditGrid as Table": "Afficher sous forme de tableau",
  "Enable Row Drafts": "Autoriser les lignes incomplètes",
  "Enable Row Groups": "Regrouper les lignes",
  "Inline Editing": "Enregistrer pendant la saisie",
  "Hide Group on Header Click": "Replier un groupe en cliquant sur son titre",
  Groups: "Groupes",
  "Label for Key column": "Titre de la colonne « Clé »",
  "Show key column before value": "Afficher la clé avant la valeur",
  "Numeric": "Numérique",
  "Use Table Template": "Utiliser le modèle de tableau",
  "use Table Template": "utiliser le modèle de tableau",
  Bottom: "En bas",
  Top: "En haut",
  Both: "En haut et en bas",
  Left: "À gauche",
  Right: "À droite",
  Center: "Au centre",
  "Left (Left-aligned)": "À gauche (texte à gauche)",
  "Left (Right-aligned)": "À gauche (texte à droite)",
  "Right (Left-aligned)": "À droite (texte à gauche)",
  "Right (Right-aligned)": "À droite (texte à droite)",
  "Background Color": "Couleur du fond",
  "Pen Color": "Couleur du trait",
  Height: "Hauteur",
  "Keep Overlay Aspect Ratio": "Garder les proportions",
  "Read Only Value": "Afficher seulement la valeur en lecture seule",
  "Open modal": "Ouvrir la fenêtre",

  // — Affichage : éditeur de texte.
  Editor: "Éditeur de texte",
  "Editor Settings": "Réglages de l'éditeur de texte",
  Plain: "Texte simple",
  "Enable Image Upload": "Autoriser l'envoi d'images",
  "Image Upload Storage": "Lieu de stockage des images",
  "Image Upload Url": "Adresse web d'envoi des images",
  "Image Upload Custom request options": "Options de la requête d'envoi des images",
  "Image Upload Directory": "Dossier des images",

  // — Affichage : adresse, dates.
  "Enable Manual Mode": "Autoriser la saisie manuelle",
  "Switch To Manual Mode Label": "Libellé du passage en saisie manuelle",
  "Disable Clear Icon": "Retirer l'icône d'effacement",
  "Manual Mode View String": "Texte affiché en saisie manuelle",
  "Enter Manual Mode View String": "Texte affiché en saisie manuelle",
  Date: "Date",
  Time: "Heure",
  Day: "Jour",
  Month: "Mois",
  Year: "Année",
  "Display in Timezone": "Fuseau horaire affiché",
  "Select Timezone": "Choisissez un fuseau horaire",
  "of Viewer": "de la personne qui consulte",
  "of Submission": "de la réponse",
  "of Location": "d'un lieu précis",
  UTC: "UTC",
  "Use Locale Settings": "Suivre les habitudes du pays",
  Format: "Format",
  "Enable Date Input": "Demander la date",
  "Enable Time Input": "Demander l'heure",
  "HTML5 Time Input": "Horloge du navigateur",
  "Calendar Picker": "Calendrier",
  "Input Field": "Champ de saisie",
  "Data Format": "Format enregistré",
  "Minimum Date": "Date minimale",
  "Maximum Date": "Date maximale",
  "Use Input to add moment.js for minDate": "Écrire la date minimale avec Moment.js",
  "Use Input to add moment.js for maxDate": "Écrire la date maximale avec Moment.js",
  "Custom Disabled Dates": "Dates à désactiver",
  "Disable specific dates or dates by range": "Désactiver des dates ou des périodes",
  "Disabling dates by a function": "Désactiver des dates par du code",
  "Disable weekends": "Désactiver les week-ends",
  "Disable weekdays": "Désactiver les jours de semaine",
  "Hour Step Size": "Pas des heures",
  "Minute Step Size": "Pas des minutes",
  "12 Hour Time (AM/PM)": "Heure sur 12 heures (AM/PM)",
  "Default Date": "Date par défaut",
  "Day First": "Le jour avant le mois",
  "Minimum Day": "Jour minimal",
  "Maximum Day": "Jour maximal",
  "Minimum Year": "Année minimale",
  "Maximum Year": "Année maximale",
  "Require Day": "Jour obligatoire",
  "Require Month": "Mois obligatoire",
  "Require Year": "Année obligatoire",

  // — Données.
  "Multiple Values": "Plusieurs valeurs",
  Persistent: "Enregistrement",
  None: "Aucun",
  Server: "Serveur",
  Client: "Navigateur",
  "Input Format": "Format de saisie",
  "Raw (Insecure)": "Brut (non sécurisé)",
  Protected: "Protégé",
  "Database Index": "Index de base de données",
  Encrypted: "Chiffré",
  "Redraw On": "Redessiner quand change",
  "Any Change": "N'importe quel champ",
  "Clear Value When Hidden": "Effacer la valeur quand le champ est masqué",
  "Omit Value From Submission Data When Conditionally Hidden": "Ne pas envoyer la valeur quand le champ est masqué",
  "Default Value": "Valeur par défaut",
  "Custom Default Value": "Valeur par défaut calculée",
  "Calculated Value": "Valeur calculée",
  "Calculate Value on server": "Calculer la valeur sur le serveur",
  "Allow Manual Override of Calculated Value": "Autoriser la modification de la valeur calculée",
  Values: "Valeurs",
  Value: "Valeur",
  Key: "Clé",
  Questions: "Questions",
  "Data Source Type": "Origine des choix",
  "Data Source URL": "Adresse web des choix",
  "Data Source Raw JSON": "Choix en JSON brut",
  "Data Source Values": "Liste des choix",
  "Raw JSON": "JSON brut",
  URL: "Adresse web",
  Url: "Adresse web",
  Resource: "Ressource",
  Custom: "Personnalisé",
  "Custom Values": "Choix calculés",
  "Lazy Load Data": "Charger les choix à l'ouverture de la liste",
  "Lazy Load": "Charger au besoin",
  "Request Headers": "En-têtes de la requête",
  "Value Property": "Propriété enregistrée",
  "ID Path": "Chemin de l'identifiant",
  "Storage Type": "Type enregistré",
  "Store As": "Enregistrer sous forme de",
  Autotype: "Automatique",
  String: "Texte",
  Text: "Texte",
  Number: "Nombre",
  Boolean: "Vrai ou faux",
  Object: "Objet",
  "{Entire Object}": "{Objet entier}",
  "Array of Tags": "Liste de mots-clés",
  "String (CSV)": "Texte (CSV)",
  Delimiter: "Séparateur",
  "Max Tags": "Nombre maximal de mots-clés",
  "Disables Storing Request Result in the Cache": "Ne pas garder le résultat de la requête en mémoire",
  "Data Path": "Chemin des données",
  "Select Fields": "Champs à récupérer",
  "Disable limiting response": "Ne pas limiter la réponse",
  "Search Query Name": "Paramètre de recherche",
  "Search request delay": "Délai avant la recherche",
  "Minimum Search Length": "Nombre de caractères avant la recherche",
  "Filter Query": "Requête de filtre",
  "Sort Query": "Requête de tri",
  Limit: "Limite",
  "Item Template": "Modèle d'un choix",
  "Refresh Options On": "Actualiser les choix quand change",
  "Refresh Options On Blur": "Actualiser les choix en quittant le champ",
  "Clear Value On Refresh Options": "Effacer la valeur à l'actualisation des choix",
  "Enable Static Search": "Autoriser la recherche dans la liste",
  "Search Threshold": "Tolérance de la recherche",
  "Use exact search": "Recherche exacte",
  "Add Resource": "Ajouter une ressource",
  "Add Resource Label": "Libellé du bouton d'ajout de ressource",
  "Save as reference": "Enregistrer comme référence",
  "Formio Authenticate": "S'authentifier auprès de Form.io",
  "Disable Options Refresh When Scrolling": "Ne pas actualiser les choix pendant le défilement",
  "Unique Options": "Choix sans doublon",
  "Additional Resource Available": "Ressource supplémentaire disponible",
  "Use Thousands Separator": "Séparateur de milliers",
  "Decimal Places": "Nombre de décimales",
  "Require Decimal": "Toujours afficher les décimales",
  Currency: "Devise",
  "Use Original Revision while Submissions Viewing": "Garder la version d'origine à la lecture d'une réponse",
  Form: "Formulaire",
  "Form Revision": "Version du formulaire",
  "Submit as reference": "Envoyer comme référence",
  "Enter the JSON for this custom element.": "Saisissez le JSON de ce composant.",
  "Custom Element JSON": "JSON du composant",

  // — Fichiers.
  File: "Fichier",
  Storage: "Lieu de stockage",
  Base64: "Base64",
  Directory: "Dossier",
  "File Name Template": "Modèle du nom de fichier",
  "Display as image(s)": "Afficher sous forme d'images",
  "Upload Only": "Envoi seul, sans téléchargement",
  "Private Download": "Téléchargement privé",
  "Image Size": "Taille de l'aperçu",
  "File Types": "Types de fichiers",
  "File Pattern": "Formats acceptés",
  "File Minimum Size": "Taille minimale du fichier",
  "File Maximum Size": "Taille maximale du fichier",
  "Enable web camera": "Autoriser la webcam",
  "Webcam Width": "Largeur de la webcam",
  "Enable device capture": "Autoriser l'appareil photo ou le micro",
  "Environment (rear camera)": "Caméra arrière",
  "User (front camera)": "Caméra avant",
  "Files Synchronization feature": "Synchronisation des fichiers",
  "File form-data Key": "Clé du fichier dans la requête",
  "File form-data key": "Clé du fichier dans la requête",
  "Multipart Upload": "Envoi en plusieurs parties",
  "Use the S3 Multipart Upload API": "Utiliser l'envoi S3 en plusieurs parties",
  "Part Size (MB)": "Taille d'une partie (Mo)",
  "Custom request options": "Options de la requête",
  "IndexedDB options": "Options IndexedDB",
  Database: "Base de données",
  Table: "Table",

  // — Fournisseur d'adresses.
  Provider: "Service",
  "Provider options": "Options du service",
  "API Key": "Clé API",
  "Enter API Key": "Clé API",
  "Subscription Key": "Clé d'abonnement",
  "Enter Subscription Key": "Clé d'abonnement",
  "Query Property": "Paramètre de recherche",
  "Enter Query Property": "Paramètre de recherche",
  "Response Property": "Propriété de la réponse",
  "Enter Response Property": "Propriété de la réponse",
  "Display Value Property": "Propriété affichée",
  Params: "Paramètres",
  "Enter Url": "Adresse web",
  "Places API (New)": "Places API (nouvelle)",

  // — Validation.
  Required: "Obligatoire",
  Unique: "Réponse unique",
  "Validate On": "Vérifier",
  "Validate When Hidden": "Vérifier même quand le champ est masqué",
  Change: "À chaque changement",
  Blur: "En quittant le champ",
  "Minimum Length": "Nombre minimal de caractères",
  "Maximum Length": "Nombre maximal de caractères",
  "Minimum Word Length": "Nombre minimal de mots",
  "Maximum Word Length": "Nombre maximal de mots",
  "Minimum Value": "Valeur minimale",
  "Maximum Value": "Valeur maximale",
  "Regular Expression Pattern": "Expression régulière",
  "Error Label": "Nom du champ dans les erreurs",
  "Error Message": "Message d'erreur",
  "Custom Error Message": "Message d'erreur personnalisé",
  "Custom Errors": "Messages d'erreur par type",
  "Custom Validation": "Vérification par du code",
  "JSONLogic Validation": "Vérification JSONLogic",
  "Secret Validation": "Vérification secrète",
  "Allow only available values": "Accepter seulement les choix proposés",
  "Perform server validation of remote value": "Vérifier le choix sur le serveur",
  "Minimum checked number": "Nombre minimal de cases cochées",
  "Maximum checked number": "Nombre maximal de cases cochées",
  "Minimum checked error message": "Message si trop peu de cases sont cochées",
  "Maximum checked error message": "Message si trop de cases sont cochées",
  "Kickbox": "Kickbox",
  Enable: "Activer",
  "Custom Rules": "Règles personnalisées",
  Rules: "Règles",

  // — API.
  "Property Name": "Nom technique (clé)",
  "Field Tags": "Étiquettes du champ",
  "Custom Properties": "Propriétés personnalisées",

  // — Affichage conditionnel.
  Simple: "Simple",
  Show: "Afficher",
  "This component should Display:": "Ce champ doit s'afficher :",
  "When the form component:": "Quand le champ :",
  "Has the value:": "À la valeur :",
  True: "Oui",
  False: "Non",
  "Advanced Conditions": "Conditions avancées",
  "Advanced Next Page": "Page suivante calculée",

  // — Logique.
  "Advanced Logic": "Logique avancée",
  "Add Logic": "Ajouter une règle",
  "Save Logic": "Enregistrer la règle",
  "Logic Name": "Nom de la règle",
  Trigger: "Déclencheur",
  Type: "Type",
  Conditional: "Condition simple",
  JavaScript: "JavaScript",
  Javascript: "JavaScript",
  "JSON Logic": "JSONLogic",
  Event: "Événement",
  "Event Name": "Nom de l'événement",
  Actions: "Actions",
  "Add Action": "Ajouter une action",
  "Save Action": "Enregistrer l'action",
  "Action Name": "Nom de l'action",
  Property: "Propriété",
  "Component Property": "Propriété du champ",
  "Merge Component Schema": "Fusionner la structure du champ",
  "Schema Definition": "Structure à fusionner",
  "Custom Action": "Action personnalisée",
  "Custom Action (Javascript)": "Action personnalisée (JavaScript)",
  "Value (Javascript)": "Valeur (JavaScript)",
  "Set State": "Nouvel état",
  Cancel: "Annuler",
  Save: "Enregistrer",
  Remove: "Retirer",

  // — Mise en page.
  "HTML Attributes": "Attributs HTML",
  "Attribute Name": "Nom de l'attribut",
  "Attribute Value": "Valeur de l'attribut",
  "PDF Overlay": "Position dans un PDF",
  Style: "Style",
  Page: "Page",
  "Panel Navigation Buttons": "Boutons de navigation",
  Previous: "Précédent",
  Next: "Suivant",
  "Allow Previous": "Autoriser le retour",
  "Allow click on Breadcrumb": "Étapes cliquables",
  "Scroll up on page opening": "Remonter en haut à l'ouverture de la page",
  "Navigate Wizard on Enter": "Page suivante avec la touche Entrée",
  "Save On Enter": "Envoyer avec la touche Entrée",
  "Save on Enter": "Envoyer avec la touche Entrée",

  // — Modèles.
  Templates: "Modèles",
  Template: "Modèle",
  "Header Template": "Modèle de l'en-tête",
  "Row Template": "Modèle d'une ligne",
  "Footer Template": "Modèle du pied",
  "Table Header Template": "Modèle de l'en-tête du tableau",
  "Table Row Template": "Modèle d'une ligne du tableau",
  "Table View Template": "Modèle de la liste des réponses",

  // — Modules complémentaires.
  Addons: "Modules complémentaires",
  "Add Addon": "Ajouter un module",
  "Save Addon": "Enregistrer le module",
  Name: "Nom",
  "Password Strength": "Force du mot de passe",
  "Strength Levels": "Niveaux de force",
  "Max Entropy": "Entropie maximale",
  "Custom Blacklisted Words": "Mots interdits supplémentaires",
  "Black List": "Mots interdits",
  "Disable Blacklisted Words": "Refuser les mots interdits",
  "Increase Characters Pool Size": "Nombre de caractères possibles",
  Symbols: "Symboles",
  Check: "Vérification",
  "Is Valid": "Est valide",
  "Update On": "Mettre à jour",
  "Entropy Change": "Quand l'entropie change",
  "Strength Level Change": "Quand le niveau de force change",
  Location: "Emplacement",
  Insert: "Insérer",
  Before: "Avant",
  After: "Après",
  Selector: "Sélecteur",
  Color: "Couleur",
  Length: "Longueur",

  // — Onglets et opérateurs composés à l'affichage.
  Display: "Affichage",
  Data: "Données",
  Layout: "Mise en page",
  Logic: "Logique",
  Validation: "Validation",
  "Is Equal To": "Est égal à",
  "Is Not Equal To": "Est différent de",
  "Is Empty": "Est vide",
  "Is Not Empty": "N'est pas vide",
  "Greater Than": "Supérieur à",
  "Greater Than Or Equal To": "Supérieur ou égal à",
  "Less Than": "Inférieur à",
  "Less Than Or Equal To": "Inférieur ou égal à",
  Includes: "Contient",
  "Not Includes": "Ne contient pas",
  "Starts With": "Commence par",
  "Ends With": "Finit par",
  Checkbox: "Case à cocher",
  Radio: "Choix unique",
  Select: "Liste déroulante",
  "HTML 5": "HTML 5",
  Description: "Description",
};

const HELP: Record<string, string> = {
  // — Affichage.
  "The label for this field that will appear next to it.": "Le nom affiché à côté du champ.",
  "The label for this field.": "Le nom du champ.",
  "Position for the label for this field.": "Où placer le libellé de ce champ.",
  "Position for the label for options for this field.": "Où placer le libellé de chaque option.",
  "Position for the labels for inputs for this field.": "Où placer le libellé de chaque case.",
  "The width of label on line in percentages.": "Largeur du libellé sur la ligne, en pourcentage.",
  "The width of label margin on line in percentages.": "Marge du libellé sur la ligne, en pourcentage.",
  "The placeholder text that will appear when this field is empty.": "Texte affiché dans le champ tant qu'il est vide.",
  "The placeholder text that will appear when Day field is empty.": "Texte affiché tant que le jour est vide.",
  "The placeholder text that will appear when Month field is empty.": "Texte affiché tant que le mois est vide.",
  "The placeholder text that will appear when Year field is empty.": "Texte affiché tant que l'année est vide.",
  "Description for this field.": "Description de ce champ.",
  "The description is text that will appear below the input field.": "Texte affiché sous le champ.",
  "To add a tooltip to this field, enter text here.": "Texte affiché quand on passe sur l'icône d'aide du champ.",
  "Adds a tooltip to the side of this field.": "Ajoute une icône d'aide à côté du champ.",
  "Specify the prefix symbol after the component (e.g.: USD, EUR)": "Symbole affiché avant la saisie (par exemple : €, kg).",
  "Specify the suffix symbol after the component (e.g.: USD, EUR).": "Symbole affiché après la saisie (par exemple : €, kg).",
  "The widget is the display UI used to input the value of the field.": "La manière dont la valeur est saisie à l'écran.",
  "Select the type of widget you'd like to use.": "Choisissez la manière de saisir la valeur.",
  "A raw JSON object to use as options for the Date / Time component (Flatpickr).": "Objet JSON d'options pour le calendrier (Flatpickr).",
  "A raw JSON object to use as options for the Select component (Choices JS).": "Objet JSON d'options pour la liste (Choices JS).",
  "Select the type of applying mask.": "Choisissez quand le masque s'applique.",
  "Custom CSS class to add to this component.": "Classe CSS ajoutée à ce champ.",
  "CSS class to add to the edit row wrapper.": "Classe CSS ajoutée autour de la ligne en cours de saisie.",
  "The CSS class for this HTML element.": "Classe CSS de cet élément HTML.",
  "Allows multiple values to be entered for this field.": "Permet de saisir plusieurs valeurs dans ce champ.",
  "Check this if you would like to allow the user to manually enter in the date.": "Cochez pour permettre d'écrire la date au clavier.",
  "A hidden field is still a part of the form, but is hidden from view.": "Un champ masqué fait partie du formulaire, mais ne se voit pas.",
  "Hide the label (title, if no label) of this component. This allows you to show the label in the form builder, but not when it is rendered.":
    "Masque le libellé (ou le titre) sur le formulaire. Il reste visible dans l'éditeur.",
  "Hide the labels of component inputs. This allows you to show the labels in the form builder, but not when it is rendered.":
    "Masque les libellés des cases sur le formulaire. Ils restent visibles dans l'éditeur.",
  "Show the label inside each row when in a Datagrid.": "Affiche le libellé dans chaque ligne d'un tableau répétable.",
  "Make this field the initially focused element on this form.": "Place le curseur dans ce champ à l'ouverture du formulaire.",
  "Disable the form input.": "Empêche de remplir ce champ.",
  "Shows this value within the table view of the submissions.": "Affiche cette valeur dans la liste des réponses.",
  "Opens up a modal to edit the value of this component.": "Ouvre une fenêtre pour modifier la valeur.",
  "Hide the input in the browser. This does not encrypt on the server. Do not use for passwords.":
    "Masque la saisie à l'écran. La valeur n'est pas chiffrée sur le serveur : ne pas utiliser pour un mot de passe.",
  "Show a live count of the number of words.": "Affiche le nombre de mots pendant la saisie.",
  "Show a live count of the number of characters.": "Affiche le nombre de caractères pendant la saisie.",
  "This will make the TextArea auto expand it's height as the user is typing into the area.": "La zone de texte s'agrandit pendant la saisie.",
  "This allows control over how many rows are visible in the text area.": "Nombre de lignes visibles dans la zone de texte.",
  "When data is entered, you can change the case of the value.": "Met la saisie en majuscules ou en minuscules.",
  "Displays the checkboxes/radios horizontally.": "Affiche les choix sur une même ligne.",
  "This is the input type used for this checkbox.": "Le type de case utilisé.",
  "The key used to trigger the radio button toggle.": "La clé commune aux cases d'un même choix unique.",
  "The value used with this radio button.": "La valeur enregistrée pour ce choix.",
  "Shortcut for this component.": "Raccourci clavier de ce champ.",
  "The shortcut key for this option.": "Raccourci clavier de ce choix.",
  "The title text that appears in the header of this panel.": "Titre affiché en haut de la section.",
  "If checked, this will turn this Panel into a collapsible panel.": "Permet de replier et de déplier la section.",
  "Determines the initial collapsed state of this Panel.": "Choisit si la section est repliée à l'ouverture.",
  "The legend for this Fieldset.": "Titre du groupe de champs.",
  "The color theme of this button.": "Couleur du bouton.",
  "The size of this button.": "Taille du bouton.",
  "This is the full icon class string to show the icon. Example: 'bi bi-plus'": "Classe complète de l'icône. Exemple : « bi bi-plus ».",
  "Enter icon classes": "Classes de l'icône",
  "This control should span the full width of the bounding container.": "Le bouton prend toute la largeur disponible.",
  "This will disable this field if the form is invalid.": "Désactive le bouton tant que le formulaire contient une erreur.",
  "When the button is pressed, show any validation errors on the form.": "Affiche les erreurs du formulaire quand on clique sur le bouton.",
  "This is the action to be performed by this button.": "Ce que fait le bouton.",
  "The state you wish to save the submission under when this button is pressed. Example \"draft\" would save the submission in Draft Mode.":
    "État dans lequel la réponse est enregistrée. Exemple : « draft » l'enregistre comme brouillon.",
  "The event to fire when the button is clicked.": "Événement déclenché au clic.",
  "The URL where the submission will be sent.": "Adresse web vers laquelle la réponse est envoyée.",
  "Set any headers that should be sent along with the request to the url. This is useful for authentication.":
    "En-têtes envoyés avec la requête, utiles pour s'authentifier.",
  "Headers Properties and Values for your request": "Nom et valeur des en-têtes de la requête",
  "The custom logic to evaluate when the button is clicked.": "Code exécuté au clic.",
  "The oauth provider to use to log in (8.x server only).": "Service de connexion à utiliser (serveur 8.x seulement).",
  "The size and width settings for each column. One row is equal to 12. (e.g., a row with two columns spanning the entire page should be 6 and 6)":
    "Taille de chaque colonne. Une ligne vaut 12 : pour deux colonnes égales, mettez 6 et 6.",
  "Will automatically adjust columns based on if nested components are hidden.": "Ajuste les colonnes quand leurs champs sont masqués.",
  "Enter the number or rows that should be displayed by this table.": "Nombre de lignes du tableau.",
  "Enter the number or columns that should be displayed by this table.": "Nombre de colonnes du tableau.",
  "Check this if you would like to 'clone' the first row of components to all additional empty rows of the table.":
    "Recopie les champs de la première ligne dans les autres lignes vides.",
  "Horizontal alignment for cells of the table.": "Alignement du contenu des cellules.",
  "This will stripe the table if checked.": "Colore une ligne sur deux.",
  "This will border the table if checked.": "Ajoute des bordures au tableau.",
  "Highlight a row on hover.": "Surligne la ligne survolée.",
  "Condense the size of the table.": "Resserre le tableau.",
  "The tag of this HTML element.": "Balise de cet élément HTML.",
  "The content of this HTML element.": "Contenu de cet élément HTML.",
  "The attributes for this HTML element. Only safe attributes are allowed, such as src, href, and title.":
    "Attributs de cet élément HTML. Seuls les attributs sans danger sont acceptés, comme src, href et title.",
  "Rerender the field whenever a value on the form changes.": "Actualise ce champ dès qu'une valeur du formulaire change.",
  "Set the text of the Add Another button.": "Texte du bouton qui ajoute une ligne.",
  "Set the text of the Save Row button.": "Texte du bouton qui enregistre la ligne.",
  "Set the text of the remove Row button.": "Texte du bouton qui retire la ligne.",
  "Position for Add Another button with respect to Data Grid Array.": "Où placer le bouton d'ajout par rapport au tableau.",
  "Check if you want to hide Add Another button and Remove Row button": "Masque les boutons d'ajout et de retrait de ligne.",
  "Specify condition when Add Button should be displayed.": "Condition pour afficher le bouton d'ajout.",
  "The DataGrid will have no visible rows when initialized.": "Le tableau s'ouvre sans aucune ligne.",
  "Check this if you would like to open up the first row when the EditGrid is empty": "Ouvre la première ligne quand le tableau est vide.",
  "Display a modal to add or edit entries in the table": "Ajoute et modifie les lignes dans une fenêtre.",
  "Allow save rows even if their data is invalid. Errors will occur when try to submit with invalid rows.":
    "Permet d'enregistrer une ligne incomplète. L'envoi du formulaire sera refusé tant qu'elle n'est pas corrigée.",
  "Check this if you would like your changes within 'edit' mode to be committed directly to the submission object as that row is being changed":
    "Enregistre chaque changement dans la réponse pendant la saisie de la ligne.",
  "Provide a label text for Key column (otherwise 'Key' will be used)": "Titre de la colonne des clés (« Key » si le champ est vide).",
  "Check if you would like to show the Key before the Value column.": "Affiche la colonne des clés avant celle des valeurs.",
  "Make this field display in vertical orientation.": "Affiche les onglets verticalement.",
  "The footer text that appears below the signature area.": "Texte affiché sous la zone de signature.",
  "The width of the signature area.": "Largeur de la zone de signature.",
  "The height of the signature area.": "Hauteur de la zone de signature.",
  "The background color of the signature area.": "Couleur de fond de la zone de signature.",
  "The ink color for the signature area.": "Couleur de l'encre.",
  "If checked, the field will have the same aspect ratio as its preview.": "Garde les proportions de l'aperçu.",
  "Check this if you would like to show just the value when in Read Only mode.": "En lecture seule, affiche la valeur sans le champ.",
  "This component has been deprecated and will be removed. Use the CAPTCHA component instead.":
    "Ce composant est abandonné et sera retiré. Utilisez plutôt le composant CAPTCHA.",
  "Specify type of event that this CAPTCHA would react to. If Button Click is selected, then the CAPTCHA widget will be displayed and verification will occur after clicking on the button.":
    "Événement qui lance la vérification. Avec « Clic sur le bouton », elle a lieu après le clic.",
  "Specify key of button on this form that this CAPTCHA should react to": "Clé du bouton du formulaire qui lance la vérification.",
  "Custom component description": "Description du composant personnalisé",

  // — Éditeur de texte.
  "Select the type of WYSIWYG editor to use for this text area.": "Éditeur de texte utilisé pour cette zone.",
  "Enter the WYSIWYG editor JSON configuration.": "Réglages de l'éditeur de texte, en JSON.",
  "Pass your custom xhr options(optional)": "Options de la requête (facultatif)",

  // — Adresse, dates.
  "Should Manual Mode be enabled for that component or not.": "Permet d'écrire l'adresse à la main.",
  "The label for the checkbox used to switch to manual mode.": "Texte de la case qui passe en saisie manuelle.",
  "Clear Icon allows easily clear component's value.": "L'icône d'effacement vide le champ en un clic.",
  'Specify template which should be when quering view string for the component value entered in manual mode. This string is used in table view, CSV export and email rendering. When left blank combined value of all components joined with comma will be used.':
    "Modèle du texte affiché pour une adresse saisie à la main (liste des réponses, export CSV, e-mail). Vide : toutes les valeurs, séparées par des virgules.",
  '"address" variable references component value, "data" - submission data and "component" - address component schema.':
    "La variable « address » contient la valeur du champ, « data » la réponse et « component » la structure du champ.",
  "This will display the captured date time in the select timezone.": "Affiche la date et l'heure dans le fuseau choisi.",
  "Select the timezone you wish to display this Date": "Fuseau horaire dans lequel afficher cette date.",
  "Use locale settings to display date and time.": "Affiche la date et l'heure selon les habitudes du pays.",
  "Use locale settings to display day.": "Affiche le jour selon les habitudes du pays.",
  "The date format for displaying the datetime value.": "Format d'affichage de la date et de l'heure.",
  "The moment.js format for showing the value of this field.": "Format d'affichage de la valeur (Moment.js).",
  "The moment.js format for saving the value of this field.": "Format d'enregistrement de la valeur (Moment.js).",
  "Enables date input for this field.": "Permet de saisir une date.",
  "Enables time input for this field.": "Permet de saisir une heure.",
  "Display time in 12 hour time with AM/PM.": "Affiche l'heure sur 12 heures, avec AM ou PM.",
  "The number of hours to increment/decrement in the time picker.": "Nombre d'heures ajoutées ou retirées à chaque clic.",
  "The number of minutes to increment/decrement in the time picker.": "Nombre de minutes ajoutées ou retirées à chaque clic.",
  "Enables to use input for moment functions instead of calendar.": "Permet d'écrire une fonction Moment.js au lieu de choisir dans le calendrier.",
  "The minimum date that can be picked. You can also use Moment.js functions. For example: moment().subtract(10, 'days')":
    "Date la plus ancienne acceptée. Une fonction Moment.js est possible. Exemple : moment().subtract(10, 'days')",
  "The maximum date that can be picked. You can also use Moment.js functions. For example: moment().add(10, 'days')":
    "Date la plus lointaine acceptée. Une fonction Moment.js est possible. Exemple : moment().add(10, 'days')",
  "A minimum date that can be set. You can also use Moment.js functions. For example: moment().subtract(10, 'days')":
    "Date la plus ancienne acceptée. Une fonction Moment.js est possible. Exemple : moment().subtract(10, 'days')",
  "A maximum day that can be set. You can also use Moment.js functions. For example: moment().add(10, 'days')":
    "Date la plus lointaine acceptée. Une fonction Moment.js est possible. Exemple : moment().add(10, 'days')",
  "You can use Moment.js functions to set the default value to a specific date. For example: moment().subtract(10, 'days')":
    "Une fonction Moment.js peut fixer la date par défaut. Exemple : moment().subtract(10, 'days')",
  "Add dates that you want to blacklist. For example: 2025-02-21": "Dates à refuser. Exemple : 2025-02-21",
  "(yyyy-MM-dd) or (yyyy-MM-dd - yyyy-MM-dd)": "(aaaa-MM-jj) ou (aaaa-MM-jj - aaaa-MM-jj)",
  "Check to disable weekends": "Refuse les samedis et dimanches.",
  "Check to disable weekdays": "Refuse les jours de semaine.",
  "You can specify few buttons which will be shown above the calendar. Use Label to specify the name of the button and onClick to specify which date/time will be set when user clicks the button. E.g, date = new Date()":
    "Boutons affichés au-dessus du calendrier. « Libellé » donne le nom du bouton, « onClick » la date choisie au clic. Exemple : date = new Date()",
  "Hide the Day part of the component.": "Masque le jour.",
  "Hide the Month part of the component.": "Masque le mois.",
  "Hide the Year part of the component.": "Masque l'année.",
  "Display the Day field before the Month field.": "Affiche le jour avant le mois.",
  "The minimum year that can be entered.": "Année la plus ancienne acceptée.",
  "The maximum year that can be entered.": "Année la plus récente acceptée.",

  // — Données.
  "A persistent field will be stored in database when the form is submitted.": "Un champ enregistré est gardé en base à l'envoi du formulaire.",
  "Force the output of this field to be sanitized in a specific format.": "Impose le format dans lequel la valeur est nettoyée.",
  "A protected field will not be returned when queried via API.": "Un champ protégé n'est pas renvoyé par l'API.",
  "Set this field as an index within the database. Increases performance for submission queries.":
    "Crée un index dans la base de données. Accélère la recherche dans les réponses.",
  "Encrypt this field on the server. This is two way encryption which is not suitable for passwords.":
    "Chiffre ce champ sur le serveur. Ce chiffrement est réversible : il ne convient pas à un mot de passe.",
  "Redraw this component if another component changes. This is useful if interpolating parts of the component like the label.":
    "Redessine ce champ quand un autre change. Utile si son libellé dépend d'une autre réponse.",
  "When a field is hidden, clear the value.": "Efface la valeur quand le champ est masqué.",
  "When a field is conditionally hidden, omit the value from the submission data.": "La valeur d'un champ masqué par une condition n'est pas envoyée.",
  "The Default Value will be the value for this field, before user interaction. Having a default value will override the placeholder text.":
    "Valeur présente avant toute saisie. Elle remplace l'exemple affiché dans le champ vide.",
  "Checking this will run the calculation on the server. This is useful if you wish to override the values submitted with the calculations performed on the server.":
    "Refait le calcul sur le serveur. Utile pour remplacer la valeur envoyée par celle du serveur.",
  "When checked, this will allow the user to manually override the calculated value.": "Permet de corriger à la main la valeur calculée.",
  "The radio button values that can be picked for this field. Values are text submitted with the form data. Labels are text that appears next to the radio buttons on the form.":
    "Les choix proposés. « Libellé » est le texte affiché, « Valeur » le texte enregistré.",
  "The questions you would like to ask in this survey question.": "Les questions posées.",
  "The values that can be selected per question. Example: 'Satisfied', 'Very Satisfied', etc.":
    "Les réponses possibles à chaque question. Exemple : « Satisfait », « Très satisfait ».",
  "The source to use for the select data. Values lets you provide your own values and labels. JSON lets you provide raw JSON data. URL lets you provide a URL to retrieve the JSON data from.":
    "D'où viennent les choix : une liste écrite ici, des données JSON, ou une adresse web qui renvoie du JSON.",
  "A URL that returns a JSON array to use as the data source.": "Adresse web qui renvoie la liste des choix en JSON.",
  "A valid JSON array to use as a data source.": "Liste des choix, en JSON.",
  "Values to use as the data source. Labels are shown in the select field. Values are the corresponding values saved with the submission.":
    "Les choix de la liste. « Libellé » est le texte affiché, « Valeur » le texte enregistré.",
  "Write custom code to return the value options or a promise with value options. The form data object is available.":
    "Code qui renvoie les choix, ou une promesse. Les données du formulaire sont disponibles.",
  "When set, this will not fire off the request to the URL until this control is within focus. This can improve performance if you have many Select dropdowns on your form where the API's will only fire when the control is activated.":
    "Les choix ne sont demandés qu'à l'ouverture de la liste. Utile quand le formulaire a beaucoup de listes.",
  "The property of each item in the data source to use as the select value. If not specified, the item itself will be used.":
    "Propriété enregistrée pour chaque choix. Vide : le choix entier est enregistré.",
  "The selected item's property to save.": "Propriété du choix à enregistrer.",
  "The field to use as the value.": "Champ utilisé comme valeur.",
  "Path to the select option id.": "Chemin de l'identifiant du choix.",
  "The type to store the data. If you select something other than autotype, it will force it to that type.":
    "Type enregistré. Autre que « Automatique », il est imposé à la valeur.",
  "This setting determines how the value should be entered and stored in the database.": "Choisit comment la valeur est saisie et enregistrée.",
  "What is used to separate the tags.": "Ce qui sépare les mots-clés.",
  "The maximum amount of tags that can be added. 0 for infinity.": "Nombre maximal de mots-clés. 0 : sans limite.",
  "Check it if you don't want the requests and its results to be stored in the cache. By default, it is stored and if the Select tries to make the request to the same URL with the same paremetrs, the cached data will be returned. It allows to increase performance, but if the remote source's data is changing quite often and you always need to keep it up-to-date, uncheck this option.":
    "Cochez pour redemander les choix à chaque fois, quand ils changent souvent. Sinon, une même requête reprend le résultat gardé en mémoire.",
  "The object path to the iterable items.": "Chemin de la liste dans les données.",
  "The property within the source data, where iterable items reside. For example: results.items or results[0].items":
    "Propriété qui contient la liste. Exemple : results.items ou results[0].items",
  "The properties on the resource to return as part of the options. Separate property names by commas. If left blank, all properties will be returned.":
    "Propriétés à récupérer, séparées par des virgules. Vide : toutes.",
  "Comma separated list of fields to select.": "Champs à récupérer, séparés par des virgules.",
  "When enabled the request will not include the limit and skip options in the query string": "La requête n'envoie plus les paramètres limit et skip.",
  "Name of URL query parameter": "Nom du paramètre dans l'adresse web",
  "The name of the search querystring parameter used when sending a request to filter results with. The server at the URL must handle this query parameter.":
    "Paramètre envoyé pour filtrer les résultats. Le serveur appelé doit le comprendre.",
  "The delay (in seconds) before the search request is sent.": "Délai avant l'envoi de la recherche, en secondes.",
  "The delay in seconds before the search request is sent, measured from the last character input in the search field.":
    "Délai en secondes entre le dernier caractère saisi et l'envoi de la recherche.",
  "The minimum amount of characters they must type before a search is made.": "Nombre de caractères à saisir avant de lancer la recherche.",
  "The filter query for results.": "Filtre appliqué aux résultats.",
  "Use this to provide additional filtering using query parameters.": "Ajoute un filtre à la requête.",
  "The sort query for results": "Tri appliqué aux résultats.",
  "Use this to provide additional sorting using query parameters": "Ajoute un tri à la requête.",
  "Use this to limit the number of items to request or view.": "Limite le nombre de choix demandés ou affichés.",
  "Maximum number of items to view per page of results.": "Nombre maximal de résultats par page.",
  "The HTML template for the result data items.": "Modèle HTML d'un choix.",
  "Refresh data when another field changes.": "Actualise les choix quand un autre champ change.",
  "Refresh data when another field is blured.": "Actualise les choix quand on quitte un autre champ.",
  "When the Refresh On field is changed, clear this components value.": "Efface la valeur de ce champ quand les choix sont actualisés.",
  "When checked, the select dropdown will allow for searching within the static list of items provided.": "Ajoute une recherche dans la liste des choix.",
  "At what point does the match algorithm give up. A threshold of 0.0 requires a perfect match, a threshold of 1.0 would match anything.":
    "Tolérance de la recherche : 0,0 demande une correspondance exacte, 1,0 accepte tout.",
  "Disables search algorithm threshold.": "Désactive la tolérance de la recherche.",
  "Allows to create a new resource while entering a submission.": "Permet de créer une ressource pendant la saisie.",
  "Set the text of the Add Resource button.": "Texte du bouton d'ajout de ressource.",
  "Using this option will save this field as a reference and link its value to the value of the origin record.":
    "Enregistre un lien vers la fiche d'origine au lieu de recopier sa valeur.",
  "Check this if you would like to use Formio Authentication with the request.": "Ajoute l'authentification Form.io à la requête.",
  "When checked, the select with search input won't perform new api requests when scrolling through the list of options.":
    "Aucune nouvelle requête n'est envoyée pendant le défilement des choix.",
  "Display only unique dropdown options.": "Retire les choix en double.",
  "The resource to be used with this field.": "Ressource utilisée par ce champ.",
  "Separate thousands by local delimiter.": "Sépare les milliers selon les habitudes du pays.",
  "The maximum number of decimal places.": "Nombre maximal de décimales.",
  "Always show decimals, even if trailing zeros.": "Affiche toujours les décimales, même à zéro.",
  "The currency to use in currency formatting. Possible values are (ISO-4217) currency codes.": "Devise affichée (codes ISO 4217).",
  "The form to load within this form component.": "Formulaire affiché dans ce champ.",
  "You can lock the nested form to a specific revision by choosing the revision number here.": "Fixe le formulaire imbriqué à une version précise.",
  "Using this option will make form load the original revision (the one which was used to make a submission) when viewing a submission.":
    "À la lecture d'une réponse, affiche la version du formulaire qui a servi à la remplir.",
  "if it is checked, the subform is loaded after navigation to the page with this component within the wizard.":
    "Le formulaire imbriqué n'est chargé qu'à l'arrivée sur sa page.",

  // — Fichiers.
  "Which storage to save the files in.": "Où enregistrer les fichiers.",
  "Select your file storage provider": "Choisissez un lieu de stockage",
  "This will place all the files uploaded in this field in the directory": "Range dans ce dossier tous les fichiers envoyés par ce champ.",
  "(optional) Enter a directory for the files": "Dossier des fichiers (facultatif)",
  "Specify template for name of uploaded file(s). Regular template variables are available (`data`, `component`, `user`, `value`, `moment` etc.), also `fileName`, `guid` variables are available. `guid` part must be present, if not found in template, will be added at the end.":
    "Modèle du nom des fichiers envoyés. Variables : data, component, user, value, moment, fileName et guid. « guid » est obligatoire : absent, il est ajouté à la fin.",
  "Instead of a list of linked files, images will be rendered in the view.": "Affiche les images au lieu d'une liste de liens.",
  "When this is checked, will only allow you to upload file(s) and consequently the download, in this component, will be unavailable.":
    "Permet l'envoi de fichiers, pas leur téléchargement depuis ce champ.",
  "When this is checked, the file download will send a POST request to the download URL with the x-jwt-token header. This will allow your endpoint to create a Private download system.":
    "Le téléchargement passe par une requête POST avec l'en-tête x-jwt-token, pour contrôler l'accès au fichier.",
  "The image size, in square pixels, for previewing images.": "Taille de l'aperçu des images, en pixels.",
  "Specify file types to classify the uploads. This is useful if you allow multiple types of uploads but want to allow the user to specify which type of file each is.":
    "Types proposés pour classer chaque fichier envoyé.",
  "This will allow using an attached camera to directly take a picture instead of uploading an existing file.":
    "Permet de prendre une photo avec la webcam au lieu d'envoyer un fichier.",
  "The webcam size for taking pictures.": "Taille de l'image de la webcam.",
  "This will allow a mobile device to open the camera or microphone directly in capture mode.":
    "Sur mobile, ouvre directement l'appareil photo ou le micro.",
  "Enable ability to control files synchronization. Files will be auto synced before submit.":
    "Permet de suivre l'envoi des fichiers. Ils sont envoyés avant la réponse.",
  "Enter the url to post the files to.": "Adresse web qui reçoit les fichiers.",
  "Enter the key name of a file for form data.": "Nom de la clé du fichier dans la requête.",
  "Key name that you would like to modify for the file while calling API request.": "Nom de la clé du fichier dans la requête envoyée.",
  "Enter the indexeddb database name": "Nom de la base IndexedDB",
  "Enter the name for indexeddb table": "Nom de la table IndexedDB",

  // — Fournisseur d'adresses.
  "Which address search service should be used.": "Service de recherche d'adresse à utiliser.",
  "Select your address search provider": "Choisissez un service de recherche d'adresse",
  "Enter provider options as JSON object": "Options du service, en JSON",
  "Url to the service which should be used to search addresses for autocomplete.": "Adresse web du service qui propose les adresses.",
  "Which query param should be used to pass as a search string. Default is `query`.": "Paramètre qui porte le texte cherché. Par défaut : « query ».",
  "The property within the response data, where iterable addresses reside. For example: results.":
    "Propriété de la réponse qui contient la liste des adresses. Exemple : results.",
  "The property of each address in the response to use as the display value.": "Propriété de chaque adresse à afficher.",
  "Additional query params can be specified here in a way of JSON object.": "Paramètres ajoutés à la requête, en JSON.",
  "Use your Google API key here.": "Votre clé d'API Google.",
  "Use your Azure Maps subscription key here.": "Votre clé d'abonnement Azure Maps.",
  "Enable the new Google Places API instead of the legacy version.": "Utilise la nouvelle API Google Places au lieu de l'ancienne.",

  // — Validation.
  "A required field must be filled in before the form can be submitted.": "Un champ obligatoire doit être rempli avant l'envoi.",
  "Makes sure the data submitted for this field is unique, and has not been submitted before.":
    "Refuse une valeur déjà envoyée dans une autre réponse.",
  "Determines when this component should trigger front-end validation.": "Choisit à quel moment la saisie est vérifiée.",
  "Validates the component when it is hidden/conditionally hidden. Vaildation errors are displayed in the error alert on the form submission. Use caution when enabling this setting, as it can cause a hidden component to be invalid with no way for the form user to correct it.":
    "Vérifie le champ même masqué. À utiliser avec prudence : la personne peut être bloquée par une erreur sur un champ qu'elle ne voit pas.",
  "The minimum length requirement this field must meet.": "Nombre de caractères à atteindre.",
  "The maximum length requirement this field must meet.": "Nombre de caractères à ne pas dépasser.",
  "The minimum amount of words that can be added to this field.": "Nombre de mots à atteindre.",
  "The maximum amount of words that can be added to this field.": "Nombre de mots à ne pas dépasser.",
  "The minimum value this field must have before the form can be submitted.": "Plus petite valeur acceptée.",
  "The maximum value this field can have before the form can be submitted.": "Plus grande valeur acceptée.",
  "The regular expression pattern test that the field value must pass before the form can be submitted.":
    "Expression régulière que la valeur doit respecter.",
  "The label for this field when an error occurs.": "Nom du champ utilisé dans les messages d'erreur.",
  "Error message displayed if any error occurred.": "Message affiché quelle que soit l'erreur.",
  "Check this if you wish to perform the validation ONLY on the server side. This keeps your validation logic private and secret.":
    "Fait la vérification sur le serveur seulement : son code reste secret.",
  "Check this if you would like to perform a validation check to ensure the selected value is an available option.":
    "Refuse une valeur qui ne fait pas partie des choix proposés.",
  "Check this if you would like to perform a validation check to ensure the selected value is an available option (only for synchronous values).":
    "Refuse une valeur qui ne fait pas partie des choix proposés (choix connus à l'avance seulement).",
  "Check this if you would like for the server to perform a validation check to ensure the selected value is an available option. This requires a Search query to ensure a record is found.":
    "Le serveur vérifie que la valeur fait partie des choix. Une requête de recherche est nécessaire.",
  "Minimum checkboxes required before form can be submitted.": "Nombre de cases à cocher au minimum.",
  "Maximum checkboxes possible before form can be submitted.": "Nombre de cases à cocher au maximum.",
  "Error message displayed if minimum number of items not checked.": "Message affiché si trop peu de cases sont cochées.",
  "Error message displayed if maximum number of items checked.": "Message affiché si trop de cases sont cochées.",
  "Enable Kickbox validation for this email field.": "Active la vérification de l'adresse e-mail par Kickbox.",
  "Validate this email using the Kickbox email validation service.": "Vérifie l'adresse e-mail avec le service Kickbox.",

  // — API.
  "The name of this field in the API endpoint.":
    "Identifie la réponse de ce champ dans les exports et les automatisations. Le changer après publication peut les interrompre.",
  "Tag the field for use in custom logic.": "Étiquettes utilisables dans une logique personnalisée.",
  "This allows you to configure any custom properties for this component.": "Ajoute à ce champ des propriétés de votre choix.",

  // — Logique.
  "The event that will trigger this logic. You can trigger events externally or via a button.":
    "Événement qui déclenche cette règle, venu d'un bouton ou de l'extérieur.",
  '"row", "data", "component", and "result" variables are available. Return the value.':
    "Variables disponibles : row, data, component et result. Renvoyez la valeur.",
  '"row", "data", "component", and "result" variables are available. Return the schema.':
    "Variables disponibles : row, data, component et result. Renvoyez la structure.",
  '"row", "data", and "component" variables are available. Return "result".': "Variables disponibles : row, data et component. Renvoyez result.",
  '"row", "data", "component" and "_" variables are available. Return the result to be passed to the action if truthy.':
    "Variables disponibles : row, data, component et _. Renvoyez le résultat transmis à l'action.",
  'Can use templating with {{ data.myfield }}. "data", "row", "component" and "result" variables are available.':
    "Modèles acceptés, comme {{ data.myfield }}. Variables disponibles : data, row, component et result.",
  "A JSON object containing the component settings that should be overriden when the form submission is processed on the server side.":
    "Objet JSON des réglages du champ remplacés pendant le traitement sur le serveur.",
  "Server Override": "Réglages propres au serveur",

  // — Mise en page.
  "Provide a map of HTML attributes for component's input element (attributes provided by other component settings or other attributes generated by form.io take precedence over attributes in this grid)":
    "Attributs HTML ajoutés au champ. Ceux que posent les autres réglages l'emportent.",
  "The settings inside apply only to the PDF forms.": "Ces réglages ne concernent que les formulaires PDF.",
  "Custom styles that should be applied to this component when rendered in PDF.": "Styles appliqués à ce champ dans un PDF.",
  "The PDF page to place this component.": "Page du PDF où placer ce champ.",
  "The left margin within a page to place this component.": "Distance au bord gauche de la page.",
  "The top margin within a page to place this component.": "Distance au haut de la page.",
  "The width of the component (in pixels).": "Largeur du champ, en pixels.",
  "The height of the component (in pixels).": "Hauteur du champ, en pixels.",
  "Determines if the breadcrumb bar is clickable or not for visited tabs.": "Permet de revenir à une étape déjà vue en cliquant sur son nom.",
  "Scroll to the top of the wizard page when user navigates to it": "Remonte en haut de la page à chaque étape.",
  "Use the Enter key to go forward through pages.": "La touche Entrée passe à la page suivante.",
  "Use the Enter key to submit form on last page.": "La touche Entrée envoie le formulaire sur la dernière page.",
  "Use the Enter key to submit form.": "La touche Entrée envoie le formulaire.",

  // — Modèles des lignes.
  'Two available variables. "value" is the array of row data and "components" is the array of components in the grid.':
    "Deux variables : « value », la liste des lignes, et « components », la liste des champs.",
  'Three available variables. "row" is an object of one row\'s data, "components" is the array of components in the grid and "state" is current row\'s state (can be "draft" or "saved"). To add click events, add the classes "editRow" and "removeRow" to elements.':
    "Trois variables : « row », les données de la ligne, « components », la liste des champs, et « state », l'état de la ligne (« draft » ou « saved »). Pour réagir au clic, ajoutez les classes « editRow » et « removeRow ».",

  // — Force du mot de passe.
  "Password fields are automatically encrypted using 1-way salted bcrypt hashes. These hashes are also protected and not returned in the API.":
    "Les mots de passe sont chiffrés automatiquement, sans retour possible, et ne sont jamais renvoyés par l'API.",
  "Check this if you don't want to allow submitting password which does not correspond to the minimal strength requirements.":
    "Refuse un mot de passe trop faible.",
  "Check if this check is required to proceed": "Rend cette vérification obligatoire.",
  "Check if you want to disable submitting passwords containing words form the clack list": "Refuse un mot de passe qui contient un mot interdit.",
  "Add words to search in the password. If there are some words from that list were found, the entropy of the password will be recalculated.":
    "Mots cherchés dans le mot de passe. S'il en contient un, sa force est recalculée.",
  "Set this to amount of characters that may be used in the password if there is a specific group of characters is used. E.g., if your validation checks if there is any numeric symbol in the password, then you should set it to 10 (there are 10 possible numbers).":
    "Nombre de caractères possibles dans le groupe vérifié. Exemple : 10 pour les chiffres.",
  "Specifies a color of the indicator element": "Couleur de l'indicateur.",
  "Specifies the background color style using bootstrap classes": "Couleur de fond, avec les classes Bootstrap.",
  "Specifies the selector of the element which will be used as a reference to insert the indicator template":
    "Sélecteur de l'élément près duquel placer l'indicateur.",
  "Specifies where the indicator will be inserted: before or aftre an element": "Place l'indicateur avant ou après l'élément.",
};

// Morceaux de texte placés entre des balises HTML.
const SEGMENTS: Record<string, string> = {
  "This allows you to set different custom error messages for different errors (in contrast to “Custom Error Message”, which only allows you to set one error message for all errors). E.g.":
    "Permet un message par type d'erreur, alors que « Message d'erreur personnalisé » vaut pour toutes. Exemple :",
  "You can set the following keys (among others):": "Clés possibles (entre autres) :",
  "Depending on the error message some of the following template variables can be used in the script:": "Selon le message, ces variables peuvent être utilisées :",
  "is replaced with the label of the field.": "est remplacé par le libellé du champ.",
  "Enter custom validation code.": "Écrivez le code de vérification.",
  "Enter custom javascript code.": "Écrivez le code JavaScript.",
  "You must assign the": "Donnez à la variable",
  "variable as either": "soit la valeur",
  "or an error message if validation fails.": "soit un message d'erreur si la vérification échoue.",
  "variable a boolean result.": "un résultat vrai (true) ou faux (false).",
  "variable with the API key of the next page.": "la clé de la page suivante.",
  Example: "Exemple",
  "Example:": "Exemple :",
  "Example 2:": "Exemple 2 :",
  Settings: "Réglages",
  "Quill will be deprecated in an upcoming release. It is recommended to select another Editor.":
    "Quill sera abandonné dans une prochaine version. Choisissez de préférence un autre éditeur.",
  "The global variable": "La variable globale",
  "is provided, and allows you to access the data of any form component, by using its API key.":
    "donne accès à la réponse de n'importe quel champ, à partir de sa clé.",
  Also: "La bibliothèque",
  "library is available, and allows you to manipulate dates in a convenient way.": "est aussi disponible, pour travailler avec des dates.",
  "Note: Advanced Conditional logic will override the results of the Simple Conditional logic.":
    "Remarque : les conditions avancées l'emportent sur la condition simple.",
  "Execute custom logic using": "Écrivez une logique avec",
  Full: "Toute la bibliothèque",
  'support is provided using an "_" before each operation, such as': "est disponible avec « _ » devant chaque opération, par exemple",
  "Submission data is available as JsonLogic variables, with the same api key as your components.":
    "Les réponses sont disponibles comme variables JSONLogic, sous la clé de chaque champ.",
  "Click here for an example": "Voir un exemple (en anglais)",
  "The following variables are available in all scripts.": "Ces variables sont disponibles dans tous les scripts.",
  "The date object.": "La date.",
  "The complete form JSON object": "Le formulaire complet, en JSON.",
  "The complete submission object.": "La réponse complète.",
  "The complete submission data object.": "Les données de la réponse.",
  'Contextual "row" data, used within DataGrid, EditGrid, and Container components': "Les données de la ligne, dans un tableau répétable, une grille ou un conteneur.",
  "The current component JSON": "Le champ, en JSON.",
  "The current component instance.": "Le champ affiché à l'écran.",
  "The current value of the component.": "La valeur du champ.",
  "The moment.js library for date manipulation.": "La bibliothèque Moment.js, pour les dates.",
  "An instance of": "La bibliothèque",
  "An instance of the": "L'objet",
  "object.": ".",
  'An alias for "utils".': "Autre nom de « utils ».",
  "Current entropy bits of the password.": "Entropie du mot de passe, en bits.",
  "Current strength level of the password.": "Niveau de force du mot de passe.",
  "The value that was input into this component": "La valeur saisie dans ce champ.",
  "The decoded JWT token for the authenticated user.": "Le jeton JWT décodé de la personne connectée.",
  "A display mask helps to display the input in a readable way, this won't affect the value which will be saved (to affect both view and saved value, delete Display Mask and use Input Mask).":
    "Un masque d'affichage rend la saisie plus lisible sans changer la valeur enregistrée. Pour changer les deux, utilisez le masque de saisie.",
  "An input mask helps the user with input by ensuring a predefined format.": "Un masque de saisie impose un format pendant la saisie.",
  "9: numeric": "9 : chiffre",
  "a: alphabetical": "a : lettre",
  "*: alphanumeric": "* : lettre ou chiffre",
  "Example telephone mask: (999) 999-9999": "Exemple pour un téléphone : 99 99 99 99 99",
  "See the": "Voir la",
  See: "Voir",
  "jquery.inputmask documentation": "documentation de jquery.inputmask",
  "MDN documentation": "documentation MDN",
  "for more information.": "(en anglais).",
  "on autocomplete for more information.": "sur autocomplete.",
  "on tabindex for more information.": "sur tabindex.",
  "Custom components can be used to render special fields or widgets inside your app. For information on how to display in an app, see":
    "Un composant personnalisé affiche un champ propre à votre application. Pour l'afficher dans une application, voir la",
  "custom component documentation": "documentation des composants personnalisés",
  "For more information check out the": "Pour en savoir plus, voir la",
  Docs: "documentation",
  "Indicates whether input elements can by default have their values automatically completed by the browser. See the":
    "Indique si le navigateur peut remplir le champ de lui-même. Voir la",
  "Sets the tabindex attribute of this component to override the tab order of the form. See the":
    "Change la place de ce champ dans le parcours au clavier. Voir la",
  "for how to specify file patterns.": "pour écrire les formats de fichiers.",
  "for how to specify file sizes.": "pour écrire les tailles de fichiers.",
  "for how to set up the server.": "pour préparer le serveur.",
  "Specifies the top boundary of the password's entropy(strength) which belongs to this level. Common entropy values are:":
    "Limite haute de l'entropie (force) de ce niveau. Repères :",
  "&lt; 28 bits = Very Weak;": "&lt; 28 bits : très faible ;",
  "28 - 35 bits = Weak; should keep out most people;": "28 à 35 bits : faible ;",
  "36 - 59 bits = Reasonable; fairly secure passwords for network and company passwords;": "36 à 59 bits : correct, pour un réseau d'entreprise ;",
  "60 - 127 bits = Strong; can be good for guarding financial information;": "60 à 127 bits : fort, pour des données financières ;",
  "&gt; 128 bits = Very Strong; often overkill;": "&gt; 128 bits : très fort, souvent inutile.",
  "Specify Google Maps Autocomplete options used for address searching as JSON object. Follow the":
    "Options de recherche d'adresse de Google Maps, en JSON. Voir les",
  link: "options possibles",
  on: "sur",
  "for available options": "(en anglais).",
  The: "L'",
  "S3 Multipart Upload API": "envoi S3 en plusieurs parties",
  "is designed to improve the upload experience for larger objects (> 5GB).": "convient aux très gros fichiers (plus de 5 Go).",
  "This is the": "Voici le",
  "Lodash Template": "modèle Lodash",
  "used to render each row of the Edit grid.": "de chaque ligne de la grille.",
  "used to render the footer of the Edit grid.": "du pied de la grille.",
  "used to render the header of the Edit grid.": "de l'en-tête de la grille.",
  "Use formats provided by": "Formats possibles :",
  "DateParser Codes": "codes DateParser",
  "You can specify a char which will be used as a placeholder in the field.": "Caractère affiché à la place de chaque lettre ou chiffre attendu.",
  "Make note that placeholder char will be replaced by a space if it is used inside the mask": "S'il fait déjà partie du masque, il est remplacé par une espace.",
};

// Messages écrits dans le code de vérification de deux réglages de date.
const CHECK_MESSAGES: Record<string, string> = {
  "Cannot disable both Date and Time inputs at the same time": "Demandez au moins la date ou l’heure",
  "Invalid date": "Date invalide",
};

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

const DICTIONARY = new Map(Object.entries({ ...LABELS, ...HELP }));
const HTML_DICTIONARY = new Map([...DICTIONARY, ...Object.entries(SEGMENTS)]);

const currencyNames = new Intl.DisplayNames("fr", { type: "currency", fallback: "none" });

// Un exemple de code ne se traduit pas ; le reste d'un texte HTML se traduit entre les balises.
const HTML_PARTS = /<(pre|code)\b[\s\S]*?<\/\1>|<[^>]*>/gi;

function translateHtml(html: string): string {
  let result = "";
  let index = 0;
  const translateSegment = (segment: string) => {
    const french = HTML_DICTIONARY.get(normalize(segment));
    if (french === undefined) return segment;
    const [before] = /^\s*/.exec(segment)!;
    const [after] = /\s*$/.exec(segment)!;
    return `${before}${french}${after}`;
  };
  for (const match of html.matchAll(HTML_PARTS)) {
    result += translateSegment(html.slice(index, match.index)) + match[0];
    index = match.index + match[0].length;
  }
  return result + translateSegment(html.slice(index));
}

/** Traduit un texte des formulaires d'édition de Form.io ; un texte inconnu est rendu tel quel. */
export function translateEditText(text: string): string {
  const known = DICTIONARY.get(normalize(text));
  if (known !== undefined) return known;
  if (/<\/?[a-z]/i.test(text)) return translateHtml(text);
  const currency = /\(([A-Z]{3})\),?$/.exec(text)?.[1];
  const name = currency ? currencyNames.of(currency) : undefined;
  return name ? `${name[0].toUpperCase()}${name.slice(1)} (${currency})` : text;
}

/** Propriétés d'un composant Form.io qui s'affichent à l'écran. */
export const EDIT_TEXT_PROPERTIES = [
  "label",
  "title",
  "tooltip",
  "description",
  "placeholder",
  "content",
  "legend",
  "prefix",
  "suffix",
  "addAnother",
  "saveRow",
  "removeRow",
  "keyLabel",
  "valueLabel",
  "errorLabel",
  "customMessage",
] as const;

type Node = Record<string, unknown>;

const wrapped = new WeakSet<object>();

/**
 * Traduit, en place, les textes affichés d'un formulaire d'édition Form.io (clés, valeurs enregistrées et
 * code exclus). Sans DOM, et sans effet quand il est rejoué : Form.io partage ces objets entre les champs.
 */
export function translateEditForm(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) translateEditForm(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  const node = value as Node;
  for (const property of EDIT_TEXT_PROPERTIES) {
    if (typeof node[property] === "string") node[property] = translateEditText(node[property]);
  }
  // « Widget » : la forme de saisie d'un champ texte ici, mais aussi le nom de l'onglet de nos widgets.
  if (node.key === "widget.type") node.label = translateEditText("Widget Type");
  if (typeof node.custom === "string") {
    for (const [english, french] of Object.entries(CHECK_MESSAGES)) node.custom = (node.custom as string).replaceAll(`'${english}'`, `'${french}'`);
  }
  // Choix calculés à l'ouverture (« Any Change », opérateurs…) : la fonction de Form.io est gardée, seuls
  // les libellés qu'elle rend sont traduits.
  if (typeof node.custom === "function" && !wrapped.has(node.custom)) {
    const original = node.custom as (...args: unknown[]) => unknown;
    const translated = function (this: unknown, ...args: unknown[]) {
      const choices = original.apply(this, args);
      if (!Array.isArray(choices)) return choices;
      return choices.map((choice: unknown) => {
        const label = (choice as Node | null)?.label;
        return typeof label === "string" ? { ...(choice as Node), label: translateEditText(label) } : choice;
      });
    };
    wrapped.add(translated);
    node.custom = translated;
  }
  for (const child of Object.values(node)) {
    if (child && typeof child === "object") translateEditForm(child);
  }
}
