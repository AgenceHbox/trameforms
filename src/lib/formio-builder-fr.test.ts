// Test de couverture du builder Formio en français (bloquant B1).
//
// Le test relit les fichiers installés de @formio pour extraire TOUTES les clés du builder :
// - gabarits compilés de @formio/bootstrap (templates/bootstrap5) — appels `ctx.t('…')` ;
// - WebformBuilder.js — appels `t('…')` ;
// - dictionnaires anglais de @formio/bootstrap et @formio/js (translations/en.js).
// Il échoue dès qu'une clé n'a pas de traduction dans { formioFr, formioBuilderFr } : on ne
// découvre pas les clés au fil de l'eau, on couvre tout d'un coup.

import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { formioFr } from "./formio-fr";
import {
  BUILDER_INTENTION_GROUPS,
  builderOption,
  formioBuilderFr,
  formioComponentNames,
  formioTabLabels,
  intentionGroupFor,
  localizeBuilderComponents,
  translateEditFormTabs,
} from "./formio-builder-fr";

const require = createRequire(import.meta.url);

const MERGED_FR = { ...formioFr, ...formioBuilderFr };

// Clés d'un objet `exports.default = { key: 'value', … }`. Les sous-chemins ne sont pas exposés
// par les `exports` des paquets : on résout l'entrée puis on exige le fichier par chemin absolu.
function dictionaryKeys(entrySpecifier: string, relative: string): string[] {
  const entry = require.resolve(entrySpecifier);
  const dict = require(join(dirname(entry), relative)).default as Record<string, string>;
  return Object.keys(dict);
}

// Clés de gabarits compilés (appels `ctx.t('clé')`).
function templateKeys(dir: string): string[] {
  const keys = new Set<string>();
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) {
        const source = readFileSync(full, "utf8");
        for (const match of source.matchAll(/ctx\.t\('([^']+)'\)/g)) keys.add(match[1]);
      }
    }
  };
  walk(dir);
  return [...keys];
}

// Clés d'un fichier JavaScript (appels `t('clé')`).
function sourceKeys(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const keys = new Set<string>();
  for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) keys.add(match[1]);
  return [...keys];
}

it("traduit les défauts de la table clé/valeur", () => {
  expect(formioBuilderFr).toMatchObject({ Key: "Clé", "Add Another": "Ajouter une ligne" });
});

function builderKeys(): string[] {
  const bootstrapRoot = dirname(require.resolve("@formio/bootstrap"));
  const templatesDir = join(bootstrapRoot, "templates", "bootstrap5");
  const jsRoot = dirname(require.resolve("@formio/js"));

  const keys = new Set<string>();
  for (const key of templateKeys(templatesDir)) keys.add(key);
  for (const key of sourceKeys(join(jsRoot, "WebformBuilder.js"))) keys.add(key);
  for (const key of dictionaryKeys("@formio/bootstrap", "translations/en.js")) keys.add(key);
  for (const key of dictionaryKeys("@formio/js", "translations/en.js")) keys.add(key);
  return [...keys].sort();
}

describe("formioBuilderFr — couverture des clés du builder", () => {
  const keys = builderKeys();

  it("extrait un jeu de clés représentatif du builder", () => {
    // Les clés citées par l'audit B1 doivent être là, sinon l'extraction est en panne.
    expect(keys).toEqual(expect.arrayContaining(["searchFields", "dragAndDropComponent"]));
    expect(keys.length).toBeGreaterThan(100);
  });

  it("traduit chaque clé du builder (aucune clé brute rendue)", () => {
    const missing = keys.filter((key) => !(key in MERGED_FR) || MERGED_FR[key] === key);
    expect(missing).toEqual([]);
  });

  it("ne laisse aucune traduction vide ou identique à la clé", () => {
    const bad = keys.filter((key) => {
      const value = MERGED_FR[key];
      return value === undefined || value.trim() === "" || value === key;
    });
    expect(bad).toEqual([]);
  });
});

describe("formioComponentNames — noms de composants", () => {
  // Composants standard du builder @formio/js 5.6.1 (builderInfo.title + group).
  const standardComponents = [
    "address", "button", "checkbox", "columns", "container", "content", "currency",
    "datagrid", "datamap", "datetime", "day", "editgrid", "email", "fieldset", "file",
    "form", "hidden", "htmlelement", "number", "panel", "password", "phoneNumber", "radio",
    "selectboxes", "select", "signature", "survey", "table", "tabs", "tags", "textarea",
    "textfield", "time", "unknown", "url", "well",
  ];

  it("donne un nom français et une aide à chaque composant standard", () => {
    for (const type of standardComponents) {
      expect(formioComponentNames[type], `nom manquant pour ${type}`).toBeDefined();
      expect(formioComponentNames[type].title).not.toMatch(/^[a-z]|Field|Element|Grid/);
      expect(formioComponentNames[type].help).toBeTruthy();
    }
  });

  it("assigne chaque composant à un groupe d'intention", () => {
    for (const type of standardComponents) {
      expect(intentionGroupFor(type), `groupe manquant pour ${type}`).toBeDefined();
    }
  });
});

