// Logique de l'éditeur de mapping « Relier les réponses au CRM » (plan d'interface E6 / M5 / M6).
//
// Module PUR : ni React, ni Next, ni DOM, ni API Node. Il est utilisé tel quel par l'admin
// Trameforms (fine couche d'écran, via `src/lib/twenty-mapping.ts`) et par l'app Twenty
// (décision du 10/12/2026 : l'app doit être utilisable à 100 % depuis Twenty). Il contient :
// liste des questions lue dans le schéma Formio, catalogue des destinations, propositions
// automatiques, état d'édition ⇄ mapping JSON, contrôles en clair, traduction des erreurs de
// `parseMapping` et aperçu sur une soumission d'exemple ZZTEST.
//
// Aucun texte d'interface en dur : tous les messages sont des CODES résolus par le traducteur
// injecté `t` (type `MappingTranslate`). Chaque hôte fournit le sien : l'admin Trameforms a son
// tableau français (`tMappingFr` dans src/lib/twenty-mapping.ts), l'app Twenty adapte les codes
// à ses catalogues locales/*.json. Les libellés du catalogue voyagent ainsi en codes sur le fil
// `crm.describe` et chaque côté les traduit à l'affichage.
//
// La seule règle de validité reste `parseMapping` (`./mapping`) : l'éditeur produit exactement le
// JSON qu'elle accepte, et les messages ci-dessous la traduisent sans la remplacer.

import {
  computeValues,
  type EntityMapping,
  type FieldRule,
  isAllowedTargetPath,
  type Mapping,
  type OverwritePolicy,
  type Transform,
} from './mapping';

export type Entity = 'person' | 'company';
export type FormField = { key: string; label: string; type: string };
export type TargetOption = { id: string; entity: Entity; path: string; label: string; type?: string; transform?: Transform; custom?: boolean };

/** Traducteur injecté : code stable (+ paramètres) → texte affiché dans la langue de l'hôte. */
export type MappingTranslate = (code: string, params?: Record<string, string | number>) => string;

export const ENTITIES: readonly Entity[] = ['person', 'company'];

/** Code du libellé d'une entité (Personne / Entreprise). */
export const entityCode = (entity: Entity): string => `mapping.entity.${entity}`;

/** Libellé traduit d'une entité. */
export const entityLabel = (t: MappingTranslate, entity: Entity): string => t(entityCode(entity));

export const targetId = (entity: Entity, path: string) => `${entity}:${path}`;

// --- Questions du formulaire, lues dans le schéma Formio ------------------------------------------

// Champs saisis (clé, libellé, type), dans l'ordre du formulaire. Même liste que le bloc `fields`
// du payload `trameforms.submission.v1` (Trameforms l'utilise pour les deux).
export function fieldsFromSchema(schema: unknown): FormField[] {
  const fields: FormField[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const component = node as Record<string, unknown>;
    const key = typeof component.key === 'string' ? component.key : null;
    const type = typeof component.type === 'string' ? component.type : '';
    if (key && component.input === true && type !== 'button' && !seen.has(key)) {
      seen.add(key);
      const label = typeof component.label === 'string' && component.label.trim() ? component.label.trim() : key;
      fields.push({ key, label: label.slice(0, 200), type });
    }
    walk(component.components);
    walk(component.columns);
    walk(component.rows);
  };
  walk((schema as { components?: unknown } | null)?.components);
  return fields;
}

// --- Catalogue des destinations -------------------------------------------------------------------

