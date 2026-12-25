# Connecteur Twenty

Chaque soumission Trameforms peut être livrée, signée, à l'app Twenty « Trameforms »
(`apps/twenty`), qui crée ou complète les **Personnes**, **Entreprises** et **notes** selon un
mapping champ à champ, et liste formulaires et soumissions dans deux vues Twenty. L'app expose
aussi une **console** dans Twenty (menu latéral → Trameforms → Console) pour **créer, éditer,
publier, mapper et relancer** des formulaires via l'API d'écriture v1, la clé API restant côté
serveur (§ 3, « Console »).

```
navigateur ──► Trameforms (validation serveur, base) ──► outbox ──► POST /s/trameforms/submissions
                                                         (signée, rejouée)      app Twenty (vérifie, déduplique, rattache)
```

Aucune dépendance au Twenty SaaS : l'app s'installe sur un Twenty auto-hébergé (≥ 2.54.0, < 2.70.0).
Rien n'a été publié ni installé sur un Twenty réel : tout a été testé avec un Twenty simulé (voir
« Tests »).

## 1. Côté Trameforms

### Variables (serveur uniquement)

| Variable | Rôle |
|---|---|
| `TWENTY_WEBHOOK_URL` | Adresse de la route de l'app : `https://<twenty>/s/trameforms/submissions`. Vide : connecteur désactivé. https obligatoire (http accepté pour `localhost`). |
| `TWENTY_WEBHOOK_SECRET` | Secret de signature courant (32 octets aléatoires au moins, ex. `openssl rand -hex 32`). |
| `TWENTY_WEBHOOK_SECRET_PREVIOUS` | Ancien secret, uniquement pendant une rotation : les livraisons sont alors signées avec les deux. |

Elles figurent dans `.env.example`, `deploy/.env.example` et `deploy/compose.yaml` (vides par défaut).
Aucune n'est exposée au navigateur.

L'adresse résolue est soumise à la même règle que les webhooks n8n (`src/lib/webhook-url.ts`),
revérifiée à chaque envoi, sans suivre de redirection : en production, **ajouter l'hôte Twenty à
`WEBHOOK_ALLOWED_HOSTS`** (ex. `n8n.client.fr,crm.client.fr`), sinon les livraisons échouent avec
« Destination webhook non approuvée » et rien n'est transmis.

### Fonctionnement

- À l'enregistrement d'une soumission, une livraison est créée pour le webhook n8n du formulaire
  (inchangé) **et** une pour chaque connecteur activé : `Delivery.targetUrl = "connector:twenty"`.
  L'adresse et les secrets sont relus dans la configuration **à chaque tentative** : une rotation
  ou un changement d'adresse s'applique aussi aux livraisons en attente. Aucune migration de base.
- Premier envoi immédiat, puis reprises par l'outbox (`POST /api/outbox/run`, cron chaque minute) :
  délai croissant (1 min, 2 min, 4 min… plafonné à 6 h), 8 tentatives maximum, puis `FAILED`.
- Le corps est **identique à chaque tentative** (même `deliveryId`, même `idempotencyKey`) ; seule
  la signature, horodatée, change.
- `Delivery.lastError` ne contient que le code HTTP ou un message de configuration (jamais le corps
  de la réponse, jamais un secret).
- Si l'adresse est renseignée mais le secret absent, la livraison est créée et échoue avec
  « TWENTY_WEBHOOK_SECRET absent » : la soumission n'est pas perdue, elle repartira après correction.

Code : `src/lib/connectors/` (`types.ts` : interface `OutboundConnector`, `twenty.ts`, `signature.ts`,
`diagnostics.ts`), branchement dans `src/lib/outbox.ts` et la route de soumission.

### Diagnostic et reprise

Dans une instance self-hosted, **Administration → Connexions** (`/admin/connexions`) remplace les
commandes ci-dessous pour l'usage courant. La page n'affiche que l'origine de l'adresse, jamais
l'adresse complète ni un secret. Elle présente les compteurs, les dix derniers échecs et permet :

- de **tester la connexion** : la configuration et `WEBHOOK_ALLOWED_HOSTS` sont validés, puis une
  requête `HEAD` sans secret ni donnée est envoyée sans suivre les redirections. Une réponse HTTP,
  même 4xx ou 5xx, prouve que l'adresse est joignable depuis Trameforms. Elle ne prouve pas que
  l'app Twenty est installée, qu'une signature sera acceptée, qu'un mapping est valide ou qu'une
  vraie soumission sera traitée ;
- de **reprendre les livraisons abandonnées** (`FAILED` → `PENDING`) ;
- de **rejouer** une soumission précise ou une sélection. Une soumission inconnue du connecteur ou
  déjà en attente est ignorée avec une raison lisible.

Ces actions s'exécutent côté serveur avec la session administrateur : `OUTBOX_RUN_TOKEN` n'est
jamais envoyé au navigateur. Les commandes `curl` restent disponibles comme alternative
d'exploitation, notamment si l'administration est indisponible.

Avec le jeton du cron (`OUTBOX_RUN_TOKEN`) :

```bash
# État : configuration (sans secret, origine de l'adresse seulement), compteurs, 10 derniers échecs
curl -s https://<trameforms>/api/connectors/twenty -H "Authorization: Bearer $OUTBOX_RUN_TOKEN"

# Reprise des livraisons abandonnées (FAILED → PENDING, nouveau cycle de 8 tentatives)
curl -s -X POST https://<trameforms>/api/connectors/twenty -H "Authorization: Bearer $OUTBOX_RUN_TOKEN"

# Reprise ciblée de soumissions déjà livrées (100 au plus) : une NOUVELLE livraison par soumission
curl -s -X POST https://<trameforms>/api/connectors/twenty -H "Authorization: Bearer $OUTBOX_RUN_TOKEN" \
  -H "Content-Type: application/json" -d '{"submissionIds":["<id Trameforms>"]}'
# → {"replayed":[…],"skipped":[{"submissionId":"…","reason":"unknown|pending"}]}
```

