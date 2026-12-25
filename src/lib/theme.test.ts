import { afterEach, describe, expect, it, vi } from "vitest";
import {
  actionPresets,
  checkContrast,
  contrastRatio,
  formatRatio,
  getTheme,
  isTrameformsPalette,
  parseTheme,
  themeFromFormData,
  themeStyle,
  workspaceTheme,
  type Theme,
} from "./theme";
import { tokens } from "./tokens";
import { DEFAULT_WORKSPACE_ID } from "./tenant/types";

const OTHER_WORKSPACE = "11111111-1111-4111-8111-111111111111";

function themeWith(colors: Partial<Theme["colors"]> = {}, rest: Partial<Theme> = {}) {
  const base = getTheme(undefined);
  return { ...base, ...rest, colors: { ...base.colors, ...colors } };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("contraste WCAG 2.x", () => {
  it("mesure les bornes et les paires du socle neutre", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // Blanc sur le graphite d'action : 12,63:1 ; texte sur blanc : 17,93:1 ; bord de champ : 3,45:1.
    expect(formatRatio(contrastRatio(tokens.white, tokens.light.accent))).toBe("12,63:1");
    expect(contrastRatio(tokens.light.text, tokens.light.surface)).toBeCloseTo(17.93, 2);
    expect(contrastRatio(tokens.light.field, tokens.light.surface)).toBeCloseTo(3.45, 2);
  });

  it("est symétrique", () => {
    expect(contrastRatio(tokens.light.accent, "#FFFFFF")).toBe(contrastRatio("#FFFFFF", tokens.light.accent));
  });

  it("arrondit vers le bas à l'affichage", () => {
    expect(formatRatio(4.499)).toBe("4,49:1");
  });
});

describe("garde de contraste", () => {
  it("accepte les valeurs Trameforms et la charte Exemple", () => {
    expect(checkContrast(getTheme(undefined).colors)).toBeNull();
    expect(checkContrast(getTheme("exemple").colors)).toBeNull();
  });

  it("n'accepte dans les préréglages que des couleurs d'action lisibles en blanc", () => {
    for (const preset of actionPresets) {
      expect(contrastRatio(tokens.white, preset.action)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.white, preset.actionHover)).toBeGreaterThanOrEqual(4.5);
      expect(checkContrast(themeWith({ action: preset.action, actionHover: preset.actionHover }).colors)).toBeNull();
    }
  });

  it("refuse une action sur laquelle le blanc tombe sous 4,5:1, avec un message en français", () => {
    const error = checkContrast(themeWith({ action: "#B4A565" }).colors);
    expect(error).toContain("« Boutons et liens »");
    expect(error).toContain("le blanc écrit sur cette couleur");
    expect(error).toContain("4,5:1");
    expect(error).toMatch(/Choisissez une couleur plus foncée\.$/);
  });

  it("refuse juste sous le seuil et accepte juste au-dessus", () => {
    expect(checkContrast(themeWith({ action: "#777777", background: "#FFFFFF" }).colors)).toContain("n’atteint que 4,47:1");
    expect(checkContrast(themeWith({ action: "#767676", actionHover: "#767676", background: "#FFFFFF" }).colors)).toBeNull();
  });

  it("refuse un survol illisible", () => {
    expect(checkContrast(themeWith({ actionHover: "#D0A0A0" }).colors)).toContain("« Boutons au survol »");
  });

  it("refuse un texte trop clair sur l'en-tête blanc", () => {
    expect(checkContrast(themeWith({ textMuted: "#9A9A9A" }).colors)).toContain("« Texte secondaire »");
  });

  it("refuse un fond qui rend le texte illisible", () => {
    expect(checkContrast(themeWith({ background: "#3A3A3A" }).colors)).toContain("sur le fond de page");
  });

  it("laisse libre l'accent décoratif (filet)", () => {
    expect(checkContrast(themeWith({ accent: "#B4A565" }).colors)).toBeNull();
  });
});

