# Intégration d'un formulaire dans un site (iframe)

Chaque formulaire **publié** de Trameforms est rendu à deux adresses qui partagent exactement la même
résolution serveur (espace désigné par l'hôte, formulaire publié, widgets, ALTCHA, information des
répondants) :

| Route | Usage |
|---|---|
| `/f/<slug>` | Page hébergée : en-tête, carte, charte de l'instance. |
| `/embed/<slug>` | Version à intégrer : sans en-tête ni carte, fond transparent, pleine largeur. |

La logique commune vit dans `src/lib/public-form.ts` (`loadPublicForm`, `publicFormTitle`) ; le
comportement de `/f/<slug>` ne change pas. Les en-têtes propres à `/embed` sont posés par
`src/proxy.ts` (CSP `frame-ancestors`) à partir de `src/lib/embed-policy.ts`.

## 1. Extrait à copier

Dans l'administration (écran *Réglages* du formulaire), le bloc « Intégration dans votre site »
affiche un extrait prêt à coller : un iframe pleine largeur et le petit script qui ajuste sa hauteur.

```html
<iframe src="https://forms.exemple.fr/embed/contact" title="Contact"
        style="width:100%;max-width:100%;height:600px;border:0;display:block;color-scheme:light"></iframe>
<script>
  (function () { /* écoute les messages de /embed/<slug> et ajuste la hauteur du cadre */ })();
</script>
```

- `title` : titre du formulaire (lecteurs d'écran), échappé pour le HTML.
- `height:600px` : hauteur initiale, corrigée dès le premier message de la route.
- `color-scheme:light` : à garder. Le formulaire n'existe qu'en clair ; sans cette règle, un site en
  mode sombre ferait peindre au navigateur un fond opaque derrière le cadre.
- L'identifiant (`<slug>`) est encodé dans l'adresse (`encodeURIComponent`).

Sur un site WordPress, le plugin `apps/wordpress/` fait la même chose avec un bloc ou un code court
(cadrage : `wordpress-cadrage.md`).

Un formulaire **fermé** (date passée ou quota atteint) affiche son message de fermeture dans le cadre,
comme sur `/f/<slug>` ([fermeture](fermeture-formulaire.md)).

## 2. Origines autorisées (`EMBED_ALLOWED_ORIGINS`)

Par défaut, n'importe quelle page peut intégrer un formulaire. Pour restreindre, renseigner les
origines des sites autorisés, séparées par des virgules :

```env
EMBED_ALLOWED_ORIGINS="https://www.exemple.fr,https://blog.exemple.fr"
```

- **Vide ou absente** → toute page peut intégrer (`frame-ancestors *`).
- **Liste** → seules ces origines peuvent intégrer
  (`frame-ancestors https://www.exemple.fr https://blog.exemple.fr`).
- Les entrées sont normalisées (minuscules, port par défaut retiré) et dédupliquées ; une entrée
  invalide est ignorée et signalée dans les journaux du serveur ; une liste **sans aucune origine
  valide** interdit toute intégration (`frame-ancestors 'none'`, échec fermé : une configuration
  erronée n'ouvre pas l'intégration à tout le monde).

Une origine est `schéma + hôte + port` uniquement (`https://site.fr`), jamais une adresse. Une valeur
sans schéma (`site.fr`) est refusée, car la CSP l'interpréterait comme « n'importe quel schéma ». La
variable est lue **à chaque requête** par le proxy (elle n'est pas figée à la compilation). Avec Docker,
elle se règle dans `deploy/.env` et `deploy/compose.yaml` la transmet à l'app : recréer le conteneur
(`up -d`) après un changement. L'en-tête
est une CSP réduite à `frame-ancestors` ; **aucun** `X-Frame-Options` n'est posé sur `/embed`, et la
page hébergée `/f/<slug>` a sa propre politique (`src/lib/page-csp.ts`), qui interdit de l'afficher dans
un autre site.

## 3. Redimensionnement automatique

La page `/embed/<slug>` annonce sa hauteur à la page qui l'intègre, par `postMessage` vers
`window.parent` :

- dès le chargement, à chaque changement d'étape (wizard), après l'envoi (page de remerciement) et à
  chaque changement de mise en page (champs conditionnels, erreurs, largeur du cadre) ;
- le message ne porte **que** `{ type: "trameforms:resize", height: <px> }` : jamais une valeur de
  champ, jamais un état de soumission ;
- l'extrait écoute ces messages (en vérifiant l'origine) et ajuste `height` de l'iframe, plafonnée
  côté hôte.

Le script de la route est un module servi par l'application (jamais inline), donc compatible avec une
CSP sans `unsafe-inline`.

## 4. Limites

- **Cookies tiers** : dans un iframe sur un site tiers, le navigateur peut cloisonner ou bloquer les
  cookies tiers. Le parcours visiteur actuel ne s'appuie pas sur des cookies, mais toute fonctionnalité
  à venir qui en dépendrait (session, mesure d'audience) devra être validée en contexte intégré.
- **ALTCHA dans un cadre** : l'anti-robot ALTCHA n'est pas fondé sur des cookies et fonctionne dans un
  cadre ; son défi est demandé à l'origine de l'instance. Vérifier sur les navigateurs ciblés.
- **Redirection de remerciement** : l'adresse réglée dans « Page de remerciement (redirection) » s'ouvre
  **dans le cadre**, pas dans la page hôte. Elle doit donc accepter d'être intégrée (`frame-ancestors`,
  `X-Frame-Options`), et la hauteur du cadre n'est plus ajustée ensuite. La page de remerciement
  intégrée n'a pas ces limites.
- **Widgets carte (Google Maps)** : le widget carte charge son script et la clé Google du site qui
  l'intègre n'est pas celle de Trameforms ; selon la configuration Google, l'affichage peut être
  restreint dans un iframe tiers. Tester en conditions réelles.
- **Domaine personnalisé (mode saas)** : l'extrait pointe sur l'origine de l'administration. Si le
  formulaire est servi sous un domaine personnalisé, adapter l'origine de l'extrait à ce domaine et
  ajouter l'origine du site intégrant à `EMBED_ALLOWED_ORIGINS` de l'instance concernée.
- **Fond transparent** : la route d'intégration n'a pas de fond (`embed.css` retire aussi celui du
  `body`) ; c'est la page hôte qui fournit le cadre, le fond et les espacements. Le texte garde la
  charte de l'instance : sur un fond d'hôte sombre, prévoir un fond clair derrière l'iframe.
- **Mode sombre du visiteur** : `/f` et `/embed` restent en clair (`globals.css` réserve la palette
  sombre aux autres écrans). Une instance antérieure au 22/12/2026 affiche un cadre presque noir :
  la mettre à jour avant d'intégrer.

## 5. Tests

- `src/lib/embed-policy.test.ts` — `frame-ancestors` selon `EMBED_ALLOWED_ORIGINS` (vide → `*`, liste
  → origines, liste invalide → `'none'`).
- `src/lib/public-form.test.ts` — résolution partagée : formulaire archivé/inexistant → `null` (404),
  espace résolu par l'hôte.
- `src/app/embed/[slug]/page.test.ts` — formulaire fermé : message à la place du formulaire.
- `src/lib/tokens.test.ts` — la palette sombre ne s'applique pas aux pages publiques.
- `src/app/embed/[slug]/resizer.test.ts` — le message ne transmet que le type et la hauteur.
- `src/app/admin/forms/[id]/embed-snippet.test.ts` — extrait correct (échappement HTML, slug encodé).
