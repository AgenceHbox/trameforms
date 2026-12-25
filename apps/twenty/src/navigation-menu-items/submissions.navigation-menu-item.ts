import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: ids.SUBMISSIONS_NAVIGATION_UNIVERSAL_IDENTIFIER,
  type: NavigationMenuItemType.VIEW,
  name: 'Submissions',
  icon: 'IconInbox',
  position: 1,
  viewUniversalIdentifier: ids.SUBMISSIONS_VIEW_UNIVERSAL_IDENTIFIER,
  folderUniversalIdentifier: ids.NAVIGATION_FOLDER_UNIVERSAL_IDENTIFIER,
});