Une reprise ne crée pas de doublon côté Twenty : l'app reconnaît la clé d'idempotence et réutilise
la soumission, la note (retrouvée par sa clé Trameforms) et les fiches déjà rattachées ; un seul
traitement à la fois travaille sur une soumission (§ 5), les livraisons simultanées reçoivent 409
et repassent.

- **Mapping invalide** : l'app répond 422 ; la livraison reste en échec, est rejouée automatiquement
  (elle passe dès que le mapping est corrigé), puis, une fois `FAILED`, se relance avec la première
  commande.
- **Soumission `PARTIAL`** (ambiguïté de rapprochement, clé absente) : la livraison est acquittée.
  Après correction dans Twenty (doublon fusionné, mapping complété), utiliser la **reprise ciblée**
  avec l'identifiant Trameforms de la soumission (champ « Identifiant Trameforms » de la fiche
  Soumission). La nouvelle livraison porte un autre `deliveryId` : l'app la traite comme une reprise
  explicite et complète la soumission. Une soumission `SYNCED` reste acquittée comme doublon.
- Refus `unknown` : la soumission n'a jamais été destinée au connecteur (connecteur activé après
  elle) ; `pending` : une livraison Twenty attend déjà.

## 2. Contrat `trameforms.submission.v1`

En-têtes :

| En-tête | Valeur |
|---|---|
| `Content-Type` | `application/json; charset=utf-8` |
| `X-Trameforms-Signature` | `t=<secondes Unix>,v1=<hex>` (deux `v1` pendant une rotation) |
| `Idempotency-Key` | clé d'idempotence de la soumission (stable) |
| `X-Trameforms-Delivery` | identifiant de la livraison (diagnostic) |
| `X-Trameforms-Event` | `submission.created` |

Corps (exemple complet : `apps/twenty/fixtures/submission-v1.zztest.json`, données `ZZTEST`) :

```json
{
  "schema": "trameforms.submission.v1",
  "event": "submission.created",
  "deliveryId": "…",
  "idempotencyKey": "…",
  "occurredAt": "2026-12-02T22:00:00.000Z",
  "source": { "instance": "https://formulaires.zztest.example" },
  "form": { "id": "…", "slug": "contact-zztest", "title": "Contact ZZTEST", "version": 2 },
  "submission": { "id": "…", "submittedAt": "2026-12-02T22:00:00.000Z", "data": { "email": "…" } },
  "fields": [{ "key": "email", "label": "E-mail", "type": "email" }]
  ,"crm": { "mapping": { "version": 1 }, "revision": 4, "source": "trameforms" }
}
```

- `submission.data` : réponses validées côté serveur, clés des composants Formio (clés `q<n>_…`
  pour un formulaire importé de Jotform), URLs définitives des pièces jointes.
- `fields` : clé, libellé et type des champs saisis (la note Twenty affiche les libellés).
- `crm` (facultatif, contrat v1.1 additif) : mapping validé dans l’admin Trameforms et sa révision.
  Le nom de schéma reste `trameforms.submission.v1`. L’app choisit le mapping du payload signé,
  puis celui de la fiche Formulaire, puis le mapping par défaut. Le réglage
  `TRAMEFORMS_ACCEPT_PAYLOAD_MAPPING` permet de désactiver le premier niveau.
- Évolution : un ajout de champ facultatif reste en v1 ; tout changement incompatible crée
  `trameforms.submission.v2`. L'app refuse (422) un schéma qu'elle ne connaît pas.

### Signature

```
v1 = HMAC-SHA256(secret, "<t>.<corps brut>")   en hexadécimal minuscule
```

Le récepteur vérifie sur le **corps brut** (jamais sur un JSON réanalysé), refuse un horodatage
hors de sa fenêtre (300 s par défaut, réglable de 60 à 900 s), compare en temps constant, et accepte
la requête si l'un de ses secrets (courant ou précédent) produit l'un des `v1`.

Vecteur de test commun (vérifié par `src/lib/connectors/signature.test.ts` et
`apps/twenty/src/__tests__/signature.test.ts`) :

| | |
|---|---|
| secret | `zztest-secret-trameforms-vecteur-commun` |
| t | `1796256000` |
| corps | `{"schema":"trameforms.submission.v1","idempotencyKey":"zztest-0001"}` |
| v1 | `ebae4009d117938ace4d01d859309c8dfac0672d4a00088aabca5245e9ad6fbb` |

### Réponses de l'app

