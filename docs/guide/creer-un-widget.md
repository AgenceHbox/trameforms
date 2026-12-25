# Créer un widget

*[English version](create-a-widget.md)*

Un **widget** est un champ que vous fabriquez vous-même, quand ceux de Trameforms ne suffisent pas : une
note en étoiles, un compteur, un calcul… Il suffit de savoir copier et coller du code. Il n'y a rien à
installer.

Il faut être **propriétaire** ou **administrateur** de l'espace. Un éditeur peut utiliser les widgets et les
essayer, sans les modifier.

## 1. Créer le brouillon

Dans le menu, ouvrez **Widgets**, puis cliquez sur **Créer un widget**.

1. Donnez un **Nom**, par exemple « Note en étoiles ». L'**Identifiant** est proposé d'après le nom ; il ne
   change plus ensuite.
2. Écrivez une **Description courte**. Choisissez, si vous le voulez, une catégorie et une icône.
3. Dans **Contenu du widget**, gardez **J'écris ou je colle le code ici**.

## 2. Coller le code

Un exemple qui marche est déjà en place. Remplacez-le par celui-ci.

**HTML**

```html
<div id="note" role="radiogroup"></div>
```

**CSS**

```css
#note { display: flex; flex-wrap: wrap; gap: 8px; }
label { padding: 10px 14px; border: 1px solid #767676; border-radius: 8px; font: 16px sans-serif; }
label:has(:checked) { background: #ffe08a; }
```

**JavaScript**

```js
JFCustomWidget.subscribe("ready", (data) => {
  const zone = document.getElementById("note");
  zone.setAttribute("aria-label", JFCustomWidget.getWidgetSetting("QuestionLabel"));
  const maximum = JFCustomWidget.getWidgetSetting("maximum") || 5;

  for (let note = 1; note <= maximum; note += 1) {
    const etoile = document.createElement("label");
    const bouton = document.createElement("input");
    bouton.type = "radio";
    bouton.name = "note";
    bouton.checked = note === data.value;
    bouton.onchange = () => JFCustomWidget.sendData({ value: note });
    etoile.append(bouton, ` ${note} ★`);
    zone.append(etoile);
  }
});
```

Deux lignes comptent :

- `subscribe("ready", …)` se lance au démarrage. `data.value` contient la réponse déjà donnée, par exemple
  quand le visiteur revient en arrière.
- `sendData({ value: … })` envoie la réponse au formulaire. Appelez-la à **chaque changement**.

## 3. Décrire la réponse et les paramètres

- Dans **Réponse envoyée au formulaire**, gardez **Un nombre** et **Nombres entiers seulement**, puis mettez
  1 au minimum et 10 au maximum. Trameforms refuse toute réponse qui n'a pas cette forme.
- Dans **Paramètres**, l'exemple de départ en a déjà un, « Pas ». Cliquez sur **Modifier** et changez-le :
  nom visible « Nombre d'étoiles », nom dans le code `maximum`, **Information** vide, type **Nombre**, valeur
  par défaut `5`. Vous pourrez le régler dans chaque formulaire. **Ajouter un paramètre** en crée d'autres.

## 4. Essayer, puis activer

**Aperçu en direct** montre le widget à côté du code. Cliquez sur une note : **Ce que recevrait le
formulaire** affiche la valeur et dit si elle est acceptée. Une erreur dans le code s'affiche avec son numéro
de ligne.

Quand tout va bien :

1. cliquez sur **Créer le brouillon** ;
2. cliquez sur **Activer**, lisez le résumé, puis confirmez.

## 5. L'ajouter à un formulaire

Ouvrez votre formulaire. Dans **Champs**, votre widget se trouve dans **Bibliothèque de widgets**. Glissez-le
dans le formulaire, ou cliquez dessus. Dans la fenêtre qui s'ouvre, l'onglet **Widget** contient vos
paramètres. Enregistrez, puis publiez.

La réponse arrive avec les autres : dans la liste des réponses, l'export et l'envoi automatique.

## Modifier ou retirer un widget

- **Modifier** : ouvrez le widget et cliquez sur **Créer une nouvelle version**. Les formulaires déjà publiés
  gardent l'ancienne ; ils prennent la nouvelle à leur prochaine publication.
- **Désactiver** : il n'est plus proposé, mais les formulaires publiés continuent de fonctionner.
- **Supprimer** : refusé tant qu'un formulaire publié l'utilise.

## Reprendre un widget Jotform

Un widget écrit pour Jotform fonctionne souvent sans changement : collez son HTML, son CSS et son JavaScript
dans les trois zones. Vous pouvez laisser la ligne `<script src="…JotFormCustomWidget.min.js">` : elle est
ignorée, car l'équivalent est déjà là.

À savoir :

- `subscribe`, `sendData`, `sendSubmit`, `getWidgetSettings`, `getWidgetSetting`, `requestFrameResize` et
  `isWidgetRequired` fonctionnent ; `replaceWidget` et `JFCustomWidgetUtils` non.
- Recréez les paramètres du widget dans **Paramètres**, avec les mêmes noms dans le code.
- Les cookies, le stockage du navigateur, les fenêtres, la caméra et la position ne sont pas disponibles.
- Vérifiez que sa licence vous permet de le reprendre.

Détail complet : [Widgets de bibliothèque](../widgets/bibliotheque.md#compatibilité-jotform).

## Partager un widget

Sur la fiche du widget, **Exporter** télécharge un fichier `.trameforms-widget`. Envoyez-le à qui vous voulez.

Pour l'installer, la personne ouvre **Widgets**, clique sur **Importer un widget** et choisit le fichier. Elle
voit l'auteur, la version et les sites contactés, puis clique sur **Installer sans activer**. Le widget ne
sert à rien tant qu'elle ne l'a pas activé depuis sa fiche.

Le fichier contient tout le code et tous les paramètres : n'y mettez **jamais** de mot de passe ni de clé.

## Sécurité

- Le widget s'exécute dans un cadre isolé. Il ne voit ni la page, ni les cookies, ni les autres réponses.
- Il ne peut joindre que les sites écrits dans **Sites contactés**. Tout autre appel est bloqué, et l'aperçu
  vous le signale.
- Trameforms ne vérifie pas ce que fait un widget reçu d'un tiers. N'activez que ceux dont vous connaissez la
  provenance.

## Données personnelles (RGPD)

- Ce que le visiteur saisit dans le widget est une réponse comme une autre : ne demandez que le nécessaire.
- Un site contacté peut recevoir l'**adresse IP** du visiteur et ce qu'il saisit. Le formulaire l'écrit sous
  le champ. Ajoutez aussi ce site aux destinataires dans votre politique de confidentialité.
- Un widget **hébergé ailleurs** ne s'ouvre que si le visiteur clique sur **Afficher ce champ**. Son contenu
  peut changer sans vous prévenir : préférez coller le code quand c'est possible.
- Le widget le plus sobre ne contacte personne : laissez **Sites contactés** vide.
