import { defineField, FieldType, STANDARD_OBJECT } from 'twenty-sdk/define';

import { NOTE_KEY_FIELD_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';

// Champ « Clé Trameforms » ajouté à l'objet standard Note : clé d'idempotence de la soumission
// dont la note est issue. Unique : la création d'une note est atomique par soumission (une note
// par soumission, même après un échec ou une reprise), et la note se retrouve par cette clé même
// quand la fiche Soumission n'a pas pu enregistrer son identifiant.
export default defineField({
  universalIdentifier: NOTE_KEY_FIELD_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: STANDARD_OBJECT.note.universalIdentifier,
  type: FieldType.TEXT,
  name: 'trameformsKey',
  label: 'Trameforms key',
  description: 'Idempotency key of the Trameforms submission this note comes from (unique). Do not modify.',
  icon: 'IconKey',
  isUnique: true,
  isUIEditable: false,
});
