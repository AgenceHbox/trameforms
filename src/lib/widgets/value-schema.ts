// Validation serveur de la valeur d'un widget contre le `value.schema` de son manifeste
// (ADR 0002 : la validation serveur est gratuite par construction).
//
// Le contrat v1 n'admet qu'un sous-ensemble FERMÉ de JSON Schema (draft 2020-12), que ce
// module applique en entier :
//   - annotations : $schema, $comment, title, description ;
//   - type : "object" | "string" | "number" | "integer" | "boolean" (une seule valeur) ;
//   - enum (valeurs primitives) ;
//   - objet : properties, required, additionalProperties (booléen) ;
//   - chaîne : minLength, maxLength, pattern (expression régulière ECMAScript, drapeau u) ;
//   - nombre : minimum, maximum ;
//   - contrat 1.1, chaîne qui porte du JSON (comme en envoient des widgets Jotform) :
//     contentMediaType "application/json" et contentSchema, le schéma de ce JSON. Le serveur le lit, le
//     contrôle, le réduit aux clés déclarées et le réécrit, clés de `required` d'abord et dans cet ordre
//     (celui de `properties` ne survit pas à la base : jsonb ne le garde pas). À l'intérieur seulement,
//     un tableau est permis : type "array", items, maxItems.
// Tout autre mot-clé (format, oneOf, $ref…) ou un mot-clé posé sur un type auquel il ne
// s'applique pas rend le schéma NON SUPPORTÉ : le manifeste est refusé à l'enregistrement
// (manifest.ts) et la validation échoue fermée. Aucun mot-clé n'est jamais ignoré en silence.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TYPES = ["object", "string", "number", "integer", "boolean"] as const;
const ANNOTATIONS = new Set(["$schema", "$comment", "title", "description"]);
const KEYWORDS_BY_TYPE: Record<string, readonly string[]> = {
  object: ["properties", "required", "additionalProperties"],
  string: ["minLength", "maxLength", "pattern", "contentMediaType", "contentSchema"],
  number: ["minimum", "maximum"],
  integer: ["minimum", "maximum"],
  boolean: [],
  array: ["items", "maxItems"],
};
const JSON_MEDIA_TYPE = "application/json";
const TYPED_KEYWORDS = new Set(Object.values(KEYWORDS_BY_TYPE).flat());

const isPrimitive = (value: unknown) =>
  value === null || ["string", "number", "boolean"].includes(typeof value);
const isNonNegativeInteger = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0;

// Liste ce qui sort du sous-ensemble supporté (vide = schéma entièrement appliqué).
// `inJson` : dans un contentSchema.
export function unsupportedSchemaKeywords(schema: unknown, path = "value.schema", inJson = false): string[] {
  if (!isRecord(schema)) return [`${path} : objet JSON Schema attendu`];
  const issues: string[] = [];
  const type = schema.type;
  const typeAllowed = TYPES.includes(type as (typeof TYPES)[number]) || (inJson && type === "array");
  if (type !== undefined && !typeAllowed) {
    issues.push(`${path}.type : seuls ${TYPES.join(", ")} sont supportés (une seule valeur)`);
  }
  if ("contentMediaType" in schema !== "contentSchema" in schema) {
    issues.push(`${path} : « contentMediaType » et « contentSchema » vont ensemble`);
  }
  const allowed = typeAllowed ? KEYWORDS_BY_TYPE[type as string] : [];

  for (const [keyword, argument] of Object.entries(schema)) {
    if (ANNOTATIONS.has(keyword) || keyword === "type") continue;
    if (keyword === "enum") {
      if (!Array.isArray(argument) || argument.length === 0 || !argument.every(isPrimitive)) {
        issues.push(`${path}.enum : tableau non vide de valeurs primitives attendu`);
      }
      continue;
    }
    if (!TYPED_KEYWORDS.has(keyword)) {
      issues.push(`${path} : mot-clé « ${keyword} » non supporté par le contrat v1`);
      continue;
    }
    if (!allowed.includes(keyword)) {
      issues.push(`${path} : « ${keyword} » exige un « type » auquel il s'applique`);
      continue;
    }
    switch (keyword) {
      case "properties":
        if (!isRecord(argument)) issues.push(`${path}.properties : objet attendu`);
        else {
          for (const [name, sub] of Object.entries(argument)) {
            issues.push(...unsupportedSchemaKeywords(sub, `${path}.properties.${name}`, inJson));
          }
        }
        break;
      case "items":
        issues.push(...unsupportedSchemaKeywords(argument, `${path}.items`, inJson));
        break;
      case "contentMediaType":
        if (argument !== JSON_MEDIA_TYPE) issues.push(`${path}.contentMediaType : seul "${JSON_MEDIA_TYPE}" est supporté`);
        break;
      case "contentSchema":
        if (inJson) issues.push(`${path}.contentSchema : un seul niveau de JSON sérialisé`);
        else issues.push(...unsupportedSchemaKeywords(argument, `${path}.contentSchema`, true));
        break;
      case "required":
        if (!Array.isArray(argument) || !argument.every((key) => typeof key === "string")) {
          issues.push(`${path}.required : tableau de noms attendu`);
        }
        break;
      case "additionalProperties":
        if (typeof argument !== "boolean") issues.push(`${path}.additionalProperties : seul un booléen est supporté`);
        break;
      case "minLength":
      case "maxLength":
      case "maxItems":
        if (!isNonNegativeInteger(argument)) issues.push(`${path}.${keyword} : entier positif attendu`);
        break;
      case "pattern":
        if (typeof argument !== "string") issues.push(`${path}.pattern : chaîne attendue`);
        else {
          try {
            new RegExp(argument, "u");
          } catch {
            issues.push(`${path}.pattern : expression régulière invalide`);
          }
        }
        break;
      case "minimum":
      case "maximum":
        if (typeof argument !== "number" || !Number.isFinite(argument)) issues.push(`${path}.${keyword} : nombre attendu`);
        break;
    }
  }
  return issues;
}