| Code | Sens | Reprise par Trameforms |
|---|---|---|
| 200 | traitée (`status` : `SYNCED` ou `PARTIAL`) ou doublon (`duplicate: true`) | non (reprise ciblée pour un `PARTIAL`) |
| 400 | corps brut indisponible, JSON ou enveloppe invalide, clé d'idempotence incohérente | oui (jusqu'à abandon) |
| 401 | signature absente, malformée, erronée ou hors fenêtre | oui (utile après correction d'une rotation) |
| 409 | la même soumission est en cours de traitement (verrou détenu par une autre livraison) | oui |
| 413 | corps > 1 Mo | oui |
| 422 | schéma ou événement inconnu ; mapping invalide (`invalid_mapping`, soumission conservée en `ERROR`) | oui |
| 502 | écriture Twenty en échec (statut `ERROR`, reprise sans doublon) | oui |
| 503 | secret non configuré dans l'app | oui |

### Requête `crm.describe` (lecture seule)

L'admin Trameforms interroge l'app Twenty pour connaître les champs qu'un formulaire est autorisé à
remplir (Personne, Entreprise). Même signature et même fenêtre anti-rejeu que les livraisons,
**aucune écriture**. C'est la liste que l'éditeur de mapping propose, jamais un catalogue codé en dur.

| En-tête | Valeur |
|---|---|
| `X-Trameforms-Event` | `crm.describe` |

Corps : `{"schema":"trameforms.submission.v1","event":"crm.describe"}`. Réponse `200` :

```json
{
  "ok": true,
  "appVersion": "2.54.0",
  "capabilities": ["crm-mapping-in-payload", "describe"],
  "catalog": {
    "person": [{ "path": "name.firstName", "label": "Prénom", "type": "text" }],
    "company": [{ "path": "name", "label": "Nom de l'Entreprise", "type": "text" }]
  }
}
```

`catalog` ne contient que des champs autorisés (`isAllowedTargetPath` : jamais un champ système ni une
relation — `id`, `createdAt`, `companyId`…). Une app trop ancienne répond `422 unsupported_event` :
l'admin affiche « mettez à jour l'app Trameforms dans Twenty ».

## 3. App Twenty (`apps/twenty`)

Contenu :

- objets **Formulaire Trameforms** (`trameformsForm` : titre, identifiant Trameforms unique, slug,
  dernière version, dernière soumission, **mapping**) et **Soumission Trameforms**
  (`trameformsSubmission` : clé d'idempotence unique, identifiant Trameforms, livraison, statut,
  dates, version du formulaire, version du contrat, réponses, rapport, note créée) ;
- objet **Traitement Trameforms** (`trameformsProcessingRun`) : une fiche par traitement effectif
  d'une soumission. Sa **clé de verrou** (`claimKey`, unique) vaut la clé d'idempotence pendant le
  traitement : c'est le mécanisme qui garantit qu'un seul traitement à la fois travaille sur une
  soumission (voir « Prise de traitement »). Ensuite la fiche reste comme journal (livraison, dates,
  résultat), sans aucune donnée personnelle ;
- champ **Clé Trameforms** (`trameformsKey`, unique) ajouté à l'objet standard **Note** : identifie
  la note créée pour une soumission, quel que soit l'état de la fiche Soumission ;
- relations Soumission → Formulaire, Soumission → Personne, Soumission → Entreprise (et onglets
  « Soumissions Trameforms » sur les fiches Personne et Entreprise) ;
- vues « Formulaires Trameforms » et « Soumissions Trameforms » (plus récentes d'abord), dossier
  « Trameforms » dans le menu latéral (l'objet Traitement n'y figure pas : il se trouve dans la
  liste des objets, pour le diagnostic) ;
- logic function `receive-trameforms-submission`, route publique `POST /s/trameforms/submissions`
  (`isAuthRequired: false` : l'authenticité repose sur la signature) ;
- logic function `trameforms-console-api`, route **authentifiée** `POST /s/trameforms/api`
  (`isAuthRequired: true`) : relais des actions de la console vers l'API v1 (§ « Console ») ;
- page « Trameforms console » (page layout autonome + widget composant front) et entrée « Console »
  du dossier « Trameforms » ; commande de palette « Open Trameforms forms » ;
- rôle des fonctions : lecture et écriture, **aucune suppression**.

### Installation (Twenty auto-hébergé, local d'abord)

Prérequis : Node 24+, Corepack.

```bash
cd apps/twenty
corepack yarn install --immutable
corepack yarn typecheck && corepack yarn test
corepack yarn twenty app build          # construit sans rien envoyer
# Puis, sur un Twenty LOCAL de recette uniquement :
corepack yarn twenty auth login --url http://localhost:2020 --name local
corepack yarn twenty -r local app plan   # aperçu des changements de métadonnées
corepack yarn twenty -r local app apply  # construit, montre l'aperçu, puis synchronise
```

SDK et CLI alignés sur 2.54.0. Sous Windows, si le serveur refuse le manifeste pour des « \ » dans
les chemins, appliquer le contournement `posix-paths.cjs` décrit dans
`H-box-twenty-migrate/spikes/twenty-app`. Une installation en production se fait à la main, après
validation du projet ; ne jamais utiliser `app uninstall` (il supprime les objets et leurs données).

### Réglages de l'app (Réglages > Apps > Trameforms)

| Réglage | Rôle |
|---|---|
| `TRAMEFORMS_WEBHOOK_SECRET` (secret, requis) | même valeur que `TWENTY_WEBHOOK_SECRET` côté Trameforms |
| `TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS` (secret) | ancien secret pendant une rotation |
| `TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS` | fenêtre anti-rejeu (60 à 900, 300 par défaut) |
| `TRAMEFORMS_DEFAULT_MAPPING` (JSON) | mapping des formulaires sans mapping propre ; vide : soumissions enregistrées sans toucher aux Personnes ni Entreprises |
| `TRAMEFORMS_API_URL` | URL de base de l'instance Trameforms que la console écrit (ex. `https://forms.client.fr`) ; https obligatoire (http accepté pour `localhost` uniquement), sans chemin. Vide : console désactivée (503 `console_not_configured`). |
| `TRAMEFORMS_API_KEY` (secret) | clé API v1 créée dans l'administration Trameforms, avec les portées `forms:read`, `forms:write`, `forms:publish`, `submissions:read`, `deliveries:retry`. **Jamais envoyée au navigateur** : elle n'existe qu'au runtime de la logic function. |

### Console : créer, éditer visuellement, publier depuis Twenty

La console (menu latéral → **Trameforms** → **Console**, ou commande de palette « Open Trameforms
forms » pour la liste des formulaires) permet de faire depuis Twenty, sans ouvrir l'admin
Trameforms et **sans JSON brut dans le parcours normal** : lister les formulaires (tous états),
**créer** un formulaire (titre, slug facultatif), le **renommer**, construire le **brouillon
visuellement** (onglet **Éditeur** : palette, glisser-déposer, réglages), régler les
**correspondances CRM** (onglet **Correspondances** : une ligne par question, liste déroulante du
champ Twenty cible), **enregistrer**, **publier** (confirmée), **dépublier**, **restaurer**, voir
les **soumissions** et **relancer** les transmissions en échec.

L'onglet **Éditeur** réutilise le modèle pur de l'éditeur visuel du plugin Timon (tâche ca047e80),
porté en TypeScript dans `apps/twenty/src/lib/form-editor/` : palette de 19 types, ajout au clic
ou au glisser, réordonnancement (glisser ou boutons Monter/Descendre), dupliquer, supprimer
(avec avertissement si du code ou des règles avancées dépendent du champ), annuler/rétablir,
panneau de réglages (libellé, aide, obligatoire, options, condition simple). **Aucune perte** :
les composants, propriétés et règles que l'éditeur ne comprend pas sont conservés à l'identique
(par référence) et signalés « à modifier dans Trameforms » ; un test d'aller-retour le garantit
(`src/__tests__/form-editor.test.ts`). **Toute action a un équivalent clavier** : le glisser n'est
qu'un complément. Geste natif à la vraie souris : **NON PROUVÉ** à ce jour (voir § 8 « Limites
connues »).

La palette propose aussi les **widgets actifs de la bibliothèque** de l'espace (voir
`docs/widgets/bibliotheque.md`), avec leur nom, leur icône et leurs paramètres en champs visuels. Un
widget limité à une seule fois n'est plus proposé une fois posé ; un widget désactivé reste réglable là
où il est, avec un avertissement. Une vignette remplace l'aperçu : le code d'un widget ne s'exécute
jamais dans Twenty. Une instance Trameforms plus ancienne n'en liste pas : l'éditeur fonctionne alors
sans ce groupe.

L'onglet **Correspondances** s'appuie sur le module pur partagé `src/lib/mapping-editor.ts` :
propositions automatiques, clé de rapprochement, règle « si la fiche existe », note, règles
`kept` conservées et affichées. **Limite affichée dans l'interface** : les champs personnalisés
du CRM ne sont pas découverts automatiquement (catalogue fixe des champs standards, complété des
champs personnalisés déjà présents dans le mapping enregistré).

**Ni perte ni publication à côté** (défauts corrigés le 27/12/2026, tests composant
`src/__tests__/console-view.test.tsx` et `form-editor-tab.test.tsx`, jsdom) :

- **Enregistrement reconnu** : après un « Enregistrer le brouillon » réussi, l'éditeur accuse
  réception (action `saved` du reducer, avec le schéma envoyé et celui relu) et n'affiche plus
  « Modifications non enregistrées ». Ce qui a été tapé **pendant** l'appel reste non enregistré
  et n'est pas écrasé ; un échec laisse tout en l'état et affiche l'erreur. Un enregistrement ne
  recharge jamais l'éditeur depuis le serveur (plus de `versionKey` muet) : seul le parent
  demande un rechargement (`reloadToken`), après publication, dépublication ou restauration.
- **Publier = enregistrer d'abord** : le bouton Publier est lié à l'état de l'éditeur. Avec des
  changements non affichés nulle part ailleurs, il **enregistre d'abord** puis publie **ce**
  brouillon (y compris quand aucun brouillon n'était ouvert : la sauvegarde en crée un) ; si
  l'enregistrement échoue, **rien n'est publié**. La confirmation l'annonce (« Vos modifications
  non enregistrées seront enregistrées d'abord »).
- **Changer d'onglet ne démonte rien** : les onglets Éditeur et Correspondances restent montés
  (masqués), leur état survive aux allers-retours. Toute action qui jetterait du travail non
  enregistré — « Retour aux formulaires », ouvrir un autre formulaire, dépublier, restaurer —
  **demande confirmation en nommant la perte** (éditeur, correspondances, ou les deux). Les
  actions sans rapport (renommer, relancer une transmission, enregistrer les correspondances) ne
  rechargent pas le formulaire et ne ramènent pas à l'onglet Éditeur.
- **Dépôt en fin de liste** : déposer un champ dans la zone de fin (ou le déplacer là) le place
  **avant** le bouton d'envoi qui clôt la liste, jamais après (`endIndex` borne l'ajout et le
  déplacement dans `src/lib/form-editor/editor.ts` ; le bouton Descendre se désactive en
  conséquence). Côté plugin Timon (`apps/timon/src/model/editor.js` + `lib/client.js` reconstruit),
  le même correctif reste **à faire** : la tâche parallèle a7f053dc modifiait apps/timon et
  n'était pas dans la base de celle-ci.

Architecture (la clé reste côté serveur) :

```
composant front (navigateur Twenty) ──POST /s/trameforms/api──► logic function (serveur Twenty)
   jeton Twenty de l'utilisateur        { action, …paramètres }     + Authorization: Bearer <clé API>
                                                                                  │
                                                                          API v1 Trameforms
```

- La route `POST /s/trameforms/api` est déclarée `isAuthRequired: true` : Twenty refuse tout appel
  sans jeton de membre de l'espace **avant** d'invoquer la function. Le composant front passe par
  **`RestApiClient`** (`twenty-client-sdk/rest`, module `src/lib/console-client.ts`) qui résout
  l'adresse **absolue** de la route (`/s/…` → `${TWENTY_API_URL}/s/…`) — une adresse relative
  échoue dans le bac à sable du composant front (« Failed to parse URL », défaut bloquant corrigé
  le 23/12/2026, couvert par `src/__tests__/console-client.test.ts` qui échoue avec l'ancien
  code) —, pose les en-têtes JSON/Authorization et renouvelle le jeton sur un 401. Le jeton
  vient de l'hôte (`requestAccessTokenRefresh`, API hôte du SDK `twenty-sdk/front-component`) :
  un en-tête n'étant pas posé automatiquement par le navigateur (contrairement à un cookie), il
  n'y a pas de CSRF.
- Le corps `{ "action": "…", … }` est filtré par une **allowlist stricte** (`src/lib/console-actions.ts`) :
  `forms.list`, `forms.create`, `forms.rename`, `draft.get`, `draft.save`, `forms.publish`,
  `forms.unpublish`, `forms.restore`, `mapping.get`, `mapping.set`, `submissions.list`,
  `deliveries.list`, `deliveries.retry`. Toute autre action est refusée (400 `unknown_action`) :
  la route n'est jamais un proxy ouvert.
- L'URL de base et la clé ne viennent **que des réglages de l'app**, jamais de la requête. Le slug
  et les identifiants sont validés (motifs stricts, sans caractère de chemin) avant interpolation
  dans l'URL ; le corps sortant est plafonné (413 `params_too_large` au-delà de ~1 Mo, comme l'API).
