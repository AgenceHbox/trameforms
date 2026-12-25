# Outillage webhooks — Trameforms SaaS

Ce document décrit l'outillage webhook livré dans le cadre du chantier « fonctionnalités widgets/intégrations, SaaS et app » (ADR 0001 §9, §12).

## 1. Conversion des URL webhook historiques

### Script : `scripts/convert-webhook-url.ts`

Ce script permet de convertir les formulaires utilisant une URL webhook historique (`Form.webhookUrl`) vers le nouveau système de points de terminaison (`WebhookEndpoint`).

#### Fonctionnalités

- **Mode aller** (par défaut) : Convertit une URL historique en un point de terminaison
  - Crée un `WebhookEndpoint` avec l'URL et un secret généré aléatoirement (32 octets)
  - Le secret est chiffré avec `TRAMEFORMS_ENCRYPTION_KEY` (AES-256-GCM)
  - Assigne `webhookEndpointId` au formulaire et met `webhookUrl` à null
  - **Transaction atomique** : Tout s'effectue en une seule transaction (commit ou rollback)

- **Mode retour** (`--reverse`) : Convertit un point de terminaison en URL historique
  - Restitue l'URL du point de terminaison dans `Form.webhookUrl`
  - Met `webhookEndpointId` à null
  - Vérifie que le point de terminaison n'est pas référencé par d'autres formulaires

#### Règles de sécurité

- **Refus secs** dans les cas suivants :
  - Le formulaire a déjà les deux destinations (`webhookUrl` ET `webhookEndpointId`)
  - En self-hosted, seul l'espace `default` peut convertir un webhookUrl historique
  - En saas, seul l'espace `default` peut avoir un webhookUrl historique (CHECK `Form_webhookUrl_default_only` de M3)

#### Usage

```bash
# Conversion aller (dry-run par défaut)
npx tsx scripts/convert-webhook-url.ts --form <slug> [--workspace <slug>]

# Conversion aller avec application
npx tsx scripts/convert-webhook-url.ts --form <slug> --apply

# Conversion inverse (retour à l'URL historique)
npx tsx scripts/convert-webhook-url.ts --form <slug> --reverse --apply
```

#### Exemples

```bash
# Convertir le formulaire "contact" de l'espace default (dry-run)
npx tsx scripts/convert-webhook-url.ts --form contact

# Convertir et appliquer
npx tsx scripts/convert-webhook-url.ts --form contact --apply

# Convertir un formulaire dans un autre espace
npx tsx scripts/convert-webhook-url.ts --form contact --workspace mon-espace --apply

# Retour à l'URL historique
npx tsx scripts/convert-webhook-url.ts --form contact --reverse --apply
```

#### Sortie

En mode dry-run (par défaut), le script affiche exactement deux lignes, par exemple :

```
[DRY-RUN] Conversion à appliquer : formulaire contact (<id>), URL https://hooks.example.test/abc
Aucune écriture. Pour appliquer, relancez avec --apply.
```

Aucune écriture n'a lieu : ni point de terminaison, ni mise à jour du formulaire.

En mode `--apply`, le script affiche une ligne de confirmation :

```
✓ Conversion appliquée : formulaire contact (<id>), point de terminaison <id>
```

**Important** : Le secret généré n'est **jamais** affiché par le script. Il reste chiffré en base.

#### Analyse des arguments

Les deux formes sont acceptées : `--form <slug>` (forme documentée) et `--form=<slug>` (idem pour
`--workspace`). Les booléens `--reverse` et `--apply` ne prennent pas de valeur. Tout drapeau
inconnu, toute valeur manquante et tout argument positionnel sont refusés (exit 1). L'analyseur est
dans `src/lib/webhooks/convert-flags.ts` et couvert par des tests.

#### Sécurité

- Le secret est généré aléatoirement (32 octets, encodé en base64url)
- Chiffrement AES-256-GCM avec une clé unique par instance (`TRAMEFORMS_ENCRYPTION_KEY`)
- Aucune exposition du secret dans les logs ou la sortie standard
- Transaction atomique garantissant la cohérence des données

## 2. Test d'envoi de webhook

### Interface : `/admin/w/<slug>/webhooks`

Un bouton « Tester » a été ajouté à la liste des points de terminaison dans l'interface d'administration.

#### Fonctionnement

1. L'utilisateur clique sur « Tester » pour un point de terminaison activé
2. Un événement de test est envoyé au point de terminaison avec les caractéristiques suivantes :
   - **Type** : `trameforms.test.v1`
   - **Corps** : 
     ```json
     {
       "type": "trameforms.test.v1",
       "timestamp": "2026-12-07T01:00:00.000Z",
       "workspaceId": "<id>",
       "endpointId": "<id>"
     }
     ```
   - **Signature** : `X-Trameforms-Signature: t=<secondes Unix>,v1=<hex>` où
     `v1 = HMAC-SHA256(secret, "<t>.<corps brut>")` — exactement le format des livraisons réelles
     (même helper partagé, `src/lib/connectors/signature.ts`). Un récepteur qui vérifie les vraies
     livraisons accepte donc aussi l'événement de test.
   - **Horodatage** : `X-Trameforms-Timestamp` (secondes Unix), identique au `t` de la signature

