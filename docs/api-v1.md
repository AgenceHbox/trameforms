# API publique v1

API JSON versionnée (préfixe d'URL `/api/v1`), destinée à l'intégration serveur à serveur : lire les
formulaires et les réponses, créer, modifier, publier et retirer des formulaires, régler les
correspondances CRM, relancer une transmission. Elle est authentifiée par une clé API créée dans
l'administration (ADR 0001 §5 et §7).

Une clé ne fait que ce que ses portées permettent. Les clés créées avant l'ouverture de l'écriture
gardent leurs seules portées de lecture : pour écrire, il faut créer une clé et cocher les droits voulus.

Le dépôt de réponses de serveur à serveur (`submissions:write`) n'est **pas** ouvert (ADR 0001 §15).

## Authentification

Une clé API se présente exclusivement dans l'en-tête HTTP `Authorization`, au format Bearer :

```
Authorization: Bearer tfk_<préfixe 8>_<secret 32>
```

- Le format est `tfk_` + 8 caractères `[A-Za-z0-9]` (le **préfixe**, affiché dans l'admin) + `_` +
  32 caractères `[A-Za-z0-9]` (le **secret**, affiché une seule fois à la création).
- La clé n'est **jamais** acceptée en paramètre d'URL (`?api_key=…`) ni en cookie : toute requête
  sans en-tête `Authorization` correct est refusée (401).
- Le secret est comparé à son empreinte SHA-256 **à temps constant** (`src/lib/api-keys.ts`). Le
  préfixe seul n'authentifie rien.
- La clé détermine l'espace : elle ne lit et n'écrit que dans l'espace qui la possède.
  Une clé de l'espace A présentée sur l'hôte de l'espace B est refusée (403).

En mode **self-hosted**, toutes les clés appartiennent à l'espace `default`.
En mode **saas**, l'hôte désigne un espace ; un hôte inconnu répond 404.

Une clé d'écriture se garde côté serveur, comme un mot de passe : jamais dans une page web ni dans une
application installée chez un visiteur.

## Portées

| Portée | Accès |
|---|---|
| `forms:read` | Lire la liste et le détail des formulaires publiés |
| `submissions:read` | Lire les soumissions d'un formulaire, ou une soumission |
| `forms:write` | Créer et renommer un formulaire, lire et modifier son brouillon et ses correspondances CRM, lister les formulaires non publiés |
| `forms:publish` | Publier un brouillon, dépublier, remettre en ligne |
| `deliveries:retry` | Lister les transmissions et relancer celles en échec |

Aucune portée n'en contient une autre. Un outil qui prépare des formulaires à faire valider par une
personne n'a besoin que de `forms:write` : il ne peut rien mettre en ligne.

## Endpoints

| Méthode et chemin | Portée | Effet |
|---|---|---|
| `GET /api/v1/forms` | `forms:read` | Formulaires publiés |
| `GET /api/v1/forms?status=…` | `forms:write` | Formulaires selon leur état |
| `POST /api/v1/forms` | `forms:write` | Créer un formulaire (brouillon) |
| `GET /api/v1/widgets` | `forms:read` | Widgets de l'instance et de la bibliothèque de l'espace |
| `GET /api/v1/forms/{slug}` | `forms:read` | Version en ligne |
| `PATCH /api/v1/forms/{slug}` | `forms:write` | Renommer |
| `GET /api/v1/forms/{slug}/draft` | `forms:write` | Lire le brouillon |
| `PUT /api/v1/forms/{slug}/draft` | `forms:write` | Enregistrer le brouillon |
| `POST /api/v1/forms/{slug}/publish` | `forms:publish` | Publier le brouillon |
| `POST /api/v1/forms/{slug}/unpublish` | `forms:publish` | Retirer de la publication |
| `POST /api/v1/forms/{slug}/restore` | `forms:publish` | Remettre en ligne |
| `GET /api/v1/forms/{slug}/mapping` | `forms:write` | Lire les correspondances CRM |
| `PUT /api/v1/forms/{slug}/mapping` | `forms:write` | Régler les correspondances CRM |
| `GET /api/v1/forms/{slug}/submissions` | `submissions:read` | Réponses d'un formulaire |
| `GET /api/v1/submissions/{id}` | `submissions:read` | Une réponse |
| `GET /api/v1/deliveries` | `deliveries:retry` | Transmissions |
| `POST /api/v1/deliveries/{id}/retry` | `deliveries:retry` | Relancer une transmission |

Paramètres de pagination, communs à toutes les listes :

- `page` — numéro de page, 1-indexé (défaut `1`).
- `limit` — nombre d'éléments par page, plafonné à **100** (défaut `100`).

## Lire

### `GET /api/v1/forms`

Liste des formulaires **publiés** de l'espace de la clé. Portée : `forms:read`.

```json
{
  "data": [
    { "slug": "contact", "title": "Contact", "updatedAt": "2026-01-01T00:00:00.000Z" }
  ],
  "pagination": { "page": 1, "limit": 100, "total": 1, "hasMore": false }
}
```

Avec `?status=draft`, `archived` ou `all`, la liste montre aussi des formulaires qui ne sont pas publics :
elle exige `forms:write`, et chaque élément porte en plus `status` et `publicPath` (voir plus bas).

### `GET /api/v1/forms/{slug}`

Détail d'un formulaire publié : titre, dernière version publiée et schéma Formio. Portée : `forms:read`.

```json
{
  "data": {
    "slug": "contact",
    "title": "Contact",
    "version": 3,
    "schema": { "display": "form", "components": [] },
    "updatedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

### `GET /api/v1/forms/{slug}/submissions`

Soumissions du formulaire, triées par **date décroissante**, paginées (`page`, `limit` ≤ 100).
Portée : `submissions:read`.

Chaque soumission expose les **champs publics** uniquement : l'identifiant, la date, les données
Formio (`data`) et les pièces jointes sous forme d'URL (même forme que la page publique :
`/uploads/<formID>/<submissionID>/<clé>/<nom>`). `ipHash`, `userAgent`, `idempotencyKey`, cibles de
livraison et secrets ne sont **jamais** renvoyés.

```json
{
  "data": [
    {
      "id": "c1a2…",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "data": { "q1_nom": "Durand" },
      "attachments": [
        { "url": "https://…/uploads/contact/c1a2…/clé…/cv.pdf", "fileName": "cv.pdf", "mimeType": "application/pdf", "sizeBytes": 12000 }
      ]
    }
  ],
  "pagination": { "page": 1, "limit": 100, "total": 1, "hasMore": false }
}
```

### `GET /api/v1/submissions/{id}`

Une soumission par son identifiant. Portée : `submissions:read`. Une soumission d'un autre espace
répond 404 (jamais de fuite).

### `GET /api/v1/widgets`

Widgets à proposer dans un éditeur. Portée : `forms:read`. D'abord ceux de l'instance ; un **module extra**
(`extra: true`) n'y figure que si l'instance l'active avec `TRAMEFORMS_EXTRA_WIDGETS`. Puis les widgets
actifs de la **bibliothèque** de l'espace de la clé, tous de type `widgetBibliotheque`.

```json
{
  "data": [
    { "type": "carte", "id": "hbox.carte", "version": "1.0.0", "label": "Carte (point sur une carte)", "extra": false },
    {
      "type": "widgetBibliotheque",
      "id": "perso.compteur",
      "version": "1.2.0",
      "label": "Compteur de points",
      "extra": false,
      "status": "active",
      "kind": "field",
      "description": "Compte des points avec deux boutons.",
      "category": "calculation",
      "icon": "calculator",
      "defaultLabel": "Votre score",
      "hideLabel": false,
      "required": false,
      "multiplePerForm": true,
      "hosts": ["api.exemple.org"],
      "settings": [
        { "key": "mode", "type": "select", "label": "Mode", "options": ["simple", "double"], "default": "simple" },
        { "key": "bonus", "type": "number", "label": "Bonus", "default": 2, "showIf": { "key": "mode", "equals": "double" } }
      ]
    }
  ]
}
```

Les champs à partir de `status` n'existent que pour un widget de bibliothèque ; un client ignore les champs
et les types qu'il ne connaît pas.

| Champ | |
|---|---|
| `status` | `active`, ou `disabled` (avec `?status=all` seulement) |
| `kind` | `field` : pose une question. `display` : contenu affiché, sans réponse |
| `category` | `text`, `choice`, `datetime`, `media`, `location`, `calculation`, `display`, `integration` ou `other` |
| `icon` | Nom d'icône de la liste `src/lib/widgets/icons.ts` ; inconnu : `puzzle` |
| `defaultLabel`, `hideLabel`, `required` | Étiquette et caractère obligatoire à la pose, modifiables ensuite |
| `multiplePerForm` | `false` : une seule fois par formulaire, contrôlé à la publication |
| `hosts` | Services externes que le widget peut joindre depuis le navigateur du répondant, son hébergeur compris ; vide s'il n'en joint aucun. À montrer à qui pose le widget. Absent d'une instance plus ancienne |
| `settings` | Paramètres : `string`, `text` (long), `number`, `boolean`, `select` (`options`) ou `color` (`#rrggbb`). `help` : aide. `showIf` : affiché si le paramètre `key` vaut `equals`. `disabled` : ne pas le proposer, sa valeur par défaut s'applique |

`?status=all` ajoute les widgets désactivés : un éditeur en a besoin pour régler ceux qu'un formulaire
contient déjà, sans les proposer dans sa palette. Le code d'un widget n'est jamais rendu par l'API.

Pour poser un widget de bibliothèque dans un schéma, sans `version` (la publication la fixe) :

```json
{
  "type": "widgetBibliotheque",
  "key": "score",
  "label": "Votre score",
  "hideLabel": false,
  "input": true,
  "validate": { "required": false },
  "trameformsWidget": { "id": "perso.compteur" },
  "widgetSettings": { "mode": "simple", "bonus": 2 }
}
```

`input` vaut `false` et `validate` est absent pour un widget `display`.

## Créer, modifier, publier

Un formulaire a au plus **un brouillon**, et des versions publiées **figées**. Modifier un formulaire en
ligne ne touche jamais sa version publiée : l'enregistrement ouvre un brouillon, que la publication
transforme en nouvelle version. D'ici là, la page publique sert l'ancienne.

L'API et l'administration partagent la même logique (`src/lib/form-commands.ts`) : mêmes règles, mêmes
refus. Les réponses de gestion décrivent le formulaire ainsi :

- `status` : `draft` (jamais publié), `published` (en ligne) ou `archived` (retiré) ;
- `publicPath` : chemin de la page publique, `null` si le formulaire n'est pas en ligne. L'hôte est celui
  que vous appelez.

### `POST /api/v1/forms`

Crée un formulaire, **toujours en brouillon**. Répond 201.

| Champ | |
|---|---|
| `title` | Requis, 2 à 120 caractères |
| `slug` | Lien public : minuscules, chiffres et tirets, 80 caractères au plus. Absent : proposé d'après le titre |
| `schema` | Schéma Formio (`display` : `form` ou `wizard`, `components` : tableau). Absent : formulaire vide |

```json
{
  "data": {
    "slug": "zztest-contact",
    "title": "ZZTEST Contact",
    "updatedAt": "2026-12-23T10:00:00.000Z",
    "status": "draft",
    "publicPath": null,
    "draft": { "id": "5f0c…", "version": 1, "schema": { "display": "form", "components": [] } }
  }
}
```

Un `slug` déjà pris répond 409 `slug_taken` : le formulaire existant n'est jamais modifié. Indiquez
toujours un `slug` si votre outil peut répéter l'appel (réseau coupé, relance) ; sans lui, chaque appel
crée un formulaire de plus (`contact`, `contact-2`…). Le lien est définitif.

### `PATCH /api/v1/forms/{slug}`

Renomme : `{ "title": "Nouveau titre" }`. Le lien et les versions ne changent pas.

### `GET /api/v1/forms/{slug}/draft`

Répond pour tout formulaire, publié ou non. `draft` vaut `null` si aucun brouillon n'est ouvert ;
`published` donne alors la base de travail (`null` si le formulaire n'a jamais été publié).

```json
{
  "data": {
    "slug": "zztest-contact", "title": "ZZTEST Contact", "updatedAt": "…",
    "status": "published", "publicPath": "/f/zztest-contact",
    "draft": { "id": "9b2e…", "version": 2, "schema": { "display": "form", "components": [] } },
    "published": { "version": 1, "schema": { "display": "form", "components": [] } }
  }
}
```

### `PUT /api/v1/forms/{slug}/draft`

Remplace le schéma entier du brouillon : `{ "schema": {…}, "draftId": "9b2e…" }`.

- **Aucun brouillon ouvert** : omettez `draftId`, l'appel en ouvre un.
- **Un brouillon existe** : son `draftId` est exigé (409 `draft_id_required` sinon). Quelqu'un y travaille
  peut-être dans l'éditeur : lisez-le avant de le remplacer.
- **`draftId` périmé** (publié ou remplacé depuis) : 409 `stale_draft`, rien n'est écrit.

Le `draftId` ne détecte pas deux modifications du **même** brouillon : la dernière enregistrée l'emporte,
comme avec deux onglets de l'éditeur.

**Code exécutable refusé.** Un schéma Formio peut contenir du JavaScript (validation ou condition
personnalisée, valeur calculée, logique avancée, gabarit avec appel de fonction, date `moment(…)`). Le
serveur l'exécute en validant une réponse. L'API refuse donc tout code nouveau (422 `code_not_allowed`),
et tout bloc `logic` ou `fetch` nouveau. **JSONLogic est refusé de la même façon** (`validate.json`,
`conditional.json`, ou un objet à la place d'un texte exécutable) : les opérateurs que Formio lui ajoute
permettent d'exécuter du JavaScript. Le code déjà présent dans la version remplacée, posé depuis
l'éditeur, est accepté s'il est renvoyé tel quel. Restent utilisables les conditions simples
(`conditional.show`, `when`, `eq`) et les choix d'une liste déroulante donnés en liste (`data.json`).

### `POST /api/v1/forms/{slug}/publish`

Publie le brouillon désigné : `{ "draftId": "9b2e…" }`. La version est figée et la page est en ligne
aussitôt. La réponse ajoute `version`, le numéro publié.

Refus : brouillon vide (422 `empty_form`), widget non revu (422 `widget_not_reviewed`), widget de
bibliothèque désactivé, supprimé, jamais activé, posé deux fois alors qu'il est limité à une seule, ou placé
dans un tableau de données (422 `widget_not_available`, le message dit lequel), `draftId` périmé
(409 `stale_draft`) et, en saas, information des répondants incomplète (409 `notice_incomplete`).
Publier un formulaire retiré le remet en ligne.

### `POST /api/v1/forms/{slug}/unpublish`

Retire le formulaire, comme « Archiver » dans l'administration : la page publique répond 404, les versions
et les réponses sont conservées. Sans corps. Répéter l'appel est sans effet. Un formulaire jamais publié
répond 409 `not_published`.

### `POST /api/v1/forms/{slug}/restore`

Remet en ligne la dernière version publiée, sans en créer de nouvelle. Sans corps. Répéter l'appel est
sans effet. En saas, le quota de formulaires et l'information des répondants sont vérifiés à nouveau.

## Correspondances CRM

### `GET` et `PUT /api/v1/forms/{slug}/mapping`

Quelles réponses remplissent quels champs de Twenty. C'est un réglage : il s'applique aux prochaines
réponses, sans republier ; une transmission déjà créée garde les correspondances de son époque.

```json
{
  "mapping": {
    "version": 1,
    "person": {
      "matchBy": "emails.primaryEmail",
      "fields": { "emails.primaryEmail": { "from": "email", "transform": "lowercase" } }
    }
  }
}
```

`"mapping": null` retire les correspondances. La réponse donne `mapping` tel qu'enregistré et `revision`,
qui augmente à chaque réglage. Format complet et règles : `apps/twenty/src/lib/mapping.ts` et
[connecteur Twenty](twenty-connecteur.md). Un mapping invalide répond 422 `invalid_mapping` et l'ancien
reste en place (50 Ko au plus).

En saas, le réglage s'enregistre mais n'a pas d'effet : le connecteur Twenty n'y est pas disponible.

## Transmissions

### `GET /api/v1/deliveries`

Transmissions des réponses vers vos outils, les plus récentes d'abord. `status` vaut `failed` (défaut),
`pending` ou `delivered` ; `form` limite à un formulaire.

```json
{
  "data": [
    {
      "id": "d41f…", "form": "zztest-contact", "submissionId": "c1a2…",
      "channel": "webhook", "status": "failed", "attempts": 10, "responseCode": 500,
      "createdAt": "…", "nextAttemptAt": null, "deliveredAt": null
    }
  ],
  "pagination": { "page": 1, "limit": 100, "total": 1, "hasMore": false }
}
```

`channel` vaut `webhook`, `twenty`, `brevo` ou `email`. L'adresse visée et le texte de l'erreur, qui peut
la citer, ne sont pas renvoyés : ils se lisent dans l'administration.

### `POST /api/v1/deliveries/{id}/retry`

Remet en file une transmission **en échec**. Sans corps. Répond 202 : l'envoi a lieu au prochain passage
du cron, avec la même clé d'idempotence. Une transmission qui n'est pas en échec répond 409 `not_failed` ;
deux relances simultanées n'en produisent qu'une. Pour un canal `email`, la relance envoie l'e-mail.

## Limites

- **60 écritures par minute et par clé** : au-delà, 429 `rate_limited` avec l'en-tête `Retry-After`. Le
  compteur est en mémoire du processus, en complément de la limite du proxy.
- **Corps de 1 Mo** au plus (413 `body_too_large`), **200 niveaux** d'imbrication dans un schéma.
- Une propriété inconnue dans le corps est refusée (400 `unknown_field`), jamais ignorée.
- En saas, le quota de formulaires du plan s'applique à la création et à la remise en ligne.

## Codes d'erreur

| Code | Signification |
|---|---|
| `200`, `201`, `202` | Succès, créé, remis en file |
| `400` | Corps illisible, champ manquant, inconnu ou de mauvais type |
| `401` | Clé absente, mal formée, inconnue, révoquée ou expirée |
| `403` | Portée insuffisante, clé d'un autre espace, ou quota du plan atteint (`quota_exceeded`) |
| `404` | Hôte inconnu (saas), formulaire, soumission ou transmission introuvable dans l'espace |
| `405` | Méthode non prise en charge par ce chemin |
| `409` | L'état ne le permet pas : `slug_taken`, `draft_id_required`, `stale_draft`, `no_draft`, `not_published`, `notice_incomplete`, `not_failed` |
| `413` | Corps trop gros |
| `422` | Contenu refusé : `invalid_title`, `invalid_slug`, `invalid_schema`, `invalid_mapping`, `code_not_allowed`, `empty_form`, `widget_not_reviewed`, `widget_not_available` |
| `429` | Trop d'écritures |

Toute erreur renvoie `{ "error": "message" }`, sans détail interne. Les refus des routes de gestion
ajoutent `code`, stable, à tester de préférence au message. Un refus n'écrit rien.

## Journal d'audit

Chaque écriture réussie est tracée dans l'espace, dans la même transaction que l'écriture : acteur
`api_key`, clé désignée par son préfixe (jamais le secret), cible = identifiant interne du formulaire ou
de la transmission.

`form.create`, `form.rename`, `form.draft_save`, `form.publish`, `form.unpublish`, `form.restore`,
`form.mapping`, `delivery.retry`.

Chaque utilisation **refusée** d'une clé identifiable est tracée aussi (`api_key.auth_denied`), ainsi que
la création et la révocation d'une clé (`api_key.create`, `api_key.revoke`, acteur `user`).

## Exemple : créer puis publier

```bash
# Clé ZZTEST (factice, aucun secret réel) — portées forms:write et forms:publish.
API="https://votre-espace.trameforms.example/api/v1"
AUTH="Authorization: Bearer tfk_zztest01_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

# 1. Créer. La réponse donne data.draft.id.
curl -sS -X POST "$API/forms" -H "$AUTH" -H "Content-Type: application/json" -d '{
  "title": "ZZTEST Contact",
  "slug": "zztest-contact",
  "schema": { "display": "form", "components": [
    { "type": "textfield", "key": "nom", "label": "Nom", "input": true, "validate": { "required": true } },
    { "type": "button", "key": "submit", "action": "submit", "label": "Envoyer", "input": true }
  ] }
}'

# 2. Publier ce brouillon.
curl -sS -X POST "$API/forms/zztest-contact/publish" -H "$AUTH" \
  -H "Content-Type: application/json" -d '{ "draftId": "<data.draft.id>" }'
```

> Remplacez `votre-espace` par le sous-domaine de votre espace (saas), ou votre domaine en
> self-hosted. La clé ci-dessus est un exemple : créez votre clé dans l'administration (elle n'est
> affichée qu'une fois).

## Vérifier

Routes, gardes et cloisonnement dans les deux modes : `src/app/api/v1/write.test.ts` et
`src/lib/schema-code.test.ts`. Transactions, courses et RLS sur PostgreSQL réel :
`scripts/api-write-check.ts`, étape 6 de `sh scripts/saas-preuves-zztest.sh`.