// Expression régulière d'un widget de bibliothèque (ADR 0003) : elle vient d'un auteur non relu et
// s'exécute sur le serveur. Seules les formes à coût borné passent : ancrée, sans groupe répété, sans
// référence arrière ni assertion, au plus deux répétitions de longueur variable et
// MAX_PATTERN_PATHS combinaisons d'alternatives. Rend la raison du refus, ou null.
const MAX_PATTERN_PATHS = 64;

export function unsafePattern(pattern: string): string | null {
  if (!pattern.startsWith("^") || !pattern.endsWith("$") || pattern.endsWith("\\$")) return "l'expression doit commencer par ^ et finir par $";
  if (/\\[1-9k]/.test(pattern)) return "référence arrière refusée";
  // Échappements et classes de caractères réduits à un caractère neutre : il ne reste que la structure.
  const structure = pattern
    .replace(/\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|.)/gu, "a")
    .replace(/\[[^\]]*\]/g, "a")
    .replaceAll("(?:", "(");
  if (structure.includes("(?")) return "assertion ou groupe nommé refusé";
  if (/\)[*+?{]/.test(structure)) return "groupe répété refusé";
  // Des groupes à alternative qui se suivent multiplient les chemins à essayer : « (a|aa)(a|aa)… » est
  // exponentiel sans aucune répétition. Le produit des branches de tous les groupes, imbriqués compris,
  // majore ce nombre de chemins.
  const branches: number[] = [];
  let paths = 1;
  for (const char of structure) {
    if (char === "(") branches.push(1);
    else if (char === ")") paths *= branches.pop() ?? 1;
    else if (char === "|") {
      // Une alternative hors groupe échapperait à l'ancrage (« ^a|b$ »).
      if (branches.length === 0) return "alternative hors groupe refusée";
      branches[branches.length - 1] += 1;
    }
  }
  if (paths > MAX_PATTERN_PATHS) return `plus de ${MAX_PATTERN_PATHS} combinaisons d'alternatives refusées`;
  if ([...structure.matchAll(/\{(\d+)(?:,(\d*))?\}/g)].some(([, min, max]) => Number(min) > 1000 || Number(max ?? 0) > 1000)) {
    return "répétition de plus de 1000 refusée";
  }
  const variable = structure.replace(/\{\d+\}/g, "").match(/(?:[*+?]|\{\d+,\d*\})\??/g) ?? [];
  return variable.length > 2 ? "au plus deux répétitions de longueur variable" : null;
}

type CheckResult = { value: unknown; errors: string[] };

export function checkWidgetValue(schema: Record<string, unknown>, value: unknown): CheckResult {
  const unsupported = unsupportedSchemaKeywords(schema);
  // Échec fermé : un schéma que ce module n'applique pas en entier ne valide rien.
  if (unsupported.length > 0) return { value, errors: [`schéma de valeur non supporté (${unsupported.join(" ; ")})`] };
  const errors: string[] = [];
  const cleaned = check(schema, value, "valeur", errors);
  return { value: cleaned, errors };
}