3. Le résultat est affiché à l'utilisateur :
   - ✓ HTTP 200 (latence ms) en cas de succès
   - ✗ HTTP <code> dès qu'une réponse HTTP est reçue (500, 3xx, …)
   - sinon un libellé français issu d'un ensemble fermé de raisons : « adresse privée refusée »,
     « hôte introuvable », « HTTPS requis », « port refusé », « délai dépassé », « erreur réseau »,
     « redirection refusée ». Aucun message réseau brut (qui peut contenir une adresse IP interne)
     n'est transmis au navigateur.

#### Sécurité

- **Aucune donnée de soumission** : Le corps de test ne contient que des métadonnées (type, timestamp, workspaceId, endpointId)
- **Garde SSRF** : En saas, les URLs privées sont refusées (même garde qu'une livraison réelle)
- **Envoi épinglé** : Utilise `sendPinned` pour éviter la re-résolution DNS (anti-rebinding)
- **Tracé** : Succès et échec sont tracés dans `AuditLog` avec action `webhook.test`
- **Pas de secret exposé** : Aucune information sensible n'apparaît dans la réponse ni dans les journaux

#### Autorisations

- Réservé aux rôles **OWNER** et **ADMIN** (via `can("webhooks:manage")`)
- Le point de terminaison doit être **activé** pour être testé

### Implémentation technique

- **Server Action** : `src/app/admin/w/[slug]/webhooks/actions.ts`
  - `testWebhookSend(workspaceSlug, endpointId)` : Action serveur pour déclencher le test

- **Logique métier** : `src/lib/webhooks/test-send.ts`
  - `sendTestEvent(ctx, endpointId)` : Envoie l'événement de test et retourne le résultat

- **Interface** : `src/app/admin/w/[slug]/webhooks/WebhooksPanel.tsx`
  - Bouton « Tester » avec gestion d'état (chargement, résultat)
  - Affichage du résultat (succès/échec) sous le bouton

## 3. Journal d'audit filtré

### Interface : `/admin/w/<slug>/audit`

Le journal d'audit a été enrichi avec des filtres côté serveur pour permettre une recherche fine des entrées.

#### Filtres disponibles

| Filtre | Type | Description |
|--------|------|-------------|
| `action` | Texte | Filtre par action (ex: `form.publish`, `webhook.test`, `workspace.notice`)
| `actorType` | Sélection | Filtre par type d'acteur (`user`, `api_key`, `system`)
| `targetId` | Texte | Filtre par ID de cible (recherche partielle)
| `startDate` | Date | Date de début (inclusive)
| `endDate` | Date | Date de fin (inclusive)

#### Pagination

- **Taille de page** : 100 entrées par page
- **Navigation** : Liens « Précédente » et « Suivante »
- **Indicateur** : Page X sur Y, nombre total d'entrées

#### Sécurité

- **Borné à l'espace** : Les requêtes sont filtrées par `workspaceId` (l'espace courant de la session)
- **Pas de fuites** : Aucune donnée d'un autre espace n'est accessible
- **Pagination limitée** : Maximum 100 entrées par page pour éviter les requêtes trop lourdes

#### Implémentation technique

- **Page** : `src/app/admin/w/[slug]/audit/page.tsx`
  - Gestion des paramètres d'URL
  - Construction du filtre Prisma
  - Pagination
  - Liste déroulante des actions et types d'acteurs existants

- **CSS** : `src/app/admin/admin.css`
  - Grille de filtres (`tf-filters-grid`)
  - Actions de filtre (`tf-filters-actions`)
  - Pagination (`tf-pagination`, `tf-pagination-btn`, `tf-pagination-info`)
  - Style pour les résultats de test (`tf-test-result`)
  - Style pour les valeurs mono-espacées (`tf-mono`)

## 4. Critères d'acceptation — vérifiés par tests unitaires (base simulée), recette sur base réelle à faire

Les cases ci-dessous sont **vérifiées par les tests unitaires** listés en §5, exécutés sur une base
**simulée**. Elles ne valent pas preuve sur PostgreSQL réel : la recette sur base réelle (RLS,
contraintes CHECK, transaction Prisma réelle) reste **à faire**.

### Conversion webhook

- ✅ Conversion aller (URL → WebhookEndpoint) en une transaction (base simulée)
- ✅ Conversion retour (WebhookEndpoint → URL) en une transaction (base simulée)
- ✅ Dry-run sans écriture
- ✅ Refus secs pour les cas interdits (double destination, espace non default en self-hosted)
- ✅ `--form <slug>` et `--form=<slug>` acceptés ; drapeaux inconnus refusés