- Les erreurs portent un **code stable** (`slug_taken`, `stale_draft`, `empty_form`,
  `code_not_allowed`…) que la console traduit ; les journaux ne contiennent ni clé ni données
  saisies. Chaque écriture est tracée côté Trameforms dans le journal d'audit (acteur `api_key`,
  préfixe de la clé seulement) — voir `docs/api-v1.md`.
- **Édition avancée** : ce que l'éditeur visuel ne sait pas modifier (code, logique Formio,
  conditions avancées, mise en forme riche, composants inconnus) est **conservé tel quel** et
  signalé ; il se modifie dans l'**admin Trameforms**, qui reste l'éditeur avancé, comme décidé.
  Aucun code d'un schéma n'est créé ni exécuté depuis la console.

### Multilingue (français, anglais)

Décision du 23/12/2026 : au minimum français et anglais, aucun texte d'interface en dur. Le SDK
Twenty 2.54 impose l'**anglais comme langue source** : les libellés du manifeste (objets, champs,
vues, pages, onglets, widgets, commandes, menus) et les chaînes des composants front (`t()`,
`msg()`, `<Trans>`) sont rédigés en anglais dans le code ; les traductions vivent dans
`apps/twenty/locales/` (`en.json` source, `fr-FR.json` français — la locale supportée est `fr-FR`,
pas `fr`). Après toute modification de chaîne :

