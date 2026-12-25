import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: ids.FORMS_NAVIGATION_UNIVERSAL_IDENTIFIER,
  type: NavigationMenuItemType.VIEW,
  name: 'Forms',
  icon: 'IconForms',
  position: 0,
  viewUniversalIdentifier: ids.FORMS_VIEW_UNIVERSAL_IDENTIFIER,
  folderUniversalIdentifier: ids.NAVIGATION_FOLDER_UNIVERSAL_IDENTIFIER,
});
