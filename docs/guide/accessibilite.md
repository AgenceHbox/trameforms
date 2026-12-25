# Accessibilité

Trameforms vise à rester utilisable au clavier, avec un lecteur d'écran et en mode contraste élevé.
Cette page dit ce qui est en place dans le code, et ce qui reste à vérifier dans un vrai navigateur.
Elle ne déclare aucune conformité.

## Ce qui est en place (vérifié par lecture du code)

- **Focus clavier visible** : les champs, cases à cocher, boutons et liens des pages d'administration
  et du formulaire public montrent un contour net au focus clavier (jamais un contour supprimé sans
  remplacement). Un style `forced-colors` est prévu pour le mode contraste élevé.
- **Étiquettes** : chaque champ a un libellé visible ; le libellé n'est jamais remplacé par un simple
  texte d'exemple.
- **Erreurs** : les erreurs sont annoncées (`role="alert"`) et indiquent la cause ; sur le formulaire
  public, les champs en erreur sont signalés et un résumé renvoie vers chaque champ.
- **Annonces de résultat** : les actions importantes (lien copié, réglages enregistrés, correspondances
  enregistrées) sont annoncées aux lecteurs d'écran via des zones d'annonce vides au chargement, puis
  remplies.
- **Progressions** : le formulaire en plusieurs étapes indique « Étape X sur Y » et une barre de
  progression annoncée.
- **Contrastes** : les couleurs de texte et d'accent sont choisies pour un rapport de contraste d'au
  moins 4,5:1 ; la bordure des champs du formulaire public est renforcée pour dépasser 3:1.

## Ce qui reste à vérifier dans un navigateur

Ces points ne peuvent pas être confirmés par la seule lecture du code. Ils sont à tester sur les écrans
réels, avec un navigateur et un lecteur d'écran :

- **Zoom 200 %** et **reflow 320 px** : le contenu doit rester lisible et sans défilement horizontal.
- **Lecteur d'écran** : annonce réelle des zones d'annonce, ordre de lecture des tableaux et des
  formulaires.
- **Clavier** : parcours complet du builder (ajouter, déplacer, modifier, supprimer une question au
  seul clavier) et de la fenêtre d'édition d'un champ. Le déplacement des questions n'offre pas encore
  de boutons Monter/Descendre ; il repose sur le glisser-déposer du builder.
- **Mode contraste élevé** : rendu effectif des contours de focus et des couleurs.
- **Espacement du texte** : comportement avec un espacement de texte augmenté.

Référence utilisée : la liste de contrôle `wcag-2.2-aa-et-formulaires.md` du studio UX.
