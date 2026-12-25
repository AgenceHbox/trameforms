// Point d'enregistrement navigateur des widgets (ADR 0002) : chaque VERSION du registre
// (widgets/registry.json, revu dans Git) a ici son module, enregistré sous le type Formio de
// cette version (runtimeWidgetType, ex. carte__1_0_0). Le serveur réécrit les types du schéma
// vers la version épinglée (schemaForRender) : un formulaire publié se rend avec le code qu'il a
// figé, même après l'arrivée d'une version plus récente. Une version au registre sans module ici
// est une incohérence de revue : elle est signalée, jamais silencieuse.

import { SERVICES_ADRESSE } from "@/lib/adresse";
import { runtimeWidgetType } from "@/lib/widgets/pinning";
import { loadWidgetRegistry, widgetRef } from "@/lib/widgets/registry";
import { registerAdresseComponent } from "./adresse-component";
import { registerCarteComponent, type GestionnaireGoogle } from "./carte-component";
import { registerGeoCompleteComponent } from "./geocomplete-component";
import { registerLibraryWidgetComponent } from "./library-widget-component";
import { registerListeClassableComponent } from "./liste-classable-component";
import { registerSignatureComponent } from "./signature-component";

type FormioComponents = Parameters<typeof registerCarteComponent>[0];
type RegisterWidget = (Components: FormioComponents, type: string, gestionnaire?: GestionnaireGoogle) => void;

export const WIDGET_MODULES: Record<string, RegisterWidget> = {
  // Une version d'adresse garde le service qu'annonce son manifeste (src/lib/adresse.ts).
  [widgetRef("hbox.adresse", "1.0.0")]: (Components, type) => registerAdresseComponent(Components, type, SERVICES_ADRESSE["1.0.0"]),
  [widgetRef("hbox.adresse", "1.1.0")]: (Components, type) => registerAdresseComponent(Components, type, SERVICES_ADRESSE["1.1.0"]),
  [widgetRef("hbox.carte", "1.0.0")]: registerCarteComponent,
  // 1.1.0 : libellés des réglages seulement, même composant.
  [widgetRef("hbox.carte", "1.1.0")]: registerCarteComponent,
  [widgetRef("hbox.signature", "1.0.0")]: registerSignatureComponent,
  [widgetRef("hbox.liste-classable", "1.0.0")]: registerListeClassableComponent,
  // Choix Google propre aux champs GeoComplete (distinct de celui des cartes) : `gestionnaire` ignoré.
  [widgetRef("hbox.geocomplete", "1.0.0")]: (Components, type) => registerGeoCompleteComponent(Components, type),
  [widgetRef("hbox.geocomplete", "1.1.0")]: (Components, type) => registerGeoCompleteComponent(Components, type),
};

// `gestionnaire` : le choix Google de la page montée (un par formulaire), transmis au widget carte.
export function registerWidgets(Components: FormioComponents, gestionnaire?: GestionnaireGoogle) {
  // Widgets de bibliothèque (ADR 0003) : un seul composant, qui n'affiche qu'un cadre isolé.
  registerLibraryWidgetComponent(Components);
  for (const widget of loadWidgetRegistry()) {
    const ref = widgetRef(widget.id, widget.version);
    const register = WIDGET_MODULES[ref];
    if (register) register(Components, runtimeWidgetType(widget), gestionnaire);
    else console.error(`Widget « ${ref} » au registre sans module d'enregistrement (src/app/f/[slug]/widgets.ts).`);
  }
}
