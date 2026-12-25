import { isLibraryComponent } from "@/lib/widgets/library";
import { humanizeKey, isWidgetComponent, parsedWidgetValue, widgetSummary } from "@/lib/widgets/readable-value";

export { humanizeKey };

export type Component = {
  key?: unknown;
  type?: unknown;
  label?: unknown;
  title?: unknown;
  input?: unknown;
  components?: unknown[];
  columns?: unknown[];
  rows?: unknown[][];
  // Options d'un bouton radio / de cases (values) ou d'une liste déroulante (data.values).
  values?: unknown;
  data?: { values?: unknown } | null;
};

type Option = { value: string; label: string };

function optionsOf(c: Component): Option[] {
  const list = Array.isArray(c.values) ? c.values : Array.isArray(c.data?.values) ? (c.data.values as unknown[]) : [];
  return list.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { value, label } = item as { value?: unknown; label?: unknown };
    if (value === undefined || value === null) return [];
    return [{ value: String(value), label: typeof label === "string" && label.trim() ? label.trim() : String(value) }];
  });
}

// Valeur lisible pour le répondant : le LIBELLÉ d'une option (jamais sa valeur technique), les
// options cochées d'un groupe de cases, sinon le format générique.
function displayValue(c: Component, value: unknown): string | null {
  // Widget de bibliothèque, ou widget du dépôt qui renvoie un texte JSON : même règle que l'écran des
  // réponses (submissions-view.ts).
  if (isLibraryComponent(c) || (isWidgetComponent(c) && parsedWidgetValue(value) !== value)) return widgetSummary(value);
  const options = optionsOf(c);
  if (options.length) {
    const labelOf = (v: unknown) => options.find((o) => o.value === String(v))?.label ?? formatValue(v);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const checked = Object.entries(value as Record<string, unknown>).filter(([, on]) => on === true).map(([k]) => labelOf(k));
      const parts = checked.filter((v): v is string => Boolean(v));
      return parts.length ? parts.join(", ") : null;
    }
    if (Array.isArray(value)) {
      const parts = value.map(labelOf).filter((v): v is string => Boolean(v));
      return parts.length ? parts.join(", ") : null;
    }
    if (value === null || value === undefined || value === "") return null;
    return labelOf(value);
  }
  return formatValue(value);
}

function walkComponents(list: unknown, visit: (c: Component) => void): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const c = item as Component;
    visit(c);
    walkComponents(c.components, visit);
    const columns = c.columns as Array<{ components?: unknown[] }> | undefined;
    if (Array.isArray(columns)) for (const col of columns) walkComponents(col?.components, visit);
    const rows = c.rows as Array<Array<{ components?: unknown[] }>> | undefined;
    if (Array.isArray(rows)) for (const row of rows) for (const cell of row ?? []) walkComponents(cell?.components, visit);
  }
}

// Une valeur « data:… » (signature, pièce jointe encodée en base64) n'a pas sa place dans un
// récapitulatif de remerciement : elle peut peser plusieurs Ko et ne doit jamais être réaffichée.
function isDataUrl(value: string): boolean {
  return /^data:/i.test(value);
}

export function formatValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const v = value.trim();
    if (!v || isDataUrl(v)) return null;
    return v;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((v) => formatValue(v)).filter((v): v is string => Boolean(v));
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name.trim();
    if (typeof obj.originalName === "string" && obj.originalName.trim()) return obj.originalName.trim();
    if (typeof obj.formatted === "string" && obj.formatted.trim()) return obj.formatted.trim();
    // Widget adresse (hbox.adresse) : « 12 rue des Lilas, 69001 Lyon ».
    if (typeof obj.adresse === "string" && obj.adresse.trim()) {
      const ville = [obj.codePostal, obj.ville].filter((v) => typeof v === "string" && v.trim()).join(" ");
      return [obj.adresse.trim(), ville.trim()].filter(Boolean).join(", ");
    }
    if ("lat" in obj && "lng" in obj) return `${obj.lat}, ${obj.lng}`;
    return null;
  }
  return null;
}

// `limit` : 12 lignes pour la page de remerciement ; l'écran « Vérifiez et envoyez » du mode une
// question par écran les montre toutes (Infinity), pour relire chaque réponse avant l'envoi.
export function summarizeSubmission(
  schema: object,
  data: Record<string, unknown>,
  limit = 12,
): Array<{ label: string; value: string }> {
  const items: Array<{ label: string; value: string }> = [];
  const seen = new Set<string>();
  walkComponents((schema as { components?: unknown[] }).components, (c) => {
    const key = typeof c.key === "string" ? c.key : null;
    const type = typeof c.type === "string" ? c.type : "";
    if (!key || seen.has(key)) return;
    // « password » et « signature » ne sont jamais réaffichés (RGPD : mot de passe en clair, ou
    // data URL de plusieurs Ko). Les boutons et champs de structure non plus.
    if (["button", "hidden", "htmlelement", "content", "password", "signature"].includes(type)) return;
    if (c.input === false && type !== "file") return;
    const value = displayValue(c, data[key]);
    if (!value) return;
    const label =
      (typeof c.label === "string" && c.label.trim() ? c.label.trim() : null) ??
      (typeof c.title === "string" && c.title.trim() ? c.title.trim() : null) ??
      humanizeKey(key);
    seen.add(key);
    items.push({ label, value });
  });
  return items.slice(0, limit);
}

export function pageStepName(pages: unknown, pageIndex: number): string | null {
  const list = pages as Array<{ component?: { title?: unknown; label?: unknown } } | undefined> | undefined;
  const page = list?.[pageIndex];
  const raw = page?.component?.title ?? page?.component?.label;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}
