# ADR 0003 — Bibliothèque de widgets : registre en base et cadre isolé

- **Date** : 2026-12-23
- **Statut** : accepté pour le socle ; fait évoluer l'[ADR 0002](0002-contrat-widget-trameforms.md), sans la remplacer
- **Guide** : [Widgets de bibliothèque](../widgets/bibliotheque.md)

## Contexte

L'ADR 0002 réserve les widgets à du code relu dans Git et livré avec l'application. On veut maintenant créer ses widgets depuis l'administration et en échanger sous forme de fichiers. Ce code n'est relu par personne : il faut le traiter comme **non fiable**.

## Décision

1. **Deux familles, un contrat.** Les widgets du dépôt restent des composants Form.io relus dans Git (`runtime: "component"`). Ceux de la bibliothèque (`runtime: "iframe"`) vivent en base, par espace. Le contrat passe en **1.1**, sans rupture : tout manifeste `^1.0` reste valide.
2. **Le code d'un widget de bibliothèque ne s'exécute que dans une iframe `sandbox="allow-scripts"`**, jamais `allow-same-origin`. Ni dans la page du formulaire, ni dans l'administration (aperçu compris), ni sur le serveur.
3. **Une version activée est immuable** : un déclencheur PostgreSQL refuse sa modification, et son empreinte SHA-256 est revérifiée à chaque lecture. Le brouillon, un seul par widget, est la seule version modifiable.
4. **Un formulaire publié garde sa version.** La publication épingle la version active. Modifier ou désactiver le widget ne change rien aux formulaires publiés ; le supprimer est refusé tant qu'une version publiée l'épingle. Version introuvable ou altérée : ni rendu, ni réponse acceptée.
5. **Le serveur valide toujours la valeur** contre `value.schema`, quoi qu'ait envoyé le cadre. Un texte qui porte du JSON se décrit avec `contentSchema` (contrat 1.1), pour ne pas accepter n'importe quel texte.

## Données

`Widget` (fiche, état, version active) et `WidgetVersion` (manifeste, source, empreinte), avec la même RLS `FORCE` que les autres tables d'espace. Une source est soit du HTML, CSS et JavaScript en base, soit une adresse `https` hébergée ailleurs. Créer, activer, désactiver et supprimer laissent une trace au journal d'audit.

Lecture : tout membre, ou une clé API `forms:read`. Écriture : propriétaire et administrateur seulement. Un widget est du code servi à tous les répondants de l'espace ; un éditeur les utilise mais ne les modifie pas. Aucune clé API n'écrit un widget.

## Le cadre, en deux niveaux

`GET /widget-frame/<version>` sert une **coque** : un relais de messages écrit par nous, et une seconde iframe `srcdoc` qui porte le code du widget. La politique de la coque s'applique aux deux :

```
sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' <hôtes>; style-src 'unsafe-inline' <hôtes>;
img-src data: blob: <hôtes>; font-src data: <hôtes>; media-src data: blob: <hôtes>; connect-src <hôtes>;
frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors <instance et sites autorisés>
```

Pourquoi deux niveaux : aucune directive CSP n'empêche un cadre de **changer lui-même d'adresse**. Avec un seul niveau, `location = "https://ailleurs/?reponse=…"` ferait sortir une réponse. Le `frame-src 'none'` de la coque interdit cette navigation à la seconde iframe.

- Les hôtes sont ceux de la permission `network:fetch`, en `https`. Sans cette permission, aucun réseau.
- `frame-ancestors` suit `EMBED_ALLOWED_ORIGINS`, plus l'instance elle-même.
- La route publique ne sert qu'une version activée de l'espace désigné par l'hôte ; tout le reste répond 404. Cache privé de cinq minutes, aucun cookie.
- `/admin/widget-frame/<version>` sert aussi les brouillons, aux membres connectés, sans cache.
- Un widget **hébergé ailleurs** est chargé directement chez son hébergeur, avec le même `sandbox`. Sa politique réseau nous échappe. Il ne se charge que si le répondant le demande, après avoir lu qui reçoit son adresse IP.
- Le formulaire nomme au répondant, sous le widget, l'hébergeur et les hôtes déclarés. Pour un widget hébergé ailleurs, cette liste n'engage que son auteur : rien n'empêche sa page de joindre un autre hôte.

### Aperçu de l'éditeur

