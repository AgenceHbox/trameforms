import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  contrastPairs,
  cssVarName,
  gazetteActionAlternatives,
  gazetteTokens,
  tokens,
  type ColorRole,
} from "./tokens";
import { contrastRatio } from "./theme";

describe("jetons Trameforms (socle neutre, Phase 2)", () => {
  it("expose une palette claire neutre", () => {
    expect(tokens.light.bg).toBe("#FFFFFF");
    expect(tokens.light.text).toBe("#171717");
    expect(tokens.light.accent).toBe("#333333");
    expect(tokens.light.field).toBe("#8A8A8A");
    expect(tokens.canvas.light).toBe("#F5F5F5");
    expect(tokens.white).toBe("#FFFFFF");
  });

  it("expose une palette sombre neutre où le blanc reste lisible sur l'action", () => {
    expect(tokens.dark.bg).toBe("#0A0A0A");
    expect(tokens.dark.surface).toBe("#171717");
    expect(tokens.dark.onAccent).toBe("#FFFFFF");
    expect(contrastRatio(tokens.white, tokens.dark.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.white, tokens.dark.accentHover)).toBeGreaterThanOrEqual(4.5);
    expect(tokens.canvas.dark).toBe("#0A0A0A");
  });

  it("garde des rayons sobres, alignés sur l'échelle Tailwind", () => {
    expect(tokens.radius).toEqual({ sm: "4px", md: "6px", lg: "8px", xl: "12px", btn: "6px", chip: "999px" });
  });

  it("nomme les variables CSS depuis les rôles", () => {
    expect(cssVarName("surface2")).toBe("--surface-2");
    expect(cssVarName("accentSoft")).toBe("--accent-soft");
    expect(cssVarName("onAccent")).toBe("--on-accent");
    expect(cssVarName("sidebarText")).toBe("--sidebar-text");
    expect(cssVarName("info")).toBe("--info");
  });

  it("vérifie les 34 paires de contraste AA dans les deux modes", () => {
    expect(contrastPairs).toHaveLength(17);
    for (const [mode, palette] of [
      ["clair", tokens.light],
      ["sombre", tokens.dark],
    ] as const) {
      for (const [foreground, background, minimum, label] of contrastPairs) {
        const ratio = contrastRatio(palette[foreground], palette[background]);
        expect(ratio, `${mode} — ${label}`).toBeGreaterThanOrEqual(minimum);
      }
    }
  });

  it("mesure les paires de référence", () => {
    const ratio = (a: ColorRole, b: ColorRole) => contrastRatio(tokens.light[a], tokens.light[b]);
    expect(ratio("onAccent", "accent")).toBeCloseTo(12.63, 2);
    expect(ratio("text", "bg")).toBeCloseTo(17.93, 2);
    expect(ratio("field", "surface")).toBeCloseTo(3.45, 2);
  });
});

describe("globals.css contient le pont de jetons", () => {
  const css = readFileSync("src/app/globals.css", "utf8");

  it("déclare l'ordre des couches de la recette « couche du milieu »", () => {
    expect(css).toContain("@layer properties, theme, base, priorite, thirdparty, trameforms, utilities;");
    expect(css).toContain("@layer trameforms {");
  });

  it("reprend chaque rôle de tokens.ts, en clair comme en sombre", () => {
    for (const [role, value] of Object.entries(tokens.light)) {
      expect(css).toContain(`${cssVarName(role as ColorRole)}: ${value};`);
    }
    for (const [role, value] of Object.entries(tokens.dark)) {
      expect(css).toContain(`${cssVarName(role as ColorRole)}: ${value};`);
    }
    expect(css).toContain(`--canvas: ${tokens.canvas.light};`);
    expect(css).toContain(`--canvas: ${tokens.canvas.dark};`);
  });

  it("déclare le sombre à la préférence du visiteur et par .dark", () => {
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain(".dark {");
    expect(css).toContain("color-scheme: dark");
    expect(css).toContain("color-scheme: light");
  });

  it("n'applique jamais la palette sombre du visiteur à la page publique ni à l'administration", () => {
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    expect(media.slice(0, media.indexOf("color-scheme: dark;"))).toContain(
      ":root:not(.light):not(:has(> body > .tf-page)):not(:has(.tf-admin)) {",
    );
  });

  it("ponte shadcn et Bootstrap vers les jetons sémantiques", () => {
    expect(css).toContain("--primary: var(--accent);");
    expect(css).toContain("--destructive: var(--danger);");
    expect(css).toContain("--ring: var(--accent);");
    expect(css).toContain("--bs-primary: var(--primary);");
    expect(css).toContain("--bs-danger: var(--danger);");
    expect(css).toContain("--bs-primary-rgb: 51, 51, 51;");
    expect(css).toContain("--bs-danger-rgb: 185, 28, 28;");
  });

  it("pointe les accents Bootstrap publics vers les variables de thème", () => {
    expect(css).toContain(".tf-page {");
    expect(css).toContain("--bs-primary: var(--tf-action);");
    expect(css).toContain("--bs-link-color: var(--tf-action);");
    expect(css).toContain("--bs-btn-hover-bg: var(--tf-action-hover);");
    expect(css).toContain("--bs-focus-ring-color: var(--tf-action);");
  });

  it("n'a plus aucun reste des pistes « Aurore » ni D", () => {
    const lower = css.toLowerCase();
    for (const legacy of ["#d11c78", "#ff7a1a", "#fbf4f9", "#1b0a26", "#f5f0e6", "#1e2640", "#a63a26"]) {
      expect(lower).not.toContain(legacy);
    }
    expect(css).not.toContain("--gradient-brand");
    expect(css).not.toContain("--font-bricolage");
    expect(css).not.toContain("--font-figtree");
    expect(css).toContain("--radius-btn: 6px;"); // plus de boutons pilule
  });
});

