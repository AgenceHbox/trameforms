// Widgets livrés avec Trameforms, tels que la bibliothèque les montre : visibles, jamais modifiables.
// Même liste que les palettes : un module extra n'y figure que si l'instance l'active (extras.ts).

import { enabledExtraWidgets } from "./extras";
import type { WidgetCategory } from "./library";
import type { WidgetPermission } from "./manifest";
import { latestWidgetByType, loadWidgetRegistry, type RegisteredWidget } from "./registry";

// Catégorie et icône, que le contrat des widgets du dépôt ne porte pas, par type de composant.
const PRESENTATION: Record<string, { category: WidgetCategory; icon: string }> = {
  adresse: { category: "location", icon: "map-pin" },
  carte: { category: "location", icon: "map" },
  geocomplete: { category: "location", icon: "map-pin" },
  signatureDessin: { category: "other", icon: "signature" },
  listeClassable: { category: "choice", icon: "arrow-up-down" },
};

export type ShippedWidget = {
  key: string;
  type: string;
  version: string;
  name: string;
  summary: string;
  author: string;
  category: WidgetCategory;
  icon: string;
  permissions: WidgetPermission[];
};

export function shippedWidgets(
  env: Record<string, string | undefined> = process.env,
  registry: RegisteredWidget[] = loadWidgetRegistry(),
): ShippedWidget[] {
  const extras = enabledExtraWidgets(env, registry);
  return [...new Set(registry.map((widget) => widget.type))].flatMap((type) => {
    const widget = latestWidgetByType(type, registry);
    if (!widget || (widget.extra && !extras.includes(widget.id))) return [];
    const { id, version, manifest } = widget;
    return [
      {
        key: id,
        type,
        version,
        name: manifest.label,
        summary: manifest.description,
        author: manifest.author,
        ...(PRESENTATION[type] ?? { category: "other", icon: "puzzle" }),
        permissions: manifest.permissions,
      },
    ];
  });
}
