# Relier les réponses à Twenty (votre CRM)

Trameforms peut reporter chaque réponse dans votre CRM **Twenty** : créer une fiche de contact, la
compléter, ou la rattacher à une entreprise. On appelle cela le **mapping** (la correspondance entre
les questions du formulaire et les champs du CRM).

## 1. Vérifier la connexion

La connexion entre Trameforms et votre Twenty est réglée une fois pour toutes, côté administration.
Si elle n'est pas faite, la partie **Relier les réponses au CRM** affiche un message et vous renvoie
vers la page **Connexions** (ou vous demande de contacter votre administrateur). Faites configurer la
connexion avant de continuer.

## 2. Ouvrir l'éditeur

Sur la page du formulaire, descendez à la section **Relier les réponses au CRM**.

- S'il n'y a encore aucune question, ajoutez-en d'abord dans le builder.
- Au premier chargement, la liste des champs du CRM se charge automatiquement.

## 3. Faire correspondre les questions

Le tableau affiche **chaque question** du formulaire. Pour chacune, dans la colonne **Remplir dans le
CRM**, choisissez le champ de Twenty qu'elle doit remplir (par exemple, la question « Adresse e-mail »
vers « E-mail principal »). Laissez « Ne pas copier » pour une question que vous ne voulez pas reporter.

La colonne **Si la fiche existe déjà** indique le comportement :

- **Compléter si vide** (choix par défaut) : ne remplir que ce qui est vide ;
- **Ne jamais modifier** : ne rien changer sur une fiche existante ;
- **Toujours remplacer** : écraser la valeur existante.

## 4. Choisir comment retrouver la fiche

Dans **Retrouver une fiche existante par**, indiquez le champ qui identifie la personne (en général
l'e-mail) et, si besoin, celui qui identifie l'entreprise. Sans cette clé, aucune fiche n'est créée ni
modifiée. Le champ conseillé est signalé.

## 5. Vérifier et enregistrer

- La zone **Résultat attendu** résume en une phrase ce qui se passera : « Chaque réponse crée ou
  complète une Personne retrouvée par son e-mail… ».
- Cochez **Ajouter une note avec toutes les réponses** si vous voulez conserver l'intégralité de la
  réponse dans une note de la fiche.
- Cliquez sur **Enregistrer les correspondances**.

Le mapping s'applique aux réponses suivantes. Vous pouvez le modifier à tout moment sans republier le
formulaire.

> Le lien « Voir le format technique » est réservé à l'opérateur : vous n'en avez pas besoin.
