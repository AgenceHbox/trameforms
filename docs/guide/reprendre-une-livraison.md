# Reprendre une livraison en échec

Quand une réponse est envoyée à sa destination (votre CRM Twenty, par exemple), on parle de
**livraison**. Si la destination est momentanément indisponible ou refuse l'envoi, la livraison passe
en **échec**. La réponse, elle, reste bien enregistrée : seul l'envoi est à relancer.

## 1. Repérer l'échec

Ouvrez la réponse concernée (voir [Lire les réponses](lire-les-reponses.md)). Dans la partie
**Livraisons**, une livraison en échec est signalée par le mot « échouée », avec le motif dans la
colonne **Dernière erreur**.

## 2. Relancer une livraison

À côté de la livraison en échec, cliquez sur **Rejouer**. La livraison est remise en file d'attente et
sera retentée automatiquement.

## 3. Reprendre plusieurs envois à la fois (option avancée)

La page **Connexions** (menu du haut) regroupe les envois vers Twenty et propose des actions
d'ensemble :

- **Tester la connexion** : vérifie que Trameforms arrive à joindre Twenty, sans rien envoyer ;
- **Reprendre les livraisons abandonnées** : remet en attente toutes les livraisons qui ont été
  abandonnées après plusieurs tentatives ;
- **Rejouer une soumission précise** : relance une réponse à partir de son identifiant ;
- le tableau **10 derniers échecs** : cochez une ou plusieurs lignes puis **Rejouer la sélection**.

## Que faire si l'échec persiste ?

- Relancez la livraison ; si elle échoue à nouveau, le motif affiché vous oriente :
  - « Connexion à Twenty impossible » ou « Twenty est temporairement indisponible » : réessayez plus
    tard, puis relancez.
  - « Signature refusée » ou un message de configuration : la connexion à Twenty doit être revue.
    Utilisez **Tester la connexion** sur la page **Connexions**, ou contactez votre administrateur.
- La réponse n'est jamais perdue : elle reste consultable dans la liste des réponses.
