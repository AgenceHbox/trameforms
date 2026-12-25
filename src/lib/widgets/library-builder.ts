// Widgets de bibliothèque dans le builder Formio de l'administration (ADR 0003) : groupe de palette et
// onglet de réglages. Sans DOM, testable ; src/app/admin/forms/[id]/builder-widgets.ts l'applique.
//
// Les textes viennent d'un auteur non relu : ils sont échappés partout où Formio attend du HTML. La
// palette de l'éditeur (React) lit, elle, les textes d'origine.

import { LIBRARY_WIDGET_TYPE, WIDGET_SETTINGS_KEY } from "./library";
import { WIDGET_EDITOR_MESSAGES } from "./library-messages";
import { isSettingShown, type LibraryEditorWidget } from "./library-palette";
import type { WidgetSetting } from "./manifest";
import { escapeHtml, SETTINGS_TAB_KEY, type BuilderGroup } from "./palette";

export const LIBRARY_GROUP_KEY = "bibliotheque";

// Clé d'une entrée de palette : préfixée, un widget pouvant porter le nom d'un type Formio.
const ENTRY_PREFIX = "widget:";
export const libraryEntryKey = (id: string) => `${ENTRY_PREFIX}${id}`;
export const libraryEntryId = (key: string) => (key.startsWith(ENTRY_PREFIX) ? key.slice(ENTRY_PREFIX.length) : null);

export function libraryBuilderGroup(widgets: readonly LibraryEditorWidget[]): BuilderGroup {
  const active = widgets.filter((widget) => widget.status === "active");
  return {
    title: WIDGET_EDITOR_MESSAGES.group,
    weight: 14,
    default: false,
    ...(active.length === 0 ? { ignore: true } : {}),
    components: Object.fromEntries(
      active.map((widget, index) => {
        const key = libraryEntryKey(widget.id);
        return [
          key,
          { title: escapeHtml(widget.label), key, icon: "puzzle-piece", group: LIBRARY_GROUP_KEY, weight: index, schema: structuredClone(widget.component), description: widget.description },
        ];
      }),
    ),
  };
}

type SettingContext = { data?: Record<string, unknown> };

function settingField(widget: LibraryEditorWidget, setting: WidgetSetting): Record<string, unknown> {
  const base = {
    key: `${WIDGET_SETTINGS_KEY}.${setting.key}`,
    label: escapeHtml(setting.label),
    ...(setting.help ? { description: escapeHtml(setting.help) } : {}),
    ...(setting.default !== undefined ? { defaultValue: setting.default } : {}),
    input: true,
    // Un réglage masqué par sa condition garde la valeur déjà choisie.
    clearOnHide: false,
    ...(setting.showIf
      ? {
          customConditional: ({ data }: SettingContext) =>
            isSettingShown(widget.settings, (data?.[WIDGET_SETTINGS_KEY] as Record<string, unknown> | undefined) ?? {}, setting),
        }
      : {}),
  };
  switch (setting.type) {
    case "boolean":
      return { ...base, type: "checkbox" };
    case "number":
      return { ...base, type: "number" };
    case "select":
      return {
        ...base,
        type: "select",
        widget: "html5",
        dataSrc: "values",
        data: { values: (setting.options ?? []).map((option) => ({ label: escapeHtml(option), value: option })) },
      };
    case "color":
      // Champ de base de Formio : `textfield` impose un champ de texte.
      return { ...base, type: "input", inputType: "color" };
    case "text":
      return { ...base, type: "textarea", rows: 4 };
    default:
      return { ...base, type: "textfield" };
  }
}

const paragraph = (text: string) => `<p>${escapeHtml(text)}</p>`;

// Onglets du dialogue d'édition pour le widget en cours ; sans widget connu, seulement l'explication.
export function librarySettingsTabs(widget: LibraryEditorWidget | undefined): Record<string, unknown>[] {
  const settings = widget?.settings.filter((setting) => !setting.disabled) ?? [];
  const intro = widget
    ? [
        `<p><strong>${escapeHtml(widget.label)}</strong></p>`,
        paragraph(widget.description),
        widget.status === "disabled" ? `<p role="note"><strong>${escapeHtml(WIDGET_EDITOR_MESSAGES.disabled)}</strong></p>` : "",
        widget.kind === "display" ? paragraph(WIDGET_EDITOR_MESSAGES.static) : "",
        widget.frame.hosts.length > 0 ? paragraph(WIDGET_EDITOR_MESSAGES.hosts(widget.frame.hosts)) : "",
        paragraph(WIDGET_EDITOR_MESSAGES.version(widget.version)),
        settings.length === 0 ? paragraph(WIDGET_EDITOR_MESSAGES.noSettings) : "",
      ].join("")
    : paragraph(WIDGET_EDITOR_MESSAGES.unknown);
  return [
    {
      label: WIDGET_EDITOR_MESSAGES.settingsTab,
      key: SETTINGS_TAB_KEY,
      weight: -5,
      components: [
        { type: "htmlelement", tag: "div", key: `${SETTINGS_TAB_KEY}Info`, input: false, content: intro },
        ...settings.map((setting) => settingField(widget!, setting)),
      ],
    },
    // Exemple de saisie, valeur par défaut et calculs : sans objet pour une valeur produite par le widget.
    // La validation d'un widget statique non plus.
    { key: "display", components: [{ key: "placeholder", ignore: true }] },
    { key: "data", ignore: true },
    ...(widget?.kind === "field" ? [] : [{ key: "validation", ignore: true }]),
  ];
}

// Entrée `builderInfo` lue par le dialogue d'édition (titre) ; sans groupe, Formio ne l'ajoute pas à la palette.
export const libraryBuilderInfo = (widget: LibraryEditorWidget | undefined) => ({
  title: escapeHtml(widget?.label ?? WIDGET_EDITOR_MESSAGES.fallbackName),
  key: LIBRARY_WIDGET_TYPE,
  icon: "puzzle-piece",
  group: "",
  weight: 0,
  schema: structuredClone(widget?.component ?? { type: LIBRARY_WIDGET_TYPE, key: "widget", label: WIDGET_EDITOR_MESSAGES.fallbackName, input: true }),
});
