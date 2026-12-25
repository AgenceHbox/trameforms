import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, CommandLink } from 'twenty-sdk/front-component';

import { OPEN_FORMS_COMMAND_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';

// Composant headless de la commande « Open Trameforms forms » : l'hôte rend le CommandLink
// quand la commande est invoquée dans la palette. Aucun texte affiché par ce composant.
const OpenForms = () => <CommandLink to={AppPath.RecordIndexPage} params={{ objectNamePlural: 'trameformsForms' }} />;

export default defineFrontComponent({
  universalIdentifier: OPEN_FORMS_COMMAND_FRONT_COMPONENT_UNIVERSAL_IDENTIFIER,
  name: 'Open Trameforms forms',
  isHeadless: true,
  component: OpenForms,
});
