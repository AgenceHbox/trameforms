// Contrat de widget Trameforms v1 (ADR 0002, docs/adr/0002-contrat-widget-trameforms.md).
//
// Le manifeste (`widget.json`) est le contrat : ce module en vérifie la forme sans dépendance
// externe, en miroir de widgets/contrat/v1/widget-manifest.schema.json. Toute divergence entre
// les deux est un bug : le schéma JSON est la référence lisible, ce validateur son application.

import { unsafePattern, unsupportedSchemaKeywords } from "./value-schema";

// Version du contrat implémentée par cette instance (semver ; voir `contractAccepted`).
// 1.1 (ADR 0003) : widgets de bibliothèque exécutés dans un cadre isolé (`runtime: "iframe"`),
// widgets statiques (`kind: "display"`), réglages enrichis. Un manifeste ^1.0 reste valide tel quel.
export const WIDGET_CONTRACT_VERSION = "1.1";

export const WIDGET_PERMISSIONS = ["network:fetch", "uploads:write", "form:fields:read"] as const;
export type WidgetPermissionId = (typeof WIDGET_PERMISSIONS)[number];

export type WidgetPermission = { id: WidgetPermissionId; hosts?: string[]; raison: string };

// Types d'un réglage : texte, nombre, oui/non, liste ; depuis 1.1, texte long et couleur (#rrggbb).
export const WIDGET_SETTING_TYPES = ["string", "number", "boolean", "select", "text", "color"] as const;
export type WidgetSettingType = (typeof WIDGET_SETTING_TYPES)[number];

// L'ordre du tableau `settings` est l'ordre d'affichage.
export type WidgetSetting = {
  key: string;
  type: WidgetSettingType;
  label: string;
  default?: unknown;
  options?: string[];
  // Depuis 1.1 : aide affichée sous le réglage ; affichage conditionné à un réglage déclaré avant
  // celui-ci ; réglage désactivé (jamais proposé, sa valeur par défaut s'applique).
  help?: string;
  showIf?: { key: string; equals: string | number | boolean };
  disabled?: boolean;
  // Étiquette masquée à l'écran ; elle reste lue par les lecteurs d'écran.
  hideLabel?: boolean;
};

export type WidgetManifest = {
  $schema?: string;
  id: string;
  version: string;
  contractVersion: string;
  // « field » : produit une valeur (`value` requis). « display » (1.1) : widget statique, sans valeur.
  kind: "field" | "display";
  label: string;
  description: string;
  author: string;
  // Module navigateur du dépôt ; absent d'un widget « iframe », dont la source est en base.
  entry?: string;
  status?: "specification" | "actif";
  settings: WidgetSetting[];
  value?: { schema: Record<string, unknown> };
  permissions: WidgetPermission[];
  // Depuis 1.1. « component » (défaut) : composant Formio revu dans Git. « iframe » : cadre isolé.
  runtime?: "component" | "iframe";
  // Peut figurer plusieurs fois dans un formulaire (défaut : oui).
  multiplePerForm?: boolean;
  // Réponse obligatoire quand on pose le widget (défaut : non) ; modifiable dans le formulaire.
  required?: boolean;
  // Étiquette posée sur le champ (défaut : `label`), et étiquette masquée ou non.
  defaultLabel?: string;
  hideLabel?: boolean;
  // Hauteur initiale du cadre en pixels ; le widget peut ensuite demander la sienne.
  height?: number;
};

export const MIN_WIDGET_HEIGHT = 20;
export const MAX_WIDGET_HEIGHT = 2000;
// Longueur maximale d'une valeur soumise à un `pattern` dans un widget de bibliothèque.
export const MAX_PATTERN_VALUE_LENGTH = 1000;

const ID_PATTERN = /^[a-z][a-z0-9-]{1,38}[a-z0-9](\.[a-z][a-z0-9-]{1,38}[a-z0-9])?$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const CONTRACT_PATTERN = /^\^(\d+)\.(\d+)$/;
const SETTING_KEY_PATTERN = /^[a-z][a-zA-Z0-9]*$/;
const HOST_PATTERN = /^[a-z0-9.-]+$/;
const ENTRY_PATTERN = /^(?!\/)(?!.*\.\.).+\.js$/;

