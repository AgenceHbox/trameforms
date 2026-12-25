// Mapping champ à champ : quelles réponses du formulaire alimentent quels champs Twenty, sur quelle
// clé explicite on retrouve une fiche existante, et ce qu'on a le droit d'écraser.
//
// {
//   "version": 1,
//   "person": {
//     "matchBy": "emails.primaryEmail",
//     "fields": {
//       "emails.primaryEmail": { "from": "email", "transform": "lowercase" },
//       "name.firstName": { "from": "prenom" },
//       "name.lastName": { "from": "nom" },
//       "jobTitle": { "from": "fonction", "overwrite": "always" }
//     }
//   },
//   "company": { "matchBy": "name", "linkPerson": true, "fields": { "name": { "from": "societe" } } },
//   "note": { "enabled": true, "title": "Formulaire « {form.title} »" }
// }
//
// Règles d'écrasement (`overwrite`) sur une fiche existante :
//   "ifEmpty" (défaut) : ne remplit qu'un champ vide, ne remplace jamais une valeur saisie ;
//   "never"            : n'écrit ce champ qu'à la création de la fiche ;
//   "always"           : remplace la valeur existante.
// Sans valeur pour la clé `matchBy`, aucune fiche n'est créée ni modifiée. Plusieurs fiches pour
// la même clé : rien n'est écrit (ambiguïté signalée dans le rapport).

export type OverwritePolicy = 'never' | 'ifEmpty' | 'always';
export type Transform = 'trim' | 'lowercase' | 'uppercase' | 'url';

export type FieldRule = { from: string; transform?: Transform; overwrite?: OverwritePolicy };
export type EntityMapping = { matchBy: string; fields: Record<string, FieldRule> };
export type CompanyMapping = EntityMapping & { linkPerson?: boolean };
export type NoteMapping = { enabled?: boolean; title?: string };
export type Mapping = { version: 1; person?: EntityMapping; company?: CompanyMapping; note?: NoteMapping };

// Taille maximale d'un mapping reçu dans le payload (`crm.mapping`) ou enregistré dans Trameforms.
export const MAX_MAPPING_BYTES = 50_000;

const OVERWRITE: readonly OverwritePolicy[] = ['never', 'ifEmpty', 'always'];
const TRANSFORMS: readonly Transform[] = ['trim', 'lowercase', 'uppercase', 'url'];
// Champs système et relations : jamais écrits par le mapping.
const RESERVED = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position', 'searchVector']);
const TARGET_PATH = /^[a-z][a-zA-Z0-9]{0,62}(\.[a-z][a-zA-Z0-9]{0,62})?$/;
const SOURCE_PATH = /^[A-Za-z0-9_-]{1,120}(\.[A-Za-z0-9_-]{1,120}){0,3}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function isAllowedTargetPath(path: string): boolean {
  if (!TARGET_PATH.test(path)) return false;
  const root = path.split('.')[0];
  return !RESERVED.has(root) && !/Id$/.test(root);
}

function parseEntity(raw: unknown, label: string, errors: string[]): EntityMapping | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObject(raw)) {
    errors.push(`${label} : objet attendu`);
    return undefined;
  }
  const fields: Record<string, FieldRule> = {};
  if (!isObject(raw.fields)) errors.push(`${label}.fields : objet attendu`);
  else {
    for (const [target, rule] of Object.entries(raw.fields)) {
      if (!isAllowedTargetPath(target)) {
        errors.push(`${label}.fields.${target} : champ cible non autorisé`);
        continue;
      }
      const normalized = isObject(rule) ? rule : typeof rule === 'string' ? { from: rule } : null;
      if (!normalized || typeof normalized.from !== 'string' || !SOURCE_PATH.test(normalized.from)) {
        errors.push(`${label}.fields.${target} : "from" invalide`);
        continue;
      }
      if (normalized.transform !== undefined && !TRANSFORMS.includes(normalized.transform as Transform)) {
        errors.push(`${label}.fields.${target} : transform inconnue`);
        continue;
      }
      if (normalized.overwrite !== undefined && !OVERWRITE.includes(normalized.overwrite as OverwritePolicy)) {
        errors.push(`${label}.fields.${target} : overwrite inconnu`);
        continue;
      }
      fields[target] = {
        from: normalized.from,
        ...(normalized.transform ? { transform: normalized.transform as Transform } : {}),
        ...(normalized.overwrite ? { overwrite: normalized.overwrite as OverwritePolicy } : {}),
      };
    }
  }
  if (typeof raw.matchBy !== 'string' || !(raw.matchBy in fields)) {
    errors.push(`${label}.matchBy : doit désigner un champ cible du mapping`);
    return undefined;
  }
  return { matchBy: raw.matchBy, fields };
}

export type ParsedMapping = { mapping: Mapping | null; errors: string[] };

