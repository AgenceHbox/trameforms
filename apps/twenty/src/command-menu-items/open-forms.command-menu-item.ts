import { CommandMenuItemAvailabilityType, defineCommandMenuItem } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Commande globale (palette de commandes) : ouvre la liste des formulaires Trameforms.
// Le composant front lié rend le CommandLink que l'hôte interprète.
export default defineCommandMenuItem({
  universalIdentifier: ids.OPEN_FORMS_COMMAND_MENU_ITEM_UNIVERSAL_IDENTIFIER,
  label: 'Open Trameforms forms',
  availabilityType: CommandMenuItemAvailabilityType.GLOBAL,
  frontComponentUniversalIdentifier: ids.OPEN_FORMS_COMMAND_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER,
});
