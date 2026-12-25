# Trameforms

*[English version](README.md)*

Des formulaires open source et auto-hébergés : vous les construisez en glisser-déposer, vous les publiez à
votre adresse, et les réponses restent dans votre base de données.

- **Éditeur visuel** : formulaires en plusieurs étapes, conditions simples, dépôt de fichiers, et des
  widgets (adresse française, carte, signature, classement).
- **Vos propres widgets** : collez du HTML, du CSS et du JavaScript dans l'administration, essayez, activez.
  Les widgets écrits pour Jotform fonctionnent souvent sans changement. Ils s'échangent par fichier et
  s'exécutent dans un cadre isolé : [`Créer un widget`](docs/guide/creer-un-widget.md).
- **Publication** : chaque version publiée est figée ; la modifier ouvre un nouveau brouillon. Page
  publique ou iframe (`/embed/<slug>`).
- **Réponses** : liste, détail, CSV et PDF, champs sensibles masqués, webhooks signés (HMAC), e-mails par Brevo.
- **API v1** pour créer, modifier, publier et lire : [`docs/api-v1.md`](docs/api-v1.md).
- **Venir de Jotform** : les webhooks peuvent garder le format Jotform, vos automatisations continuent de marcher.
- **Plugins gratuits** : [WordPress](apps/wordpress/README.md) (bloc et code court pour afficher un formulaire),
  [Timon](apps/timon/README.md) (créer et gérer les formulaires depuis Timon), et une
  [application Twenty CRM](apps/twenty/README.md). Les fichiers prêts à installer pour WordPress et Timon sont sur la
  [page des versions](https://github.com/AgenceHbox/trameforms/releases).

**État** : projet jeune, première version publique. L'administration est en français seulement pour l'instant ;
les applications Timon et Twenty sont en français et en anglais.

## Installer

Il faut Git, Docker avec Compose, `openssl` et `bash`.

```bash
git clone https://github.com/AgenceHbox/trameforms.git && cd trameforms
bash deploy/install.sh
```

Le script construit les images, crée les secrets dans `deploy/.env`, démarre PostgreSQL et Trameforms sur
`127.0.0.1:3000`, puis demande l'e-mail et le mot de passe de l'administrateur. Pour un autre port :
`PORT=3210 bash deploy/install.sh`.

Pour l'ouvrir sur internet, placez devant un reverse proxy en HTTPS et renseignez `FORMS_PUBLIC_URL` dans
`deploy/.env`. Tous les réglages sont décrits dans [`deploy/.env.example`](deploy/.env.example). Sauvegarde :
`deploy/backup.sh` ; gardez `deploy/.env` avec la sauvegarde.

## Modules extra

Un widget fait pour un seul projet peut rester hors de la palette par défaut : ajoutez `"extra": true` à son
entrée dans `widgets/registry.json`. Pour le proposer dans les éditeurs d'une instance, ajoutez son
identifiant dans `deploy/.env`, puis redémarrez. Cette édition n'en contient aucun.

```bash
TRAMEFORMS_EXTRA_WIDGETS=masociete.mon-widget
```

Un formulaire qui utilise déjà un module extra continue de fonctionner quand il est désactivé.

## Développer

Node.js 24 et PostgreSQL. Copiez `.env.example` en `.env` et complétez-le.

```bash
npm ci
npx prisma generate && npx prisma migrate dev
npm run dev        # http://localhost:3000
npm test
npm run licenses   # dépendances permissives uniquement
```

Ajouter un widget au code de l'application : [`docs/widgets/creer-un-widget.md`](docs/widgets/creer-un-widget.md).
Fonctionnement de la bibliothèque : [`docs/widgets/bibliotheque.md`](docs/widgets/bibliotheque.md). Guide
d'utilisation : [`docs/guide/`](docs/guide/README.md).

## Questions et problèmes

Ouvrez un [ticket](https://github.com/AgenceHbox/trameforms/issues), en français ou en anglais. N'y collez
jamais une clé, un mot de passe ou de vraies réponses.

## Licence

Trameforms est réalisé par [H-Box](https://h-box.fr). C'est un projet indépendant, sans lien avec Jotform ni avec
les autres produits auxquels il se connecte ; leurs noms appartiennent à leurs propriétaires.

Copyright © 2026 H-Box SAS. [AGPL-3.0-only](LICENSE), sans garantie. Si vous modifiez Trameforms et le
proposez à travers un réseau, vous devez proposer le code modifié à ses utilisateurs. Le plugin WordPress
(`apps/wordpress/trameforms/`) est un programme distinct, sous GPL-2.0-or-later. Composants tiers :
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
