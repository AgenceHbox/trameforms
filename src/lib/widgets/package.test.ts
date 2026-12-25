// Import contrôlé d'un paquet de widget : manifeste, conflits avec le registre, motifs interdits.
// Le code des paquets n'est jamais exécuté : il est lu comme du texte. Données ZZTEST uniquement.

import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkWidgetPackage, scanWidgetSource } from "./package";
import { loadWidgetRegistry } from "./registry";

const exampleDir = new URL("../../../widgets/exemples/paquet-note/", import.meta.url);
const exampleFiles = () =>
  Object.fromEntries(readdirSync(exampleDir).map((name) => [name, readFileSync(new URL(name, exampleDir), "utf8")]));
const without = (name: string) => {
  const files = exampleFiles();
  delete files[name];
  return files;
};
const exampleManifest = () => JSON.parse(exampleFiles()["widget.json"]) as Record<string, unknown>;

const withManifest = (patch: Record<string, unknown>, files = exampleFiles()) => ({
  ...files,
  "widget.json": JSON.stringify({ ...exampleManifest(), ...patch }),
});

const registry = loadWidgetRegistry();
// `type` : "note" par défaut ; `null` = aucun type fourni.
const errorsOf = (files: Record<string, string>, type: string | null = "note") =>
  checkWidgetPackage({ files, type: type ?? undefined }, registry).errors.join("\n");

describe("checkWidgetPackage — paquet d'exemple", () => {
  it("accepte le paquet d'exemple et décrit son intégration sans rien exécuter", () => {
    const report = checkWidgetPackage({ files: exampleFiles(), type: "note" }, registry);
    expect(report.errors).toEqual([]);
    expect(report.plan).toMatchObject({
      id: "exemple.note",
      version: "1.0.0",
      type: "note",
      dir: "widgets/exemple.note/1.0.0",
      registryEntry: { id: "exemple.note", version: "1.0.0", type: "note", manifeste: "widgets/exemple.note/1.0.0/widget.json" },
      moduleSource: '[widgetRef("exemple.note", "1.0.0")]: registerNoteComponent,',
    });
    expect(Object.keys(report.plan!.files).sort()).toEqual([
      "widgets/exemple.note/1.0.0/README.md",
      "widgets/exemple.note/1.0.0/component.ts",
      "widgets/exemple.note/1.0.0/widget.json",
    ]);
  });
});

describe("checkWidgetPackage — erreurs de manifeste", () => {
  it("refuse un manifeste absent ou qui n'est pas du JSON", () => {
    expect(errorsOf(without("widget.json"))).toContain("widget.json est requis");
    expect(errorsOf({ ...exampleFiles(), "widget.json": "{ pas du json" })).toContain("n'est pas un JSON valide");
  });

  it("remonte les erreurs du contrat v1 (clé inconnue, permission hors catalogue, schéma non pris en charge)", () => {
    const errors = errorsOf(
      withManifest({
        script: "<script>alert(1)</script>",
        permissions: [{ id: "dom:eval", raison: "ZZTEST" }],
        value: { schema: { type: "array", items: { type: "string" } } },
      }),
    );
    expect(errors).toContain("clé inconnue « script »");
    expect(errors).toContain("catalogue v1");
    expect(errors).toMatch(/items/);
  });

  it("exige le statut specification à l'import", () => {
    expect(errorsOf(withManifest({ status: "actif" }))).toContain('statut "specification"');
    expect(errorsOf(withManifest({ status: undefined }))).toContain('statut "specification"');
  });

  it("refuse un contrat plus récent que celui de l'instance", () => {
    expect(errorsOf(withManifest({ contractVersion: "^2.0" }))).toContain("plus récent que celui de l'instance");
  });

  it("refuse une entry hors de la racine du paquet", () => {
    expect(errorsOf(withManifest({ entry: "src/app/f/[slug]/note.js" }))).toContain("nom de fichier .js à la racine du paquet");
  });
});

