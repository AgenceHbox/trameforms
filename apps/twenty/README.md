# App Twenty « Trameforms »

Reçoit les soumissions Trameforms signées (`POST /s/trameforms/submissions`) et les rattache aux
Personnes, Entreprises et notes selon un mapping champ à champ ; vues « Formulaires » et
« Soumissions » dans un dossier « Trameforms ». Expose aussi une **console** dans Twenty (page
« Trameforms console », menu latéral → Trameforms → Console) pour créer, éditer, publier, mapper
et relancer des formulaires via l'API d'écriture v1 — la clé API reste côté serveur (route
authentifiée `POST /s/trameforms/api`).

Documentation complète (installation, réglages, rotation du secret, mapping, contrat
`trameforms.submission.v1`, console, multilingue, limites) :
[`../../docs/twenty-connecteur.md`](../../docs/twenty-connecteur.md).

```bash
corepack yarn install --immutable
corepack yarn typecheck
corepack yarn test
corepack yarn twenty app build   # construit sans rien envoyer
# Après toute modification de chaîne d'interface :
corepack yarn twenty app translations extract --locale fr-FR   # puis remplir locales/fr-FR.json
```

Node 24+, SDK et CLI `twenty` alignés sur 2.54.0. Paquet indépendant du reste du dépôt (ses propres
dépendances, exclu du lint, du typage et des tests de l'app Next). Aucune publication ni
installation sur un Twenty réel sans validation du projet ; jamais `app uninstall`.

Multilingue : anglais langue source (exigence du SDK), français dans `locales/fr-FR.json` ;
ce que le SDK ne traduit pas (variables d'application, options SELECT, descriptions de
functions) est listé dans la doc.

| Dossier | Contenu |
|---|---|
| `src/objects`, `src/fields` | objets Formulaire / Soumission, objet Traitement (verrou de traitement et journal), champ « Clé Trameforms » unique sur l'objet Note, relations vers Personne et Entreprise |
| `src/views`, `src/navigation-menu-items` | vues, menu latéral (dont l'entrée « Console ») |
| `src/page-layouts`, `src/front-components` | page « Trameforms console » et son composant front (création, édition JSON, publication, mapping, soumissions, relances) ; composant headless de la commande de palette |
| `src/command-menu-items` | commande globale « Open Trameforms forms » |
| `src/logic-functions/receive-submission.ts` | route de réception des livraisons |
| `src/logic-functions/console-api.ts` | route authentifiée de la console, relais allowlisté vers l'API v1 |
| `src/lib` | signature, contrat, mapping, passerelle REST, traitement idempotent, relais console (`console-api.ts`, `console-actions.ts`) |
| `src/__tests__` | tests avec un Twenty simulé en mémoire (unicité, échecs, concurrence) et du relais console (allowlist, validation, pas de fuite de secret) |
| `locales` | catalogues de traduction (`en.json` source, `fr-FR.json`) |
| `fixtures` | exemple de payload et de mapping (`ZZTEST`) |
