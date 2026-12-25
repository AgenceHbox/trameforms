/**
 * Jetons Trameforms, socle neutre (Phase 2 de la refonte visuelle, 19/12/2026), source unique côté
 * TypeScript. La peau « Aurore » est retirée : gris neutres, aucune teinte de marque, en attendant la
 * direction artistique validée (Phase 3). Les mêmes valeurs sont posées en CSS par globals.css ; ce
 * module les expose pour le code (thème public, garde de contraste, tests).
 */

/** Rôles de couleur communs aux deux modes (structure sémantique conservée). */
export type ColorRole =
  | "bg"
  | "surface"
  | "surface2"
  | "border"
  | "borderStrong"
  | "field"
  | "text"
  | "text2"
  | "text3"
  | "accent"
  | "accentHover"
  | "accentSoft"
  | "accentText"
  | "onAccent"
  | "second"
  | "secondSoft"
  | "secondText"
  | "success"
  | "successSoft"
  | "successText"
  | "warning"
  | "warningSoft"
  | "warningText"
  | "danger"
  | "dangerSoft"
  | "dangerText"
  | "info"
  | "infoSoft"
  | "infoText"
  | "sidebar"
  | "sidebarText";

export type Palette = Record<ColorRole, string>;

const light: Palette = {
  bg: "#FFFFFF",
  surface: "#FFFFFF",
  surface2: "#F5F5F5",
  border: "#E5E5E5",
  borderStrong: "#D4D4D4",
  field: "#8A8A8A",
  text: "#171717",
  text2: "#404040",
  text3: "#595959",
  accent: "#333333",
  accentHover: "#171717",
  accentSoft: "#F0F0F0",
  accentText: "#333333",
  onAccent: "#FFFFFF",
  second: "#737373",
  secondSoft: "#F5F5F5",
  secondText: "#404040",
  success: "#15803D",
  successSoft: "#F0FDF4",
  successText: "#166534",
  warning: "#B45309",
  warningSoft: "#FFFBEB",
  warningText: "#92400E",
  danger: "#B91C1C",
  dangerSoft: "#FEF2F2",
  dangerText: "#991B1B",
  info: "#1D4ED8",
  infoSoft: "#EFF6FF",
  infoText: "#1E40AF",
  sidebar: "#FAFAFA",
  sidebarText: "#171717",
};

// En sombre, le blanc reste écrit sur l'action (garde de contraste, boutons Bootstrap) : l'action est
// un gris moyen qui tient 4,5:1 avec le blanc et 3:1 sur la carte sombre.
const dark: Palette = {
  bg: "#0A0A0A",
  surface: "#171717",
  surface2: "#262626",
  border: "#2E2E2E",
  borderStrong: "#404040",
  field: "#808080",
  text: "#FAFAFA",
  text2: "#D4D4D4",
  text3: "#A3A3A3",
  accent: "#707070",
  accentHover: "#5C5C5C",
  accentSoft: "#262626",
  accentText: "#E5E5E5",
  onAccent: "#FFFFFF",
  second: "#A3A3A3",
  secondSoft: "#262626",
  secondText: "#D4D4D4",
  success: "#4ADE80",
  successSoft: "#052E16",
  successText: "#86EFAC",
  warning: "#FBBF24",
  warningSoft: "#2A1A05",
  warningText: "#FCD34D",
  danger: "#F87171",
  dangerSoft: "#2A0F0F",
  dangerText: "#FCA5A5",
  info: "#60A5FA",
  infoSoft: "#0F1E3A",
  infoText: "#93C5FD",
  sidebar: "#0A0A0A",
  sidebarText: "#E5E5E5",
};

