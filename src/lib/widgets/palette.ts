// Palette « Widgets H-Box » du builder admin Formio (ADR 0002).
//
// Logique sans DOM, testable : quels widgets le builder propose, sous quel type, avec quel schéma
// par défaut et quels réglages éditables. Le builder (src/app/admin/forms/[id]/builder-widgets.ts)
// ne fait qu'appliquer ce que ce module décide.
//
// Règles :
// - un widget apparaît une fois, sous son type Formio commun à toutes ses versions (ex. `carte`) :
//   le brouillon garde le type de base, l'épinglage id + version se fait à la publication ;
// - seule la version REVUE la plus récente est proposée (statut « specification » exclu) : celle
//   que la publication épinglera. Un formulaire publié n'est jamais touché par la palette ;
// - les réglages du composant viennent des `settings` déclaratifs du manifeste (aucun code du
//   widget ne décide de son propre formulaire de réglages) ;
// - aucun HTML fourni par un widget n'est injecté : les textes du manifeste sont échappés.

import { GOOGLE_KEY_PATTERN, HTTPS_URL_PATTERN } from "../geocomplete";
import type { WidgetManifest, WidgetSetting } from "./manifest";
import { latestWidgetByType, type RegisteredWidget } from "./registry";

export const PALETTE_GROUP_KEY = "trameforms";
export const PALETTE_GROUP_TITLE = "Widgets H-Box";
// Clé de l'onglet de réglages ajouté au formulaire d'édition du composant.
export const SETTINGS_TAB_KEY = "trameformsReglages";

// Icônes (noms Font Awesome attendus par Formio) des widgets connus ; défaut pour les autres.
const ICONS: Record<string, string> = {
  adresse: "map-marker",
  carte: "map",
  signatureDessin: "pencil",
  listeClassable: "sort",
};
const DEFAULT_ICON = "puzzle-piece";

// Noms affichés des choix d'un réglage, par type de widget et par réglage. La valeur enregistrée reste celle
// du manifeste (elle vient parfois de Jotform et fait partie du contrat) ; absente d'ici, elle s'affiche telle quelle.
const OPTION_LABELS: Record<string, Record<string, Record<string, string>>> = {
  geocomplete: { allowedCountry: { Worldwide: "Tous les pays", US: "États-Unis", UK: "Royaume-Uni" } },
  carte: { provider: { osm: "OpenStreetMap", google: "Google Maps" } },
};

// Réglages dont une valeur mal formée serait ignorée par le widget : la fenêtre le dit au lieu de l'enregistrer.
const SETTING_CHECKS: Record<string, { pattern: RegExp; message: string }> = {
  googleMapsKey: {
    pattern: GOOGLE_KEY_PATTERN,
    message: "Cette clé n'est pas complète : une clé Google commence par « AIza » et compte 39 caractères, sans espace. Copiez-la de nouveau, ou videz ce champ.",
  },
  politiqueConfidentialiteUrl: {
    pattern: HTTPS_URL_PATTERN,
    message: "Cette adresse ne peut pas être utilisée : elle doit commencer par https://. Corrigez-la, ou videz ce champ.",
  },
};

export type PaletteEntry = {
  type: string;
  id: string;
  version: string;
  title: string;
  description: string;
  icon: string;
  weight: number;
  permissions: string[];
  // Module extra (extras.ts) : enregistré dans le builder, montré seulement si l'instance l'active.
  extra: boolean;
  // Schéma du composant posé dans le brouillon quand on le glisse dans le formulaire.
  schema: Record<string, unknown>;
};

export type BuilderComponentInfo = {
  title: string;
  key: string;
  icon: string;
  group: string;
  weight: number;
  schema: Record<string, unknown>;
  // Affichée sous le nom dans la palette de l'éditeur (React) ; Formio ne la lit pas.
  description: string;
};

export type BuilderGroup = {
  title: string;
  weight: number;
  default: boolean;
  ignore?: boolean;
  components: Record<string, BuilderComponentInfo>;
};

// Valeurs par défaut des réglages, posées à plat sur le composant (c'est là que les widgets les
// lisent, ex. listeClassableOptions(component), carteSettings(component)).
export function settingsDefaults(settings: readonly WidgetSetting[]): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const setting of settings) {
    if (setting.default !== undefined) defaults[setting.key] = setting.default;
  }
  return defaults;
}

export function widgetDefaultSchema(widget: RegisteredWidget): Record<string, unknown> {
  return {
    ...settingsDefaults(widget.manifest.settings ?? []),
    type: widget.type,
    key: widget.type,
    label: widget.manifest.defaultLabel ?? widget.manifest.label,
    input: true,
  };
}

