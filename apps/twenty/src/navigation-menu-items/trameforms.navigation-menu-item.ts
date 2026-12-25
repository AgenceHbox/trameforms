import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Dossier « Trameforms » du menu latéral.
export default defineNavigationMenuItem({
  universalIdentifier: ids.NAVIGATION_FOLDER_UNIVERSAL_IDENTIFIER,
  type: NavigationMenuItemType.FOLDER,
  name: 'Trameforms',
  icon: 'IconForms',
  position: 0,
});
