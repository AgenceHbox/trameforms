# Paquet d'exemple : `exemple.note`

Note de 1 à 5 en boutons. Paquet de démonstration du flux d'import contrôlé
(`docs/widgets/importer-un-paquet.md`) ; il n'est pas au registre de l'instance.

- Valeur : chaîne `"1"` à `"5"` (`value.schema` : `enum`).
- Réglage : `libelleMax`, libellé affiché à côté de la note maximale.
- Permissions : aucune (ni réseau, ni stockage).

Vérification : `npx tsx scripts/import-widget.ts widgets/exemples/paquet-note --type note`