describe("formioTabLabels — onglets de propriétés", () => {
  it("traduit les sept onglets de base communs à tous les composants", () => {
    const baseTabs = ["display", "data", "validation", "api", "conditional", "logic", "layout"];
    for (const tab of baseTabs) {
      expect(formioTabLabels[tab], `onglet manquant : ${tab}`).toBeTruthy();
    }
  });
});

describe("translateEditFormTabs", () => {
  it("traduit les onglets par clé, à tous les niveaux, sans toucher le reste", () => {
    const components = [
      {
        type: "tabs",
        key: "tabs",
        components: [
          { label: "Display", key: "display" },
          { label: "Validation", key: "validation" },
          {
            type: "tabs",
            key: "inner",
            components: [{ label: "File", key: "file" }],
          },
        ],
      },
      { type: "textfield", key: "label", label: "Label" },
    ];
    translateEditFormTabs(components);
    const tabs = components[0] as { components: Array<{ label: string; key: string; components?: unknown[] }> };
    expect(tabs.components[0].label).toBe("Affichage");
    expect(tabs.components[1].label).toBe("Validation");
    expect((tabs.components[2].components as Array<{ label: string }>)[0].label).toBe("Fichier");
    // Les libellés de champs (pas des onglets) restent intacts.
    expect((components[1] as { label: string }).label).toBe("Label");
  });
});

describe("builderOption", () => {
  it("remplace les groupes par défaut par la palette par intention et garde les groupes ajoutés", () => {
    const option = builderOption({ trameforms: { title: "Widgets Trameforms" } });
    expect(option.basic).toBe(false);
    expect(option.advanced).toBe(false);
    expect(option.layout).toBe(false);
    expect(option.data).toBe(false);
    expect(option.premium).toBe(false);
    for (const group of BUILDER_INTENTION_GROUPS) {
      expect(option[group.key]).toMatchObject({ title: group.title, weight: group.weight });
    }
    expect(option.trameforms).toMatchObject({ title: "Widgets Trameforms" });
    // « Questions courtes » est le groupe ouvert par défaut (maquette 02).
    expect(option.questionsCourtes).toMatchObject({ default: true });
  });
});

describe("localizeBuilderComponents", () => {
  it("renomme et regroupe un composant standard sans casser les autres", () => {
    const builderInfo = { title: "Text Field", icon: "terminal", group: "basic", weight: 0, schema: { type: "textfield" } };
    const Components = {
      baseEditForm: (...extend: unknown[]) => ({ components: [{ type: "tabs", key: "tabs", components: [{ label: "Display", key: "display" }] }, ...extend] }),
      components: {
        textfield: {
          builderInfo,
          editForm: (...extend: unknown[]) => ({ components: [{ type: "tabs", key: "tabs", components: [{ label: "Display", key: "display" }] }, ...extend] }),
        },
      },
    };

    localizeBuilderComponents(Components);

    const info = Components.components.textfield.builderInfo as unknown as { title: string; help: string; group: string };
    expect(info.title).toBe("Texte court");
    expect(info.help).toBe("Nom, ville, une ligne");
    expect(info.group).toBe("questionsCourtes");

    // L'enrobage de baseEditForm traduit les onglets.
    const form = Components.baseEditForm();
    expect((form.components[0] as { components: Array<{ label: string }> }).components[0].label).toBe("Affichage");
  });

  it("nomme en français le bouton « × » des listes déroulantes, sans écraser les options du champ", () => {
    class Select {
      choicesOptions(): Record<string, unknown> {
        return { searchEnabled: true };
      }
    }
    localizeBuilderComponents({ components: { select: Select } });
    expect(new Select().choicesOptions()).toEqual({ removeItemIconText: "Retirer", removeItemLabelText: "Retirer cette valeur", searchEnabled: true });
  });

  it("ignore un composant sans builderInfo (classe de base)", () => {
    const Components = { components: { component: { editForm: () => ({ components: [] }) } } };
    expect(() => localizeBuilderComponents(Components as never)).not.toThrow();
  });
});