export const tokens = {
  light,
  dark,
  white: "#FFFFFF",
  /** Fond de la page publique et du canevas de l'éditeur (le formulaire est une carte posée dessus). */
  canvas: { light: "#F5F5F5", dark: "#0A0A0A" },
  radius: { sm: "4px", md: "6px", lg: "8px", xl: "12px", btn: "6px", chip: "999px" },
  font: {
    display: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    body: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
} as const;

export type Tokens = typeof tokens;

/**
 * Piste C « Gazette » (validée du projet le 18/12/2026, Phase 3 de la refonte visuelle) : peau de
 * l'interface Trameforms (admin). Posée par admin.css sur :root:has(.tf-admin) : la page publique /f
 * et le thème par espace gardent le socle neutre ci-dessus (lot 5 de la Phase 3).
 * Papier blanc chaud, encre brune, action prune (décision du projet du 19/12/2026, le vert sapin
 * de la maquette est abandonné) ; le jaune soleil n'est QU'UN surligneur (fond
 * derrière un mot-clé, jamais un bouton ni un texte) ; le corail sert aux pointes et étiquettes, son
 * texte passe par coralInk. Clair uniquement pour ce lot (la maquette n'a pas de sombre).
 */
const gazette: Palette = {
  bg: "#FFF9F0",
  surface: "#FFFFFF",
  surface2: "#FDF1DF",
  border: "#EEDFC8",
  borderStrong: "#DCC7A8",
  field: "#8C7F70",
  text: "#1E1B16",
  text2: "#5C5348",
  text3: "#6F6457",
  accent: "#6B2D5C",
  accentHover: "#55234A",
  accentSoft: "#F5E6F0",
  accentText: "#55234A",
  onAccent: "#FFFFFF",
  second: "#F26B4F",
  secondSoft: "#FFE8E1",
  secondText: "#B3341C",
  success: "#1D7A3E",
  successSoft: "#E6F4EA",
  successText: "#156233",
  warning: "#A35A00",
  warningSoft: "#FFF1D1",
  warningText: "#7A4A00",
  danger: "#C0311A",
  dangerSoft: "#FDEAE5",
  dangerText: "#9E2814",
  info: "#24589E",
  infoSoft: "#E6EEF8",
  infoText: "#1B4A87",
  sidebar: "#FDF1DF",
  sidebarText: "#1E1B16",
};

export const gazetteTokens = {
  palette: gazette,
  /** Teintes propres à la piste, hors rôles communs. */
  extra: {
    accentActive: "#401A37",
    surface3: "#F8E6CB",
    /** Surligneur : fond seulement, texte encre dessus (12,4:1). */
    highlight: "#FFD84D",
    coral: "#F26B4F",
    coralInk: "#B3341C",
  },
  radius: { xs: "6px", sm: "10px", md: "14px", lg: "20px", xl: "28px", pill: "999px" },
  font: {
    display: 'var(--font-fraunces), "Iowan Old Style", Georgia, serif',
    body: 'var(--font-inter), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  },
} as const;

/**
 * Teintes d'action étudiées pour la piste C. Le vert sapin de la maquette est abandonné : L'équipe a
 * retenu la prune le 19/12/2026 (première entrée, valeurs reprises par gazetteTokens, admin.css et
 * landing.css). Les deux autres restent en archive. Chacune remplace accent / accentHover /
 * accentActive / accentSoft / accentText (et --bs-primary-rgb) ; toutes tiennent les mêmes seuils
 * de contraste (tokens.test.ts).
 */
export const gazetteActionAlternatives = [
  {
    name: "Prune (retenue le 19/12/2026)",
    intent: "Violet aubergine : le plus singulier, très « magazine », à côté du corail.",
    accent: "#6B2D5C", accentHover: "#55234A", accentActive: "#401A37", accentSoft: "#F5E6F0", accentText: "#55234A",
  },
  {
    name: "Encre bleue",
    intent: "Bleu d'encre de stylo : plus « outil de travail », moins marqué, le corail ressort davantage.",
    accent: "#1F4E8C", accentHover: "#173D6E", accentActive: "#112E54", accentSoft: "#E4ECF7", accentText: "#173D6E",
  },
  {
    name: "Pétrole",
    intent: "Bleu-vert sourd, chaleureux, loin du « vert nature ».",
    accent: "#0F5868", accentHover: "#0B4552", accentActive: "#08343E", accentSoft: "#E0F0F3", accentText: "#0B4552",
  },
] as const;

/**
 * Paires (texte, fond, seuil) contrôlées dans les deux modes : 17 × 2 = 34 paires, toutes conformes
 * WCAG 2.2 AA (4,5:1 pour un texte, 3:1 pour un élément d'interface).
 */
export const contrastPairs: ReadonlyArray<readonly [ColorRole, ColorRole, number, string]> = [
  ["text", "bg", 4.5, "Texte principal / fond"],
  ["text", "surface", 4.5, "Texte principal / carte"],
  ["text2", "surface", 4.5, "Texte secondaire / carte"],
  ["text3", "surface", 4.5, "Texte discret / carte"],
  ["text3", "surface2", 4.5, "Texte discret / fond doux"],
  ["onAccent", "accent", 4.5, "Bouton principal"],
  ["onAccent", "accentHover", 4.5, "Bouton principal survolé"],
  ["accentText", "surface", 4.5, "Lien / carte"],
  ["accentText", "accentSoft", 4.5, "Tag accent"],
  ["secondText", "secondSoft", 4.5, "Tag secondaire"],
  ["successText", "successSoft", 4.5, "Tag succès"],
  ["warningText", "warningSoft", 4.5, "Tag attention"],
  ["dangerText", "dangerSoft", 4.5, "Tag erreur"],
  ["infoText", "infoSoft", 4.5, "Tag info"],
  ["sidebarText", "sidebar", 4.5, "Navigation"],
  ["field", "surface", 3.0, "Bord de champ (non-texte, 3:1)"],
  ["accent", "surface", 3.0, "Anneau de focus / carte (non-texte, 3:1)"],
];

/** Nom de variable CSS d'un rôle (« surface2 » → « --surface-2 », « accentSoft » → « --accent-soft »). */
export function cssVarName(role: ColorRole): string {
  return `--${role.replace(/([A-Z])/g, "-$1").replace(/(\D)(\d)/g, "$1-$2").toLowerCase()}`;
}
