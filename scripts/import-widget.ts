// Importe un paquet de widget dans le dépôt, pour revue (docs/widgets/importer-un-paquet.md).
//
//   npx tsx scripts/import-widget.ts <dossier-du-paquet> [--type <typeFormio>]          # vérifie
//   npx tsx scripts/import-widget.ts <dossier-du-paquet> [--type <typeFormio>] --write  # pose
//
// Sans --write, rien n'est écrit : le rapport liste les erreurs, les permissions à valider et le
// plan d'intégration. Avec --write, les fichiers du paquet sont copiés tels quels sous
// widgets/<id>/<version>/ (refus si le dossier existe : une version ne se remplace jamais).
//
// Le script n'exécute jamais le code du paquet et ne modifie ni widgets/registry.json ni les
// points d'enregistrement : il affiche les lignes à y ajouter dans le commit revu. Le paquet
// arrive au statut « specification » : hors palette du builder et non publiable tant qu'un
// relecteur ne l'a pas passé à « actif ».

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkWidgetPackage } from "../src/lib/widgets/package";
import { loadWidgetRegistry } from "../src/lib/widgets/registry";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { type: { type: "string" }, write: { type: "boolean", default: false } },
});

const packageDir = positionals[0];
if (!packageDir || positionals.length > 1) {
  console.error("Usage : npx tsx scripts/import-widget.ts <dossier-du-paquet> [--type <typeFormio>] [--write]");
  process.exit(1);
}

const root = resolve(__dirname, "..");
const files: Record<string, string> = {};
for (const name of readdirSync(packageDir)) {
  const path = join(packageDir, name);
  // Un sous-dossier est signalé par le contrôle (paquet plat attendu), sans être lu.
  if (statSync(path).isDirectory()) files[`${name}/`] = "";
  else files[name] = readFileSync(path, "utf8");
}

const report = checkWidgetPackage({ files, type: values.type }, loadWidgetRegistry());
for (const warning of report.warnings) console.log(`• ${warning}`);
if (!report.plan) {
  for (const error of report.errors) console.error(`✗ ${error}`);
  console.error(`Paquet refusé (${report.errors.length} erreur(s)). Rien n'a été écrit.`);
  process.exit(1);
}

const { plan } = report;
console.log(`✓ Paquet ${plan.id}@${plan.version} conforme (type Formio « ${plan.type} »).`);
if (values.write) {
  const target = join(root, plan.dir);
  if (existsSync(target)) {
    console.error(`✗ ${plan.dir} existe déjà : une version de widget ne se remplace jamais.`);
    process.exit(1);
  }
  for (const [path, content] of Object.entries(plan.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content, { flag: "wx" });
    console.log(`  écrit : ${path}`);
  }
} else {
  console.log(`Vérification seule : relancer avec --write pour poser les fichiers sous ${plan.dir}/.`);
}

console.log(`
À ajouter dans le même commit, relu avec le code du module :

1. widgets/registry.json, dans « widgets » :
${JSON.stringify(plan.registryEntry, null, 2)}

2. src/lib/widgets/registry.ts :
${plan.manifestImport}
   et dans WIDGET_MANIFEST_SOURCES :
${plan.manifestSource}

3. src/app/f/[slug]/widgets.ts :
${plan.moduleImport}
   et dans WIDGET_MODULES :
${plan.moduleSource}

4. Après relecture : passer « status » à "actif" dans ${plan.dir}/widget.json (le widget entre
   alors dans la palette du builder et devient épinglable ; la version est ensuite immuable).

Contrôles : npx vitest run src/lib/widgets ; npx tsc --noEmit.`);
