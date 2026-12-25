# Widgets de bibliothèque

Un widget de bibliothèque est enregistré **en base, dans un espace**, et s'exécute dans un **cadre isolé**. Rien à compiler ni à livrer. Décision, protocole et limites de sécurité : [ADR 0003](../adr/0003-bibliotheque-de-widgets.md). Pour un mode d'emploi pas à pas, sans connaissance technique : [Créer un widget](../guide/creer-un-widget.md). Pour un widget livré avec l'application, voir [Créer son widget](./creer-un-widget.md).

## Créer un widget dans l'administration

Adresse : `/admin/widgets/new` (ou `/admin/w/<espace>/widgets/new`). Réservé au propriétaire et à l'administrateur ; un éditeur peut ouvrir un widget et l'essayer, sans le modifier.

1. **Présentation** : nom, identifiant, description courte, catégorie, icône. L'identifiant ne change plus après la création ; `new`, `fiche` et le préfixe `hbox` sont réservés. Les liens de démonstration et de vidéo ne sont jamais chargés ; la capture est enregistrée avec le widget (300 Ko au plus).
2. **Contenu** : code collé (un compteur qui marche est déjà en place) ou adresse `https`.
3. **Réponse** : texte, nombre, oui ou non, choix, plusieurs informations, ou rien. L'écran en déduit `value.schema`.
4. **Paramètres** : ce que l'on pourra régler dans chaque formulaire. Ordre à la souris, ou flèches du clavier sur la poignée.
5. **Sites contactés** : un par ligne. Tout autre appel est bloqué, et l'aperçu propose de déclarer le site en cause.

L'aperçu exécute le code dans le même cadre isolé et avec la même politique de sécurité qu'un formulaire, sans l'enregistrer. Il montre la valeur reçue, son contrôle, les erreurs JavaScript avec leur ligne et les appels bloqués. Pour un widget hébergé ailleurs, les erreurs de sa page ne sont pas visibles.

**Activer** fige la version et la propose dans les formulaires, après avoir montré les sites contactés. Pour la modifier ensuite, **Créer une nouvelle version** ouvre un brouillon à partir de l'actuelle ; les formulaires publiés gardent la leur. Si le widget a été modifié ailleurs entre-temps, rien n'est écrasé : l'écran demande de recharger.

## Écrire un widget

Trois textes : HTML, CSS et JavaScript. La bibliothèque `JFCustomWidget` (aussi nommée `TrameformsWidget`) est déjà présente dans le cadre.

```html
<button type="button" id="plus">Ajouter un point</button> <output id="total">0</output>
```

```js
let total = 0;
const show = () => { document.getElementById("total").textContent = total; };

JFCustomWidget.subscribe("ready", (data) => {
  total = Number(data.value || 0);
  show();
});
JFCustomWidget.subscribe("submit", () => {
  JFCustomWidget.sendSubmit({ valid: total > 0, value: String(total) });
});
document.getElementById("plus").onclick = () => {
  total += 1;
  show();
  JFCustomWidget.sendData({ value: String(total) });
};
```

Appeler `sendData` à chaque changement : la valeur est alors gardée même si le répondant change d'étape ou enregistre un brouillon.

Un widget peut aussi ne répondre qu'à `submit`. S'il est obligatoire, le bouton d'envoi du formulaire reste donc actif, même s'il est réglé pour se désactiver tant que le formulaire est incomplet ; l'envoi signale alors les champs manquants.

Une réponse reprise d'un brouillon est déjà dans `data.value` au moment de `ready`. Un texte qui porte du JSON est montré au répondant et dans l'administration sous une forme lisible ; la valeur envoyée ne change pas.

Le code total est limité à 256 Ko. Images, polices et scripts extérieurs viennent uniquement des hôtes déclarés avec la permission `network:fetch`. Le formulaire affiche ces hôtes au répondant, sous le widget.

