# Fichier d'échange d'un widget

Un widget de bibliothèque s'échange entre deux espaces, ou deux instances, dans **un seul fichier** : `<identifiant>-<version>.trameforms-widget`. Il s'exporte et s'importe depuis la page **Widgets** de l'administration. Il n'existe ni catalogue en ligne, ni import depuis une adresse. Contexte et sécurité : [ADR 0003](../adr/0003-bibliotheque-de-widgets.md).

## Format, version 1

Un objet JSON en UTF-8, de 800 Ko au plus :

```json
{
  "format": "trameforms-widget",
  "formatVersion": 1,
  "card": {
    "description": "Texte long",
    "category": "calculation",
    "icon": "calculator",
    "demoUrl": "https://exemple.fr/demo",
    "videoUrl": null,
    "screenshot": "data:image/png;base64,…",
    "accessible": true
  },
  "manifest": {
    "id": "perso.compteur",
    "version": "1.0.0",
    "contractVersion": "^1.1",
    "runtime": "iframe",
    "kind": "field",
    "label": "Compteur",
    "description": "Compte des points.",
    "author": "Atelier Exemple",
    "settings": [],
    "permissions": [],
    "value": { "schema": { "type": "string", "maxLength": 10 } }
  },
  "source": { "type": "inline", "html": "<p>…</p>", "css": "", "js": "" },
  "checksum": "…"
}
```

| Clé | Contenu |
|---|---|
| `format`, `formatVersion` | Reconnaissance du fichier. Un format plus récent est refusé. |
| `card` | Ce que le manifeste ne porte pas (détail ci-dessous). |
| `manifest` | Le manifeste du [contrat](../adr/0002-contrat-widget-trameforms.md), en 1.1 ou plus ancien. Le nom, la description courte et l'auteur viennent de lui. `settings` est obligatoire ici, vide s'il n'y a aucun réglage. |
| `source` | `inline` (HTML, CSS, JavaScript) ou `hosted` (une adresse `https`). |
| `checksum` | SHA-256, en hexadécimal, du JSON `{ card, manifest, source }` aux clés triées et sans espace. |

Les sept clés de `card` sont toujours présentes :

| Clé de `card` | Contenu |
|---|---|
| `description` | Description longue, 4000 caractères au plus ; vide s'il n'y en a pas. |
| `category` | Une des catégories de `src/lib/widgets/library.ts`. |
| `icon` | Un nom de la liste `src/lib/widgets/icons.ts` ; un nom inconnu s'affiche avec l'icône par défaut. |
| `demoUrl`, `videoUrl` | Adresse `https` normalisée, sans identifiant ni mot de passe, de 2000 caractères au plus, ou `null`. Trameforms ne la charge jamais : c'est un lien à suivre. |
| `screenshot` | Image PNG, JPEG ou WebP de 300 Ko au plus, en adresse `data:` base64, ou `null`. Son contenu doit correspondre au type annoncé. |
| `accessible` | `true` si l'auteur déclare le widget utilisable au clavier et avec un lecteur d'écran. Trameforms ne le vérifie pas. |

La fiche n'est pas versionnée : exporter une ancienne version donne la description, les liens et la capture actuels.

L'empreinte détecte un fichier abîmé ou retouché. **Elle ne prouve pas qui l'a écrit** : n'importe qui peut la recalculer.

Le fichier ne contient ni espace, ni compte, ni réponse, ni date, ni identifiant interne. Le code et les réglages par défaut y figurent tels quels : l'auteur doit vérifier qu'il n'y a laissé ni clé, ni mot de passe.

## Import

1. Choisir ou déposer le fichier. Il est contrôlé sur le serveur, comme des données : rien n'est exécuté ni chargé.
2. Lire le résumé : auteur, version, liens et capture, services contactés, accès demandés, avertissement.
3. Installer. Le widget arrive **sans être activé** ; il s'active ensuite depuis sa fiche.

Un widget importé, et toute copie qu'on en fait, reste signalé comme venant d'un tiers, même modifié ensuite.

L'installation refait tout le contrôle et exige l'empreinte montrée dans le résumé. Seuls un propriétaire ou un administrateur de l'espace peuvent importer.

| Refus | Cas |
|---|---|
| `empty`, `too_large`, `unreadable`, `not_a_widget` | Fichier vide, trop gros, illisible ou étranger |
| `newer_format`, `newer_contract` | Produit pour une version plus récente de Trameforms |
| `invalid_shape` | Clé en trop ou en moins, type inattendu, valeur qu'il faudrait corriger |
| `bad_checksum` | Contenu différent de l'empreinte |
| `same_version`, `version_conflict` | Version déjà présente, identique ou différente : elle n'est jamais remplacée |
| `older_version` | Une version plus récente a déjà été activée |
| `draft_open` | Une autre version attend d'être activée |
| `key_taken` | L'identifiant est celui d'un widget créé dans l'espace |
| `changed` | Le fichier n'est plus celui du résumé |

S'y ajoutent les refus communs à tout widget (manifeste, lien, capture, identifiant réservé, taille du code…), dans `library-messages.ts`. Les messages des refus ci-dessus sont dans `widget-file-messages.ts`.

## Faire évoluer le format

La forme est fermée : ajouter une clé, même facultative, demande `formatVersion: 2`. Le lecteur doit alors continuer d'accepter la version 1.

Code : `src/lib/widgets/widget-file.ts` (format), `library-exchange.ts` (export, contrôle, installation). Preuve de l'aller-retour entre deux espaces : `scripts/widget-library-check.ts`.