// Champs standards de Twenty proposés dans « Remplir dans le CRM ». Tous passent
// `isAllowedTargetPath` (ni champ système, ni relation) : vérifié par les tests. `label` est un
// CODE de traduction (résolu par l'hôte), pas un texte. C'est la liste canonique que l'app Twenty
// renvoie à la requête signée `crm.describe` (lot M5) : léditeur de l'admin la charge depuis l'app
// au lieu de la coder en dur.
export const TARGET_CATALOG: readonly TargetOption[] = [
  { id: targetId('person', 'name.firstName'), entity: 'person', path: 'name.firstName', label: 'mapping.target.person.firstName', type: 'text' },
  { id: targetId('person', 'name.lastName'), entity: 'person', path: 'name.lastName', label: 'mapping.target.person.lastName', type: 'text' },
  { id: targetId('person', 'emails.primaryEmail'), entity: 'person', path: 'emails.primaryEmail', label: 'mapping.target.person.email', type: 'email', transform: 'lowercase' },
  { id: targetId('person', 'phones.primaryPhoneNumber'), entity: 'person', path: 'phones.primaryPhoneNumber', label: 'mapping.target.person.phone', type: 'phone' },
  { id: targetId('person', 'jobTitle'), entity: 'person', path: 'jobTitle', label: 'mapping.target.person.jobTitle', type: 'text' },
  { id: targetId('person', 'city'), entity: 'person', path: 'city', label: 'mapping.target.person.city', type: 'text' },
  { id: targetId('company', 'name'), entity: 'company', path: 'name', label: 'mapping.target.company.name', type: 'text' },
  { id: targetId('company', 'domainName.primaryLinkUrl'), entity: 'company', path: 'domainName.primaryLinkUrl', label: 'mapping.target.company.website', type: 'url', transform: 'url' },
];

/** Choix de la règle « si la fiche existe », traduits. */
export function overwriteChoices(t: MappingTranslate): readonly { value: OverwritePolicy; label: string; hint: string }[] {
  return (
    [
      { value: 'ifEmpty', label: t('mapping.overwrite.ifEmpty'), hint: t('mapping.overwrite.ifEmpty.hint') },
      { value: 'never', label: t('mapping.overwrite.never'), hint: t('mapping.overwrite.never.hint') },
      { value: 'always', label: t('mapping.overwrite.always'), hint: t('mapping.overwrite.always.hint') },
    ] as const
  );
}

// Clés de rapprochement conseillées : l'e-mail pour une Personne, le site web pour une Entreprise.
// Le nom d'une Entreprise reste possible mais déconseillé (homonymes, doublons : connecteur §8).
export const RECOMMENDED_MATCH: Record<Entity, string> = { person: 'emails.primaryEmail', company: 'domainName.primaryLinkUrl' };

// Catalogue complété des champs du mapping enregistré qu'il ne connaît pas (champ personnalisé).
export function catalogFor(mapping: Mapping | null, base: readonly TargetOption[] = TARGET_CATALOG): TargetOption[] {
  const catalog = [...base];
  for (const entity of ENTITIES) {
    for (const path of Object.keys(mapping?.[entity]?.fields ?? {})) {
      if (catalog.some((option) => option.entity === entity && option.path === path)) continue;
      if (!isAllowedTargetPath(path)) continue;
      catalog.push({ id: targetId(entity, path), entity, path, label: 'mapping.target.custom', custom: true });
    }
  }
  return catalog;
}

// --- Catalogue « décrit » par l'app Twenty (requête signée crm.describe, lot M5) ------------------

// Réponse de `crm.describe` : par fiche, les champs autorisés (chemin, code de libellé, type).
export type DescribeField = { path: string; label: string; type: string };
export type DescribeCatalog = { person: DescribeField[]; company: DescribeField[] };

// Transformation proposée par défaut selon le type du champ (elle reste visible et modifiable dans
// le format technique) : e-mail → minuscules, site web → URL absolue.
export function transformForType(type: string): Transform | undefined {
  switch (type) {
    case 'email':
      return 'lowercase';
    case 'url':
      return 'url';
    default:
      return undefined;
  }
}

// Ce que l'app Twenty renvoie à `crm.describe` : uniquement les champs autorisés, filtrés par
// `isAllowedTargetPath` (jamais un champ système ni une relation), avec chemin, code de libellé et
// type. Le libellé voyage en code : chaque côté le traduit à l'affichage.
export function describeTargetCatalog(catalog: readonly TargetOption[] = TARGET_CATALOG): DescribeCatalog {
  const result: DescribeCatalog = { person: [], company: [] };
  for (const option of catalog) {
    if (!isAllowedTargetPath(option.path)) continue;
    result[option.entity].push({ path: option.path, label: option.label, type: option.type ?? 'text' });
  }
  return result;
}

