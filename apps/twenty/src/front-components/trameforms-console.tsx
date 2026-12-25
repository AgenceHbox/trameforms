import { defineFrontComponent } from 'twenty-sdk/define';
import { useTranslate } from 'twenty-sdk/front-component';

import { CONSOLE_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';
import { ConsoleView } from 'src/console/ConsoleView';
import { callConsoleApi } from 'src/lib/console-client';

// Composant front Twenty de la console Trameforms : adaptateur mince au-dessus de
// src/console/ConsoleView.tsx, qui porte toute la logique. Le traducteur vient de l'hôte
// (catalogues locales/*.json, source anglaise) et l'appel API part vers la route authentifiée
// POST /s/trameforms/api de l'app via RestApiClient (src/lib/console-client) : l'adresse y est
// résolue en absolu, une adresse relative échouant dans le bac à sable. La clé API Trameforms ne
// quitte jamais le serveur (elle y est attachée par la logic function). Le jeton Twenty de
// l'utilisateur est demandé à l'hôte (requestAccessTokenRefresh).

const TrameformsConsole = () => {
  const { t } = useTranslate();
  return <ConsoleView t={t} callApi={callConsoleApi} />;
};

export default defineFrontComponent({
  universalIdentifier: CONSOLE_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER,
  name: 'Trameforms console',
  description: 'Create, visually edit, publish, map and retry Trameforms forms from Twenty, through the v1 write API.',
  component: TrameformsConsole,
});
