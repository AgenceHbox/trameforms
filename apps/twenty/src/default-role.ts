import { defineApplicationRole } from 'twenty-sdk/define';

import { APP_DISPLAY_NAME, DEFAULT_ROLE_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';

// Lecture et écriture (Personnes, Entreprises, notes, fiches Trameforms) ; aucune suppression.
// Limitation SDK : le libellé d'un rôle n'est pas traduisible par les catalogues — anglais source.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: `${APP_DISPLAY_NAME} — functions role`,
  description: `${APP_DISPLAY_NAME}: reads and writes records, never deletes.`,
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
});
