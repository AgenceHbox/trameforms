# ADR 0002 — Contrat de widget Trameforms

- **Date de décision** : 2026-12-02 (validation L'équipe)
- **Statut** : **accepté**. L'[ADR 0003](0003-bibliotheque-de-widgets.md) (2026-12-23) y ajoute les widgets de bibliothèque, en base et en cadre isolé ; les arbitrages 1 et 2 ci-dessous ne valent plus que pour les widgets du dépôt.

## Décision

**Option A : un manifeste déclaratif versionné (`widget.json`), dont le schéma JSON de la valeur fait partie du contrat.** Un widget ne se dépose dans un formulaire que si son manifeste est valide et s'il figure au registre de l'instance.

Arbitrages validés le 2026-12-02 :

1. **Runtime v1** : exécution en **composant Form.io enregistré** (`Components.addComponent`), le chemin déjà prouvé par un premier composant sur mesure. Le manifeste ne promet rien sur le runtime : une isolation iframe ultérieure est une évolution d'implémentation, pas une rupture de contrat.
2. **Registre** : **fichier versionné, revu dans Git** (`widgets/registry.json`), pas de table en base. Chaque entrée (id, version exacte, type Formio, chemin du manifeste) passe par une revue humaine ; le registre ne contient **aucun secret**.
3. **Carte** : **OpenStreetMap par défaut** ; **Google Maps en option**, avec la clé du client portée par les réglages du composant dans le schéma du formulaire (clé publique de navigateur, jamais dans le registre ni côté serveur). Raffinement du 2026-12-03 (avis h-box.rgpd) : le mode le plus sobre vient en premier — le widget s'ouvre sur la **saisie manuelle** (aucune requête tierce), OpenStreetMap ne se charge que par un **bouton d'activation** précédé d'une information visible, et Google Maps n'est chargé qu'après un **consentement libre et retirable** (refus ou retrait = saisie manuelle, plus aucun appel Google sur la page) ; destinataires, transferts et point ouvert P1 : `docs/rgpd/widget-carte-destinataires.md`.

## Ce que le contrat impose

- Manifeste `widget.json` conforme à `widgets/contrat/v1/widget-manifest.schema.json` : id stable, version semver, `contractVersion` (plage `^1.0`), kind `field`, `settings` déclaratifs, `value.schema` (JSON Schema de la valeur soumise), permissions minimales chacune justifiée (`network:fetch` + hôtes, `uploads:write`, `form:fields:read`).
- Trameforms refuse proprement, à l'enregistrement, un widget exigeant un contrat plus récent que le sien.
- Validation serveur : la valeur d'un widget est contrôlée contre `value.schema` et réduite aux seules clés déclarées (`additionalProperties: false`) — un widget ne glisse pas de données non déclarées dans la soumission. **`value.schema` est un sous-ensemble fermé de JSON Schema 2020-12**, appliqué en entier par le serveur : annotations (`$schema`, `$comment`, `title`, `description`), `type` (object, string, number, integer, boolean), `enum`, `properties`, `required`, `additionalProperties` (booléen), `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`. Tout autre mot-clé (`format`, `oneOf`, `$ref`, `items`…), ou un mot-clé posé sur un type auquel il ne s'applique pas, fait **refuser le manifeste** ; la validation échoue fermée. Aucun mot-clé n'est ignoré en silence.
- **Les formulaires publiés ne bougent jamais** : `FormVersion.schema` est immuable. À la publication, chaque composant widget est **épinglé** (`trameformsWidget: { id, version }`) sur la version courante du registre ; le rendu et la validation résolvent ensuite **cette version exacte**, jamais la plus récente. Le registre garde une entrée par version (`widgets/<id>/<version>/widget.json`) : une version reste au registre tant qu'une FormVersion publiée l'épingle (`scripts/check-widget-pins.ts` le vérifie avant un retrait) ; une version épinglée introuvable bloque rendu et soumission plutôt que d'utiliser un autre code. Les schémas publiés avant l'épinglage résolvent la version de référence du type (la plus ancienne, 1.0.0). Une rupture de contrat (version majeure) n'entre en vigueur qu'à la ré-publication du formulaire, avec ADR et guide de migration. On ne casse jamais en silence.
- Un composant interne sans permission et jamais exposé aux tiers (ex. ALTCHA) peut rester câblé en dur ; le manifeste est obligatoire dès qu'un widget sort du dépôt ou touche une capacité privilégiée.

## Mise en œuvre dans ce dépôt

| Pièce | Emplacement |
|---|---|
| Schéma formel du manifeste (contrat v1) | `widgets/contrat/v1/widget-manifest.schema.json` |
| Registre des widgets autorisés (revu dans Git) | `widgets/registry.json` |
| Manifestes des widgets (un par version) | `widgets/<id>/<version>/widget.json` |
| Épinglage à la publication, résolution au rendu et à la validation | `src/lib/widgets/pinning.ts` (publication : `scripts/publish-form.ts` ; rendu : `src/app/f/[slug]/page.tsx`) |
| Contrôle des versions épinglées avant retrait | `scripts/check-widget-pins.ts` |
| Validation du manifeste et du registre | `src/lib/widgets/manifest.ts`, `src/lib/widgets/registry.ts` |
| Validation serveur de la valeur (`value.schema`) | `src/lib/widgets/value-schema.ts`, branchée dans `src/lib/validate.ts` |
| Enregistrement navigateur (composants Form.io, un type par version : `carte__1_0_0`) | `src/app/f/[slug]/widgets.ts` (+ `carte-component.ts`) |
| Destinataires et transferts du widget carte | `docs/rgpd/widget-carte-destinataires.md` |
| Exemple (formulaire ZZTEST avec widget carte) | `widgets/exemples/zztest-formulaire-carte.json` |

Pour les widgets intégrés au dépôt, `entry` désigne le module navigateur source (résolution TypeScript : `…-component.js` → `…-component.ts`), compilé par Next ; le paquet externe avec `dist/…` viendra avec le dépôt de widgets tiers.

## Rétrocompatibilité

`contractVersion` suit le semver : majeure = rupture (nouvel ADR + guide de migration), mineure = ajout sans casser, corrective = documentation/validateur. Trameforms supporte la version majeure N et N-1 du contrat en parallèle. Les schémas déjà publiés continuent de se rendre et de valider tels quels (testé dans `src/lib/widgets/compat.test.ts` et, pour un schéma épinglé soumis après une mise à jour du registre, dans `src/lib/widgets/pinning.test.ts`).