describe("admin.css applique la recette « couche du milieu » (arrangement B)", () => {
  const css = readFileSync("src/app/admin/admin.css", "utf8");
  const at = (needle: string) => {
    const index = css.indexOf(needle);
    expect(index, needle).toBeGreaterThanOrEqual(0);
    return index;
  };

  it("importe Tailwind scindé, Bootstrap et Form.io en thirdparty, notre CSS en trameforms", () => {
    const order = [
      '@import "tailwindcss/theme.css" layer(theme);',
      '@import "tailwindcss/preflight.css" layer(base);',
      '@import "../f/[slug]/form-priorite.css" layer(priorite);',
      '@import "bootstrap/dist/css/bootstrap.min.css" layer(thirdparty);',
      '@import "@formio/js/dist/formio.form.min.css" layer(thirdparty);',
      '@import "@formio/js/dist/formio.builder.min.css" layer(thirdparty);',
      '@import "../f/[slug]/form.css" layer(trameforms);',
      '@import "tailwindcss/utilities.css" layer(utilities) source(none);',
    ].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(at("@layer properties, theme, base, priorite, thirdparty, trameforms, utilities;")).toBeLessThan(order[0]);
  });

  it("n'importe jamais Tailwind d'un bloc (arrangement A) ni Bootstrap hors couche", () => {
    expect(css).not.toMatch(/@import\s+["']tailwindcss["']/);
    expect(css).not.toMatch(/@import\s+["']bootstrap[^;]*\.css["'];/);
  });

  it("n'engendre pas les utilitaires qui changeraient le sens des classes Bootstrap de Form.io", () => {
    expect(css).toContain('@source not inline("collapse");');
    expect(css).toContain('@source not inline("container");');
  });

  it("n'a plus de peau « Aurore »", () => {
    expect(css).not.toContain("--gradient-brand");
    expect(css).not.toContain("27, 10, 38");
    expect(css).not.toMatch(/--tk-(garance|ecru|lin|encre|gris|blanc)/);
  });
});

describe("piste C « Gazette » : action prune (décision du 19/12/2026)", () => {
  const { palette, extra } = gazetteTokens;
  const adminCss = readFileSync("src/app/admin/admin.css", "utf8");
  const landingCss = readFileSync("src/app/landing.css", "utf8");
  const sapin = /0e5a45|0a4636|073428|e3f1ea|0b4a39|14,\s*90,\s*69/i;

  it("pose la prune dans les jetons, retenue en tête des teintes étudiées", () => {
    expect(palette.accent).toBe("#6B2D5C");
    expect(palette.accentHover).toBe("#55234A");
    expect(extra.accentActive).toBe("#401A37");
    expect(palette.accentSoft).toBe("#F5E6F0");
    expect(palette.accentText).toBe("#55234A");
    const [retenue] = gazetteActionAlternatives;
    expect(retenue.name).toMatch(/^Prune/);
    expect([retenue.accent, retenue.accentHover, retenue.accentActive, retenue.accentSoft, retenue.accentText]).toEqual([
      palette.accent,
      palette.accentHover,
      extra.accentActive,
      palette.accentSoft,
      palette.accentText,
    ]);
    expect(JSON.stringify(gazetteTokens) + JSON.stringify(gazetteActionAlternatives)).not.toMatch(sapin);
  });

  it("tient les 17 paires AA sur la palette Gazette", () => {
    for (const [foreground, background, minimum, label] of contrastPairs) {
      expect(contrastRatio(palette[foreground], palette[background]), `Gazette — ${label}`).toBeGreaterThanOrEqual(minimum);
    }
    expect(contrastRatio(palette.onAccent, extra.accentActive)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.onAccent, palette.accent)).toBeCloseTo(9.74, 2);
  });

  it("garde les mêmes seuils d'action pour chaque teinte étudiée", () => {
    for (const teinte of gazetteActionAlternatives) {
      for (const fond of [teinte.accent, teinte.accentHover, teinte.accentActive]) {
        expect(contrastRatio(palette.onAccent, fond), `${teinte.name} — blanc sur ${fond}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(teinte.accentText, palette.surface), `${teinte.name} — lien`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(teinte.accentText, teinte.accentSoft), `${teinte.name} — tag`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(teinte.accent, palette.bg), `${teinte.name} — focus`).toBeGreaterThanOrEqual(3);
    }
  });

  it("reporte la prune dans admin.css (jetons et pont Bootstrap) et landing.css", () => {
    expect(adminCss).toContain("--accent: #6B2D5C;");
    expect(adminCss).toContain("--accent-active: #401A37;");
    expect(adminCss).toContain("--bs-primary-rgb: 107, 45, 92;");
    expect(landingCss).toContain("--accent: #6b2d5c;");
    expect(landingCss).toContain("--surface-inverse: #6b2d5c;");
    expect(adminCss.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(sapin);
    expect(landingCss.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(sapin);
  });

  it("garde le bandeau inverse de la landing lisible", () => {
    const inverse = "#6B2D5C";
    for (const [texte, minimum] of [
      ["#FFF9F0", 4.5], // --text-inverse
      ["#EBDCE6", 4.5], // --text-2 du bandeau
      ["#DCC6D5", 4.5], // --text-3 du bandeau
      ["#FFD84D", 4.5], // surligneur (sur-titre, anneau de focus)
    ] as const) {
      expect(contrastRatio(texte, inverse), texte).toBeGreaterThanOrEqual(minimum);
    }
    expect(landingCss).toContain("--text-2: #ebdce6;");
    expect(landingCss).toContain("--text-3: #dcc6d5;");
  });
});
