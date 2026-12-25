import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Entrée « Console » du dossier « Trameforms » du menu latéral, vers la page de la console.
export default defineNavigationMenuItem({
  universalIdentifier: ids.CONSOLE_NAVIGATION_MENU_ITEM_UNIVERSAL_IDENTIFIER,
  type: NavigationMenuItemType.PAGE_LAYOUT,
  name: 'Console',
  icon: 'IconForms',
  position: 2,
  pageLayoutUniversalIdentifier: ids.CONSOLE_PAGE_LAYOUT_UNIVERSAL_IDENTIFIER,
  folderUniversalIdentifier: ids.NAVIGATION_FOLDER_UNIVERSAL_IDENTIFIER,
});
