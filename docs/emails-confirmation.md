# E-mails de confirmation (répondant) et de notification (admin)

> Parité Jotform Niveau 1 (TO DO #63, volet 2.1). Chaque formulaire peut envoyer, à chaque réponse :
> un **e-mail de confirmation au répondant** (vers le champ e-mail qu'il a rempli) et/ou une
> **notification à l'administrateur**. L'envoi passe **toujours par l'outbox**, en arrière-plan :
> la requête `POST /api/forms/[slug]/submissions` n'attend jamais un e-mail.

```
navigateur ──► POST /submissions ──► Submission + livraisons (webhooks + e-mails) en UNE transaction
                                   │   réponse 201 immédiate (les e-mails partent en arrière-plan)
                                   ▼
                          outbox (cron POST /api/outbox/run + premier essai)
                                   │   POST https://api.brevo.com/v3/smtp/email  (relai Brevo)
                                   ▼
                     répondant (confirmation) / boîte admin (notification)
```

## 1. Réglages (posés sur `Form`, jamais une `FormVersion`)

Colonne `emailSettings` (JSONB) ajoutée à `Form` par la migration `20261218073000_form_email_outbox`,
 éditée dans l'onglet **Réglages** du formulaire (`SettingsForm.tsx` + action `updateSettings`) :

| Réglage | Sens |
|---|---|
| `confirmation.fieldKey` | Clé du composant **email** du formulaire qui porte l'adresse du répondant (liste proposée = champs `email` de la dernière version). |
| `confirmation.subject` / `confirmation.body` | Sujet et message de la confirmation (texte brut, 200 / 5 000 caractères max). |
| `adminNotification.address` | Adresse e-mail de l'administrateur (validée). |
| `adminNotification.subject` / `adminNotification.body` | Sujet et message de la notification. |
| `adminNotification.pdf` | PDF de la réponse : `none` (défaut, y compris pour les réglages antérieurs), `link` ou `attachment` (voir § 2). |

Validation serveur stricte (`src/lib/mail/settings.ts` → `parseEmailSettings`) : adresse valide, tailles
plafonnées, **aucun caractère de contrôle dans un sujet**, champ désigné obligatoirement un champ
`email` de la dernière version. Un réglage invalide est refusé avec un message explicite et n'est
jamais écrit en base. `NULL` = aucun e-mail.

## 2. Modèles de sujet et de message (texte brut, variables)

Le sujet et le modèle sont du **texte brut** saisi par l'admin, avec des variables :

- `{{cle_du_champ}}` : valeur du champ de la réponse (ex. `{{q3_email}}`) ; un champ placé dans un
  conteneur s'écrit avec son chemin (`{{conteneur.champ}}`) ;
- `{{formulaire}}` : titre du formulaire ; `{{date}}` : date d'envoi (format FR, UTC) ;
- `{{reponses}}` : liste « libellé : valeur » des champs remplis, conteneurs compris (utile pour la
  notification admin). Les grilles n'y figurent pas : les insérer par leur propre clé.

L'écran **Réglages** liste les variables du formulaire (`templateVariables`). Les valeurs suivent la
règle commune à la liste des réponses, à l'export CSV et au PDF (`displayData` puis `cellValue`,
`src/lib/submissions-view.ts`) : objets résumés et non en JSON, libellés cochés pour les cases à cocher
(`SEO, Site web`), `question : réponse` pour un questionnaire. Un mot de passe, une signature, un champ
masqué ou protégé (ou placé dans un bloc masqué ou protégé) n'est jamais repris, à aucun niveau :
`{{sa_cle}}` donne une chaîne vide.

L'écran de détail d'une réponse applique le même masquage (`displayData`), mais montre les objets et les
grilles en JSON : un champ exclu n'y est pas listé, une valeur exclue dans une grille ou un conteneur
devient « — ». Les champs exclus sont ceux de la version à laquelle on a répondu : un champ passé de mot
de passe à texte reste masqué dans les anciennes réponses.

### PDF de la réponse (notification seulement)

- **Lien** : une ligne sous le message mène à `/admin/forms/<id>/submissions/<id>/pdf` sur
  `FORMS_PUBLIC_URL`. L'adresse ne porte aucun jeton : il faut une session et le droit
  `submissions:read`. Sans session, on arrive sur la connexion ; rouvrir ensuite le lien. Le réglage est
  refusé si `FORMS_PUBLIC_URL` manque ; si elle disparaît ensuite, l'e-mail part et renvoie à
  l'administration.
- **Fichier joint** : même contenu que le PDF téléchargé, toujours produit par le générateur interne
  (jamais d'appel à Gotenberg depuis l'outbox). Le récapitulatif passe alors par Brevo et reste dans la
  boîte de réception : la suppression ou la purge de la réponse ne l'efface pas.

Les fichiers déposés dans un champ exclu ne sont nommés ni dans le PDF ni sur l'écran de détail (la
colonne « Pièces jointes » de la liste compte tous les fichiers). L'e-mail de confirmation au
répondant ne porte jamais de PDF.