describe("parseTheme (enregistrement et lecture)", () => {
  it("accepte l'action par défaut et normalise les couleurs en majuscules", () => {
    const result = parseTheme(themeWith({ action: tokens.light.accent.toLowerCase() }));
    expect(result).toEqual({ ok: true, theme: getTheme(undefined) });
  });

  it("refuse l'action illisible côté serveur", () => {
    const result = parseTheme(themeWith({ action: "#B4A565" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("4,5:1");
  });

  it("refuse une couleur mal formée", () => {
    const result = parseTheme(themeWith({ text: "red" }));
    expect(result).toEqual({ ok: false, error: "Choisissez une couleur valide pour « Texte »." });
  });

  it("refuse un nom vide ou trop long et une police inconnue", () => {
    expect(parseTheme(themeWith({}, { name: "  " })).ok).toBe(false);
    expect(parseTheme(themeWith({}, { name: "x".repeat(121) })).ok).toBe(false);
    expect(parseTheme({ ...themeWith(), font: "comic" }).ok).toBe(false);
  });

  it("n'accepte comme logo qu'un fichier local de /brand/ (aucun transfert vers un tiers)", () => {
    // Par défaut, une adresse externe est refusée : elle transmettrait l'IP du répondant à un tiers.
    const externe = parseTheme(themeWith({}, { logoUrl: "https://exemple.fr/logo.svg" }));
    expect(externe.ok).toBe(false);
    if (!externe.ok) expect(externe.error).toContain("/brand/");
    expect(parseTheme(themeWith({}, { logoUrl: "http://exemple.fr/logo.svg" })).ok).toBe(false);
    expect(parseTheme(themeWith({}, { logoUrl: "javascript:alert(1)" })).ok).toBe(false);
    expect(parseTheme(themeWith({}, { siteUrl: "/brand/site" })).ok).toBe(false);
  });

  it("accepte un logo HTTPS externe uniquement avec l'opt-in FORMS_ALLOW_EXTERNAL_LOGO=1", () => {
    vi.stubEnv("FORMS_ALLOW_EXTERNAL_LOGO", "1");
    expect(parseTheme(themeWith({}, { logoUrl: "https://exemple.fr/logo.svg" })).ok).toBe(true);
    // L'opt-in ne valide pas pour autant une adresse mal formée ou avec identifiants.
    expect(parseTheme(themeWith({}, { logoUrl: "http://exemple.fr/logo.svg" })).ok).toBe(false);
    expect(parseTheme(themeWith({}, { logoUrl: "https://moi:secret@exemple.fr/logo.svg" })).ok).toBe(false);
  });

  it("écarte un thème enregistré avec logo externe sans l'opt-in, le relit avec", () => {
    const stored = themeWith({}, { logoUrl: "https://exemple.fr/logo.svg" });
    expect(workspaceTheme(stored, { id: OTHER_WORKSPACE, name: "Autre" }).logoUrl).toBeUndefined();
    vi.stubEnv("FORMS_ALLOW_EXTERNAL_LOGO", "1");
    expect(workspaceTheme(stored, { id: OTHER_WORKSPACE, name: "Autre" }).logoUrl).toBe("https://exemple.fr/logo.svg");
  });

  it("ignore les champs inconnus", () => {
    const result = parseTheme({ ...themeWith(), style: "background:url(x)" });
    expect(result.ok && "style" in result.theme).toBe(false);
  });
});

describe("themeFromFormData", () => {
  it("lit les champs de l'éditeur", () => {
    const data = new FormData();
    const theme = themeWith({ action: tokens.light.text }, { name: " Association Les Cimes " });
    data.set("name", theme.name);
    data.set("font", theme.font);
    data.set("logoUrl", "");
    for (const [key, value] of Object.entries(theme.colors)) data.set(`color-${key}`, value);
    const result = parseTheme(themeFromFormData(data));
    expect(result).toEqual({ ok: true, theme: { ...theme, name: "Association Les Cimes" } });
  });
});

describe("thème Trameforms par défaut", () => {
  it("pose la palette neutre et le nom Trameforms", () => {
    const t = getTheme(undefined);
    expect(t.colors.action).toBe(tokens.light.accent);
    expect(t.colors.actionHover).toBe(tokens.light.accentHover);
    expect(t.colors.text).toBe(tokens.light.text);
    expect(t.colors.background).toBe(tokens.canvas.light);
    expect(t.colors.border).toBe(tokens.light.field);
    expect(t.font).toBe("system");
    expect(t.name).toBe("Trameforms");
  });

  it("reconnaît sa palette et pas celle d'Exemple", () => {
    expect(isTrameformsPalette(getTheme(undefined).colors)).toBe(true);
    expect(isTrameformsPalette(getTheme("exemple").colors)).toBe(false);
  });

  it("renvoie des variables pour suivre le mode du visiteur", () => {
    const style = themeStyle(getTheme(undefined));
    expect(style["--tf-action"]).toBe("var(--accent)");
    expect(style["--tf-bg"]).toBe("var(--canvas)");
    expect(style["--tf-card"]).toBe("var(--surface)");
    expect(style["--tf-text"]).toBe("var(--text)");
    expect(style["--tf-font"]).toBe("var(--font-body)");
    expect(style["--tf-font-title"]).toBe("var(--font-display)");
  });
});

describe("charte Exemple (espace historique)", () => {
  it("conserve le thème exemple inchangé", () => {
    const t = getTheme("exemple");
    expect(t.colors.action).toBe("#2C3E50");
    expect(t.colors.accent).toBe("#C59D5F");
    expect(t.colors.text).toBe("#2C3E50");
    expect(t.font).toBe("brand");
  });

  it("ne laisse pas la palette par défaut contaminer le thème exemple", () => {
    const style = themeStyle(getTheme("exemple"));
    const values = Object.values(style).join(" ").toLowerCase();
    expect(style["--tf-action"]).toBe("#2C3E50");
    expect(style["--tf-action-hover"]).toBe("#1F2D3A");
    expect(style["--tf-accent"]).toBe("#C59D5F");
    expect(style["--tf-action-rgb"]).toBe("44, 62, 80");
    expect(style["--tf-font"]).toContain("--font-brand");
    expect(values).not.toContain("var(--accent");
    expect(values).not.toContain("var(--canvas)");
    expect(values).not.toContain(tokens.canvas.light.toLowerCase());
  });
});

describe("workspaceTheme", () => {
  it("rend le thème enregistré", () => {
    const stored = themeWith({ action: tokens.light.text }, { name: "Les Cimes" });
    expect(workspaceTheme(stored, { id: OTHER_WORKSPACE, name: "Autre" })).toEqual(stored);
  });

  it("donne à un nouvel espace les valeurs Trameforms et son nom en en-tête", () => {
    const theme = workspaceTheme(null, { id: OTHER_WORKSPACE, name: "Association Les Cimes" });
    expect(theme.colors).toEqual(getTheme(undefined).colors);
    expect(theme.name).toBe("Association Les Cimes");
  });

  it("garde « Trameforms » sans nom d'espace", () => {
    expect(workspaceTheme(null, { id: OTHER_WORKSPACE }).name).toBe("Trameforms");
  });

  it("conserve la charte de l'instance (Exemple) pour l'espace historique", () => {
    vi.stubEnv("FORMS_THEME", "exemple");
    expect(workspaceTheme(null, { id: DEFAULT_WORKSPACE_ID, name: "default" })).toEqual(getTheme("exemple"));
    // Un autre espace de la même instance ne l'hérite pas.
    expect(workspaceTheme(null, { id: OTHER_WORKSPACE, name: "Autre" }).colors.action).toBe(tokens.light.accent);
  });

  it("écarte un thème enregistré devenu invalide", () => {
    const stored = themeWith({ action: "#B4A565" });
    expect(workspaceTheme(stored, { id: OTHER_WORKSPACE, name: "Autre" }).colors.action).toBe(tokens.light.accent);
  });

  it("n'affiche jamais « H-Box Forms »", () => {
    for (const theme of [getTheme(undefined), workspaceTheme(null, { id: OTHER_WORKSPACE })]) {
      expect(theme.name).not.toContain("H-Box Forms");
    }
  });
});