// Une entrée par type de widget ayant au moins une version revue, dans l'ordre du registre.
export function widgetPaletteEntries(registry: RegisteredWidget[]): PaletteEntry[] {
  const entries: PaletteEntry[] = [];
  const seen = new Set<string>();
  for (const candidate of registry) {
    if (seen.has(candidate.type)) continue;
    seen.add(candidate.type);
    const widget = latestWidgetByType(candidate.type, registry);
    if (!widget) continue;
    entries.push({
      type: widget.type,
      id: widget.id,
      version: widget.version,
      title: widget.manifest.label,
      description: widget.manifest.description,
      icon: ICONS[widget.type] ?? DEFAULT_ICON,
      weight: entries.length * 10,
      permissions: widget.manifest.permissions.map((permission) => permission.id),
      extra: widget.extra === true,
      schema: widgetDefaultSchema(widget),
    });
  }
  return entries;
}

export function builderComponentInfo(entry: PaletteEntry): BuilderComponentInfo {
  return {
    title: entry.title,
    key: entry.type,
    icon: entry.icon,
    group: PALETTE_GROUP_KEY,
    weight: entry.weight,
    schema: structuredClone(entry.schema),
    description: entry.description,
  };
}

// Groupe de la barre latérale du builder (option `builder` de Formio). Vide : masqué.
export function widgetBuilderGroup(entries: PaletteEntry[]): BuilderGroup {
  const components: Record<string, BuilderComponentInfo> = {};
  for (const entry of entries) components[entry.type] = builderComponentInfo(entry);
  return {
    title: PALETTE_GROUP_TITLE,
    weight: 15,
    default: false,
    ...(entries.length === 0 ? { ignore: true } : {}),
    components,
  };
}

// Les accolades comptent aussi : Formio évalue `{{ … }}` dans le contenu qu'il affiche.
const HTML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "{": "&#123;", "}": "&#125;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"'{}]/g, (char) => HTML_ENTITIES[char]);

function settingField(widget: SettingsWidget, setting: WidgetSetting): Record<string, unknown> {
  const check = SETTING_CHECKS[setting.key];
  const base = {
    key: setting.key,
    label: setting.label,
    ...(setting.help ? { description: escapeHtml(setting.help) } : {}),
    input: true,
    tableView: false,
    // Un réglage masqué par sa condition garde la valeur déjà choisie.
    ...(setting.showIf ? { clearOnHide: false, conditional: { show: true, when: setting.showIf.key, eq: String(setting.showIf.equals) } } : {}),
    ...(check
      ? { validate: { custom: `valid = !String(input || "").trim() || ${check.pattern}.test(String(input).trim()) ? true : ${JSON.stringify(check.message)};` } }
      : {}),
  };
  switch (setting.type) {
    case "boolean":
      return { ...base, type: "checkbox", defaultValue: setting.default === true };
    case "number":
      return { ...base, type: "number", ...(typeof setting.default === "number" ? { defaultValue: setting.default } : {}) };
    case "select":
      return {
        ...base,
        type: "select",
        widget: "html5",
        dataSrc: "values",
        data: {
          values: (setting.options ?? []).map((option) => ({ label: OPTION_LABELS[widget.type]?.[setting.key]?.[option] ?? option, value: option })),
        },
        ...(typeof setting.default === "string" ? { defaultValue: setting.default } : {}),
      };
    default: {
      // Avant le contrat 1.1, un texte pouvait être multi-lignes (options de la liste classable) sans le dire.
      const long = setting.type === "text" || widget.manifest.contractVersion === "^1.0";
      return {
        ...base,
        ...(long ? { type: "textarea", rows: 3 } : { type: "textfield" }),
        ...(typeof setting.default === "string" ? { defaultValue: setting.default } : {}),
      };
    }
  }
}

type SettingsWidget = Pick<RegisteredWidget, "id" | "type" | "version"> & { manifest: WidgetManifest };

// Onglet « Widget » du formulaire d'édition Formio, le premier : ce que fait le widget, les services qu'il
// contacte, un champ par réglage du manifeste, puis la version.
export function widgetSettingsTab(widget: SettingsWidget) {
  const { label, description, permissions, settings = [] } = widget.manifest;
  const paragraph = (text: string) => `<p>${escapeHtml(text)}</p>`;
  const intro = [
    `<p><strong>${escapeHtml(label)}</strong></p>`,
    paragraph(description),
    ...permissions.map(({ hosts, raison }) => paragraph(hosts ? `${raison} Service contacté : ${hosts.join(", ")}.` : raison)),
    settings.length === 0 ? paragraph("Ce widget n'a pas de réglage.") : "",
  ].join("");
  return {
    label: "Widget",
    key: SETTINGS_TAB_KEY,
    weight: settings.length === 0 ? 5 : -5,
    components: [
      { type: "htmlelement", tag: "div", key: `${SETTINGS_TAB_KEY}Info`, input: false, content: intro },
      ...settings.map((setting) => settingField(widget, setting)),
      {
        type: "htmlelement",
        tag: "div",
        key: `${SETTINGS_TAB_KEY}Version`,
        input: false,
        content: `<p class="text-muted"><small>${escapeHtml(`Version ${widget.version} (${widget.id}). Les formulaires déjà publiés gardent la leur.`)}</small></p>`,
      },
    ],
  };
}
