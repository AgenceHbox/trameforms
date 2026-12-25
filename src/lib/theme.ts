// Thème des pages publiques, en données par espace (Workspace.theme, JSONB) : nom d'en-tête, logo,
// police et couleurs du pont --tf-*. Défaut : socle neutre Trameforms (tokens.ts) ; l'espace historique
// d'une instance self-hosted garde la charte choisie par FORMS_THEME (Exemple). Toute valeur passe par
// parseTheme, à l'enregistrement comme à la lecture : la garde de contraste est côté serveur.
import { tokens } from "./tokens";
import { DEFAULT_WORKSPACE_ID } from "./tenant/types";

export type Theme = {
  name: string;
  // Logo de l'en-tête : chemin local /brand/ par défaut (aucun transfert vers un tiers) ;
  // adresse HTTPS externe uniquement avec l'opt-in FORMS_ALLOW_EXTERNAL_LOGO=1 (voir validLogoUrl).
  logoUrl?: string;
  siteUrl?: string;
  // Police de titres et de texte ; "brand" = police de marque chargée par le layout.
  font: "brand" | "system";
  colors: {
    accent: string; // filets, barre de progression, soulignés (décoratif)
    accentText: string; // accent lisible en texte sur blanc (≥ 4,5:1)
    action: string; // boutons, cases cochées, focus (≥ 4,5:1 avec du blanc)
    actionHover: string;
    text: string;
    textMuted: string;
    background: string;
    border: string;
  };
};

// Palette Trameforms des pages publiques (socle neutre) : graphite pour l'action, texte quasi noir,
// fond gris clair (le formulaire est une carte blanche posée dessus), bordure de champ à 3:1.
const trameformsColors: Theme["colors"] = {
  accent: tokens.light.accent,
  accentText: tokens.light.accentText,
  action: tokens.light.accent,
  actionHover: tokens.light.accentHover,
  text: tokens.light.text,
  textMuted: tokens.light.text3,
  background: tokens.canvas.light,
  border: tokens.light.field,
};

const themes: Record<"hbox" | "exemple", Theme> = {
  hbox: {
    name: "Trameforms",
    font: "system",
    colors: trameformsColors,
  },
  // Charte Exemple (depot-client : modèles de devis) : Montserrat, or #C59D5F, texte #2C3E50.
  exemple: {
    name: "Exemple — Association de voyage",
    siteUrl: "https://www.example.org/",
    font: "brand",
    colors: {
      accent: "#C59D5F",
      accentText: "#8A6A35",
      action: "#2C3E50",
      actionHover: "#1F2D3A",
      text: "#2C3E50",
      textMuted: "#5D6D7E",
      background: "#F8F9FA",
      border: "#E5E8E8",
    },
  },
};

export function getTheme(name = process.env.FORMS_THEME): Theme {
  return name === "exemple" ? themes.exemple : themes.hbox;
}

// Vrai quand les couleurs sont exactement celles de Trameforms : la page publique suit alors le mode
// clair ou sombre du visiteur (variables posées par globals.css). Une charte d'espace reste en clair,
// telle qu'elle a été validée par la garde de contraste (mesurée sur du blanc).
export function isTrameformsPalette(colors: Theme["colors"]): boolean {
  return colorKeys.every((key) => colors[key].toUpperCase() === trameformsColors[key].toUpperCase());
}

export const colorLabels = {
  action: "Boutons et liens",
  actionHover: "Boutons au survol",
  accent: "Filet décoratif",
  accentText: "Texte d’accent",
  text: "Texte",
  textMuted: "Texte secondaire",
  background: "Fond de page",
  border: "Bordures",
} satisfies Record<keyof Theme["colors"], string>;

export const colorKeys = Object.keys(colorLabels) as Array<keyof Theme["colors"]>;