### Test d'envoi

- ✅ Signature au format réel `t=<unix>,v1=<hex>`, acceptée par le vérificateur de production
- ✅ Payload factice sans donnée de soumission
- ✅ Aucune clé ou secret dans la réponse ni les journaux
- ✅ URL privée refusée en saas
- ✅ Succès (`webhook.test`) et échec (`webhook.test_failed`, raison dans `targetId`) tracés dans AuditLog

### Journal d'audit

- ✅ Filtres côté serveur (action, acteur, cible, période)
- ✅ Pagination fonctionnelle, page bornée
- ✅ Réservé à l'espace courant (OWNER/ADMIN)
- ✅ Pas de fuite entre espaces

## 5. Tests

### Suite de tests

Des tests unitaires ont été ajoutés pour valider les nouvelles fonctionnalités :

Tous sont des tests unitaires **sans `DATABASE_URL`** : la base est **simulée** (double en mémoire de
`tenantDb` / magasin de transaction) et aucun appel réseau réel n'est fait. Ils ne remplacent pas une
vérification sur base réelle (RLS, contraintes CHECK), à faire en recette.

- `src/lib/webhooks/convert.test.ts` : conversion aller/retour (refus secs, secret chiffré, réutilisation d'un point existant, rollback) — la logique est dans `src/lib/webhooks/convert.ts`, le script n'est qu'une enveloppe CLI
- `src/lib/webhooks/convert-flags.test.ts` : analyse des arguments (`--form <slug>`, `--form=<slug>`, booléens, refus des drapeaux inconnus et des valeurs manquantes)
- `src/lib/webhooks/test-send.test.ts` : test d'envoi (signature au format réel vérifiée par `verifySignatureHeader`, corps sans donnée de soumission, garde SSRF saas/self-hosted, traçage `AuditLog` succès/échec distinct, raisons fermées, aucun secret ni IP en sortie)
- `src/lib/audit-filters.test.ts` : filtres du journal (borné à l'espace, action/acteur/cible/période, dates invalides, pagination bornée) ; la page lit `searchParams` (prop Next 16), pas `params`

### Contrôles à exécuter

Avant de valider la tâche, exécuter :

```bash
# TypeScript
npx tsc --noEmit

# ESLint (chemins entre guillemets : les crochets sont des motifs de glob pour le shell)
npx eslint "src/app/admin/w/[slug]/webhooks/actions.ts" "src/app/admin/w/[slug]/webhooks/WebhooksPanel.tsx" \
  "src/app/admin/w/[slug]/audit/page.tsx" \
  src/lib/webhooks/test-send.ts src/lib/webhooks/convert-flags.ts \
  src/lib/audit-filters.ts scripts/convert-webhook-url.ts

# Vitest
npx vitest run

# Test spécifique Jotform (depuis le dépôt principal)
npx vitest run src/lib/jotform/jotform.test.ts --root <worktree>
```

## 6. Périmètre de fichiers

Les fichiers modifiés ou créés dans le cadre de cette tâche :

### Nouveaux fichiers

- `scripts/convert-webhook-url.ts`
- `src/lib/webhooks/convert.ts`
- `src/lib/webhooks/convert.test.ts`
- `src/lib/webhooks/convert-flags.ts`
- `src/lib/webhooks/convert-flags.test.ts`
- `src/lib/webhooks/test-send.ts`
- `src/lib/webhooks/test-send.test.ts`
- `src/lib/audit-filters.ts`
- `src/lib/audit-filters.test.ts`
- `src/app/admin/w/[slug]/webhooks/actions.ts`

### Fichiers modifiés

- `src/app/admin/w/[slug]/webhooks/WebhooksPanel.tsx` (ajout du bouton de test)
- `src/app/admin/w/[slug]/audit/page.tsx` (ajout des filtres et pagination)
- `src/app/admin/admin.css` (styles pour les filtres, pagination et résultats de test)

### Documentation

- `docs/webhooks-outillage.md` (ce fichier)

## 7. Notes

- **Compatibilité** : Le script de conversion est conçu pour être idempotent et peut être relancé sans risque
- **Sécurité** : Aucune opération ne contournant la RLS ou l'isolation multi-tenant n'est possible
- **Audit** : Toutes les opérations sensibles sont tracées dans `AuditLog`
- **Dry-run** : Par défaut, les scripts s'exécutent en mode dry-run pour éviter les modifications accidentelles

## 8. Références

- ADR 0001 — Multi-tenant : espaces, isolation, quotas et mode SaaS
- ADR 0001 §4 : Schéma cible, destination des livraisons
- ADR 0001 §9 : Responsabilités serveur
- ADR 0001 §12 : Interface d'administration attendue