// Catalogue de l'éditeur reconstruit depuis la réponse `crm.describe` de l'app (l'admin ne code
// donc aucune liste de champs en dur : elle reflète ce que l'app autorise réellement).
export function targetOptionsFromDescribe(describe: DescribeCatalog): TargetOption[] {
  const options: TargetOption[] = [];
  for (const entity of ENTITIES) {
    for (const field of describe[entity] ?? []) {
      if (!isAllowedTargetPath(field.path)) continue;
      const transform = transformForType(field.type);
      options.push({
        id: targetId(entity, field.path),
        entity,
        path: field.path,
        label: field.label,
        type: field.type,
        ...(transform ? { transform } : {}),
      });
    }
  }
  return options;
}

export function findOption(catalog: readonly TargetOption[], id: string): TargetOption | undefined {
  return catalog.find((option) => option.id === id);
}

/** Nom traduit du champ cible seul (sans le préfixe d'entité). */
export function targetName(t: MappingTranslate, catalog: readonly TargetOption[], entity: Entity, path: string): string {
  const option = catalog.find((item) => item.entity === entity && item.path === path);
  return option ? t(option.label, { path }) : t('mapping.target.unknown', { path });
}

/** Libellé traduit complet : « Entité — champ ». */
export function targetLabel(t: MappingTranslate, catalog: readonly TargetOption[], entity: Entity, path: string): string {
  return `${entityLabel(t, entity)} — ${targetName(t, catalog, entity, path)}`;
}

// --- Propositions automatiques (M6) ---------------------------------------------------------------

const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function suggestTarget(field: FormField): string {
  const type = field.type.toLowerCase();
  const text = normalize(`${field.key} ${field.label}`);
  if (type === 'email' || /e-?mail|courriel/.test(text)) return targetId('person', 'emails.primaryEmail');
  if (type === 'phonenumber' || /telephone|\btel\b|portable|mobile|phone/.test(text)) return targetId('person', 'phones.primaryPhoneNumber');
  if (/prenom|first ?name/.test(text)) return targetId('person', 'name.firstName');
  if (/societe|entreprise|organisation|raison sociale|company/.test(text)) return targetId('company', 'name');
  if (type === 'url' || /\bsite\b|\bweb\b|domaine/.test(text)) return targetId('company', 'domainName.primaryLinkUrl');
  if (/fonction|poste|\bjob\b/.test(text)) return targetId('person', 'jobTitle');
  if (/\bville\b|\bcity\b/.test(text)) return targetId('person', 'city');
  if (/\bnom\b|last ?name|surname/.test(text)) return targetId('person', 'name.lastName');
  return '';
}

// --- État d'édition ⇄ mapping ---------------------------------------------------------------------

export type Row = { target: string; overwrite: OverwritePolicy; transform?: Transform };
// Règle du mapping enregistré que le tableau ne sait pas afficher (question supprimée du
// formulaire, ou même question envoyée vers plusieurs champs) : conservée telle quelle.
export type KeptRule = { entity: Entity; path: string; rule: FieldRule; reason: 'missing_question' | 'extra_destination' };
export type EditorState = {
  rows: Record<string, Row>;
  match: Record<Entity, string>;
  note: boolean;
  noteTitle?: string;
  linkPerson: boolean;
  kept: KeptRule[];
};