Un `pattern` dans `value.schema` s'exécute sur le serveur ; il est donc limité : commencer par `^` et finir par `$`, un `maxLength` de 1000 au plus, aucun groupe répété, référence arrière ni assertion, au plus deux répétitions de longueur variable (`*`, `+`, `?`, `{1,5}`) et 64 combinaisons d'alternatives. Ce dernier nombre est le produit des choix de tous les groupes : `^(lun|mar|mer|jeu|ven|sam|dim)$` en compte 7, `(a|b)(c|d)` en compte 4. Pour une longue liste de valeurs, utiliser `enum`.

Certains widgets Jotform renvoient plusieurs informations dans un seul texte JSON. Pour que le serveur en contrôle le contenu (contrat `^1.1`) :

```json
{
  "type": "string",
  "maxLength": 200,
  "contentMediaType": "application/json",
  "contentSchema": {
    "type": "object",
    "additionalProperties": false,
    "required": ["code", "mots"],
    "properties": {
      "code": { "type": "string", "maxLength": 3, "pattern": "^[A-Z]{3}$" },
      "mots": { "type": "array", "maxItems": 5, "items": { "type": "string" } }
    }
  }
}
```

Le serveur réécrit ce texte sans les clés étrangères, celles de `required` d'abord et **dans cet ordre**. L'ordre de `properties` ne compte pas : la base ne le garde pas. L'écran de création ne sait pas composer cette forme ; il garde telle quelle celle d'un widget importé.

## Compatibilité Jotform

