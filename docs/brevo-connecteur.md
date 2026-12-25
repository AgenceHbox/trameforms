# Connecteur Brevo

Chaque soumission Trameforms peut créer ou mettre à jour un contact dans Brevo (ex-Sendinblue) via
l'API REST de Brevo.

```
navigateur ──► Trameforms (validation serveur, base) ──► outbox ──► POST https://api.brevo.com/v3/contacts
                                                         (api-key, rejouée)    Brevo (crée/met à jour le contact)
```

**Non vérifié contre l'API réelle de Brevo** : aucune clé, aucun appel réel n'a été effectué.
Le contrat d'API ci-dessous est basé sur la documentation publique de Brevo v3 et doit être confirmé
lors de la première mise en service.

## 1. Côté Trameforms

### Variables (serveur uniquement)

| Variable | Rôle |
|---|---|
| `BREVO_API_KEY` | Clé API Brevo. Vide : connecteur désactivé. |
| `BREVO_ATTRIBUTS` | Mapping champ à champ JSON : `{"email":"q3_email","PRENOM":"q4_prenom"}`. Obligatoire pour activer le connecteur. |
| `BREVO_LIST_IDS` | IDs des listes Brevo séparées par des virgules (optionnel). Ex: `"2,5,7"`. |

Elles figurent dans `.env.example`, `deploy/.env.example` et `deploy/compose.yaml` (vides par défaut).
Aucune n'est exposée au navigateur.

**En production, ajouter `api.brevo.com` à `WEBHOOK_ALLOWED_HOSTS`** (ex. `n8n.client.fr,api.brevo.com,crm.client.fr`), sinon les livraisons échouent avec « Destination webhook non approuvée ».

### Fonctionnement

- À l'enregistrement d'une soumission, si le connecteur est activé (BREVO_API_KEY et BREVO_ATTRIBUTS
  renseignés), une livraison est créée avec `Delivery.targetUrl = "connector:brevo"`.
  L'adresse (toujours `https://api.brevo.com/v3/contacts`) et le secret (BREVO_API_KEY) sont relus
  dans la configuration **à chaque tentative** : un changement s'applique aussi aux livraisons en
  attente. Aucune migration de base.
- Premier envoi immédiat, puis reprises par l'outbox (`POST /api/outbox/run`, cron chaque minute) :
  délai croissant (1 min, 2 min, 4 min… plafonné à 6 h), 8 tentatives maximum, puis `FAILED`.
- Le corps est **identique à chaque tentative** (même `deliveryId`, même `idempotencyKey`).
- `Delivery.lastError` ne contient que le code HTTP ou un message de configuration (jamais le corps
  de la réponse, jamais un secret).
- Si l'API key est absente ou le mapping invalide, la livraison échoue avec un message de configuration
  explicite : la soumission n'est pas perdue, elle repartira après correction.

**Connecteur désactivé par défaut** : vide = désactivé. En mode saas, le connecteur est **fermé**
(échec systématique) pour éviter de mélanger les réponses de plusieurs espaces.

Code : `src/lib/connectors/brevo.ts` (connector), `src/lib/connectors/diagnostics.ts` (diagnostic),
branchement dans `src/lib/outbox.ts` via `src/lib/connectors/index.ts`.

### Diagnostic et reprise

Avec le jeton du cron (`OUTBOX_RUN_TOKEN`) :

```bash
# État : configuration (sans secret), compteurs, 10 derniers échecs
curl -s https://<trameforms>/api/connectors/brevo -H "Authorization: Bearer $OUTBOX_RUN_TOKEN"

# Reprise des livraisons abandonnées (FAILED → PENDING, nouveau cycle de 8 tentatives)
curl -s -X POST https://<trameforms>/api/connectors/brevo -H "Authorization: Bearer $OUTBOX_RUN_TOKEN"
```

Réponses attendues :
- 200 : succès, compteurs retournés
- 401 : jeton `OUTBOX_RUN_TOKEN` manquant ou invalide
- 403 : connecteur Brevo indisponible en mode saas

## 2. Contrat de l'API Brevo v3

**Documentation de référence** : https://developers.brevo.com/reference/createcontact

### En-têtes

| En-tête | Valeur |
|---|---|
| `Content-Type` | `application/json; charset=utf-8` |
| `api-key` | `<BREVO_API_KEY>` |
| `Idempotency-Key` | clé d'idempotence de la soumission (stable) |

### Corps (POST https://api.brevo.com/v3/contacts)

```json
{
  "attributes": {
    "EMAIL": "réponse@email",
    "PRENOM": "Prénom",
    "NOM": "Nom"
  },
  "listIds": [2, 5],
  "updateEnabled": true
}
```

- `attributes` : objet dont les clés sont les attributs Brevo (ex: `EMAIL`, `PRENOM`, `NOM`, ou un
  attribut personnalisé) et les valeurs proviennent du mapping `BREVO_ATTRIBUTS`.