export function stateFromMapping(mapping: Mapping | null, fields: readonly FormField[]): EditorState {
  const keys = new Set(fields.map((field) => field.key));
  const rows: Record<string, Row> = {};
  for (const field of fields) {
    // Propositions seulement pour un formulaire jamais relié : un mapping enregistré fait foi.
    rows[field.key] = { target: mapping ? '' : suggestTarget(field), overwrite: 'ifEmpty' };
  }
  // Deux questions proposées vers le même champ : seule la première garde la proposition.
  if (!mapping) {
    const used = new Set<string>();
    for (const row of Object.values(rows)) {
      if (!row.target) continue;
      if (used.has(row.target)) row.target = '';
      else used.add(row.target);
    }
  }
  const kept: KeptRule[] = [];
  for (const entity of ENTITIES) {
    for (const [path, rule] of Object.entries(mapping?.[entity]?.fields ?? {})) {
      if (!keys.has(rule.from)) kept.push({ entity, path, rule, reason: 'missing_question' });
      else if (rows[rule.from].target) kept.push({ entity, path, rule, reason: 'extra_destination' });
      else
        rows[rule.from] = {
          target: targetId(entity, path),
          overwrite: rule.overwrite ?? 'ifEmpty',
          ...(rule.transform ? { transform: rule.transform } : {}),
        };
    }
  }
  return {
    rows,
    match: {
      person: mapping?.person?.matchBy ?? RECOMMENDED_MATCH.person,
      company: mapping?.company?.matchBy ?? RECOMMENDED_MATCH.company,
    },
    note: mapping ? mapping.note?.enabled !== false : true,
    ...(mapping?.note?.title ? { noteTitle: mapping.note.title } : {}),
    linkPerson: mapping?.company ? mapping.company.linkPerson === true : true,
    kept,
  };
}

// Champs remplis pour une fiche : lignes du tableau puis règles conservées.
export function selectedPaths(state: EditorState, catalog: readonly TargetOption[], entity: Entity): string[] {
  const paths = Object.values(state.rows)
    .map((row) => findOption(catalog, row.target))
    .filter((option): option is TargetOption => option?.entity === entity)
    .map((option) => option.path);
  for (const kept of state.kept) if (kept.entity === entity) paths.push(kept.path);
  return [...new Set(paths)];
}

// Mapping produit par l'éditeur, au format accepté par `parseMapping`. `null` : aucune
// correspondance (l'app Twenty retombe alors sur son mapping de secours).
export function buildMapping(state: EditorState, catalog: readonly TargetOption[]): Mapping | null {
  const mapping: Mapping = { version: 1 };
  for (const entity of ENTITIES) {
    const fields: Record<string, FieldRule> = {};
    for (const kept of state.kept) if (kept.entity === entity) fields[kept.path] = kept.rule;
    for (const [from, row] of Object.entries(state.rows)) {
      const option = findOption(catalog, row.target);
      if (option?.entity !== entity) continue;
      const transform = row.transform ?? option.transform;
      fields[option.path] = { from, ...(transform ? { transform } : {}), overwrite: row.overwrite };
    }
    if (Object.keys(fields).length === 0) continue;
    const entityMapping: EntityMapping = { matchBy: state.match[entity], fields };
    if (entity === 'company') mapping.company = { ...entityMapping, linkPerson: state.linkPerson };
    else mapping.person = entityMapping;
  }
  if (!mapping.person && !mapping.company) return null;
  mapping.note = { enabled: state.note, ...(state.noteTitle ? { title: state.noteTitle } : {}) };
  return mapping;
}

// JSON exact envoyé à l'enregistrement (chaîne vide : retirer les correspondances).
export function mappingToJson(mapping: Mapping | null): string {
  return mapping ? JSON.stringify(mapping, null, 2) : '';
}

// --- Contrôles en clair, avant enregistrement -----------------------------------------------------

export type Issue = { level: 'error' | 'warning'; message: string; fieldKey?: string };

