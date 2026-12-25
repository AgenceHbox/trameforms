// Normalise le libellé du bouton d'envoi (B2). Les anciens brouillons portent « Submit »
// (défaut Formio en anglais) ; la charte impose « Envoyer ». Le libellé n'est normalisé que
// quand il correspond au défaut anglais : un libellé choisi par l'auteur est conservé.

export const SUBMIT_LABEL = "Envoyer";

const ENGLISH_DEFAULTS = new Set(["submit", "submit form", "send"]);

export function isDefaultEnglishSubmitLabel(label: unknown): boolean {
  return typeof label === "string" && ENGLISH_DEFAULTS.has(label.trim().toLowerCase());
}

type Component = Record<string, unknown> & { type?: unknown; action?: unknown; label?: unknown; components?: unknown[]; columns?: unknown[]; rows?: unknown[][] };

function walk(list: unknown, visit: (component: Component) => void): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const component = item as Component;
    visit(component);
    walk(component.components, visit);
    const columns = component.columns as Array<{ components?: unknown[] }> | undefined;
    if (Array.isArray(columns)) for (const column of columns) walk(column?.components, visit);
    const rows = component.rows as Array<Array<{ components?: unknown[] }>> | undefined;
    if (Array.isArray(rows)) for (const row of rows) for (const cell of row ?? []) walk(cell?.components, visit);
  }
}

// Libellé du bouton d'envoi d'un schéma (mode une question par écran, qui dessine son propre
// bouton) : celui choisi par l'auteur, « Envoyer » s'il est absent ou resté au défaut anglais.
export function submitLabelOf(schema: unknown): string {
  let label: string | null = null;
  if (schema && typeof schema === "object") {
    walk((schema as { components?: unknown[] }).components, (component) => {
      if (label === null && component.type === "button" && component.action === "submit" && typeof component.label === "string") {
        label = component.label.trim();
      }
    });
  }
  return label && !isDefaultEnglishSubmitLabel(label) ? label : SUBMIT_LABEL;
}

export function normalizeSubmitLabels<T>(schema: T): T {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  const copy = structuredClone(schema) as T & { components?: unknown[] };
  walk(copy.components, (component) => {
    if (component.type === "button" && component.action === "submit" && isDefaultEnglishSubmitLabel(component.label)) {
      component.label = SUBMIT_LABEL;
    }
  });
  return copy;
}
