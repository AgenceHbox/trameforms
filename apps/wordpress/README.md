# Plugin WordPress « Trameforms »

Affiche un formulaire publié dans une page WordPress (bloc ou code court) par la route
`/embed/<slug>` ([`docs/embed.md`](../../docs/embed.md)). Cadrage, licence et suite :
`docs/wordpress-cadrage.md`.

**Licence : `GPL-2.0-or-later`** pour `trameforms/`, distincte de l'AGPL du serveur. Ne pas y copier de
code AGPL écrit par un tiers.

| Dossier | Contenu |
|---|---|
| `trameforms/` | Le plugin, tel qu'il s'installe. Pas d'étape de construction, pas de dépendance. |
| `tests/` | Tests ; jamais livrés dans le zip. |

## Installer

```bash
git archive --format=zip --prefix=trameforms/ -o trameforms.zip HEAD:apps/wordpress/trameforms
```

Dans WordPress : Extensions → Ajouter → Téléverser, puis Réglages → Trameforms pour saisir l'adresse de
l'instance. WordPress 6.5 et PHP 7.4 au minimum.

## Tester

```bash
apps/wordpress/tests/run.sh          # tout, puis suppression de la pile (Node et Docker requis)
apps/wordpress/tests/run.sh --keep   # laisse le site ouvert : http://127.0.0.1:8099 (zztest / zztest)
docker compose -p zztest-trameforms-wp -f apps/wordpress/tests/compose.yaml down -v   # après --keep
```

`embed.test.mjs` vérifie aussi que le type de message, la hauteur maximale et la règle des identifiants
sont ceux du serveur : si l'un change côté serveur, ce test échoue.

## Traductions

Les textes du code sont en anglais ; le français est dans `trameforms/languages/`. Après une
modification du `.po`, depuis ce dossier :

```bash
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD/trameforms/languages:/l" \
  wordpress:cli-php8.3 sh -c 'wp i18n make-mo /l && wp i18n make-json /l'
```

À chaque version, mettre à jour le numéro dans `trameforms.php` (deux fois), `readme.txt`,
`block/block.json` et `block/editor.asset.php`.
