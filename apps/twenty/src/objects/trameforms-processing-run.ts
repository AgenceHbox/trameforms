import { defineObject, FieldType } from 'twenty-sdk/define';

import * as ids from 'src/constants/universal-identifiers';

// Un traitement Trameforms = une tentative de rattachement d'une soumission (première livraison,
// reprise après erreur ou soumission PARTIAL). Avant d'écrire, l'app crée la fiche avec
// `claimKey` = clé d'idempotence : ce champ est unique, donc une seule livraison à la fois passe,
// les autres reçoivent 409. À la fin, `claimKey` est suffixé (la clé redevient libre) et la fiche
// reste comme journal du traitement. Aucune donnée personnelle : clés et identifiants techniques.
// Libellés en anglais (langue source) ; limitation SDK : options SELECT non traduisibles.
export default defineObject({
  universalIdentifier: ids.PROCESSING_RUN_OBJECT_UNIVERSAL_IDENTIFIER,
  nameSingular: 'trameformsProcessingRun',
  namePlural: 'trameformsProcessingRuns',
  labelSingular: 'Trameforms processing run',
  labelPlural: 'Trameforms processing runs',
  description: 'Claim and outcome of each attachment of a Trameforms submission (diagnostic).',
  icon: 'IconLock',
  isUICreatable: false,
  isSearchable: false,
  labelIdentifierFieldMetadataUniversalIdentifier: ids.PROCESSING_RUN_NAME_FIELD_UNIVERSAL_IDENTIFIER,
  fields: [
    {
      universalIdentifier: ids.PROCESSING_RUN_NAME_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'name',
      label: 'Processing run',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_IDEMPOTENCY_KEY_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'idempotencyKey',
      label: 'Idempotency key',
      description: 'Idempotency key of the processed Trameforms submission.',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_CLAIM_KEY_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'claimKey',
      label: 'Lock key',
      description: 'Holds the idempotency key during processing (unique: one processing at a time), suffixed on release.',
      isUnique: true,
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_DELIVERY_ID_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.TEXT,
      name: 'deliveryId',
      label: 'Delivery',
      description: 'Identifier of the Trameforms outbox delivery (diagnostic).',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_CLAIMED_AT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.DATE_TIME,
      name: 'claimedAt',
      label: 'Started at',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_RELEASED_AT_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.DATE_TIME,
      name: 'releasedAt',
      label: 'Finished at',
      description: 'Empty: the processing is running, or could not release its lock.',
      isUIEditable: false,
    },
    {
      universalIdentifier: ids.PROCESSING_RUN_OUTCOME_FIELD_UNIVERSAL_IDENTIFIER,
      type: FieldType.SELECT,
      name: 'outcome',
      label: 'Outcome',
      isUIEditable: false,
      options: [
        { value: 'SYNCED', label: 'Synced', position: 0, color: 'green' },
        { value: 'PARTIAL', label: 'Partial', position: 1, color: 'orange' },
        { value: 'ERROR', label: 'Error', position: 2, color: 'red' },
        { value: 'INVALID_MAPPING', label: 'Invalid mapping', position: 3, color: 'red' },
        { value: 'DUPLICATE', label: 'Duplicate ignored', position: 4, color: 'gray' },
        { value: 'REFUSED', label: 'Refused (already running)', position: 5, color: 'gray' },
        { value: 'ABANDONED', label: 'Abandoned (retried)', position: 6, color: 'purple' },
      ],
    },
  ],
});