Écrite à partir de la [documentation publique](https://www.jotform.com/developers/widgets/api/), sans code repris.

| Fonction | État |
|---|---|
| `subscribe("ready", f)` | Prise en charge. `f({ value })` ; `formId` n'est pas transmis. Un abonnement tardif est servi. |
| `subscribe("submit", f)` | Prise en charge : à l'envoi, au changement d'étape et à l'enregistrement d'un brouillon. Répondre par `sendSubmit`. Sans abonné, la dernière valeur envoyée est reprise. |
| `subscribe("populate", f)` | Prise en charge : valeur reprise d'un brouillon ou posée par le formulaire. |
| `sendData({ value })` | Prise en charge. |
| `sendSubmit({ value, valid })` | Prise en charge. `valid: false` sur un champ obligatoire bloque l'envoi. |
| `getWidgetSettings()`, `getWidgetSetting(nom)` | Prises en charge, à partir de `ready`. `QuestionLabel` rend l'étiquette du champ ; une majuscule initiale est tolérée. |
| `requestFrameResize({ height })` | Prise en charge, de 20 à 2000 px. `width` est ignorée : le cadre prend la largeur du formulaire. |
| `isWidgetRequired()` | Prise en charge. |
| `replaceWidget`, `JFCustomWidgetUtils` | Non pris en charge. |

Deux ajouts : `isReadOnly()` et `getLocale()`. Sans `requestFrameResize`, la hauteur suit le contenu.

Ce qui ne marche pas dans le cadre : `localStorage` et les cookies, `eval`, les fenêtres et les liens sortants, les iframes, l'envoi d'un formulaire HTML, la caméra et la position. La balise `<script>` de Jotform est bloquée sans dommage : notre bibliothèque est déjà là.

## Widget hébergé ailleurs

L'adresse doit être en `https`. La page charge la bibliothèque depuis l'instance :

```html
<script src="https://VOTRE-INSTANCE/widget-lib.js"></script>
```

Ouvrir la page donne déjà l'adresse IP du répondant à l'hébergeur. Le formulaire annonce donc l'hébergeur et les hôtes déclarés, puis attend que le répondant appuie sur **Afficher ce champ** : rien n'est contacté avant. Son choix vaut jusqu'à la fermeture de la page. Une réponse reprise d'un brouillon est gardée, même s'il ne rouvre pas le champ ; un champ obligatoire resté vide bloque l'envoi. Dans l'administration, l'aperçu ne contacte l'adresse qu'à la sortie du champ de saisie, et l'éditeur de formulaire jamais.

Seule l'adresse est figée à la publication : son contenu peut changer. Préférer le code en base quand c'est possible.

## Page « Widgets » de l'administration

`/admin/widgets` (ou `/admin/w/<espace>/widgets`) réunit les widgets créés dans l'espace, ceux qui sont importés et ceux livrés avec Trameforms. Ces derniers se consultent mais ne se modifient pas ; un module extra n'y figure que si `TRAMEFORMS_EXTRA_WIDGETS` l'active. La fiche d'un widget donne ses accès, ses versions, les formulaires qui l'utilisent, et permet selon les droits de l'activer, le désactiver, le dupliquer, le modifier, l'exporter ou le supprimer.

Échange par fichier : [Fichier d'échange d'un widget](./fichier-de-widget.md).

## Fonctions serveur

Dans `src/lib/widgets/library-commands.ts`, et `library-exchange.ts` pour les cinq dernières. Chacune prend le contexte de l'espace, contrôle le droit et lève `WidgetCommandError` (`code`, message français).

| Fonction | Effet |
|---|---|
| `listWidgets(ctx, { activeOnly })` | Fiches des widgets de l'espace |
| `getWidget(ctx, key)` | Fiche, version active, brouillon, historique et hôtes à annoncer |
| `widgetUsage(ctx, key)` | Formulaires publiés qui l'épinglent |
| `createWidget(ctx, input)` | Crée la fiche et le brouillon 1.0.0 |
| `saveWidgetDraft(ctx, key, input, expected?)` | Enregistre le brouillon ; en ouvre un si besoin. `expected` : `revision` rendue par `getWidget`, qui couvre la fiche et le brouillon ; refus `stale_draft` si l'un des deux a changé |
| `activateWidgetVersion(ctx, key, version, expected?)` | Fige le brouillon, ou remet une ancienne version en service. `expected` : `checksum` de la version lue, même refus si elle a changé |
| `disableWidget(ctx, key)` | Le retire des palettes et des prochaines publications |
| `deleteWidget(ctx, key)` | Le supprime, sauf s'il est épinglé par un formulaire publié |
| `widgetForms(ctx, by, value)` | Formulaires, publiés ou en brouillon, qui contiennent le widget |
| `duplicateWidget(ctx, key)` | Copie modifiable, en brouillon, sous un nouvel identifiant ; celle d'un widget importé reste signalée comme importée |
| `exportWidget(ctx, key, version)` | Fichier d'une version ; par défaut la version active, sinon le brouillon |
| `inspectWidgetFile(ctx, bytes)` | Contrôle un fichier et le résume, sans rien écrire |
| `importWidget(ctx, bytes, checksum)` | L'installe sans l'activer |

Pour poser un widget dans un brouillon de formulaire : `libraryWidgetComponent(manifest)`. Pour l'aperçu d'un brouillon : `schemaForPreview(…, frameBase)` avec `/admin/widget-frame` ou `/admin/w/<espace>/widget-frame`. Les textes sont dans `library-messages.ts`.

## Dans les éditeurs de formulaire

| Éditeur | Aperçu | Où |
|---|---|---|
| Site | Cadre isolé, inerte sur le canevas | `library-palette.ts`, `library-builder.ts`, `src/app/admin/forms/[id]` |
| Plugin Timon | Vignette, sans exécuter le widget | `apps/timon/src/model/library.js` |
| App Twenty | Vignette, sans exécuter le widget | `apps/twenty/src/lib/form-editor/library.ts` |

Les trois suivent les mêmes règles :

- seuls les widgets actifs sont dans la palette ; un widget désactivé reste réglable là où il est posé, avec un avertissement ;
- un widget limité à une seule fois n'est plus proposé une fois posé, et la publication refuse un doublon ;
- les paramètres s'affichent selon leurs conditions ; un paramètre désactivé n'est jamais proposé ;
- les textes de l'auteur sont affichés comme du texte, jamais comme du HTML ni comme un gabarit Formio.

Les icônes forment une liste fermée (`src/lib/widgets/icons.ts`). Après l'avoir changée : `node scripts/generate-widget-icons.mjs`, qui met à jour celles des deux plugins.