const MANIFEST_KEYS = new Set([
  "$schema",
  "id",
  "version",
  "contractVersion",
  "kind",
  "label",
  "description",
  "author",
  "entry",
  "status",
  "settings",
  "value",
  "permissions",
  "runtime",
  "multiplePerForm",
  "required",
  "defaultLabel",
  "hideLabel",
  "height",
]);
const SETTING_KEYS = new Set(["key", "type", "label", "default", "options", "help", "showIf", "disabled", "hideLabel"]);
// Ajouts du contrat 1.1 : un manifeste qui s'en sert doit déclarer « ^1.1 », sinon une instance 1.0
// l'accepterait à la lecture de sa plage puis buterait sur des clés inconnues.
const KEYS_1_1 = ["runtime", "multiplePerForm", "required", "defaultLabel", "hideLabel", "height"];
const SETTING_KEYS_1_1 = ["help", "showIf", "disabled", "hideLabel"];
const SETTING_TYPES_1_1 = new Set<unknown>(["text", "color"]);
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const PERMISSION_KEYS = new Set(["id", "hosts", "raison"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

// La plage « ^majeur.mineur » est acceptée si l'instance porte la même majeure et une mineure
// au moins égale : un widget exigeant un contrat plus récent est refusé proprement, jamais
// un plantage au rendu (comportement apiVersion de la doc plugins Timon).
export function contractAccepted(range: string, runtime: string = WIDGET_CONTRACT_VERSION): boolean {
  const declared = CONTRACT_PATTERN.exec(range);
  const [major, minor] = runtime.split(".").map(Number);
  if (!declared) return false;
  const [, wantMajor, wantMinor] = declared.map(Number);
  return major === wantMajor && minor >= wantMinor;
}

// Une valeur de réglage est-elle du type déclaré ? (défaut d'un manifeste, réglages d'un formulaire)
export function settingValueValid(setting: Pick<WidgetSetting, "type" | "options">, value: unknown): boolean {
  switch (setting.type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "select":
      // `options` peut venir d'un manifeste pas encore contrôlé : tout autre type qu'un tableau n'offre rien.
      return typeof value === "string" && Array.isArray(setting.options) && setting.options.includes(value);
    case "color":
      return typeof value === "string" && COLOR_PATTERN.test(value);
    default:
      return typeof value === "string";
  }
}

// Règles propres au contrat 1.1 : clés réservées à ^1.1, et contraintes d'un widget « iframe », dont
// le manifeste vient d'un auteur non relu dans Git.
function contract11Errors(raw: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const settings = (Array.isArray(raw.settings) ? raw.settings : []).filter(isRecord);

  const uses11 =
    raw.kind === "display" ||
    KEYS_1_1.some((key) => key in raw) ||
    (isRecord(raw.value) && usesContentSchema(raw.value.schema)) ||
    settings.some((setting) => SETTING_KEYS_1_1.some((key) => key in setting) || SETTING_TYPES_1_1.has(setting.type));
  // Jamais String() sur une valeur du manifeste : un objet { "toString": 1 } le ferait lever.
  const range = typeof raw.contractVersion === "string" ? CONTRACT_PATTERN.exec(raw.contractVersion) : null;
  if (uses11 && range && range[1] === "1" && Number(range[2]) < 1) {
    errors.push('manifeste : ce qu\'il emploie demande « contractVersion » : "^1.1"');
  }

  if (raw.runtime !== undefined && raw.runtime !== "component" && raw.runtime !== "iframe") {
    errors.push('manifeste : « runtime » doit valoir "component" ou "iframe"');
  }
  for (const key of ["multiplePerForm", "required", "hideLabel"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "boolean") errors.push(`manifeste : « ${key} » doit être un booléen`);
  }
  if (raw.defaultLabel !== undefined && !isNonEmptyString(raw.defaultLabel)) {
    errors.push("manifeste : « defaultLabel » doit être une chaîne non vide");
  }
  if (
    raw.height !== undefined &&
    !(Number.isInteger(raw.height) && (raw.height as number) >= MIN_WIDGET_HEIGHT && (raw.height as number) <= MAX_WIDGET_HEIGHT)
  ) {
    errors.push(`manifeste : « height » doit être un entier de ${MIN_WIDGET_HEIGHT} à ${MAX_WIDGET_HEIGHT} (pixels)`);
  }
  if (raw.kind === "display" && raw.runtime !== "iframe") errors.push('manifeste : un widget statique (display) demande « runtime » : "iframe"');
  if (raw.kind === "display" && raw.value !== undefined) errors.push("manifeste : un widget statique (display) n'a pas de « value »");
  if (raw.kind === "display" && raw.required === true) errors.push("manifeste : un widget statique (display) ne peut pas être obligatoire");

  const seen = new Set<string>();
  settings.forEach((setting, index) => {
    const where = `settings[${index}]`;
    if (setting.help !== undefined && typeof setting.help !== "string") errors.push(`${where} : « help » doit être une chaîne`);
    for (const key of ["disabled", "hideLabel"]) {
      if (setting[key] !== undefined && typeof setting[key] !== "boolean") errors.push(`${where} : « ${key} » doit être un booléen`);
    }
    if (setting.showIf !== undefined) {
      const condition = setting.showIf;
      if (
        !isRecord(condition) ||
        Object.keys(condition).some((key) => key !== "key" && key !== "equals") ||
        typeof condition.key !== "string" ||
        !["string", "number", "boolean"].includes(typeof condition.equals)
      ) {
        errors.push(`${where} : « showIf » attend { key, equals } (une valeur simple)`);
      } else if (!seen.has(condition.key)) {
        errors.push(`${where} : « showIf » doit viser un réglage déclaré avant celui-ci (« ${condition.key} » ne l'est pas)`);
      }
    }
    if (typeof setting.key === "string") {
      if (raw.runtime === "iframe" && seen.has(setting.key)) errors.push(`${where} : la clé « ${setting.key} » est déjà prise`);
      seen.add(setting.key);
    }
    if (raw.runtime === "iframe" && setting.default !== undefined && !settingValueValid(setting as unknown as WidgetSetting, setting.default)) {
      errors.push(`${where} : « default » n'est pas une valeur du type déclaré`);
    }
  });

  if (raw.runtime !== "iframe") return errors;
  if (raw.entry !== undefined) errors.push("manifeste : « entry » n'a pas de sens pour un widget « iframe » (sa source est enregistrée à part)");
  for (const permission of Array.isArray(raw.permissions) ? raw.permissions.filter(isRecord) : []) {
    // Un cadre isolé ne reçoit que ses réglages et sa valeur : ni autres réponses, ni dépôt de fichier.
    if (permission.id === "uploads:write" || permission.id === "form:fields:read") {
      errors.push(`manifeste : la permission « ${permission.id} » n'est pas accordée à un widget « iframe »`);
    }
  }
  // Un `pattern` s'exécute sur le serveur : celui d'un auteur non relu doit rester à coût borné.
  if (isRecord(raw.value)) errors.push(...patternErrors(raw.value.schema, "value.schema"));
  return errors;
}

function patternErrors(schema: unknown, path: string): string[] {
  if (!isRecord(schema)) return [];
  const errors: string[] = [];
  if (typeof schema.pattern === "string") {
    const reason = unsafePattern(schema.pattern);
    if (reason) errors.push(`manifeste : ${path}.pattern : ${reason}`);
    if (!(typeof schema.maxLength === "number" && schema.maxLength <= MAX_PATTERN_VALUE_LENGTH)) {
      errors.push(`manifeste : ${path}.pattern demande un « maxLength » de ${MAX_PATTERN_VALUE_LENGTH} au plus`);
    }
  }
  if (isRecord(schema.properties)) {
    for (const [name, sub] of Object.entries(schema.properties)) errors.push(...patternErrors(sub, `${path}.properties.${name}`));
  }
  errors.push(...patternErrors(schema.items, `${path}.items`), ...patternErrors(schema.contentSchema, `${path}.contentSchema`));
  return errors;
}

// Un schéma emploie-t-il « contentSchema » (contrat 1.1), à n'importe quel niveau d'objet ?
const usesContentSchema = (schema: unknown): boolean =>
  isRecord(schema) && ("contentSchema" in schema || (isRecord(schema.properties) && Object.values(schema.properties).some(usesContentSchema)));

export function parseWidgetManifest(raw: unknown): { manifest?: WidgetManifest; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) return { errors: ["manifeste : objet JSON attendu"] };

  for (const key of Object.keys(raw)) {
    if (!MANIFEST_KEYS.has(key)) errors.push(`manifeste : clé inconnue « ${key} »`);
  }
  const required = ["id", "version", "contractVersion", "kind", "label", "description", "author", "permissions"];
  if (raw.runtime !== "iframe") required.push("entry");
  if (raw.kind !== "display") required.push("value");
  for (const key of required) {
    if (!(key in raw)) errors.push(`manifeste : « ${key} » est requis`);
  }
  errors.push(...contract11Errors(raw));

  if (raw.$schema !== undefined && typeof raw.$schema !== "string") errors.push("manifeste : « $schema » doit être une chaîne");
  if ("id" in raw && (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id))) {
    errors.push("manifeste : « id » invalide (minuscules, segments séparés par des points, ex. hbox.carte)");
  }
  if ("version" in raw && (typeof raw.version !== "string" || !SEMVER_PATTERN.test(raw.version))) {
    errors.push("manifeste : « version » doit être un semver x.y.z");
  }
  if ("contractVersion" in raw && (typeof raw.contractVersion !== "string" || !CONTRACT_PATTERN.test(raw.contractVersion))) {
    errors.push('manifeste : « contractVersion » doit être une plage « ^majeur.mineur », ex. "^1.0"');
  }
  if ("kind" in raw && raw.kind !== "field" && raw.kind !== "display") {
    errors.push('manifeste : « kind » doit valoir "field" ou "display"');
  }
  for (const key of ["label", "description", "author"] as const) {
    if (key in raw && !isNonEmptyString(raw[key])) errors.push(`manifeste : « ${key} » doit être une chaîne non vide`);
  }
  if ("entry" in raw && (typeof raw.entry !== "string" || !ENTRY_PATTERN.test(raw.entry))) {
    errors.push("manifeste : « entry » doit être un chemin relatif se terminant par .js, sans remontée (..)");
  }
  if (raw.status !== undefined && raw.status !== "specification" && raw.status !== "actif") {
    errors.push('manifeste : « status » doit valoir "specification" ou "actif"');
  }

  const settings: WidgetSetting[] = [];
  if (raw.settings !== undefined) {
    if (!Array.isArray(raw.settings)) errors.push("manifeste : « settings » doit être un tableau");
    else {
      raw.settings.forEach((setting, index) => {
        const where = `settings[${index}]`;
        if (!isRecord(setting)) {
          errors.push(`${where} : objet attendu`);
          return;
        }
        for (const key of Object.keys(setting)) {
          if (!SETTING_KEYS.has(key)) errors.push(`${where} : clé inconnue « ${key} »`);
        }
        if (typeof setting.key !== "string" || !SETTING_KEY_PATTERN.test(setting.key)) {
          errors.push(`${where} : « key » invalide (camelCase commençant par une minuscule)`);
        }
        if (!(WIDGET_SETTING_TYPES as readonly unknown[]).includes(setting.type)) {
          errors.push(`${where} : « type » doit valoir ${WIDGET_SETTING_TYPES.join(", ")}`);
        }
        if (!isNonEmptyString(setting.label)) errors.push(`${where} : « label » doit être une chaîne non vide`);
        if (setting.type === "select" && (!Array.isArray(setting.options) || setting.options.length === 0 || !setting.options.every(isNonEmptyString))) {
          errors.push(`${where} : « options » (chaînes non vides) est requis pour un réglage select`);
        }
        if (setting.type !== "select" && setting.options !== undefined) {
          errors.push(`${where} : « options » n'a de sens que pour un réglage select`);
        }
        settings.push(setting as unknown as WidgetSetting);
      });
    }
  }

  if ("value" in raw) {
    if (!isRecord(raw.value) || !isRecord(raw.value.schema)) {
      errors.push("manifeste : « value.schema » (objet JSON Schema) est requis");
    } else {
      for (const key of Object.keys(raw.value)) {
        if (key !== "schema") errors.push(`manifeste : clé inconnue « value.${key} »`);
      }
      // Le serveur applique value.schema en entier ou refuse le widget : aucun mot-clé ignoré.
      errors.push(...unsupportedSchemaKeywords(raw.value.schema).map((issue) => `manifeste : ${issue}`));
    }
  }

  const permissions: WidgetPermission[] = [];
  if (Array.isArray(raw.permissions)) {
    raw.permissions.forEach((permission, index) => {
      const where = `permissions[${index}]`;
      if (!isRecord(permission)) {
        errors.push(`${where} : objet attendu`);
        return;
      }
      for (const key of Object.keys(permission)) {
        if (!PERMISSION_KEYS.has(key)) errors.push(`${where} : clé inconnue « ${key} »`);
      }
      if (!WIDGET_PERMISSIONS.includes(permission.id as WidgetPermissionId)) {
        errors.push(`${where} : « id » doit être l'une des permissions du catalogue v1 (${WIDGET_PERMISSIONS.join(", ")})`);
      }
      if (!isNonEmptyString(permission.raison)) {
        errors.push(`${where} : « raison » est requise (une phrase : pourquoi le widget ne peut pas s'en passer)`);
      }
      if (permission.id === "network:fetch") {
        if (!Array.isArray(permission.hosts) || permission.hosts.length === 0 || !permission.hosts.every((h) => typeof h === "string" && HOST_PATTERN.test(h))) {
          errors.push(`${where} : « hosts » (hôtes en minuscules) est requis pour network:fetch`);
        }
      } else if (permission.hosts !== undefined) {
        errors.push(`${where} : « hosts » n'a de sens que pour network:fetch`);
      }
      permissions.push(permission as unknown as WidgetPermission);
    });
  } else if ("permissions" in raw) {
    errors.push("manifeste : « permissions » doit être un tableau (vide si aucune)");
  }

  if (errors.length > 0) return { errors };
  return { manifest: raw as unknown as WidgetManifest, errors };
}
