import { defineField, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: ids.SUBMISSION_FORM_FIELD_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: ids.SUBMISSION_OBJECT_UNIVERSAL_IDENTIFIER,
  type: FieldType.RELATION,
  name: 'form',
  label: 'Form',
  icon: 'IconForms',
  isUIEditable: false,
  relationTargetObjectMetadataUniversalIdentifier: ids.FORM_OBJECT_UNIVERSAL_IDENTIFIER,
  relationTargetFieldMetadataUniversalIdentifier: ids.FORM_SUBMISSIONS_FIELD_UNIVERSAL_IDENTIFIER,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'formId',
  },
});