- `listIds` : tableau d'IDs de listes ( optionnel, vide par défaut).
- `updateEnabled: true` : met à jour le contact s'il existe déjà (déduplication par email).

### Mapping

Le mapping `BREVO_ATTRIBUTS` est un JSON qui associe chaque attribut Brevo à une clé de réponse :

```json
{
  "EMAIL": "q3_email",
  "PRENOM": "q4_prenom",
  "NOM": "q5_nom",
  "TELEPHONE": "q6_telephone"
}
```

- Les clés (attributs Brevo) sont sensibles à la casse. `EMAIL` est obligatoire : sans email valide
  dans les réponses, la livraison échoue avec le message « aucune adresse email mappée dans les
  réponses ».
- Les valeurs sont les clés des réponses dans `submission.data` (clés `q<n>_…` pour un formulaire
  importé de Jotform, ou clés personnalisées).
- Si une clé source est absente des réponses, la valeur transmise est `undefined`, que Brevo interprète
  comme une suppression de l'attribut.

### Réponses de Brevo

| Code | Sens | Reprise par Trameforms |
|---|---|---|
| 200 | contact créé ou mis à jour | non |
| 201 | contact créé | non |
| 400 | requête invalide (JSON, attributs) | oui (jusqu'à abandon) |
| 401 | clé API invalide | oui (utile après correction de la clé) |
| 404 | ressource non trouvée | oui |
| 429 | trop de requêtes (rate limiting) | oui |
| 500 | erreur interne | oui |

## 3. Configuration requise

### Brevo

1. Créer une clé API dans Brevo : Compte > Paramètres > Clés API > Créer une nouvelle clé API.
2. Noter la clé (elle n'est affichée qu'une fois).
3. S'assurer que la clé a les permissions « Contacts : lire, créer, modifier ».
4. Créer les attributs personnalisés si nécessaire (Contact > Attributs) et noter leurs noms exacts.
5. Créer les listes et noter leurs IDs (Contact > Listes).

### Trameforms

1. Définir `BREVO_ATTRIBUTS` avec le mapping souhaité (ex: `{"EMAIL":"email","PRENOM":"prenom"}`).
2. Définir `BREVO_API_KEY` avec la clé générée.
3. Optionnel : définir `BREVO_LIST_IDS` (ex: `"2,5"`).
4. **En production** : ajouter `api.brevo.com` à `WEBHOOK_ALLOWED_HOSTS`.
5. Redémarrer l'application.

## 4. Tests

- **Non vérifié contre l'API réelle de Brevo** : tout a été testé avec un faux serveur HTTP local.
- Suite de tests : `src/lib/connectors/brevo.test.ts` :
  - configuration (désactivé si clé ou mapping vide)
  - construction de la requête (attributs, listes, en-tête api-key)
  - corps identique entre deux tentatives
  - clé absente des journaux et de lastError
  - connecteur désactivé par défaut
  - configuration incomplète → livraison en échec avec message de configuration
  - réponse 4xx/5xx → échec repris par l'outbox
  - soumission sans email mappé → échec documenté

## 5. Données personnelles (RGPD)

Activer le connecteur **copie** les réponses des répondants vers Brevo. Le client (responsable du
traitement) l'encadre avant toute activation ; H-Box ou l'opérateur ne fait que le paramétrage.

### Ce qui est copié dans Brevo

| Copie | Emplacement Brevo | Contenu |
|---|---|---|
| Réponses mappées | attributs du contact | seules les valeurs des attributs mappés |

Trameforms garde de son côté la soumission et la livraison (`lastError` = code HTTP seulement).

### Information des répondants

La notice affichée sur le formulaire doit mentionner, rédigé par le client :

- la finalité (newsletter, suivi commercial…) et la base légale retenue ;
- le **destinataire** : Brevo (Sendinblue), et l'hébergeur de cette instance ;
- la création ou la mise à jour d'un contact à partir des réponses ;
- la **durée de conservation dans Brevo** et la manière d'exercer ses droits.

Trameforms ne fournit aucun texte juridique : la formulation est du ressort du client.

### Durée de conservation

La durée est fixée par le client dans Brevo. Proposition par défaut : conserver les contacts aussi
longtemps que nécessaire pour la relation commerciale, avec purge périodique des contacts inactifs
selon la politique du client.

## 6. Limites connues

- Non vérifié contre l'API réelle de Brevo : le contrat ci-dessus est basé sur la documentation
  publique. Certains comportements peuvent différer (ex: gestion des `null`, format des listIds).
- Le connecteur ne gère pas la désinscription (unsubscribe) ni les statistiques d'emailing.
- Brevo a des limites de rate limiting (100 requêtes/minute par défaut selon la documentation) :
  au-delà, Brevo répond 429 et Trameforms rejoue.
- Chaque soumission coûte 1 appel REST à Brevo. Une soumission sans email valide ne crée pas de
  contact et ne consomme pas de quota.