```bash
cd apps/twenty
corepack yarn twenty app translations extract --locale fr-FR   # rafraîchit en.json et fr-FR.json
# remplir les nouvelles traductions françaises dans locales/fr-FR.json, puis :
corepack yarn twenty app build                                 # compile les catalogues
```

La langue affichée suit la locale de l'utilisateur Twenty. **Ce que le SDK ne permet pas de
traduire** (rédigé en anglais, langue source, à connaître) : les libellés et descriptions des
**variables d'application** (réglages), les libellés des **options SELECT** (statuts, résultats),
les `name`/`description` des **logic functions**, **front components** et du **rôle**, et les
messages d'erreur renvoyés bruts par le serveur. Les catalogues sont la structure prête pour
d'autres langues : `twenty app translations extract --locale <locale>` (de-DE, es-ES…) crée le
catalogue cible à remplir.

### Rotation du secret (sans perte ni refus)

1. Générer le nouveau secret.
2. **Twenty** : `TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS` = ancien secret, `TRAMEFORMS_WEBHOOK_SECRET` =
   nouveau. L'app accepte désormais les deux.
3. **Trameforms** : `TWENTY_WEBHOOK_SECRET` = nouveau (facultatif : `TWENTY_WEBHOOK_SECRET_PREVIOUS`
   = ancien le temps du redémarrage), redémarrer l'app.
4. Vérifier `GET /api/connectors/twenty` (aucun échec récent `HTTP 401`).
5. Vider `TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS` (Twenty) et `TWENTY_WEBHOOK_SECRET_PREVIOUS` (Trameforms).

En cas de 401 pendant l'opération, les livraisons restent en attente et repartent seules ; celles
passées `FAILED` se relancent avec `POST /api/connectors/twenty`.

## 4. Mapping champ à champ

Saisi en JSON dans le champ **Mapping vers le CRM** de la fiche Formulaire (prioritaire), sinon
dans le réglage `TRAMEFORMS_DEFAULT_MAPPING`. Exemple complet :
`apps/twenty/fixtures/mapping.zztest.json`.

```json
{
  "version": 1,
  "person": {
    "matchBy": "emails.primaryEmail",
    "fields": {
      "emails.primaryEmail": { "from": "email", "transform": "lowercase" },
      "name.firstName": { "from": "prenom" },
      "name.lastName": { "from": "nom" },
      "phones.primaryPhoneNumber": { "from": "telephone" },
      "jobTitle": { "from": "fonction", "overwrite": "always" }
    }
  },
  "company": {
    "matchBy": "name",
    "linkPerson": true,
    "fields": {
      "name": { "from": "societe" },
      "domainName.primaryLinkUrl": { "from": "site", "transform": "url", "overwrite": "never" }
    }
  },
  "note": { "enabled": true, "title": "Formulaire « {form.title} »" }
}
```

- **Cible** : chemin du champ Twenty, simple (`jobTitle`, champ personnalisé) ou sous-champ d'un
  composite (`name.firstName`, `emails.primaryEmail`, `phones.primaryPhoneNumber`,
  `domainName.primaryLinkUrl`…). Interdits : champs système (`id`, `createdAt`…) et relations
  (`…Id`).
- **`from`** : clé de la réponse dans `submission.data` (chemin pointé accepté pour une donnée
  imbriquée). Une liste devient « a, b » ; un booléen « oui » / « non ».
- **`transform`** : `trim` (toujours appliqué), `lowercase`, `uppercase`, `url` (ajoute `https://`).
- **`matchBy`** (obligatoire, doit être un des champs cibles) : clé explicite de rapprochement.
  Sans valeur pour cette clé, aucune fiche n'est créée ni modifiée ; plusieurs fiches pour la même
  valeur : rien n'est écrit (ambiguïté), statut `PARTIAL`.
- **`overwrite`** sur une fiche existante : `ifEmpty` (défaut, ne remplit que les champs vides),
  `never` (écrit seulement à la création), `always` (remplace). Les composites sont envoyés
  complets, fusionnés avec l'existant : un sous-champ non mappé (ex. `additionalEmails`) n'est
  jamais effacé.
- **`linkPerson`** : rattache la Personne à l'Entreprise seulement si elle n'a pas déjà une
  entreprise (un rattachement existant est conservé).
- **`note`** : une note par soumission (libellés et réponses), liée à la Personne et à
  l'Entreprise ; retrouvée par sa « Clé Trameforms » unique lors d'une reprise, jamais réécrite ;
  `title` accepte `{form.title}`, `{form.slug}`, `{submission.id}`, `{submission.submittedAt}`.
- Mapping invalide : la soumission est conservée en `ERROR` avec la liste des erreurs dans le
  rapport, rien n'est écrit dans le CRM, et l'app répond 422 pour que Trameforms rejoue la livraison
  après correction (voir « Diagnostic et reprise »).

Le **rapport de rattachement** de chaque soumission indique, pour la Personne, l'Entreprise et la
note, l'action (`created`, `updated`, `unchanged`, `skipped` + raison), les champs écrits et les
champs conservés — jamais les valeurs saisies.