export type MappingSource = 'payload' | 'form' | 'default' | 'none';
export function resolveMapping(payloadMapping: unknown, formMapping: unknown, defaultMapping: unknown, acceptPayload = true): {
  source: MappingSource; parsed: ParsedMapping;
} {
  const candidates: [MappingSource, unknown][] = [
    ...(acceptPayload ? [['payload', payloadMapping] as [MappingSource, unknown]] : []),
    ['form', formMapping], ['default', defaultMapping],
  ];
  for (const [source, raw] of candidates) {
    if (raw === undefined || raw === null || raw === '' || (isObject(raw) && Object.keys(raw).length === 0)) continue;
    return { source, parsed: parseMapping(raw) };
  }
  return { source: 'none', parsed: { mapping: null, errors: [] } };
}

// Accepte un objet ou une chaîne JSON (variable d'app, champ RAW_JSON). Vide → pas de mapping.
export function parseMapping(raw: unknown): ParsedMapping {
  if (raw === undefined || raw === null || raw === '') return { mapping: null, errors: [] };
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return { mapping: null, errors: ['mapping : JSON invalide'] };
    }
  }
  if (!isObject(value)) return { mapping: null, errors: ['mapping : objet attendu'] };
  if (Object.keys(value).length === 0) return { mapping: null, errors: [] };
  const errors: string[] = [];
  if (value.version !== 1) errors.push('mapping.version : 1 attendu');
  const person = parseEntity(value.person, 'person', errors);
  const company = parseEntity(value.company, 'company', errors);
  let note: NoteMapping | undefined;
  if (value.note !== undefined) {
    if (!isObject(value.note)) errors.push('note : objet attendu');
    else
      note = {
        enabled: value.note.enabled !== false,
        ...(typeof value.note.title === 'string' ? { title: value.note.title.slice(0, 300) } : {}),
      };
  }
  if (errors.length > 0) return { mapping: null, errors };
  return {
    mapping: {
      version: 1,
      ...(person ? { person } : {}),
      ...(company ? { company: { ...company, linkPerson: (value.company as Record<string, unknown>).linkPerson === true } } : {}),
      ...(note ? { note } : {}),
    },
    errors: [],
  };
}

export function getPath(source: unknown, path: string): unknown {
  let current = source;
  for (const segment of path.split('.')) {
    if (!isObject(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function toText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'oui' : 'non';
  if (Array.isArray(value)) {
    const parts = value.map(toText).filter((part): part is string => part !== undefined);
    return parts.length ? parts.join(', ') : undefined;
  }
  return undefined;
}

function applyTransform(value: string, transform: Transform | undefined): string | undefined {
  switch (transform) {
    case 'lowercase':
      return value.toLowerCase();
    case 'uppercase':
      return value.toUpperCase();
    case 'url': {
      const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
      try {
        return new URL(candidate).toString().replace(/\/$/, '');
      } catch {
        return undefined;
      }
    }
    default:
      return value;
  }
}

// Valeurs cibles (chemin Twenty → texte) calculées depuis les réponses du formulaire.
export function computeValues(entity: EntityMapping, data: Record<string, unknown>): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [target, rule] of Object.entries(entity.fields)) {
    const text = toText(getPath(data, rule.from));
    if (text === undefined) continue;
    const transformed = applyTransform(text.slice(0, 2000), rule.transform);
    if (transformed) values[target] = transformed;
  }
  return values;
}

const isEmpty = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

export type UpdatePlan = { patch: Record<string, string>; kept: string[] };

// Champs à écrire sur une fiche existante selon la règle d'écrasement de chacun.
export function planUpdate(entity: EntityMapping, existing: Record<string, unknown>, values: Record<string, string>): UpdatePlan {
  const patch: Record<string, string> = {};
  const kept: string[] = [];
  for (const [target, value] of Object.entries(values)) {
    if (target === entity.matchBy) continue;
    const policy = entity.fields[target]?.overwrite ?? 'ifEmpty';
    const current = getPath(existing, target);
    if (current === value) continue;
    if (policy === 'always' || (policy === 'ifEmpty' && isEmpty(current))) patch[target] = value;
    else kept.push(target);
  }
  return { patch, kept };
}

// Corps d'écriture Twenty : les champs composites (name, emails…) sont envoyés complets, fusionnés
// avec la valeur existante, pour ne jamais effacer un sous-champ non mappé.
export function toRecordBody(values: Record<string, string>, existing: Record<string, unknown> = {}): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(values)) {
    const [root, sub] = path.split('.');
    if (!sub) {
      body[root] = value;
      continue;
    }
    const base = isObject(body[root]) ? (body[root] as Record<string, unknown>) : isObject(existing[root]) ? { ...existing[root] } : {};
    base[sub] = value;
    body[root] = base;
  }
  return body;
}
