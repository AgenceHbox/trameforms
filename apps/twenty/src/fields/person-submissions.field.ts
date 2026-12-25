import { defineField, FieldType, RelationType, STANDARD_OBJECT } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: ids.PERSON_SUBMISSIONS_FIELD_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: STANDARD_OBJECT.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'trameformsSubmissions',
  label: 'Trameforms submissions',
  icon: 'IconInbox',
  relationTargetObjectMetadataUniversalIdentifier: ids.SUBMISSION_OBJECT_UNIVERSAL_IDENTIFIER,
  relationTargetFieldMetadataUniversalIdentifier: ids.SUBMISSION_PERSON_FIELD_UNIVERSAL_IDENTIFIER,
  universalSettings: { relationType: RelationType.ONE_TO_MANY },
});