## 5. Fiabilité

### Un seul traitement à la fois : prise de traitement

Deux livraisons de la même soumission peuvent arriver en même temps (cron de l'outbox et reprise
manuelle, rejeu, deux opérateurs). Sans précaution, les deux cherchent la Personne, ne la
trouvent pas, et la créent chacune : doublon. L'app prend donc un **verrou atomique** avant
d'écrire :

1. elle crée une fiche **Traitement Trameforms** dont la clé de verrou (`claimKey`) est la clé
   d'idempotence de la soumission ;
2. ce champ est **unique** dans Twenty : la contrainte d'unicité de la base ne laisse passer qu'une
   création. Les livraisons concurrentes butent dessus, relisent la fiche existante et répondent
   **409** (`in_progress`) sans rien écrire ; Trameforms les rejouera plus tard ;
3. la livraison qui a gagné traite, puis **libère** le verrou en suffixant la clé (`<clé>#<aléatoire>`) :
   la clé redevient libre pour la suite, et la fiche reste comme journal (livraison, dates, résultat) ;
4. si un traitement meurt sans libérer (fonction coupée, Twenty indisponible à la fin), la fiche
   reste verrouillée. Passé un **bail de 2 minutes** (la route est coupée à 30 s), la livraison
   suivante considère la prise abandonnée : elle la suffixe (résultat « Abandonné »), puis retente
   la création — un seul repreneur gagne, par la même unicité.

L'atomicité repose sur la contrainte d'unicité de Twenty, pas sur un délai : ni l'horodatage de
réception ni un délai d'attente ne ferment la course entre deux livraisons.

Même logique pour la **note** : elle porte la clé d'idempotence (champ unique **Clé Trameforms** de
l'objet Note). L'app la recherche par cette clé avant de la créer et relit la note existante si la
création est refusée. Une reprise retrouve donc toujours la note déjà créée, même quand la fiche
Soumission n'a pas pu enregistrer son identifiant (`noteId`), même si la réponse de création s'est
perdue. Une note existante n'est jamais réécrite ; seuls les rattachements manquants sont ajoutés.

**Diagnostiquer un 409 qui dure** : ouvrir l'objet « Traitements Trameforms », chercher la clé
d'idempotence de la soumission (champ « Clé d'idempotence » de la fiche Soumission). Une fiche
sans « Terminé le » et datée de moins de 2 minutes = traitement en cours, attendre. Une fiche sans
« Terminé le » plus ancienne = prise abandonnée : la prochaine livraison la reprend toute seule.
Une fiche « Abandonnée » ou avec un résultat = traitement terminé. **Ne pas supprimer de fiche de
Traitement** : une fiche supprimée pendant le traitement retire le verrou (par sécurité, l'app
refuse alors de traiter une soumission « Reçue » de moins de 2 minutes) ; une fiche verrouillée
mise à la corbeille garde sa clé prise et bloque la soumission (l'app répond 502, journal
« prise de traitement impossible ») : la restaurer, ou la supprimer définitivement.

### Situations

| Situation | Comportement |
|---|---|
| Twenty indisponible | Trameforms rejoue (8 tentatives, délai croissant), puis reprise manuelle |
| Livraison répétée (retry après une réponse perdue) | Twenty reconnaît la clé d'idempotence : 200 `duplicate`, aucune écriture, aucun verrou pris |
| Requête capturée et rejouée | refusée hors fenêtre (401) ; dans la fenêtre, idempotente |
| Deux livraisons simultanées (nouvelle soumission ou reprise d'une `PARTIAL`) | un seul passe (création atomique du verrou), l'autre reçoit 409 et repasse plus tard : une seule Personne, une seule Entreprise, une seule note |
| Traitement tué en cours de route | `RECEIVED` + verrou non libéré : 409 pendant le bail (2 min), puis reprise automatique, la prise abandonnée est marquée « Abandonnée » |
| Échec Twenty en cours de traitement | `ERROR` + 502 ; la reprise retrouve la soumission et la note par leurs clés, ne crée que les liens manquants |
| Note créée mais identifiant non enregistré sur la soumission | la reprise retrouve la note par sa clé Trameforms : une seule note, ses deux liens |
| Mapping invalide | `ERROR` + 422 : livraison non acquittée, rejouée ; passe dès le mapping corrigé, sans doublon |
| Soumission `PARTIAL` | même livraison rejouée : doublon (aucune écriture) ; reprise ciblée (nouvelle livraison) : retraitement, note et fiches réutilisées |

## 6. Tests

- Trameforms : `npm test` — `src/lib/connectors/signature.test.ts` (vecteur commun, signature
  erronée, rejouée, rotation), `src/lib/connectors/twenty.test.ts` (configuration, payload v1,
  livraison répétée, reprise, configuration incomplète sans fuite de secret, abandon, refus 422
  puis remise en file, hôte hors `WEBHOOK_ALLOWED_HOSTS`, reprise ciblée).
- App Twenty : `cd apps/twenty && corepack yarn test` — Twenty simulé en mémoire
  (`src/__tests__/fake-twenty.ts` : contraintes d'unicité de l'app et index uniques note →
  Personne / Entreprise de Twenty, écritures en échec ou sans réponse, écriture concurrente
  simulée) : signature erronée / modifiée / rejouée / absente, corps brut indisponible, rotation,
  livraison répétée et concurrente, règles d'écrasement, ambiguïté, mapping invalide (422) puis
  correction et reprise jusqu'à `SYNCED`, `PARTIAL` rejoué après résolution de l'ambiguïté, échec
  Twenty puis reprise sans doublon. Verrou de traitement : traitement en cours (409 sans écriture),
  cinq livraisons simultanées d'une nouvelle soumission (un seul traitement), deux reprises
  concurrentes d'une soumission `PARTIAL` (`Promise.all` : un seul passe, une seule Personne, une
  seule Entreprise, une seule note), verrou non libéré (409 pendant le bail, puis reprise et
  marquage « Abandonné »), traitement abandonné repris après le bail. Note : échec de
  l'enregistrement du `noteId` puis reprise (une seule note et ses deux liens), note créée mais
  réponse perdue, note créée entre la recherche et l'écriture (conflit d'unicité, note réutilisée).
  Vérifié par mutation : les tests « Verrou » échouent tous si le simulateur n'applique plus la
  contrainte d'unicité du verrou (5 tests), les tests « Note » échouent tous si la note n'est plus
  créée avec sa clé Trameforms (6 tests avec les tests préexistants).
