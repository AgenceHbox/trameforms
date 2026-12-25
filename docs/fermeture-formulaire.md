# Fermeture planifiée et limite de réponses d'un formulaire

> Parité Jotform « limites de soumission » (décision de remplacement Jotform). Un formulaire peut
> désormais être fermé à une date/heure donnée, ou après un nombre maximal de réponses — là où il
> n'avait auparavant que les états `DRAFT` / `PUBLISHED` / `ARCHIVED`, sans repli de fermeture.

## Réglages (posés sur `Form`, jamais une `FormVersion`)

Trois colonnes ajoutées à `Form` par la migration `20261207000000_form_close_limits` :

| Colonne | Type | Sens | Valeur nulle |
|---|---|---|---|
| `closeAt` | `DateTime?` | Date/heure de fermeture automatique (UTC) | pas de fermeture automatique |
| `maxSubmissions` | `Int?` | Nombre maximal de réponses acceptées | illimité |
| `closedMessage` | `String?` | Message affiché à la place du formulaire (texte brut) | message neutre par défaut |

Ces réglages vivent sur `Form`, **comme `thankYouUrl`** : les modifier ne crée **jamais** de
`FormVersion`, et les versions publiées restent immuables. Ils sont édités par `OWNER`, `ADMIN` et
`EDITOR` dans l'écran de réglages (`SettingsForm.tsx` + l'action serveur `updateSettings`) et
réactivables en les re-paramétrant (vider la limite ou la date, ou les augmenter).

- **« Fermer le »** : champ `datetime-local`, **heure UTC** (fuseau explicité dans l'interface).
  L'action serveur l'interprète comme `YYYY-MM-DDTHH:MM` en UTC (`Date.UTC`).
- **« Nombre maximal de réponses »** : entier `>= 1` ; vide = illimité.
- **« Message de fermeture »** : texte brut, **500 caractères au plus**, rendu comme nœud de texte —
  **jamais interprété comme HTML** (aucun `dangerouslySetInnerHTML`).

## Comportement

### Page publique `GET /f/[slug]`

- Formulaire **fermé** (date passée **ou** quota atteint) : le composant `ClosedNotice` affiche le
  message de fermeture à la place du formulaire — **sans** `FormRenderer` (donc sans Formio ni widget
  **ALTCHA**). Le message est rendu littéralement.
- Formulaire **sans réglage** : rendu strictement identique à avant.
- L'en-tête/charte (thème, logo) reste affiché ; la page reste en `200`.
- `GET /embed/[slug]` (iframe) applique la même règle, sans en-tête.

### `GET /api/forms/[slug]`

| État | Statut | Corps |
|---|---|---|
| Ouvert | `200` | `{ title, version, schema, closed: false }` (inchangé) |
| Fermé (date) | `200` | `{ closed: true, reason: "date", message }` (sans `schema`) |
| Fermé (limite) | `200` | `{ closed: true, reason: "limit", message }` (sans `schema`) |
| Introuvable | `404` | `{ error: "Formulaire introuvable" }` |

### `POST /api/forms/[slug]/submissions`

| État | Statut | Corps |
|---|---|---|
| Fermé (date ou limite déjà atteinte) | `410` | `{ error: "Ce formulaire est fermé." }` — **message neutre**, sans création de ligne |
| Ouvert | `201` | `{ ok: true, submissionId, redirect }` (inchangé) |

La fermeture est refusée **avant** la vérification ALTCHA et toute écriture. La **limite de réponses
est revérifiée atomiquement dans la transaction de création** (voir ci-dessous) : le refus rapide
lit un comptage qui peut être en retard sous concurrence, la garde transactionnelle tranche.

## Limite de réponses sous concurrence

`src/lib/forms.ts` → `assertWithinSubmissionLimit` : verrou consultatif transactionnel
(`pg_advisory_xact_lock`) puis comptage des soumissions du formulaire, **dans la même transaction que
la création** — le même principe que les quotas dénombrables de `src/lib/tenant/quotas-sql.ts`
(ADR 0001 §8.2). Deux soumissions concurrentes ne dépassent jamais la limite ; la limite atteinte lève
`FormClosedError`, la transaction est annulée (aucune ligne créée) et la route répond `410`.

## Migration et retour arrière

- `prisma/migrations/20261207000000_form_close_limits/migration.sql` : trois `ALTER TABLE "Form" ADD
  COLUMN`, additif (aucune donnée touchée).
- `down.sql` : retire les trois colonnes et la ligne `_prisma_migrations` (même règle que les down.sql
  M1/M2/M3, ADR 0001 §10.1), pour qu'un `prisma migrate deploy` ultérieur reparte d'un état propre.
- Aucune colonne n'est soumise à RLS supplémentaire : `Form` est déjà un modèle à tenant ; les
  privilèges par défaut posés par `20261203100000_post_m3_grants` couvrent toute colonne future.

## `scripts/publish-form.ts`

Nouvelles options, sans toucher au reste du comportement (chaque appel reste une nouvelle `FormVersion`
figée, les réglages non fournis sont conservés) :

```
npx tsx scripts/publish-form.ts --slug contact-exemple --title "Exemple Formulaire contact" \
  --schema contact.json [--close-at 2026-12-24T18:00Z] [--max-submissions 500] [--closed-message "Fermé."]
```

`--close-at` attend une date/heure ISO (interprétée en UTC), `--max-submissions` un entier `>= 1`,
`--closed-message` 500 caractères au plus.

## Tests

- `src/lib/forms.test.ts` : fermeture par date / par limite / sans réglage, message par défaut,
  verrou posé avant comptage, **limite sous concurrence** (20 soumissions parallèles, limite 5 : 5
  créées, 15 refusées, jamais plus de 5).
- `src/app/api/forms/[slug]/route.test.ts` : états du `GET` (ouvert / fermé date / fermé limite / 404).
- `src/app/api/forms/[slug]/submissions/route.test.ts` : `POST` fermé → `410` message neutre, sans
  lecture ALTCHA ni écriture.
- `src/app/f/[slug]/closed-notice.test.ts` : message rendu littéralement (HTML échappé).
- `src/lib/drafts.test.ts` : les réglages sont posés sur `Form` sans créer de `FormVersion` en plus,
  et conservés lors d'une republication sans les fournir.
