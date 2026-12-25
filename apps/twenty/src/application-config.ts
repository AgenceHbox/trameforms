import { defineApplication, FieldType } from 'twenty-sdk/define';

import {
  APP_DESCRIPTION,
  APP_DISPLAY_NAME,
  APPLICATION_UNIVERSAL_IDENTIFIER,
  ACCEPT_PAYLOAD_MAPPING_VARIABLE_UNIVERSAL_IDENTIFIER,
  API_KEY_VARIABLE_UNIVERSAL_IDENTIFIER,
  API_URL_VARIABLE_UNIVERSAL_IDENTIFIER,
  DEFAULT_MAPPING_VARIABLE_UNIVERSAL_IDENTIFIER,
  TOLERANCE_SECONDS_VARIABLE_UNIVERSAL_IDENTIFIER,
  WEBHOOK_SECRET_PREVIOUS_VARIABLE_UNIVERSAL_IDENTIFIER,
  WEBHOOK_SECRET_VARIABLE_UNIVERSAL_IDENTIFIER,
} from 'src/constants/universal-identifiers';

// Réglages de l'app (Settings > Apps > Trameforms). Les secrets ne sont jamais renvoyés au
// navigateur ; ils n'existent qu'au runtime des logic functions (process.env).
// Limitation du SDK Twenty 2.54 : les libellés des variables d'application ne sont pas
// traduisibles par les catalogues (seuls objets, champs, vues, pages, commandes et menus le
// sont) — ils sont donc rédigés en anglais, langue source de l'app.
export default defineApplication({
  universalIdentifier: APPLICATION_UNIVERSAL_IDENTIFIER,
  displayName: APP_DISPLAY_NAME,
  description: APP_DESCRIPTION,
  applicationVariables: {
    TRAMEFORMS_WEBHOOK_SECRET: {
      universalIdentifier: WEBHOOK_SECRET_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Signature secret',
      description:
        'Secret shared with the Trameforms instance (TWENTY_WEBHOOK_SECRET), at least 32 random bytes. Any delivery whose signature does not match is refused.',
      isSecret: true,
      isRequired: true,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_WEBHOOK_SECRET_PREVIOUS: {
      universalIdentifier: WEBHOOK_SECRET_PREVIOUS_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Previous secret (rotation)',
      description:
        'Old secret, still accepted during a rotation. Clear it once Trameforms has moved to the new secret.',
      isSecret: true,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_SIGNATURE_TOLERANCE_SECONDS: {
      universalIdentifier: TOLERANCE_SECONDS_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Anti-replay window (seconds)',
      description: 'Maximum accepted gap between the signed timestamp and Twenty time (60 to 900, 300 by default).',
      type: FieldType.NUMBER,
      value: 300,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_DEFAULT_MAPPING: {
      universalIdentifier: DEFAULT_MAPPING_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Default mapping',
      description:
        'JSON mapping applied to forms whose record has no mapping of its own (format: docs/twenty-connecteur.md in the Trameforms repository). Empty: submissions are recorded without creating or updating any Person or Company.',
      type: FieldType.RAW_JSON,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_ACCEPT_PAYLOAD_MAPPING: {
      universalIdentifier: ACCEPT_PAYLOAD_MAPPING_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Accept the signed mapping from Trameforms',
      description: 'Enabled by default. Disable to enforce the fallback mapping of the record or of the app.',
      type: FieldType.BOOLEAN,
      value: true,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_API_URL: {
      universalIdentifier: API_URL_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'Trameforms instance URL',
      description:
        'Base URL of the Trameforms instance the console writes to (for example https://forms.client.fr). https required (http accepted for localhost only). Used by the console route only; never sent to the browser.',
      isRequired: false,
      scope: 'WORKSPACE',
    },
    TRAMEFORMS_API_KEY: {
      universalIdentifier: API_KEY_VARIABLE_UNIVERSAL_IDENTIFIER,
      label: 'API key (v1)',
      description:
        'API key created in the Trameforms administration (tfk_…), with the scopes the console needs: forms:read, forms:write, forms:publish, submissions:read, deliveries:retry. Kept server-side only; never sent to the browser.',
      isSecret: true,
      isRequired: false,
      scope: 'WORKSPACE',
    },
  },
});