function rgb(hex: string) {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: string, second: string): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function validThemeUrl(value: string): boolean {
  if (!/^https:\/\//i.test(value) || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

// Logo de l'en-tête : un chemin local /brand/ par défaut — l'image est servie par l'instance et
// aucune donnée du visiteur n'est transmise à un tiers. Une adresse HTTPS externe n'est acceptée
// qu'avec l'opt-in explicite FORMS_ALLOW_EXTERNAL_LOGO=1 : elle transmet alors l'adresse IP du
// répondant à l'hébergeur du logo à chaque affichage (transfert à documenter dans la politique de
// confidentialité — docs/rgpd/export-suppression.md §5).
export const LOCAL_BRAND_PATH = /^\/brand\/[\w.-]+$/;

export function externalLogoAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.FORMS_ALLOW_EXTERNAL_LOGO === "1";
}

export function validLogoUrl(value: string, env: Record<string, string | undefined> = process.env): boolean {
  if (LOCAL_BRAND_PATH.test(value)) return true;
  return externalLogoAllowed(env) && validThemeUrl(value);
}

export const LOGO_LOCAL_ONLY_ERROR =
  "Le logo doit être un fichier local de /brand/ : une adresse externe transmettrait l’adresse IP des répondants à un tiers (opt-in FORMS_ALLOW_EXTERNAL_LOGO=1, voir docs/rgpd/export-suppression.md).";

// Contraste WCAG 2.x écrit à la française (« 6,45:1 »), arrondi vers le bas : on n'affiche jamais
// un ratio plus flatteur que la mesure.
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 100) / 100).toFixed(2).replace(".", ",")}:1`;
}

export const MIN_TEXT_CONTRAST = 4.5;
export const MAX_THEME_NAME_LENGTH = 120;

// Garde de contraste (WCAG 2.2 AA, 1.4.3 et 1.4.11) : le blanc est écrit sur l'action et son survol
// (boutons, cases cochées) ; le texte, le texte secondaire et l'accent textuel sont lus sur l'en-tête
// blanc et les champs ; le texte et l'action le sont aussi sur le fond de page. L'accent décoratif
// (filet) n'est pas contraint : une couleur de marque trop claire reste utilisable pour le fil.
// Renvoie le premier défaut, en français, ou null.
export function checkContrast(colors: Theme["colors"]): string | null {
  for (const key of ["action", "actionHover"] as const) {
    const ratio = contrastRatio(tokens.white, colors[key]);
    if (ratio < MIN_TEXT_CONTRAST) {
      return `« ${colorLabels[key]} » : le blanc écrit sur cette couleur n’atteint que ${formatRatio(ratio)}, sous le minimum de 4,5:1. Choisissez une couleur plus foncée.`;
    }
  }
  for (const key of ["text", "textMuted", "accentText"] as const) {
    const ratio = contrastRatio(colors[key], tokens.white);
    if (ratio < MIN_TEXT_CONTRAST) {
      return `« ${colorLabels[key]} » : sur fond blanc, le contraste n’atteint que ${formatRatio(ratio)}, sous le minimum de 4,5:1. Choisissez une couleur plus foncée.`;
    }
  }
  for (const key of ["text", "textMuted", "action"] as const) {
    const ratio = contrastRatio(colors[key], colors.background);
    if (ratio < MIN_TEXT_CONTRAST) {
      return `« ${colorLabels[key]} » : sur le fond de page, le contraste n’atteint que ${formatRatio(ratio)}, sous le minimum de 4,5:1. Éclaircissez le fond ou foncez cette couleur.`;
    }
  }
  return null;
}

// Couleurs d'action proposées dans l'éditeur : teintes génériques du socle neutre dont le blanc dessus
// atteint 4,5:1, pour l'action comme pour son survol (les couleurs de marque arrivent avec la DA).
export const actionPresets = [
  { label: "Graphite (par défaut)", action: tokens.light.accent, actionHover: tokens.light.accentHover },
  { label: "Bleu", action: tokens.light.info, actionHover: tokens.light.infoText },
  { label: "Vert", action: tokens.light.success, actionHover: tokens.light.successText },
  { label: "Violet", action: "#6D28D9", actionHover: "#5B21B6" },
  { label: "Brique", action: tokens.light.danger, actionHover: tokens.light.dangerText },
] as const;

export const fontLabels: Record<Theme["font"], string> = {
  system: "Police système (Trameforms)",
  brand: "Montserrat (police de marque)",
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ThemeResult = { ok: true; theme: Theme } | { ok: false; error: string };

// Même validation à la sauvegarde et à la lecture de Workspace.theme (JSONB). `env` est injectable
// pour les tests ; par défaut l'environnement du serveur (l'opt-in logo externe y est lu).
export function parseTheme(data: unknown, env: Record<string, string | undefined> = process.env): ThemeResult {
  if (!record(data) || !record(data.colors)) return { ok: false, error: "Le thème est incomplet." };
  const colors = { ...themes.hbox.colors };
  for (const key of colorKeys) {
    const value = data.colors[key];
    if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
      return { ok: false, error: `Choisissez une couleur valide pour « ${colorLabels[key]} ».` };
    }
    colors[key] = value.toUpperCase();
  }
  const contrastError = checkContrast(colors);
  if (contrastError) return { ok: false, error: contrastError };
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name || name.length > MAX_THEME_NAME_LENGTH) {
    return { ok: false, error: `Saisissez un nom d’en-tête de 1 à ${MAX_THEME_NAME_LENGTH} caractères.` };
  }
  if (data.font !== "system" && data.font !== "brand") return { ok: false, error: "Choisissez une des polices proposées." };
  const theme: Theme = { name, colors, font: data.font };
  const logoUrl = data.logoUrl;
  if (logoUrl != null && logoUrl !== "") {
    if (typeof logoUrl !== "string" || (!LOCAL_BRAND_PATH.test(logoUrl) && !externalLogoAllowed(env))) {
      return { ok: false, error: LOGO_LOCAL_ONLY_ERROR };
    }
    if (!validLogoUrl(logoUrl, env)) {
      return { ok: false, error: "Indiquez une adresse HTTPS de logo, sans identifiants." };
    }
    theme.logoUrl = logoUrl;
  }
  const siteUrl = data.siteUrl;
  if (siteUrl != null && siteUrl !== "") {
    if (typeof siteUrl !== "string" || !validThemeUrl(siteUrl)) {
      return { ok: false, error: "Indiquez une adresse HTTPS pour le site." };
    }
    theme.siteUrl = siteUrl;
  }
  return { ok: true, theme };
}

// Champs de l'éditeur de thème (réglages) → objet soumis à parseTheme. Rien n'est validé ici.
export function themeFromFormData(formData: FormData): Record<string, unknown> {
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  return {
    name: text("name"),
    logoUrl: text("logoUrl"),
    siteUrl: text("siteUrl"),
    font: text("font"),
    colors: Object.fromEntries(colorKeys.map((key) => [key, text(`color-${key}`)])),
  };
}

// Thème effectif d'un espace : le thème enregistré s'il passe encore la validation, sinon le défaut.
// Seul l'espace historique (self-hosted) hérite de FORMS_THEME, ce qui conserve la charte Exemple sur
// son instance ; un autre espace prend les valeurs Trameforms, avec son propre nom en en-tête.
export function workspaceTheme(data: unknown, workspace: { id: string; name?: string | null }): Theme {
  const result = parseTheme(data);
  if (result.ok) return result.theme;
  if (workspace.id === DEFAULT_WORKSPACE_ID) return getTheme();
  const name = workspace.name?.trim().slice(0, MAX_THEME_NAME_LENGTH);
  return name ? { ...themes.hbox, name } : themes.hbox;
}

// Variables CSS posées sur la page du formulaire (lues par form.css). La palette Trameforms reste en
// références vers globals.css : la page suit alors le mode clair ou sombre du visiteur. Une charte
// d'espace (Exemple, couleurs personnalisées) fige ses valeurs hexadécimales et reste claire.
export function themeStyle(theme: Theme): Record<string, string> {
  const c = theme.colors;
  const trameforms = isTrameformsPalette(c);
  const role = (literal: string, variable: string) => (trameforms ? `var(${variable})` : literal);
  return {
    "--tf-accent": role(c.accent, "--accent"),
    "--tf-accent-text": role(c.accentText, "--accent-text"),
    "--tf-action": role(c.action, "--accent"),
    "--tf-action-hover": role(c.actionHover, "--accent-hover"),
    "--tf-action-rgb": rgb(c.action).join(", "),
    "--tf-text": role(c.text, "--text"),
    "--tf-text-muted": role(c.textMuted, "--text-3"),
    "--tf-bg": role(c.background, "--canvas"),
    "--tf-card": role("#FFFFFF", "--surface"),
    "--tf-border": role(c.border, "--field"),
    "--tf-font": theme.font === "brand" ? "var(--font-brand), system-ui, sans-serif" : "var(--font-body)",
    "--tf-font-title": theme.font === "brand" ? "var(--font-brand), system-ui, sans-serif" : "var(--font-display)",
  };
}
