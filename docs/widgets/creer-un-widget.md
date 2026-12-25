# Créer son widget Trameforms

Guide pas à pas pour ajouter un widget (champ de formulaire) à une instance Trameforms, illustré
par le widget **Liste classable** (`hbox.liste-classable`). Le contrat de référence est
[l'ADR 0002](../adr/0002-contrat-widget-trameforms.md) ; le schéma JSON du manifeste est
`widgets/contrat/v1/widget-manifest.schema.json`. Le cycle complet (créer, importer depuis un widget
HTML Jotform, revoir, versionner, limites de sécurité, mode de publication) est décrit dans
cycle de vie d'un widget.

Le widget décrit ici est du code **revu dans Git** et livré avec l'application, qui s'exécute dans la
page du formulaire. Un widget enregistré en base, sans relecture, s'exécute seulement dans un cadre
isolé : voir [Widgets de bibliothèque](./bibliotheque.md).

## 1. Le contrat v1 en bref

- Un widget est un champ (`kind: "field"`) décrit par un **manifeste** `widget.json`.
- Il se déclare **au registre** de l'instance, `widgets/registry.json`, une entrée par version.
- Il s'enregistre côté navigateur comme composant Formio sous un type propre à sa version
  (`runtimeWidgetType`, ex. `listeClassable__1_0_0`).
- Sa valeur est validée **côté serveur** contre le `value.schema` de son manifeste. La validation du
  navigateur n'est qu'un confort : elle ne remplace jamais celle du serveur.
- Il ne reçoit aucune clé secrète ; il n'a accès qu'à ses réglages et à sa valeur.

## 2. Le manifeste : `widgets/<id>/<version>/widget.json`

Chemin du widget d'exemple : `widgets/hbox.liste-classable/1.0.0/widget.json`.

```json
{
  "$schema": "https://h-box.fr/trameforms/widget-manifest/v1/widget-manifest.schema.json",
  "id": "hbox.liste-classable",
  "version": "1.0.0",
  "contractVersion": "^1.0",
  "kind": "field",
  "label": "Liste classable",
  "description": "…",
  "author": "H-Box",
  "status": "actif",
  "entry": "src/app/f/[slug]/liste-classable-component.js",
  "settings": [
    { "key": "options", "type": "string", "label": "Options à classer (une par ligne)", "default": "" }
  ],
  "value": {
    "schema": {
      "type": "object",
      "additionalProperties": false,
      "required": ["ordre"],
      "properties": {
        "ordre": { "type": "string", "pattern": "^[^|]+(\\|[^|]+)*$", "maxLength": 4000 }
      }
    }
  },
  "permissions": []
}
```

Points d'attention :

- `id` en minuscules (`hbox.xxx`) ; `version` en `x.y.z` numérique ; `contractVersion` : plage du
  contrat acceptée par l'instance (`^1.0`).
- `settings` : réglages **déclaratifs** (clé, type, libellé, défaut). Ils apparaissent dans le
  schéma du formulaire, sur le composant ; ils ne contiennent jamais de secret. La liste classable
  lit `options` (une option par ligne).
- `permissions` : liste vide si le widget n'a besoin de rien. Permissions possibles : `network:fetch`
  (avec `hosts`), `uploads:write`, `form:fields:read`, chacune avec une `raison`.

### Sous-ensemble de `value.schema`

Le contrat n'admet qu'un sous-ensemble **fermé** de JSON Schema (draft 2020-12), appliqué en entier
par `src/lib/widgets/value-schema.ts` :

| Type | Mots-clés admis |
|---|---|
| objet | `properties`, `required`, `additionalProperties` (booléen) |
| chaîne | `minLength`, `maxLength`, `pattern` |
| nombre / entier | `minimum`, `maximum` |
| chaîne, nombre, booléen | `enum` (valeurs primitives) |
| chaîne qui porte du JSON (contrat 1.1) | `contentMediaType` (`application/json`) et `contentSchema` ; dans ce dernier seulement, le type `array` avec `items` et `maxItems` |

Annotations libres : `$schema`, `$comment`, `title`, `description`. Tout autre mot-clé
(`format`, `oneOf`, `$ref`…) rend le manifeste **refusé** : aucun mot-clé n'est ignoré en
silence. C'est pourquoi la liste classable n'a pas de tableau (`items`) mais une chaîne `ordre`
dont les options sont jointes par une barre verticale, et un `pattern` qui interdit cette barre
dans une option. Les clés non déclarées sont retirées de la soumission.

Le manifeste est contrôlé par `parseWidgetManifest` (`src/lib/widgets/manifest.ts`) ; un manifeste
non conforme est refusé au chargement du registre (tests : `src/lib/widgets/manifest.test.ts`).

## 3. Le registre, revu en Git

Ajoutez une entrée à `widgets/registry.json` :

```json
{
  "id": "hbox.liste-classable",
  "version": "1.0.0",
  "type": "listeClassable",
  "manifeste": "widgets/hbox.liste-classable/1.0.0/widget.json"
}
```

`type` est le type Formio utilisé dans les schémas de formulaire (commun à toutes les versions du
widget). Le registre ne contient aucun secret et aucune clé hors `id`, `version`, `type`,
`manifeste`.

Puis déclarez le manifeste dans `WIDGET_MANIFEST_SOURCES` (`src/lib/widgets/registry.ts`) : les
manifestes sont importés statiquement, donc le manifeste et le code se relisent ensemble.

## 4. Le composant navigateur

1. Logique sans DOM dans `src/lib/liste-classable.ts` (lecture des options, sérialisation,
   `estPermutation`) : testable sans navigateur et réutilisée par le serveur.
2. Composant Formio dans `src/app/f/[slug]/liste-classable-component.ts`, exportant
   `registerListeClassableComponent(Components, type)`. Il étend la classe `Field` de Formio.
   Boutons **Monter / Descendre** accessibles au clavier, compteur « Position n sur N » lu par les
   lecteurs d'écran.
3. Enregistrement dans `WIDGET_MODULES` (`src/app/f/[slug]/widgets.ts`) :
   `[widgetRef("hbox.liste-classable", "1.0.0")]: registerListeClassableComponent`.

Un widget au registre sans module est signalé en console ; le test
`src/lib/widgets/registry.test.ts` l'interdit (« chaque version du registre a un manifeste embarqué
et un module d'enregistrement »).

## 5. Validation serveur

`validateSubmission` (`src/lib/validate.ts`) résout la version épinglée du composant, valide sa
valeur contre le `value.schema` de **ce** manifeste et réduit la valeur aux clés déclarées. Échec
fermé : une version épinglée absente du registre refuse la soumission.

Le `value.schema` ne connaît pas les réglages du formulaire. Quand une règle en dépend, ajoutez
une vérification dédiée : pour la liste classable, `validate.ts` exige que `ordre` soit une
permutation exacte des `options` réglées, donc une option inconnue, manquante ou en double est
refusée (tests : `src/lib/liste-classable.test.ts`).

## 6. Épinglage à la publication

À la publication d'une `FormVersion`, chaque composant widget reçoit l'épinglage
`trameformsWidget: { id, version }` (`pinSchemaWidgets`, `src/lib/widgets/pinning.ts`). Une version
publiée est **immuable** : elle se rend et se valide toujours avec la version figée, même si une
version plus récente arrive au registre. Pour faire évoluer un widget, ajoutez `1.1.0` au registre
(avec son manifeste et son module) **sans retirer** `1.0.0` tant qu'un formulaire publié l'épingle.

Avant de retirer une version du registre :

```bash
npx tsx scripts/check-widget-pins.ts
```

La commande lit les `FormVersion` publiées de la base (`DATABASE_URL` requise) et sort en erreur
si l'une d'elles épingle une version absente du registre.

## 7. Permissions et RGPD

- Déclarez uniquement les permissions nécessaires, chacune justifiée par une `raison`. La liste
  classable et la signature n'en demandent aucune : tout reste dans la soumission.
- Aucune donnée personnelle dans le manifeste ni dans le registre. Une donnée recueillie par le
  widget fait partie de la soumission et suit la durée de conservation et les droits RGPD du
  formulaire (voir `docs/rgpd/`).
- Un widget qui appelle un service tiers déclare `network:fetch` avec ses `hosts` et informe le
  répondant avant tout envoi.
- Aucun secret côté navigateur : une clé réservée au serveur n'a pas sa place dans un réglage.

## 8. Tester

- Tests unitaires de la logique et de la validation serveur :
  `npx vitest run src/lib/liste-classable.test.ts`.
- Cohérence du registre : `npx vitest run src/lib/widgets`.
- Contrôles du dépôt : `npx prisma generate`, `npx next typegen`, `npx tsc --noEmit`,
  `npx eslint src scripts`.
- Formulaire d'exemple (fixtures ZZTEST, sans donnée réelle) :
  `widgets/exemples/zztest-formulaire-signature-liste.json`.

## 9. Liste de contrôle

- [ ] Manifeste `widgets/<id>/<version>/widget.json` valide, `value.schema` dans le sous-ensemble.
- [ ] Entrée dans `widgets/registry.json`.
- [ ] Manifeste dans `WIDGET_MANIFEST_SOURCES` (`src/lib/widgets/registry.ts`).
- [ ] Module dans `WIDGET_MODULES` (`src/app/f/[slug]/widgets.ts`).
- [ ] Composant accessible (libellé, description, clavier, lecteur d'écran).
- [ ] Validation serveur et tests.
- [ ] `npx tsx scripts/check-widget-pins.ts` vert avant tout retrait de version.
