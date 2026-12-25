// Couverture des formulaires d'édition de Form.io en français : tous les fichiers *.edit.*.js installés
// sont relus. Un texte affiché sans traduction fait échouer le test, sauf s'il est de la liste ci-dessous.

import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { EDIT_TEXT_PROPERTIES, translateEditForm, translateEditText } from "./formio-edit-form-fr";

const require = createRequire(import.meta.url);
const LIB = dirname(require.resolve("@formio/js"));

function filesOf(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "fixtures" ? [] : filesOf(path, pattern);
    return pattern.test(entry.name) ? [path] : [];
  });
}

const editForms = () =>
  filesOf(join(LIB, "components"), /\.edit(\.[a-zA-Z]+)?\.js$/).map((file) => {
    const { default: form } = require(file) as { default: unknown };
    return typeof form === "function" ? (form as () => unknown)() : form;
  });

// Textes affichés d'un formulaire d'édition, HTML découpé hors balises et exemples de code.
function shownTexts(value: unknown, texts = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => shownTexts(item, texts));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child !== "string") shownTexts(child, texts);
      else if ((EDIT_TEXT_PROPERTIES as readonly string[]).includes(key)) {
        const parts = /<\/?[a-z]/i.test(child) ? child.replace(/<(pre|code)\b[\s\S]*?<\/\1>/gi, "<>").split(/<[^>]*>/) : [child];
        for (const part of parts) {
          const text = part.replace(/\s+/g, " ").trim();
          if (/[a-z]{2}/i.test(text)) texts.add(text);
        }
      }
    }
  }
  return texts;
}

// Identiques en français, noms propres, noms de variables et exemples à recopier tels quels.
const KEPT = new Set([
  "Action", "Actions", "Date", "Description", "Format", "Info", "Page", "Questions", "Simple", "Style", "Type", "Validation", "Table", "Danger",
  "ACE", "API", "CKEditor", "ChoicesJS", "Github", "Google", "HTML", "HTML 5", "IndexedDB", "JSON", "JSONLogic", "JavaScript", "Widget", "Kickbox", "OpenID", "Quill", "UTC",
  "Lodash", "FormioUtils", "moment", "data", "form", "submission", "row", "component", "instance", "value", "utils", "util", "token", "input", "date", "valid", "true",
  "show", "next", "entropy", "level", "event", "id", "onClick", "prefix", "suffix", "xs", "sm", "md", "lg", "xl",
]);
const CODE = /^(https?:|\[ref=|\{|\.jpg|\/\*|\(optional\) \{|: \{)|[=]|moment\(\)$|^\d+MB$|^HH:mm|^yyyy-|^\{\{|\((EUR|XUA|XSU|UYW)\)$|^(r|m|i|c|p)?(equired|in|ax|inLength|axLength|inWords|axWords|nvalid_\w+|ask|attern|ustom)$/;

describe("formulaires d'édition de Form.io", () => {
  it("n'affiche aucun texte anglais", () => {
    const forms = editForms();
    expect(forms.length).toBeGreaterThan(80);
    const before = shownTexts(forms);
    expect(before.size).toBeGreaterThan(100);
    const missing = [...before].filter((text) => !KEPT.has(text) && !CODE.test(text) && translateEditText(text) === text);
    const missingSegments = missing.filter((text) => translateEditText(`<p>${text}</p>`) === `<p>${text}</p>`);
    expect(missingSegments).toEqual([]);
  });

  it("traduit les opérateurs des conditions", () => {
    const names = filesOf(join(LIB, "utils", "conditionOperators"), /\.js$/)
      .flatMap((file) => [...readFileSync(file, "utf8").matchAll(/displayedName\(\) \{\s*return '([^']+)'/g)])
      .map((match) => match[1]);
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((name) => translateEditText(name) === name)).toEqual([]);
  });

  it("est sans effet quand il est rejoué", () => {
    const forms = editForms();
    translateEditForm(forms);
    const once = JSON.stringify(forms);
    translateEditForm(forms);
    expect(JSON.stringify(forms)).toBe(once);
  });
});

describe("translateEditForm", () => {
  it("traduit les textes affichés, jamais les clés ni les valeurs enregistrées", () => {
    const form = [
      { type: "textfield", key: "key", label: "Property Name", tooltip: "The name of this field in the API endpoint." },
      { type: "datamap", key: "properties", addAnother: "Add Another", keyLabel: "Key", data: { values: [{ label: "None", value: "None" }] } },
    ];
    translateEditForm(form);
    expect(form[0]).toMatchObject({ key: "key", label: "Nom technique (clé)" });
    expect(form[1]).toMatchObject({ key: "properties", addAnother: "Ajouter une ligne", keyLabel: "Clé" });
    expect((form[1] as { data: { values: unknown[] } }).data.values).toEqual([{ label: "Aucun", value: "None" }]);
  });

  it("distingue le réglage « Widget » de Form.io de l'onglet d'un widget", () => {
    const form = [{ type: "select", key: "widget.type", label: "Widget" }, { key: "hboxWidget", label: "Widget", components: [] }];
    translateEditForm(form);
    expect(form.map((node) => node.label)).toEqual(["Type de saisie", "Widget"]);
  });

  it("traduit le HTML entre les balises et laisse le code intact", () => {
    expect(translateEditText('<p>Enter custom javascript code.</p><h5>Example</h5><pre>label = "Example"</pre>')).toBe(
      '<p>Écrivez le code JavaScript.</p><h5>Exemple</h5><pre>label = "Example"</pre>',
    );
  });

  it("traduit les libellés rendus par une fonction de choix et garde ses valeurs", () => {
    const node = { data: { custom: () => [{ label: "Any Change", value: "data" }, { label: "Âge (age)", value: "age" }] } };
    translateEditForm(node);
    translateEditForm(node);
    expect(node.data.custom()).toEqual([{ label: "N'importe quel champ", value: "data" }, { label: "Âge (age)", value: "age" }]);
  });

  it("nomme les devises en français", () => {
    expect(translateEditText("US Dollar (USD)")).toBe("Dollar des États-Unis (USD)");
  });
});
