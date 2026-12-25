// Gabarits remplacés de l'éditeur : ils gardent le contrat que WebformBuilder.js attend.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { formioBuilderFr } from "@/lib/formio-builder-fr";
import { formioFr } from "@/lib/formio-fr";
import { builderTemplates, DIALOG_TITLE_ID } from "./builder-templates";

const require = createRequire(import.meta.url);
const NATIVE = join(dirname(require.resolve("@formio/bootstrap")), "templates", "bootstrap5");
const nativeRefs = (name: string) =>
  new Set([...readFileSync(join(NATIVE, name, "form.ejs.js"), "utf8").matchAll(/ref="(\w+)"/g)].map((match) => match[1]));
const css = readFileSync(join(process.cwd(), "src/app/admin/admin.css"), "utf8");
const refs = (html: string) => new Set([...html.matchAll(/ref="(\w+)"/g)].map((match) => match[1]));

const t = (key: string) => ({ ...formioFr, ...formioBuilderFr })[key as keyof typeof formioBuilderFr] ?? key;
const context = {
  t,
  html: "<p>champ</p>",
  editForm: "<p>réglages</p>",
  preview: "<p>aperçu</p>",
  showPreview: true,
  helplinks: "https://help.form.io",
  componentInfo: { title: "Adresse française" },
  editComponent: () => {},
  childComponent: { type: "adresse" },
};
const dialog = (extra: object = {}) => builderTemplates.builderEditForm.form({ ...context, ...extra });
const field = (extra: object = {}) => builderTemplates.builderComponent.form({ ...context, ...extra });

describe("fenêtre de réglages", () => {
  it("garde les points d'accroche du gabarit de Form.io", () => {
    expect(refs(dialog())).toEqual(nativeRefs("builderEditForm"));
    expect(refs(dialog({ showPreview: false })).has("previewButton")).toBe(true);
  });

  it("nomme le champ dans le bon ordre et met les boutons hors de la zone qui défile", () => {
    const html = dialog();
    expect(html).toContain(`id="${DIALOG_TITLE_ID}">Réglages du champ : Adresse française</h2>`);
    expect(html.indexOf('ref="saveButton"')).toBeGreaterThan(html.indexOf("tf-field-dialog-foot"));
    expect(html).toContain("Enregistrer le champ");
    // Une seule action principale, aucun bouton coloré de Bootstrap.
    expect(html.match(/class="tf-btn"/g)).toHaveLength(1);
    expect(html).not.toMatch(/class="btn/);
  });

  it("ne propose l'aide de Form.io que si elle existe", () => {
    expect(dialog()).not.toContain("help.form.io");
    expect(dialog({ componentInfo: { title: "Texte court", documentation: "/userguide/text" } })).toContain("https://help.form.io/userguide/text");
  });
});

describe("outils d'un champ", () => {
  it("garde les points d'accroche du gabarit de Form.io", () => {
    expect(refs(field())).toEqual(nativeRefs("builderComponent"));
    expect(field()).toContain("<p>champ</p>");
  });

  it("donne à chaque outil une icône et un nom français", () => {
    const buttons = field().match(/<button[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(6);
    for (const button of buttons) {
      // Form.io retire les <svg> de ses gabarits : l'icône doit être dessinée par la feuille de style.
      expect(button).not.toContain("<svg");
      const icon = /class="bi (bi-[\w-]+)"/.exec(button)?.[1];
      expect(css, `icône ${icon}`).toMatch(new RegExp(`\\.${icon}[^{\\w-][^{]*\\{\\s*--tf-icon: url|\\.${icon} \\{\\s*--tf-icon: url`));
    }
    expect(buttons.map((button) => /aria-label="([^"]+)"/.exec(button)?.[1])).toEqual([
      "Supprimer", "Dupliquer", "Coller ci-dessous", "Modifier le JSON", "Déplacer", "Modifier",
    ]);
  });

  it("retire les outils quand le builder le demande", () => {
    expect(field({ disableBuilderActions: true })).not.toContain("<button");
    expect(field({ editJson: false })).not.toContain('ref="editJson"');
  });
});