describe("checkWidgetPackage — registre et versions publiées", () => {
  const carte = registry.find((w) => w.id === "hbox.carte")!;
  const asCarte = (version: string) => withManifest({ id: carte.id, version });

  it("ne remplace jamais une version au registre (hbox.carte@1.0.0 reste épinglable)", () => {
    expect(errorsOf(asCarte("1.0.0"), null)).toContain("existe déjà ; une version au registre est immuable");
  });

  it("refuse une version inférieure à celles du registre", () => {
    expect(errorsOf(asCarte("0.9.0"), null)).toContain("inférieure à 1.1.0");
  });

  it("une nouvelle version d'un widget reprend son type Formio", () => {
    const report = checkWidgetPackage({ files: asCarte("1.2.0") }, registry);
    expect(report.errors.join("\n")).not.toContain("type");
    expect(report.plan?.type).toBe("carte");
    expect(errorsOf(asCarte("1.2.0"), "autreType")).toContain("un type par widget");
  });

  it("exige un type pour un nouveau widget, libre et hors composants Formio", () => {
    expect(errorsOf(exampleFiles(), null)).toContain("le type de composant Formio est requis");
    expect(errorsOf(exampleFiles(), "textfield")).toContain("composant standard de Formio");
    expect(errorsOf(exampleFiles(), "carte")).toContain("déjà pris par « hbox.carte »");
    expect(errorsOf(exampleFiles(), "Note-1")).toContain("camelCase");
  });
});

describe("checkWidgetPackage — fichiers et code du paquet", () => {
  it("n'admet ni HTML, ni script annexe, ni sous-dossier", () => {
    const errors = errorsOf({ ...exampleFiles(), "widget.html": "<div></div>", "lib/": "" });
    expect(errors).toContain("« widget.html » non admis");
    expect(errors).toContain("« lib/ » est dans un sous-dossier");
  });

  it("exige le module désigné par entry", () => {
    expect(errorsOf(without("component.ts"))).toContain("introuvable");
  });

  it("refuse un fichier trop volumineux", () => {
    expect(errorsOf({ ...exampleFiles(), "README.md": "x".repeat(300 * 1024) })).toContain("dépasse 256 Kio");
  });
});

describe("scanWidgetSource", () => {
  const sansPermission = { permissions: [] };
  const base = 'export function registerX(Components) { Components.addComponent("x", class {}); }\n';

  it.each([
    ["eval('1')", "eval()"],
    ["new Function('return 1')", "Function()"],
    ["host.innerHTML = valeur", "innerHTML"],
    ["host.insertAdjacentHTML('beforeend', html)", "injection de HTML"],
    ["document.write('<p>')", "document.write"],
    ["const s = '<script src=x>'", "<script>"],
    ["await import('https://cdn.example.org/x.js')", "import() dynamique"],
    ["localStorage.setItem('k', 'v')", "stockage dans le navigateur"],
    ["window.parent.postMessage('x', '*')", "page hôte"],
    ["setTimeout('alert(1)', 10)", "setTimeout"],
  ])("refuse « %s »", (line, attendu) => {
    expect(scanWidgetSource(base + line, sansPermission).errors.join("\n")).toContain(attendu);
  });

  it("exige network:fetch et des hôtes déclarés pour tout appel réseau", () => {
    const appel = base + 'fetch("https://api.example.org/v1")';
    expect(scanWidgetSource(appel, sansPermission).errors.join("\n")).toContain("sans la permission network:fetch");
    const declare = { permissions: [{ id: "network:fetch" as const, hosts: ["api.example.org"], raison: "ZZTEST" }] };
    expect(scanWidgetSource(appel, declare).errors).toEqual([]);
    const autreHote = base + 'fetch("https://tracker.example.net/p")';
    expect(scanWidgetSource(autreHote, declare).errors.join("\n")).toContain("« tracker.example.net » n'est pas déclaré");
  });

  it("n'admet que les imports de la logique revue du dépôt (@/lib/…)", () => {
    expect(scanWidgetSource(`import { a } from "@/lib/adresse";\n${base}`, sansPermission).errors).toEqual([]);
    const errors = scanWidgetSource(`import x from "left-pad";\nimport "./style.css";\n${base}`, sansPermission).errors.join("\n");
    expect(errors).toContain("import « left-pad » refusé");
    expect(errors).toContain("import « ./style.css » refusé");
  });

  it("exige une fonction register… exportée qui enregistre un composant", () => {
    const errors = scanWidgetSource("export const x = 1;", sansPermission).errors.join("\n");
    expect(errors).toContain("aucune fonction exportée « register…");
    expect(errors).toContain("Components.addComponent");
  });

  it("accepte l'espace de noms SVG sans le compter comme un hôte joint", () => {
    expect(scanWidgetSource(`${base}document.createElementNS("http://www.w3.org/2000/svg", "svg");`, sansPermission).errors).toEqual([]);
  });
});
