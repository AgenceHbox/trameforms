import { defineObject, FieldType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Une soumission reçue (une par clé d'idempotence). Conserve les réponses, le rapport de
// synchronisation (chemins de champs, jamais de secret) et les liens vers les fiches touchées.
// Libellés en anglais (langue source) ; le français vient du catalogue locales/fr-FR.json.
// Limitation SDK : les libellés des options SELECT ne sont pas traduisibles — anglais source.
export default defineObject({
  universalIdentifier: ids.SUBMISSION_OBJECT_UNIVERSAL_IDENTIFIER,
  nameSingular: 'trameformsSubmission',
  namePlural: 'trameformsSubmissions',
  labelSingular: 'Trameforms submission',
  labelPlural: 'Trameforms submissions',
  description: 'Responses received from Trameforms and their attachment to the CRM.',
  icon: 'IconInbox',
  isUICreatable: false,
  labelIdentifierFieldMetadataUniversalIdentifier: ids.SUBMISSION_NAME_FIELD_UNIVERSAL_IDENTIFIER,
  fields: [
    {
      universalIdentifier: ids.SUBMISSION_NAME_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'name',
      label: 'Submission',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_IDEMPOTENCY_KEY_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'idempotencyKey',
      label: 'Idempotency key',
      description: 'Unique: a repeated or replayed delivery never creates a second submission.',
      isUnique: true,
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_KEY_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'submissionKey',
      label: 'Trameforms identifier',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_DELIVERY_ID_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'deliveryId',
      label: 'Delivery',
      description: 'Identifier of the Trameforms outbox delivery (diagnostic).',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_STATUS_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.SELECT,
      name: 'status',
      label: 'Status',
      isUIEditable: false,
      defaultValue: "'RECEIVED'",
      options: [
        { value: 'RECEIVED', label: 'Received', position: 0, color: 'gray' },
        { value: 'SYNCED', label: 'Synced', position: 1, color: 'green' },
        { value: 'PARTIAL', label: 'Partial', position: 2, color: 'orange' },
        { value: 'ERROR', label: 'Error', position: 3, color: 'red' },
      ],
    },
    {
      universalIdentifier: ids.SUBMISSION_SUBMITTED_AT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.DATE_TIME,
      name: 'submittedAt',
      label: 'Submitted at',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_RECEIVED_AT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.DATE_TIME,
      name: 'receivedAt',
      label: 'Received at',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_FORM_VERSION_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.NUMBER,
      name: 'formVersion',
      label: 'Form version',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_PAYLOAD_SCHEMA_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'payloadSchema',
      label: 'Contract version',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_DATA_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.RAW_JSON,
      name: 'data',
      label: 'Responses',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_SYNC_REPORT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.RAW_JSON,
      name: 'syncReport',
      label: 'Attachment report',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.SUBMISSION_NOTE_ID_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'noteId',
      label: 'Created note',
      isUIEditable: false,
    },
  ],
});
