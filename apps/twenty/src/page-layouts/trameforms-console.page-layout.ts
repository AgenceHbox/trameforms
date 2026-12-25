import { definePageLayout, PageLayoutTabLayoutMode, PageLayoutWidgetVerticalListHeightBehavior } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Page « Console » : le composant front Trameforms (créer, éditer, publier, mapper, relancer)
// occupe toute la page. Libellés en anglais (langue source) ; français via locales/fr-FR.json.
export default definePageLayout({
  universalIdentifier: ids.CONSOLE_PAGE_LAYOUT_UNIVERSAL_IDENTIFIER,
  name: 'Trameforms console',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: ids.CONSOLE_PAGE_LAYOUT_TAB_UNIVERSAL_IDENTIFIER,
      title: 'Console',
      position: 0,
      icon: 'IconForms',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: ids.CONSOLE_PAGE_WIDGET_UNIVERSAL_IDENTIFIER,
          title: 'Trameforms console',
          type: 'FRONT_COMPONENT',
          heightBehavior: PageLayoutWidgetVerticalListHeightBehavior.TAB_VIEWPORT,
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: ids.CONSOLE_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER,
          },
        },
      ],
    },
  ],
});
