// Icônes proposées pour un widget de bibliothèque : noms Lucide, liste fermée. Un nom inconnu (widget
// importé, ancienne version) s'affiche avec DEFAULT_WIDGET_ICON, jamais comme une erreur.
//
// Dessins : src/components/widget-icon.tsx sur le site ; apps/timon/src/ui/widget-icons.js et
// apps/twenty/src/lib/form-editor/widget-icons.ts dans les plugins, produits par
// scripts/generate-widget-icons.mjs (à relancer quand cette liste change).

export const DEFAULT_WIDGET_ICON = "puzzle";

export const WIDGET_ICONS = [
  "puzzle",
  "type",
  "list",
  "list-checks",
  "square-check",
  "toggle-left",
  "arrow-up-down",
  "table",
  "calendar",
  "clock",
  "timer",
  "map-pin",
  "map",
  "phone",
  "mail",
  "link",
  "globe",
  "image",
  "video",
  "camera",
  "music",
  "paperclip",
  "signature",
  "calculator",
  "hash",
  "euro",
  "percent",
  "gauge",
  "chart-column",
  "sliders-horizontal",
  "palette",
  "qr-code",
  "credit-card",
  "shopping-cart",
  "user",
  "users",
  "building-2",
  "graduation-cap",
  "star",
  "heart",
  "smile",
  "info",
  "shield-check",
  "megaphone",
] as const;

export type WidgetIconName = (typeof WIDGET_ICONS)[number];

export const widgetIconName = (name: unknown): WidgetIconName =>
  WIDGET_ICONS.find((icon) => icon === name) ?? DEFAULT_WIDGET_ICON;