L'aperçu montre du code pas encore enregistré. Le même document à deux niveaux est envoyé par message à une page d'accueil vide, `/admin/widget-frame/preview?hosts=…`, affichée dans une iframe `sandbox="allow-scripts"` : le code n'est donc pas envoyé au serveur, seuls les hôtes déclarés le sont. Cette page a une vraie adresse parce qu'un `srcdoc` hériterait de la politique de l'administration, qui bloque les hôtes d'un widget pas encore enregistré. Sa politique est construite par la même fonction que celle du cadre servi. Des sondes y rapportent erreurs et appels bloqués ; elles n'existent pas dans le cadre servi aux formulaires. Le widget peut les imiter : leurs messages sont bornés et affichés comme du texte.

## Échange `postMessage` (version 1)

| Sens | Message | Contenu |
|---|---|---|
| widget → formulaire | `ready` | — |
| widget → formulaire | `value` | `value` |
| widget → formulaire | `submit` | `value`, `valid` |
| widget → formulaire | `height` | `height`, bornée de 20 à 2000 px |
| formulaire → widget | `init` | réglages, valeur, étiquette, lecture seule, obligatoire, langue |
| formulaire → widget | `update` | valeur, lecture seule |
| formulaire → widget | `submit` | demande de la valeur finale (réponse attendue 2,5 s) |

L'émetteur est vérifié par `event.source` : l'origine d'un cadre isolé vaut toujours `null`. Une clé en trop ou en moins, un type inconnu, une valeur qui n'est pas du JSON simple ou qui dépasse 100 000 caractères, 2 000 éléments ou 6 niveaux : le message est ignoré. Le widget ne reçoit ni les autres réponses, ni l'adresse de la page, ni l'identité du répondant.

## Modèle de menace

| Menace | Réponse |
|---|---|
| Lire cookie, stockage, page parente | origine opaque |
| Rediriger la page, ouvrir une fenêtre, envoyer un formulaire | `sandbox` sans `allow-top-navigation`, `allow-popups` ni `allow-forms` |
| Joindre un hôte non déclaré, ou s'y rediriger | CSP et cadre à deux niveaux |
| Valeur piégée ou énorme | bornes du protocole, puis `value.schema` sur le serveur |
| Expression régulière qui bloque le serveur | `pattern` limité : aucun groupe répété, deux répétitions variables et 64 combinaisons d'alternatives au plus, `maxLength` ≤ 1000 |
| Lire ou modifier les widgets d'un autre espace | couche à tenant et RLS |
| Changer un formulaire publié | versions immuables, empreinte, épinglage |

### Limites connues

- **WebRTC et préchargement DNS** ne sont pas couverts par la CSP des navigateurs actuels (Chromium ignore la directive `webrtc`). Un widget malveillant peut y faire passer un petit volume de données : ce qu'on y saisit, jamais les autres réponses.
- Un widget peut occuper le processeur ou envoyer beaucoup de messages. Il gêne alors son propre formulaire.
- Il peut imiter une autre interface dans son cadre, et lire l'origine (pas l'adresse) des pages qui le contiennent.
- Un hôte déclaré reçoit ce que le widget lui envoie : les hôtes doivent être montrés avant l'activation.

N'activer que des widgets dont on connaît la provenance reste donc la règle.

## Conséquences pour le mode SaaS

L'isolation entre espaces et l'exécution isolée conviennent à du code de clients. Avant une ouverture, il restera à fixer un **quota** de widgets et de versions, une procédure de **signalement et de retrait**, et de préférence un **domaine séparé** pour les cadres (défense en profondeur). Un réglage contenant `{{…}}` est refusé en SaaS, comme partout dans un schéma. `SAAS_AVAILABLE` reste `false`.

## Options écartées

- **Exécuter le widget dans la page**, après analyse du code : une analyse statique se contourne.
- **Un seul niveau de cadre** : laisse sortir une réponse par auto-redirection.
- **Un catalogue public en ligne** : hors de ce chantier, l'échange se fait par fichier.

## Preuves

- `scripts/widget-library-check.ts`, sur un PostgreSQL jetable : isolation de deux espaces (application, puis SQL direct sous le rôle applicatif), versions figées, formulaires publiés inchangés, suppression concurrente d'une publication, journal, purge d'un espace, migration aller-retour.
- Navigateur réel (Chromium 156, 2026-12-23), sur `/f` et `/embed` : un widget malveillant tente cookie, stockage, page parente, redirections, fenêtres, douze canaux réseau, huit auto-redirections et des messages falsifiés, mal formés ou énormes. Aucune requête n'atteint le serveur d'écoute, alors qu'un cadre témoin sans protection l'atteint. Refait le 2026-12-24 (Chrome 159) avec un widget voisin et un champ texte dans le même formulaire : même résultat. Firefox et Safari n'ont pas été essayés.
