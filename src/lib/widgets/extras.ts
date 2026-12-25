// Modules extra : widgets sur mesure livrés avec Trameforms mais absents des palettes par défaut.
//
// Un widget est extra quand son entrée au registre porte « extra: true » (widgets/registry.json).
// L'instance l'active avec TRAMEFORMS_EXTRA_WIDGETS, liste d'identifiants séparés par des virgules
// (ex. « editeur.mon-widget »). Sans ce réglage, l'éditeur du site et ceux des plugins
// (GET /api/v1/widgets) ne le proposent pas.
//
// L'activation ne concerne QUE la palette. Un formulaire qui contient déjà un widget extra
// s'affiche, se modifie, se publie et se valide de la même façon, que le module soit actif ou non.

import { widgetPaletteEntries } from "./palette";
import { loadWidgetRegistry, type RegisteredWidget } from "./registry";

export function enabledExtraWidgets(
  env: Record<string, string | undefined> = process.env,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
): string[] {
  const asked = new Set((env.TRAMEFORMS_EXTRA_WIDGETS ?? "").split(",").map((id) => id.trim()).filter(Boolean));
  const known = new Set(registry.filter((widget) => widget.extra).map((widget) => widget.id));
  return [...asked].filter((id) => known.has(id));
}

// Widgets proposés par cette instance, pour les éditeurs des plugins : aucun détail interne.
export function availableWidgets(
  env: Record<string, string | undefined> = process.env,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
) {
  const enabled = enabledExtraWidgets(env, registry);
  return widgetPaletteEntries(registry)
    .filter((entry) => !entry.extra || enabled.includes(entry.id))
    .map(({ type, id, version, title, extra }) => ({ type, id, version, label: title, extra }));
}