export function editorIssues(t: MappingTranslate, state: EditorState, catalog: readonly TargetOption[], fields: readonly FormField[]): Issue[] {
  const issues: Issue[] = [];
  const labelOf = (key: string) => fields.find((field) => field.key === key)?.label || key;

  const byTarget = new Map<string, string[]>();
  for (const [key, row] of Object.entries(state.rows)) {
    if (row.target) byTarget.set(row.target, [...(byTarget.get(row.target) ?? []), key]);
  }
  for (const kept of state.kept) {
    const id = targetId(kept.entity, kept.path);
    if (byTarget.has(id)) byTarget.set(id, [...(byTarget.get(id) ?? []), kept.rule.from]);
  }
  for (const [id, keys] of byTarget) {
    if (keys.length < 2) continue;
    const option = findOption(catalog, id);
    const names = keys
      .map((key) => t('mapping.issue.questionName', { name: labelOf(key) }))
      .join(t('mapping.issue.joinNames'));
    issues.push({
      level: 'error',
      fieldKey: keys[1],
      message: t('mapping.issue.sameTarget', {
        names,
        target: option ? targetLabel(t, catalog, option.entity, option.path) : id,
      }),
    });
  }

  for (const entity of ENTITIES) {
    const paths = selectedPaths(state, catalog, entity);
    if (paths.length > 0 && !paths.includes(state.match[entity])) {
      issues.push({
        level: 'error',
        message: t(`mapping.issue.matchMissing.${entity}`),
      });
    }
  }
  if (selectedPaths(state, catalog, 'company').length > 0 && state.match.company === 'name') {
    issues.push({
      level: 'warning',
      message: t('mapping.issue.companyNameMatch'),
    });
  }
  for (const kept of state.kept) {
    if (kept.reason !== 'missing_question') continue;
    issues.push({
      level: 'warning',
      message: t('mapping.issue.keptMissingQuestion', {
        from: kept.rule.from,
        target: targetLabel(t, catalog, kept.entity, kept.path),
      }),
    });
  }
  return issues;
}

// Traduction des erreurs de `parseMapping` (format technique) en phrases simples.
export function humanizeMappingErrors(t: MappingTranslate, errors: readonly string[], catalog: readonly TargetOption[] = TARGET_CATALOG): string[] {
  return errors.map((error) => {
    if (error === 'mapping : JSON invalide') return t('mapping.error.invalidJson');
    if (error === 'mapping : objet attendu') return t('mapping.error.objectExpected');
    if (error === 'mapping.version : 1 attendu') return t('mapping.error.versionExpected');
    if (error === 'note : objet attendu') return t('mapping.error.noteObject');
    const match = /^(person|company)(\.matchBy|\.fields(?:\.(.+?))?)? : (.+)$/.exec(error);
    if (!match) return error;
    const entity = match[1] as Entity;
    const scope = match[2] ?? '';
    const path = match[3];
    const reason = match[4];
    if (scope === '.matchBy') return t('mapping.error.matchBy', { entity: entityLabel(t, entity) });
    if (scope === '.fields') return t('mapping.error.fieldsList', { entity: entityLabel(t, entity) });
    if (!path) return t('mapping.error.entityObject', { entity: entityLabel(t, entity) });
    const field = t('mapping.error.fieldName', { field: targetLabel(t, catalog, entity, path) });
    if (reason === 'champ cible non autorisé') return t('mapping.error.targetNotAllowed', { field });
    if (reason === '"from" invalide') return t('mapping.error.fromInvalid', { field });
    if (reason === 'transform inconnue') return t('mapping.error.transformUnknown', { field });
    if (reason === 'overwrite inconnu') return t('mapping.error.overwriteUnknown', { field });
    return error;
  });
}

// --- Aperçu sur une soumission d'exemple ZZTEST ---------------------------------------------------

// Valeurs alignées sur `fixtures/submission-v1.zztest.json` : aucune donnée réelle.
const SAMPLE_BY_KEY: Record<string, unknown> = {
  prenom: 'ZZTEST Camille',
  nom: 'Exemple',
  email: 'ZZTEST.Camille@Example.org',
  telephone: '+33600000000',
  fonction: 'Responsable ZZTEST',
  societe: 'ZZTEST SARL',
  site: 'zztest.example',
  ville: 'Lyon ZZTEST',
};

