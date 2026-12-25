// Garde statique (ADR 0001 §6.1.1, critère §11.11) : le client brut `db` n'est importé que par la
// couche à tenant. Ce test échoue si un fichier de `src/` hors de `src/lib/tenant/` importe le
// module db (par l'alias `@/lib/db` ou par un chemin relatif qui y mène). Complément de la règle
// ESLint `no-restricted-imports` (qui couvre l'alias) ; il lit réellement les imports du dépôt.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "..", "..");
const tenantDir = path.resolve(srcRoot, "lib", "tenant");
const dbModule = path.resolve(srcRoot, "lib", "db");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const SPECIFIER_RE = /(?:from\s*|import\s*|require\s*\()\s*['"]([^'"]+)['"]/g;

// Vrai si le spécificateur importe le module db (alias ou relatif résolu vers src/lib/db).
function importsDb(filePath: string, specifier: string): boolean {
  if (specifier === "@/lib/db" || specifier === "@/lib/db.ts") return true;
  if (specifier.startsWith(".")) {
    const resolved = path.resolve(path.dirname(filePath), specifier).replace(/\.(ts|tsx|js|mjs)$/, "");
    return resolved === dbModule;
  }
  return false;
}

describe("garde d'import du client brut db", () => {
  it("aucun fichier hors de src/lib/tenant/ n'importe @/lib/db", () => {
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      const content = readFileSync(file, "utf-8");
      for (const match of content.matchAll(SPECIFIER_RE)) {
        const specifier = match[1];
        if (importsDb(file, specifier) && !file.startsWith(tenantDir + path.sep)) {
          offenders.push(`${path.relative(srcRoot, file)} → ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("la couche à tenant importe bien le client brut (le verrou a une cible)", () => {
    const tenantFiles = walk(tenantDir);
    const importers = tenantFiles.filter((file) => {
      const content = readFileSync(file, "utf-8");
      return [...content.matchAll(SPECIFIER_RE)].some((match) => importsDb(file, match[1]));
    });
    expect(importers.length).toBeGreaterThan(0);
  });
});