- Console (`src/__tests__/console-api.test.ts`, 16 tests) : réglages exigés (https ou http local,
  sans chemin, clé non `[REDACTED]`), 503 sans configuration, allowlist (action inconnue, corps
  invalide refusés sans appel sortant), en-tête `Authorization` portant la clé (jamais dans l'URL
  ni le corps), refus des slugs et identifiants à caractères de chemin (injection), validation
  titre/schéma/draftId/mapping, plafond de corps, routes et corps sortants de chaque action,
  relais du statut et du corps d'un refus v1, 502 instance injoignable ou réponse non JSON,
  aucun secret ni donnée saisie dans les journaux.
- Console, tests composant jsdom (`src/__tests__/console-view.test.tsx`, 12 tests ;
  `src/__tests__/form-editor-tab.test.tsx`, 8 tests ; harnais `src/__tests__/harness.tsx`) :
  accusé d'enregistrement (succès, frappe pendant l'appel, échec), publication qui enregistre
  d'abord puis publie le brouillon enregistré (brouillon existant ou créé, échec = pas de
  publication), survie aux changements d'onglet, confirmation nommant la perte avant « Retour aux
  formulaires » / dépublication, renommage et relance sans perte ni changement d'onglet, dépôt en
  fin de liste avant le bouton d'envoi. Ces tests échouaient avant les correctifs du 27/12/2026.

## 7. Données personnelles (RGPD)

Activer le connecteur **copie** les réponses des répondants dans un second système. Le client
(responsable du traitement) l'encadre avant toute activation ; H-Box ou l'opérateur ne fait que le
paramétrage.

### Ce qui est copié dans Twenty

| Copie | Emplacement Twenty | Contenu |
|---|---|---|
| Réponses brutes | fiche **Soumission Trameforms**, champ « Réponses » (`data`) | toutes les réponses de la soumission, URLs de pièces jointes comprises (les fichiers restent dans Trameforms) |
| Note | objet **Note** rattaché à la Personne / l'Entreprise | libellés et réponses en clair ; sa « Clé Trameforms » est la clé d'idempotence de la soumission (identifiant technique aléatoire, qui relie la note à sa soumission) |
| Fiches CRM | **Personnes**, **Entreprises** | seuls les champs du mapping |
| Rapport | fiche Soumission, champ « Rapport de rattachement » | chemins de champs et actions, jamais de valeur |
| Journal des traitements | fiches **Traitement Trameforms** (une par traitement) | clé d'idempotence, identifiant de livraison, dates, résultat : aucune réponse, aucun identifiant du répondant |

Trameforms garde de son côté la soumission et la livraison (`lastError` = code HTTP seulement).

### Information des répondants (à prévoir avant activation)

La notice affichée sur le formulaire (paragraphe 13.1 de `docs/adr/0001-multi-tenant-saas.md` ;
politique de confidentialité du client en `self-hosted`) doit mentionner, rédigé par le client :

- la finalité CRM (suivi de la demande, relation commerciale…) et la base légale retenue ;
- le **destinataire** : l'outil CRM du client (Twenty), et l'hébergeur de cette instance ;
- la création ou la mise à jour d'une fiche contact / entreprise à partir des réponses ;
- la **durée de conservation dans le CRM** (ci-dessous) et la manière d'exercer ses droits.

Trameforms ne fournit aucun texte juridique : la formulation est du ressort du client.

### Durée de conservation et purge des copies Twenty

L'app n'a **aucun droit de suppression** (rôle des fonctions) et ne purge rien d'elle-même : la
durée est fixée par le client et appliquée dans Twenty par un administrateur.