Une variable inconnue est remplacée par une chaîne vide. **Règles rédactionnelles** : vouvoiement,
phrases courtes, ton clair et professionnel, aucune marque superlative, aucun emoji.

### Sécurité : aucune injection HTML

- Le texte saisi par l'admin **n'est jamais interprété comme du HTML** : le corps HTML envoyé au
  relais n'est produit qu'à l'envoi, par échappement intégral (`escapeHtml`) puis sauts de ligne en
  `<br>` (`src/lib/mail/render.ts`).
- Les **valeurs des répondants sont échappées** dans le HTML (`<script>`, guillemets, `&`…) et
  nettoyées de tout caractère de contrôle dans le sujet (pas d'injection d'en-tête CRLF).
- Le destinataire est une adresse validée (`isValidEmail`) : un champ e-mail vide ou invalide ne
  produit **aucun** e-mail de confirmation (la soumission, elle, est bien enregistrée).

### RGPD

Le contenu d'un e-mail ne contient **que** les champs désignés par les variables de l'admin (plus le
récapitulatif complet si l'admin choisit le PDF joint) :
jamais l'adresse IP, jamais le user-agent du répondant (l'IP n'est transmise nulle part, comme pour
les webhooks Exemple). La version texte (`textContent`) accompagne toujours la version HTML
(`htmlContent`). La conservation suit celle des réponses (docs/rgpd/export-suppression.md).

## 3. Envoi asynchrone via l'outbox (jamais bloquant)

- À chaque soumission, une livraison `Delivery` de kind `EMAIL_CONFIRMATION` et/ou `EMAIL_ADMIN`
  est créée **dans la même transaction** que la soumission (migration : colonne `Delivery.kind`,
  `WEBHOOK` par défaut). Une confirmation sans destinataire valide n'est pas créée.
- Après le commit, `POST /submissions` lance l'envoi e-mail **sans l'attendre** (`void deliver(…)`)
  et répond `201` immédiatement ; en cas d'échec, le cron `POST /api/outbox/run` rejoue la livraison
  (délai croissant 1 min, 2 min, 4 min… plafonné à 6 h, 8 tentatives max, puis `FAILED` — visible et
  rejouable depuis l'écran de la réponse, comme les webhooks).
- Le corps de l'e-mail est **reconstruit à chaque tentative** depuis les réglages courants du
  formulaire et les données figées de la soumission ; si le canal a été retiré entre-temps, aucun
  envoi n'a lieu.
- En **mode saas**, les e-mails sont **fermés** (même raison que le connecteur Brevo : un relais
  commun à plusieurs espaces) : la livraison échoue avec un message explicite, la soumission n'est
  pas perdue.

## 4. Relais : Brevo (API transactionnelle)

Même relais et même clé que le connecteur Brevo de contacts (docs/brevo-connecteur.md) :
`POST https://api.brevo.com/v3/smtp/email` avec `BREVO_API_KEY` en en-tête `api-key`.

| Variable | Rôle |
|---|---|
| `BREVO_API_KEY` | Clé API Brevo (déjà utilisée par le connecteur de contacts). Vide = aucun e-mail envoyé. |
| `BREVO_SENDER_EMAIL` | **Expéditeur** des e-mails (adresse vérifiée chez Brevo). Obligatoire pour envoyer. |
| `BREVO_SENDER_NAME` | Nom d'expéditeur affiché (optionnel, « Trameforms » par défaut). |

L'écran **Réglages** signale ce qui empêche l'envoi sur l'instance (clé, expéditeur ou hôte manquant),
sans appel réseau ni valeur affichée (`mailRelayProblem`).

`api.brevo.com` doit figurer dans `WEBHOOK_ALLOWED_HOSTS` (la garde de destination est revérifiée à
chaque envoi, comme pour les webhooks). Variables présentes dans `.env.example`, `deploy/.env.example`
et `deploy/compose.yaml`. Aucune valeur de secret n'apparaît dans les journeys (`Delivery.lastError`
ne garde qu'un code HTTP ou un message de configuration).

## 5. Code et tests

- `src/lib/mail/settings.ts` : validation des réglages, `isValidEmail`, liste des champs `email`.
- `src/lib/mail/render.ts` : variables, échappement HTML, sujet nettoyé, enveloppe HTML minimale.
- `src/lib/mail/request.ts` : livraisons à créer (`mailDeliveriesFor`), requête relais
  (`buildMailRequest`), fermeture saas.
- Branchement : `src/lib/outbox.ts` (`buildRequest`, branche `kind != WEBHOOK`),
  `src/app/api/forms/[slug]/submissions/route.ts` (création des livraisons, envoi non bloquant).
- Tests : `src/lib/mail/mail.test.ts` — échappement HTML, destinataire vide, échec non bloquant,
  validation des réglages, fermeture saas ; **aucun envoi réseau réel en test** (`fetch` simulé).
