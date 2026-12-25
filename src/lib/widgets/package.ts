// Import contrôlé d'un paquet de widget (ADR 0002, docs/widgets/importer-un-paquet.md).
//
// Un paquet est un dossier versionné, plat :
//
//   widget.json      manifeste v1 (id, version, entry, value.schema, permissions), statut
//                    « specification » obligatoire à l'import
//   <entry>.ts|.js   module navigateur du composant Formio : exporte une fonction register…
//                    (Components, type) ; son HTML est construit par le composant lui-même
//   README.md        facultatif : ce que fait le widget, pour la revue
//
// Ce module ne lit ni n'écrit aucun fichier et n'EXÉCUTE JAMAIS le code du paquet : il le lit
// comme du texte, vérifie le manifeste, les conflits avec le registre et des motifs interdits,
// puis décrit le plan (fichiers à poser sous widgets/<id>/<version>/, lignes à ajouter au
// registre et aux points d'enregistrement). L'intégration reste un commit revu : le paquet arrive
// en « specification » (hors palette, non publiable) et ne passe « actif » qu'après revue.
//
// L'analyse statique est une aide à la revue, pas une frontière de sécurité : la frontière est la
// relecture humaine du code avant son passage au statut « actif ».

import { LIBRARY_WIDGET_TYPE } from "./library";
import { contractAccepted, parseWidgetManifest, type WidgetManifest } from "./manifest";
import { compareSemver, widgetRef, type RegisteredWidget } from "./registry";

export const PACKAGE_MANIFEST_FILE = "widget.json";
export const PACKAGE_README_FILE = "README.md";
export const PACKAGE_MAX_FILE_BYTES = 256 * 1024;

const FORMIO_TYPE_PATTERN = /^[a-z][a-zA-Z0-9]*$/;
// Dans un paquet, `entry` est un simple nom de fichier .js à la racine du paquet.
const PACKAGE_ENTRY_PATTERN = /^[a-z0-9][a-z0-9-]*\.js$/;

// Types fournis par Formio : un widget ne peut pas en prendre un (il masquerait le composant
// standard dans tous les formulaires).
export const FORMIO_BUILTIN_TYPES = new Set([
  "address", "base", "button", "checkbox", "columns", "component", "container", "content", "currency",
  "datagrid", "datamap", "datetime", "day", "editgrid", "email", "field", "fieldset", "file", "form",
  "hidden", "html", "htmlelement", "input", "list", "multivalue", "nested", "nestedarray", "nesteddata",
  "number", "panel", "password", "phoneNumber", "radio", "recaptcha", "select", "selectboxes", "signature",
  "survey", "table", "tabs", "tags", "textarea", "textfield", "time", "tree", "unknown", "url", "well",
  // Type commun des widgets de bibliothèque (ADR 0003).
  LIBRARY_WIDGET_TYPE,
]);

