import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: ids.FORM_SUBMISSIONS_FIELD_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: ids.FORM_OBJECT_UNIVERSAL_IDENTIFIER,
  type: FieldType.RELATION,
  name: 'submissions',
  label: 'Submissions',
  icon: 'IconInbox',
  isUIEditable: false,
  relationTargetObjectMetadataUniversalIdentifier: ids.SUBMISSION_OBJECT_UNIVERSAL_IDENTIFIER,
  relationTargetFieldMetadataUniversalIdentifier: ids.SUBMISSION_FORM_FIELD_UNIVERSAL_IDENTIFIER,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
