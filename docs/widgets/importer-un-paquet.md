# Importer un paquet de widget

Flux contrôlé pour intégrer un widget fourni sous forme de paquet (un widget écrit ailleurs, un
futur widget HTML repris d'un fournisseur…). Il complète [Créer son widget](creer-un-widget.md) et
[l'ADR 0002](../adr/0002-contrat-widget-trameforms.md).

Un fichier `.trameforms-widget` ne passe pas par ici : il s'importe depuis la page **Widgets** de
l'administration, voir [Fichier d'échange d'un widget](./fichier-de-widget.md).

**Principe : aucun HTML ni JavaScript n'est exécuté à chaud.** Le paquet est lu comme du texte,
vérifié, copié dans le dépôt, puis relu dans un commit. Il n'entre dans la palette du builder et
ne devient publiable qu'une fois passé au statut `actif` par ce commit revu. Les formulaires déjà
publiés gardent la version qu'ils ont épinglée, quoi qu'il arrive au registre.

## 1. Le paquet

Un dossier plat, versionné :

| Fichier | Rôle |
|---|---|
| `widget.json` | Manifeste v1 : `id`, `version`, `entry`, `value.schema`, `permissions`, `settings`. `status` vaut obligatoirement `"specification"`. |
| `<entry>.ts` (ou `.js`) | Module navigateur : exporte `register…(Components, type)` qui enregistre un composant Formio (`Components.addComponent`). `entry` est un simple nom de fichier, ex. `component.js`. |
| `README.md` | Facultatif mais attendu par la revue : ce que fait le widget, ses données. |

Exemple complet : `widgets/exemples/paquet-note/` (`exemple.note`, note de 1 à 5).

Un « widget HTML » s'écrit de la même façon : son balisage est construit par le composant
(`document.createElement`, `textContent`, gabarit statique passé à `render()`), jamais injecté
depuis une chaîne reçue à l'exécution. Les styles éventuels vont dans `src/app/f/[slug]/form.css`,
dans le commit revu (un paquet ne contient ni HTML, ni CSS, ni script annexe).

## 2. Vérifier

```bash
npx tsx scripts/import-widget.ts <dossier-du-paquet> --type <typeFormio>
```

`--type` est requis pour un nouveau widget (camelCase, ni type standard Formio, ni type d'un autre
widget) ; une nouvelle version d'un widget existant reprend son type. Le script refuse notamment :

- un manifeste hors contrat (`parseWidgetManifest`), un contrat plus récent que l'instance, un
  statut autre que `specification` ;
- une version déjà au registre (les versions sont immuables : on publie `1.1.0`, on ne remplace
  jamais `1.0.0` — c'est ce qui protège les formulaires épinglés sur
  `hbox.carte@1.0.0`) ou inférieure à la plus récente ;
- tout fichier autre que le manifeste, le module et le README, un sous-dossier, un fichier de
  plus de 256 Kio ;
- dans le module : `eval`, `Function`, `innerHTML`/`outerHTML`/`insertAdjacentHTML`,
  `document.write`, `<script`, `javascript:`, `import()` dynamique, `require`, workers, cookies et
  stockage navigateur, accès à la page hôte ; un appel réseau sans `network:fetch`, une URL vers
  un hôte non déclaré ; un import hors de `@/lib/…` ; l'absence de fonction `register…` exportée.

Ces contrôles (`src/lib/widgets/package.ts`, tests `package.test.ts`) aident la revue ; ils ne la
remplacent pas. Chaque permission déclarée est listée pour être validée explicitement.

## 3. Poser les fichiers

```bash
npx tsx scripts/import-widget.ts <dossier-du-paquet> --type <typeFormio> --write
```

Les fichiers sont copiés tels quels sous `widgets/<id>/<version>/` (refus si le dossier existe).
Le script ne modifie ni `widgets/registry.json` ni le code : il affiche les trois ajouts à faire
dans le même commit :

1. l'entrée de `widgets/registry.json` ;
2. l'import du manifeste et sa ligne dans `WIDGET_MANIFEST_SOURCES` (`src/lib/widgets/registry.ts`) ;
3. l'import du module et sa ligne dans `WIDGET_MODULES` (`src/app/f/[slug]/widgets.ts`).

Tant que le manifeste est en `specification`, la version est au registre mais inerte : absente de
la palette, jamais épinglée à la publication, et un formulaire qui l'utiliserait est refusé à la
publication, au rendu et à la validation (échec fermé).

## 4. Relire puis activer

Relecture du module (code, DOM produit, accessibilité, données envoyées), des permissions et du
`value.schema`, puis passage de `status` à `"actif"` dans `widgets/<id>/<version>/widget.json`.
À partir de là le widget apparaît dans la palette **Widgets H-Box** du builder, la prochaine
publication l'épingle, et la version devient immuable.

Contrôles : `npx vitest run src/lib/widgets`, `npx tsc --noEmit`, `npx eslint src scripts`.