- **Proposition par défaut**, à valider par le client : fiches Soumission, notes et fiches
  Traitement Trameforms conservées **12 mois** après la soumission (au plus la durée de
  conservation côté Trameforms, paragraphe 13 de l'ADR) ; Personnes et Entreprises suivent la
  politique CRM du client.
- **Procédure périodique** (mensuelle) : dans la vue « Soumissions Trameforms », filtrer « Envoyée
  le » antérieure à la date limite ; pour chaque fiche, supprimer la note liée (son identifiant est
  dans « Note créée » ; la note figure aussi sur la Personne ou l'Entreprise rattachée, et se
  retrouve par sa « Clé Trameforms »), puis supprimer les fiches Soumission et, dans l'objet
  « Traitements Trameforms », les fiches de même clé d'idempotence ; vider ensuite la corbeille de
  Twenty (suppression définitive), sinon les données restent restaurables. Ne purger que des
  soumissions sans livraison en attente ni en cours (voir ci-dessous).
- Les sauvegardes de Twenty suivent leur propre rotation : la suppression y devient effective à
  leur expiration.
- Purger côté Trameforms ne purge pas Twenty, et inversement : appliquer les deux.

### Accès et effacement pour une personne

1. **Trouver** : rechercher la Personne dans Twenty (e-mail, clé de rapprochement du mapping) ; son
   onglet « Soumissions Trameforms » liste ses soumissions, ses notes sont dans l'onglet Notes. Une
   soumission non rattachée (clé absente, ambiguïté) n'apparaît pas sur la fiche : la retrouver
   dans la vue « Soumissions Trameforms » (statut « Partielle » ou « En erreur », date), ou partir
   de la soumission côté Trameforms et chercher son « Identifiant Trameforms ».
2. **Exporter** (droit d'accès) : export de la fiche Personne, des fiches Soumission et des notes
   depuis Twenty, plus l'export côté Trameforms (paragraphe 13.2 de l'ADR).
3. **Effacer** : supprimer les notes, les fiches Soumission et les fiches Traitement de la même
   clé d'idempotence, puis la Personne si aucune autre base légale ne justifie de la garder ;
   vider la corbeille. Effacer aussi côté Trameforms, sinon une **reprise** ou une livraison encore
   en attente recréerait les données : vérifier sur la page de la soumission dans l'admin
   (`/admin`, tableau des livraisons) qu'aucune livraison n'est « en attente » avant d'effacer dans
   Twenty, et ne jamais demander de reprise pour une soumission effacée.
4. Consigner la demande dans le registre du client (date, périmètre, systèmes traités).

## 8. Limites connues

- **Console non vérifiée contre un serveur Twenty réel** (aucune installation autorisée) : le
  pattern « composant front → `RestApiClient` (jeton hôte `requestAccessTokenRefresh`) → route
  `isAuthRequired: true` » repose sur les types publics du SDK 2.54 et sur l'étude de faisabilité
  du 23/12/2026 (banc d'essai du vrai moteur d'affichage 2.54, événements simulés), mais n'a pas
  été exécuté contre un Twenty vivant. **Le glisser-déposer à la vraie souris est NON PROUVÉ** :
  l'étude a validé ajout, réordonnancement et correspondance avec des `DragEvent` simulés dans le
  vrai moteur 2.54 ; le geste natif reste à essayer. **Procédure d'essai** (Twenty
  local de recette, données ZZTEST, avec son accord sur l'installation) : ouvrir la page Console,
  créer un formulaire « ZZTEST », dans l'onglet Éditeur glisser 3 champs de la palette vers la
  liste, les réordonner à la souris, ouvrir les réglages d'un champ, enregistrer le brouillon,
  publier (confirmation), puis dans l'onglet Correspondances glisser une pastille de champ CRM sur
  une ligne de question et enregistrer. Tout doit aussi fonctionner **uniquement au clavier**
  (clics palette, boutons Monter/Descendre, listes déroulantes) — c'est le repli prévu si le
  geste natif échoue. Captures claires et sombres, FR et EN, à joindre à la recette.
- L'onglet Correspondances n'affiche pas l'aperçu ZZTEST (réservé à l'admin) ; les champs
  personnalisés du CRM n'y sont pas découverts automatiquement (averti dans l'interface).
- La console agit avec les portées de **une** clé API d'espace : toute personne qui ouvre la
  console dans Twenty écrit dans l'espace Trameforms de cette clé, tracé au journal d'audit sous
  le préfixe de la clé (pas sous son nom). Réserver l'installation de l'app aux administrateurs.
- Multilingue : voir § 3 « Multilingue » pour ce que le SDK ne traduit pas (variables
  d'application, options SELECT, descriptions de functions, messages serveur bruts). Les messages
  du module partagé `mapping-editor.ts` sont des **codes** résolus par chaque hôte : `tMappingFr`
  côté admin (français), adaptateur `src/console/mapping-i18n.ts` + catalogues côté app Twenty.

- Non vérifié contre un serveur Twenty réel : la présence de `rawBody` sur la route (documentée par
  Twenty comme « `undefined` quand le runtime ne l'a pas conservé ») et l'acceptation de
  `bodyV2: { markdown }` à la création d'une note sont à confirmer sur un Twenty local de recette
  avant toute installation. Sans `rawBody`, l'app refuse (400 `raw_body_unavailable`) plutôt que de
  vérifier sur un JSON réanalysé.
- Le verrou de traitement et l'unicité de la note reposent sur les **index uniques** que Twenty
  crée pour un champ `isUnique` (`claimKey`, `trameformsKey`, comme `idempotencyKey` et `formKey`
  depuis l'origine). L'app ne dépend pas du code HTTP exact d'un doublon (elle relit la fiche après
  l'échec), mais la recette sur un Twenty local doit le vérifier : deux livraisons simultanées
  (un seul 200, un 409), et une seule note après échec de l'enregistrement du `noteId`.
- L'app n'a pas le droit de supprimer : les fiches **Traitement** s'accumulent (une par traitement
  effectif, aucune pour un doublon) et se purgent avec les soumissions (§ 7). Une fiche verrouillée
  mise à la corbeille garde sa clé et bloque la soumission (502) jusqu'à restauration ou
  suppression définitive. De même, une note Trameforms mise à la corbeille garde sa clé : la
  reprise de sa soumission échoue (502) tant que la note n'est pas restaurée ou supprimée
  définitivement.
- Un traitement très lent (plus de 30 s) est coupé par le runtime ; le bail de 2 minutes laisse la
  marge. Deux traitements ne se chevauchent donc jamais, sauf si la fiche Traitement est supprimée
  pendant le traitement — l'app refuse alors une soumission « Reçue » de moins de 2 minutes (garde
  de cohérence).
- Chaque soumission coûte une vingtaine d'appels REST à Twenty (un doublon : un seul). La
  documentation Twenty annonce 100 requêtes par minute et par espace par défaut (réglable sur une
  instance auto-hébergée avec `API_RATE_LIMITING_*`) : au-delà de quelques soumissions par minute,
  Twenty répond 429, l'app répond 502 et Trameforms rejoue. À vérifier sur la version installée.
- D'après la documentation Twenty, quand un objet a plus de 200 champs lisibles, une lecture sans
  paramètre `fields` ne renvoie qu'un sous-ensemble (champs standard avant les champs
  personnalisés). L'app lit sans `fields` : sur un objet Personne ou Entreprise très chargé, la
  valeur actuelle d'un champ personnalisé mappé peut manquer et être remplie comme si elle était
  vide (règle `ifEmpty`).
- Les valeurs de clé contenant `"` ou `\` ne sont pas rapprochées (filtre REST non échappé) :
  l'entité est ignorée (`unsearchable_key`).
- Rapprochement d'une Entreprise par `name` : sensible à l'orthographe exacte ; préférer
  `domainName.primaryLinkUrl` quand le formulaire demande un site.
- Le connecteur est activé pour toute l'instance (une instance = un client) ; pas de filtre par
  formulaire côté Trameforms : un formulaire sans mapping côté Twenty n'écrit rien dans le CRM.
