import { defineView, ViewType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Liste des formulaires ; la fiche d'un formulaire montre ses soumissions (relation).
export default defineView({
  universalIdentifier: ids.FORMS_VIEW_UNIVERSAL_IDENTIFIER,
  name: 'Trameforms forms',
  objectUniversalIdentifier: ids.FORM_OBJECT_UNIVERSAL_IDENTIFIER,
  type: ViewType.TABLE,
  icon: 'IconForms',
  position: 0,
  fields: [
    { universalIdentifier: ids.FORMS_VIEW_NAME_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.FORM_NAME_FIELD_UNIVERSAL_IDENTIFIER, position: 0, isVisible: true, size: 280 },
    { universalIdentifier: ids.FORMS_VIEW_SLUG_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.FORM_SLUG_FIELD_UNIVERSAL_IDENTIFIER, position: 1, isVisible: true, size: 200 },
    { universalIdentifier: ids.FORMS_VIEW_VERSION_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.FORM_VERSION_FIELD_UNIVERSAL_IDENTIFIER, position: 2, isVisible: true, size: 120 },
    { universalIdentifier: ids.FORMS_VIEW_LAST_SUBMISSION_AT_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.FORM_LAST_SUBMISSION_AT_FIELD_UNIVERSAL_IDENTIFIER, position: 3, isVisible: true, size: 180 },
  ],
});