function check(schema: Record<string, unknown>, value: unknown, path: string, errors: string[]): unknown {
  if (Array.isArray(schema.enum) && !schema.enum.some((allowed) => allowed === value)) {
    errors.push(`${path} : valeur hors de la liste autorisée`);
    return value;
  }
  switch (schema.type) {
    case "string": {
      if (typeof value !== "string") {
        errors.push(`${path} : chaîne attendue`);
        return value;
      }
      // Longueur en points de code, comme JSON Schema (pas en unités UTF-16).
      const length = [...value].length;
      if (typeof schema.minLength === "number" && length < schema.minLength) errors.push(`${path} : trop courte`);
      if (typeof schema.maxLength === "number" && length > schema.maxLength) {
        errors.push(`${path} : plus de ${schema.maxLength} caractères`);
        // Déjà refusée : ne pas lancer l'expression régulière sur une valeur de longueur non bornée.
        return value;
      }
      if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) {
        errors.push(`${path} : format invalide`);
      }
      return isRecord(schema.contentSchema) ? checkJsonText(schema.contentSchema, value, path, errors) : value;
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push(`${path} : nombre attendu`);
        return value;
      }
      if (schema.type === "integer" && !Number.isInteger(value)) errors.push(`${path} : entier attendu`);
      if (typeof schema.minimum === "number" && value < schema.minimum) errors.push(`${path} : inférieur à ${schema.minimum}`);
      if (typeof schema.maximum === "number" && value > schema.maximum) errors.push(`${path} : supérieur à ${schema.maximum}`);
      return value;
    }
    case "boolean": {
      if (typeof value !== "boolean") errors.push(`${path} : booléen attendu`);
      return value;
    }
    case "object": {
      if (!isRecord(value)) {
        errors.push(`${path} : objet attendu`);
        return value;
      }
      const properties = isRecord(schema.properties) ? schema.properties : {};
      for (const key of Array.isArray(schema.required) ? schema.required : []) {
        if (typeof key === "string" && value[key] === undefined) errors.push(`${path}.${key} : requis`);
      }
      const cleaned: Record<string, unknown> = {};
      for (const [key, propertyValue] of Object.entries(value)) {
        // hasOwn : « constructor » ou « __proto__ » ne sont pas des clés déclarées.
        const declared = Object.hasOwn(properties, key) ? properties[key] : undefined;
        if (declared === undefined) {
          // additionalProperties: false : aucune donnée non déclarée n'entre dans la soumission —
          // la clé est écartée.
          if (schema.additionalProperties === false) continue;
          cleaned[key] = propertyValue;
          continue;
        }
        cleaned[key] = check(declared as Record<string, unknown>, propertyValue, `${path}.${key}`, errors);
      }
      return cleaned;
    }
    case "array": {
      if (!Array.isArray(value)) {
        errors.push(`${path} : tableau attendu`);
        return value;
      }
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
        errors.push(`${path} : plus de ${schema.maxItems} éléments`);
        return value;
      }
      const { items } = schema;
      return isRecord(items) ? value.map((item, index) => check(items, item, `${path}[${index}]`, errors)) : value;
    }
    default:
      // Pas de « type » : seul enum (déjà contrôlé) peut contraindre — JSON Schema accepte le reste.
      return value;
  }
}

// Chaîne qui porte du JSON : lue, contrôlée, puis réécrite sans clé en trop ni clé en double, clés de
// `required` d'abord et dans cet ordre, les autres comme reçues. Jamais l'ordre de `properties` : le
// manifeste d'un widget de bibliothèque vient d'une colonne jsonb, qui réordonne les clés d'un objet.
function checkJsonText(schema: Record<string, unknown>, text: string, path: string, errors: string[]): unknown {
  try {
    const cleaned = check(schema, JSON.parse(text), path, errors);
    if (!isRecord(cleaned) || !Array.isArray(schema.required)) return JSON.stringify(cleaned);
    const first = (schema.required as string[]).filter((key) => Object.hasOwn(cleaned, key));
    return JSON.stringify({ ...Object.fromEntries(first.map((key) => [key, cleaned[key]])), ...cleaned });
  } catch {
    // Illisible, ou imbriqué au point de ne pas pouvoir être réécrit.
    errors.push(`${path} : JSON attendu`);
    return text;
  }
}