// Motifs refusés dans le code d'un widget : exécution de code ou de HTML fourni à l'exécution,
// stockage persistant hors soumission, chargement de code tiers.
const FORBIDDEN_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\beval\s*\(/, reason: "eval() exécute du code arbitraire" },
  { pattern: /\bnew\s+Function\b|(?<![.\w])Function\s*\(/, reason: "Function() exécute du code arbitraire" },
  { pattern: /\b(setTimeout|setInterval)\s*\(\s*["'`]/, reason: "setTimeout/setInterval avec une chaîne exécute du code" },
  { pattern: /\.(innerHTML|outerHTML)\s*\+?=(?!=)/, reason: "innerHTML/outerHTML injecte du HTML non contrôlé (construire le DOM avec createElement/textContent)" },
  { pattern: /\binsertAdjacentHTML\b|\bcreateContextualFragment\b|\bDOMParser\b|\bsrcdoc\b/, reason: "injection de HTML à l'exécution" },
  { pattern: /\bdocument\s*\.\s*write(ln)?\b/, reason: "document.write injecte du HTML non contrôlé" },
  { pattern: /<script\b/i, reason: "balise <script> : aucun script chargé à l'exécution" },
  { pattern: /javascript:/i, reason: "URL javascript:" },
  { pattern: /\bimport\s*\(/, reason: "import() dynamique : tout le code du widget est relu et livré avec l'application" },
  { pattern: /\brequire\s*\(/, reason: "require() : utiliser des imports statiques depuis @/lib/" },
  { pattern: /\bimportScripts\b|\bnew\s+(Shared)?Worker\b|\bserviceWorker\b/, reason: "chargement de code hors du module revu" },
  { pattern: /\bdocument\s*\.\s*cookie\b|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, reason: "stockage dans le navigateur : la donnée du widget vit uniquement dans la soumission" },
  { pattern: /\bwindow\s*\.\s*(top|parent|opener)\b/, reason: "accès à la page hôte (formulaire intégré en iframe)" },
];

const NETWORK_PATTERN = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/;
const URL_PATTERN = /\bhttps?:\/\/([a-zA-Z0-9.-]+)/g;
// Espaces de noms XML (SVG…) : des identifiants, jamais joints par le navigateur.
const NAMESPACE_HOSTS = new Set(["www.w3.org"]);
const IMPORT_PATTERN = /^\s*(?:import|export)\s[^;]*?\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;
const REGISTER_EXPORT_PATTERN = /export\s+function\s+(register[A-Za-z0-9]*)\s*\(/;

export type WidgetPackageInput = {
  // Fichiers du paquet (nom → contenu texte), dossier plat.
  files: Record<string, string>;
  // Type Formio du widget : requis pour un nouvel id, déduit du registre sinon.
  type?: string;
};

export type WidgetPackagePlan = {
  id: string;
  version: string;
  type: string;
  dir: string;
  // Fichiers à poser dans le dépôt (chemin relatif à la racine → contenu).
  files: Record<string, string>;
  registryEntry: { id: string; version: string; type: string; manifeste: string };
  manifestImport: string;
  manifestSource: string;
  moduleImport: string;
  moduleSource: string;
  permissions: WidgetManifest["permissions"];
};

export type WidgetPackageReport = {
  errors: string[];
  warnings: string[];
  plan?: WidgetPackagePlan;
};

const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length;

const camel = (id: string, version: string) =>
  `${id.split(/[.-]/).map((part, i) => (i === 0 ? part : part[0].toUpperCase() + part.slice(1))).join("")}${version.replace(/\./g, "")}`;

// Analyse statique du module navigateur (texte uniquement). Exportée pour les tests.
export function scanWidgetSource(source: string, manifest: Pick<WidgetManifest, "permissions">, file = "module") {
  const errors: string[] = [];
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
      if (pattern.test(line)) errors.push(`${file}:${index + 1} : ${reason}`);
    }
  });

  const network = manifest.permissions.find((permission) => permission.id === "network:fetch");
  const networkMatch = NETWORK_PATTERN.exec(source);
  if (networkMatch && !network) {
    errors.push(`${file}:${lineOf(source, networkMatch.index)} : appel réseau sans la permission network:fetch au manifeste`);
  }
  const allowedHosts = new Set(network?.hosts ?? []);
  for (const match of source.matchAll(URL_PATTERN)) {
    const host = match[1].toLowerCase();
    if (NAMESPACE_HOSTS.has(host) || allowedHosts.has(host)) continue;
    errors.push(`${file}:${lineOf(source, match.index)} : l'hôte « ${host} » n'est pas déclaré dans network:fetch.hosts`);
  }

  for (const match of source.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2];
    if (!specifier.startsWith("@/lib/")) {
      errors.push(`${file}:${lineOf(source, match.index)} : import « ${specifier} » refusé (seule la logique revue du dépôt, @/lib/…, est importable)`);
    }
  }

  const exported = REGISTER_EXPORT_PATTERN.exec(source);
  if (!exported) errors.push(`${file} : aucune fonction exportée « register…(Components, type) »`);
  if (!/\baddComponent\s*\(/.test(source)) errors.push(`${file} : le module n'enregistre aucun composant (Components.addComponent)`);
  return { errors, exportName: exported?.[1] };
}

// Vérifie un paquet contre le contrat et le registre courant, et décrit son intégration.
export function checkWidgetPackage(input: WidgetPackageInput, registry: RegisteredWidget[]): WidgetPackageReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { files } = input;

  for (const [name, content] of Object.entries(files)) {
    if (name.includes("/") || name.includes("\\")) errors.push(`paquet : « ${name} » est dans un sous-dossier (paquet plat attendu)`);
    if (new TextEncoder().encode(content).length > PACKAGE_MAX_FILE_BYTES) {
      errors.push(`paquet : « ${name} » dépasse ${PACKAGE_MAX_FILE_BYTES / 1024} Kio`);
    }
  }

  const rawManifest = files[PACKAGE_MANIFEST_FILE];
  if (rawManifest === undefined) return { errors: [...errors, `paquet : ${PACKAGE_MANIFEST_FILE} est requis`], warnings };
  let json: unknown;
  try {
    json = JSON.parse(rawManifest);
  } catch (error) {
    return { errors: [...errors, `paquet : ${PACKAGE_MANIFEST_FILE} n'est pas un JSON valide (${(error as Error).message})`], warnings };
  }
  const parsed = parseWidgetManifest(json);
  if (!parsed.manifest) return { errors: [...errors, ...parsed.errors], warnings };
  const manifest = parsed.manifest;
  const { id, version, entry } = manifest;
  const ref = widgetRef(id, version);
  // Un paquet est un composant relu dans Git ; un widget « iframe » s'importe dans la bibliothèque (ADR 0003).
  if (entry === undefined) return { errors: [...errors, "paquet : un widget « iframe » ne s'importe pas dans le dépôt"], warnings };

  if (manifest.status !== "specification") {
    errors.push('manifeste : un paquet importé arrive au statut "specification" ; il passe "actif" par un commit revu, après relecture du code');
  }
  if (!contractAccepted(manifest.contractVersion)) {
    errors.push(`manifeste : « ${id} » exige le contrat ${manifest.contractVersion}, plus récent que celui de l'instance`);
  }
  if (!PACKAGE_ENTRY_PATTERN.test(entry)) {
    errors.push("manifeste : dans un paquet, « entry » est un nom de fichier .js à la racine du paquet (ex. component.js)");
  }

  // Versions publiées immuables : jamais de remplacement, toujours une version supérieure.
  const versions = registry.filter((widget) => widget.id === id);
  if (versions.some((widget) => widget.version === version)) {
    errors.push(`registre : « ${ref} » existe déjà ; une version au registre est immuable, publiez une version supérieure`);
  } else {
    const highest = versions.map((widget) => widget.version).sort(compareSemver).at(-1);
    if (highest && compareSemver(version, highest) < 0) {
      errors.push(`registre : la version ${version} est inférieure à ${highest}, déjà au registre pour « ${id} »`);
    }
  }

  let type = input.type;
  const knownType = versions[0]?.type;
  if (knownType) {
    if (type && type !== knownType) errors.push(`type : « ${id} » est enregistré sous le type « ${knownType} », pas « ${type} » (un type par widget)`);
    type = knownType;
  } else if (!type) {
    errors.push("type : nouveau widget, le type de composant Formio est requis (--type, camelCase)");
  } else if (!FORMIO_TYPE_PATTERN.test(type)) {
    errors.push(`type : « ${type} » invalide (camelCase commençant par une minuscule)`);
  } else if (FORMIO_BUILTIN_TYPES.has(type)) {
    errors.push(`type : « ${type} » est un composant standard de Formio`);
  } else {
    const owner = registry.find((widget) => widget.type === type);
    if (owner) errors.push(`type : « ${type} » est déjà pris par « ${owner.id} »`);
  }

  // Fichiers admis : manifeste, module navigateur, README. Aucun HTML, CSS ou script annexe.
  const entryBase = entry.replace(/\.js$/, "");
  const sourceName = [`${entryBase}.ts`, entry].find((name) => files[name] !== undefined);
  for (const name of Object.keys(files)) {
    if (name === PACKAGE_MANIFEST_FILE || name === PACKAGE_README_FILE || name === sourceName) continue;
    errors.push(`paquet : fichier « ${name} » non admis (seuls ${PACKAGE_MANIFEST_FILE}, le module de « entry » et ${PACKAGE_README_FILE})`);
  }
  if (files[`${entryBase}.ts`] !== undefined && files[entry] !== undefined) {
    errors.push(`paquet : « ${entryBase}.ts » et « ${entry} » coexistent, un seul module attendu`);
  }
  let exportName: string | undefined;
  if (!sourceName) {
    errors.push(`paquet : module « ${entryBase}.ts » ou « ${entry} » introuvable (champ « entry »)`);
  } else {
    const scanned = scanWidgetSource(files[sourceName], manifest, sourceName);
    errors.push(...scanned.errors);
    exportName = scanned.exportName;
  }
  if (files[PACKAGE_README_FILE] === undefined) warnings.push(`paquet : pas de ${PACKAGE_README_FILE} pour la revue`);
  for (const permission of manifest.permissions) {
    warnings.push(
      `permission à valider en revue : ${permission.id}${permission.hosts ? ` (${permission.hosts.join(", ")})` : ""} — ${permission.raison}`,
    );
  }

  if (errors.length > 0 || !type || !sourceName || !exportName) return { errors, warnings };

  const dir = `widgets/${id}/${version}`;
  const planFiles: Record<string, string> = {
    [`${dir}/${PACKAGE_MANIFEST_FILE}`]: rawManifest,
    [`${dir}/${sourceName}`]: files[sourceName],
  };
  if (files[PACKAGE_README_FILE] !== undefined) planFiles[`${dir}/${PACKAGE_README_FILE}`] = files[PACKAGE_README_FILE];
  const jsonName = `${camel(id, version)}Json`;
  return {
    errors,
    warnings,
    plan: {
      id,
      version,
      type,
      dir,
      files: planFiles,
      registryEntry: { id, version, type, manifeste: `${dir}/${PACKAGE_MANIFEST_FILE}` },
      manifestImport: `import ${jsonName} from "../../../${dir}/${PACKAGE_MANIFEST_FILE}";`,
      manifestSource: `[widgetRef("${id}", "${version}")]: ${jsonName},`,
      moduleImport: `import { ${exportName} } from "../../../../${dir}/${entryBase}";`,
      moduleSource: `[widgetRef("${id}", "${version}")]: ${exportName},`,
      permissions: manifest.permissions,
    },
  };
}
