import { defineObject, FieldType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Un formulaire Trameforms, créé à sa première soumission reçue. Les champs « Trameforms »
// (nom, slug, version, dernière soumission) sont tenus à jour par l'app ; le mapping est saisi
// par l'équipe et n'est jamais modifié par une livraison.
// Libellés en anglais (langue source) : le français vient du catalogue locales/fr-FR.json.
export default defineObject({
  universalIdentifier: ids.FORM_OBJECT_UNIVERSAL_IDENTIFIER,
  nameSingular: 'trameformsForm',
  namePlural: 'trameformsForms',
  labelSingular: 'Trameforms form',
  labelPlural: 'Trameforms forms',
  description: 'Forms whose submissions arrive from Trameforms.',
  icon: 'IconForms',
  isUICreatable: false,
  labelIdentifierFieldMetadataUniversalIdentifier: ids.FORM_NAME_FIELD_UNIVERSAL_IDENTIFIER,
  fields: [
    {
      universalIdentifier: ids.FORM_NAME_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'name',
      label: 'Title',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.FORM_KEY_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'formKey',
      label: 'Trameforms identifier',
      description: 'Identifier of the form in Trameforms: delivery matching key.',
      isUnique: true,
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.FORM_SLUG_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'slug',
      label: 'Address (slug)',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.FORM_VERSION_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.NUMBER,
      name: 'lastVersion',
      label: 'Last version received',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.FORM_LAST_SUBMISSION_AT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.DATE_TIME,
      name: 'lastSubmissionAt',
      label: 'Last submission',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.FORM_MAPPING_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.RAW_JSON,
      name: 'mapping',
      label: 'Fallback mapping to the CRM',
      description:
        'Advanced fallback for older deliveries without a mapping received from Trameforms. Empty: app default mapping.',
    },
    { universalIdentifier: ids.FORM_RECEIVED_MAPPING_FIELD_UNIVERSAL_IDENTIFIER, type: FieldType.RAW_JSON, name: 'receivedMapping', label: 'Mapping received from Trameforms', description: 'Read-only copy of the last signed mapping received.', isUIEditable: false },
    { universalIdentifier: ids.FORM_RECEIVED_MAPPING_REVISION_FIELD_UNIVERSAL_IDENTIFIER, type: FieldType.NUMBER, name: 'receivedMappingRevision', label: 'Received mapping revision', isUIEditable: false },
  ],
});