function sampleValue(field: FormField): unknown {
  if (field.key in SAMPLE_BY_KEY) return SAMPLE_BY_KEY[field.key];
  switch (field.type.toLowerCase()) {
    case 'email':
      return 'ZZTEST.Contact@Example.org';
    case 'phonenumber':
      return '+33600000000';
    case 'url':
      return 'www.zztest.example';
    case 'number':
    case 'currency':
      return 42;
    case 'checkbox':
      return true;
    case 'datetime':
    case 'day':
      return '2026-12-10';
  }
  const suggested = findOption(TARGET_CATALOG, suggestTarget(field))?.path;
  if (suggested === 'name.firstName') return 'ZZTEST Camille';
  if (suggested === 'name.lastName') return 'Exemple';
  if (suggested === 'name') return 'ZZTEST SARL';
  return `ZZTEST ${field.label || field.key}`.slice(0, 120);
}

export function sampleSubmission(fields: readonly FormField[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field.key, sampleValue(field)]));
}

export type PreviewLine = { target: string; question: string; value: string | null; overwrite: string; isKey: boolean };
export type PreviewEntity = { entity: Entity; title: string; matchLabel: string; matchValue: string | null; lines: PreviewLine[] };
export type Preview = { summary: string; entities: PreviewEntity[]; note: string | null };

function matchPhrase(t: MappingTranslate, entity: Entity, path: string, catalog: readonly TargetOption[]): string {
  if (entity === 'person' && path === 'emails.primaryEmail') return t('mapping.preview.matchPhrase.email');
  if (entity === 'company' && path === 'domainName.primaryLinkUrl') return t('mapping.preview.matchPhrase.website');
  if (entity === 'company' && path === 'name') return t('mapping.preview.matchPhrase.name');
  return t('mapping.preview.matchPhrase.other', { target: targetLabel(t, catalog, entity, path) });
}

// Ce qui serait écrit dans Twenty pour `data` : mêmes valeurs que l'app (`computeValues`).
export function previewMapping(
  t: MappingTranslate,
  mapping: Mapping | null,
  fields: readonly FormField[],
  data: Record<string, unknown>,
  catalog: readonly TargetOption[] = TARGET_CATALOG,
): Preview {
  if (!mapping || (!mapping.person && !mapping.company)) {
    return {
      summary: t('mapping.preview.empty'),
      entities: [],
      note: null,
    };
  }
  const labelOf = (key: string) => fields.find((field) => field.key === key)?.label || key;
  const entities: PreviewEntity[] = [];
  const phrases: string[] = [];
  for (const entity of ENTITIES) {
    const entityMapping = mapping[entity];
    if (!entityMapping) continue;
    const values = computeValues(entityMapping, data);
    const lines = Object.entries(entityMapping.fields).map(([path, rule]) => {
      const isKey = path === entityMapping.matchBy;
      const policy = overwriteChoices(t).find((choice) => choice.value === (rule.overwrite ?? 'ifEmpty'));
      return {
        target: targetName(t, catalog, entity, path),
        question: labelOf(rule.from),
        value: values[path] ?? null,
        overwrite: isKey ? t('mapping.preview.key') : (policy?.label ?? ''),
        isKey,
      };
    });
    phrases.push(
      t(`mapping.preview.found.${entity}`, { by: matchPhrase(t, entity, entityMapping.matchBy, catalog) }),
    );
    entities.push({
      entity,
      title: entityLabel(t, entity),
      matchLabel: targetLabel(t, catalog, entity, entityMapping.matchBy),
      matchValue: values[entityMapping.matchBy] ?? null,
      lines,
    });
  }
  const noteEnabled = mapping.note?.enabled !== false;
  const link = mapping.person && mapping.company?.linkPerson ? t('mapping.preview.link') : '';
  const entitiesPhrase = phrases.join(t('mapping.preview.join'));
  const summary = noteEnabled
    ? t('mapping.preview.summary.withNote', { entities: entitiesPhrase, link })
    : t('mapping.preview.summary.noNote', { entities: entitiesPhrase, link });
  return {
    summary,
    entities,
    // Gabarit de titre de note : le paramètre {form.title} est substituté plus tard, côté rendu ;
    // il traverse la traduction tel quel (aucune valeur ne lui est passée).
    note: noteEnabled ? (mapping.note?.title ?? t('mapping.preview.noteDefault')) : null,
  };
}
