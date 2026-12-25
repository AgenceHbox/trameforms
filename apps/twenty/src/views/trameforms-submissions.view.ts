import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Soumissions, les plus récentes d'abord, avec liens vers le formulaire, la Personne et l'Entreprise.
export default defineView({
  universalIdentifier: ids.SUBMISSIONS_VIEW_UNIVERSAL_IDENTIFIER,
  name: 'Trameforms submissions',
  objectUniversalIdentifier: ids.SUBMISSION_OBJECT_UNIVERSAL_IDENTIFIER,
  type: ViewType.TABLE,
  icon: 'IconInbox',
  position: 0,
  fields: [
    { universalIdentifier: ids.SUBMISSIONS_VIEW_NAME_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_NAME_FIELD_UNIVERSAL_IDENTIFIER, position: 0, isVisible: true, size: 280 },
    { universalIdentifier: ids.SUBMISSIONS_VIEW_STATUS_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_STATUS_FIELD_UNIVERSAL_IDENTIFIER, position: 1, isVisible: true, size: 130 },
    { universalIdentifier: ids.SUBMISSIONS_VIEW_FORM_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_FORM_FIELD_UNIVERSAL_IDENTIFIER, position: 2, isVisible: true, size: 220 },
    { universalIdentifier: ids.SUBMISSIONS_VIEW_PERSON_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_PERSON_FIELD_UNIVERSAL_IDENTIFIER, position: 3, isVisible: true, size: 200 },
    { universalIdentifier: ids.SUBMISSIONS_VIEW_COMPANY_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_COMPANY_FIELD_UNIVERSAL_IDENTIFIER, position: 4, isVisible: true, size: 200 },
    { universalIdentifier: ids.SUBMISSIONS_VIEW_SUBMITTED_AT_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_SUBMITTED_AT_FIELD_UNIVERSAL_IDENTIFIER, position: 5, isVisible: true, size: 180 },
  ],
  sorts: [
    { universalIdentifier: ids.SUBMISSIONS_VIEW_SORT_UNIVERSAL_IDENTIFIER, fieldMetadataUniversalIdentifier: ids.SUBMISSION_SUBMITTED_AT_FIELD_UNIVERSAL_IDENTIFIER, direction: ViewSortDirection.DESC },
  ],
});
