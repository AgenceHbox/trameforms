import { describe, expect, it } from 'vitest';

import { parseMapping, type Mapping } from 'src/lib/mapping';
import {
  buildMapping,
  catalogFor,
  editorIssues,
  entityLabel,
  fieldsFromSchema,
  humanizeMappingErrors,
  overwriteChoices,
  previewMapping,
  sampleSubmission,
  stateFromMapping,
  targetLabel,
  targetName,
  TARGET_CATALOG,
  type FormField,
  type MappingTranslate,
} from 'src/lib/mapping-editor';

// Textes du module partagé = codes résolus par le traducteur injecté. Ces tests vérifient la
// résolution (paramètres inclus), la conservation de `kept` à l'aller-retour, et qu'aucun texte
// français ne reste en dur dans le module.

/** Traducteur d'essai : `[code param=valeur …]`, pour vérifier codes ET interpolation. */
const t: MappingTranslate = (code, params = {}) =>
  `[${code}${Object.entries(params)
    .map(([key, value]) => ` ${key}=${value}`)
    .join('')}]`;

const FIELDS: FormField[] = [
  { key: 'prenom', label: 'Prénom', type: 'textfield' },
  { key: 'email', label: 'E-mail', type: 'email' },
  { key: 'societe', label: 'Société', type: 'textfield' },
];

describe('codes résolus par le traducteur injecté', () => {
  it("traduit les libellés d'entité et de champ cible, paramètres inclus", () => {
    expect(entityLabel(t, 'person')).toBe('[mapping.entity.person]');
    expect(targetName(t, TARGET_CATALOG, 'person', 'emails.primaryEmail')).toBe('[mapping.target.person.email path=emails.primaryEmail]');
    expect(targetLabel(t, TARGET_CATALOG, 'person', 'emails.primaryEmail')).toBe(
      '[mapping.entity.person] — [mapping.target.person.email path=emails.primaryEmail]',
    );
    // Champ personnalisé : le chemin passe en paramètre.
    const custom = catalogFor({ version: 1, person: { matchBy: 'emails.primaryEmail', fields: { 'custom.zztest': { from: 'prenom' } } } });
    const option = custom.find((item) => item.path === 'custom.zztest')!;
    expect(option.label).toBe('mapping.target.custom');
    expect(targetName(t, custom, 'person', 'custom.zztest')).toBe('[mapping.target.custom path=custom.zztest]');
    // Champ inconnu du catalogue : repli avec le chemin.
    expect(targetName(t, TARGET_CATALOG, 'company', 'inconnu')).toBe('[mapping.target.unknown path=inconnu]');
  });

  it('traduit les choix de règle « si la fiche existe »', () => {
    expect(overwriteChoices(t).map((choice) => choice.value)).toEqual(['ifEmpty', 'never', 'always']);
    expect(overwriteChoices(t)[0].label).toBe('[mapping.overwrite.ifEmpty]');
    expect(overwriteChoices(t)[0].hint).toBe('[mapping.overwrite.ifEmpty.hint]');
  });

  it('traduit les contrôles en clair avec leurs paramètres', () => {
    const state = stateFromMapping(null, FIELDS);
    state.rows.prenom.target = 'person:emails.primaryEmail';
    state.rows.email.target = 'person:emails.primaryEmail';
    const issues = editorIssues(t, state, TARGET_CATALOG, FIELDS);
    const same = issues.find((issue) => issue.level === 'error')!;
    expect(same.message).toContain('[mapping.issue.sameTarget');
    expect(same.message).toContain('[mapping.issue.questionName name=Prénom]');
    expect(same.message).toContain('[mapping.issue.joinNames]');
    expect(same.message).toContain('target=[mapping.entity.person] — [mapping.target.person.email path=emails.primaryEmail]');
  });

  it('traduit les erreurs du format technique', () => {
    const errors = humanizeMappingErrors(t, [
      'mapping : JSON invalide',
      'person.matchBy : clé absente',
      'person.fields.emails.primaryEmail : champ cible non autorisé',
    ]);
    expect(errors[0]).toBe('[mapping.error.invalidJson]');
    expect(errors[1]).toBe('[mapping.error.matchBy entity=[mapping.entity.person]]');
    expect(errors[2]).toContain('[mapping.error.targetNotAllowed');
    expect(errors[2]).toContain('field=[mapping.error.fieldName field=[mapping.entity.person] — [mapping.target.person.email path=emails.primaryEmail]]');
  });

  it("traduit l'aperçu ZZTEST (phrases, clé, note)", () => {
    const mapping = parseMapping({
      version: 1,
      person: { matchBy: 'emails.primaryEmail', fields: { 'emails.primaryEmail': { from: 'email', transform: 'lowercase' } } },
      note: { enabled: true },
    }).mapping!;
    const preview = previewMapping(t, mapping, FIELDS, sampleSubmission(FIELDS), TARGET_CATALOG);
    expect(preview.summary).toContain('[mapping.preview.found.person by=[mapping.preview.matchPhrase.email]]');
    expect(preview.summary).toContain('[mapping.preview.summary.withNote');
    expect(preview.entities[0].title).toBe('[mapping.entity.person]');
    expect(preview.entities[0].lines[0].overwrite).toBe('[mapping.preview.key]');
    expect(preview.note).toBe('[mapping.preview.noteDefault]');
  });
});

describe('conservation de `kept` à l’aller-retour', () => {
  it('garde à l’identique une règle dont la question a disparu du formulaire', () => {
    const mapping = parseMapping({
      version: 1,
      person: {
        matchBy: 'emails.primaryEmail',
        fields: {
          'emails.primaryEmail': { from: 'email', transform: 'lowercase', overwrite: 'always' },
          jobTitle: { from: 'fonction' },
        },
      },
    }).mapping!;
    // 'fonction' n'est plus une question du formulaire : la règle part dans `kept`.
    const state = stateFromMapping(mapping, FIELDS);
    expect(state.kept).toHaveLength(1);
    expect(state.kept[0]).toMatchObject({ entity: 'person', path: 'jobTitle', reason: 'missing_question' });
    const rebuilt = buildMapping(state, catalogFor(mapping))!;
    expect(rebuilt.person?.fields.jobTitle).toEqual({ from: 'fonction' });
    expect(rebuilt.person?.fields['emails.primaryEmail']).toEqual({ from: 'email', transform: 'lowercase', overwrite: 'always' });
    // Le JSON produit reste accepté par parseMapping, sans erreur.
    expect(parseMapping(rebuilt).errors).toEqual([]);
  });

  it('garde une destination supplémentaire de la même question', () => {
    const mapping: Mapping = {
      version: 1,
      person: {
        matchBy: 'emails.primaryEmail',
        fields: {
          'emails.primaryEmail': { from: 'email' },
          jobTitle: { from: 'email' },
        },
      },
    };
    const state = stateFromMapping(mapping, FIELDS);
    expect(state.kept.map((kept) => kept.reason)).toContain('extra_destination');
    const rebuilt = buildMapping(state, catalogFor(mapping))!;
    expect(rebuilt.person?.fields.jobTitle).toEqual({ from: 'email' });
    expect(parseMapping(rebuilt).errors).toEqual([]);
  });

  it('signale une règle conservée dont la question a disparu (avertissement traduit)', () => {
    const mapping = parseMapping({
      version: 1,
      person: {
        matchBy: 'emails.primaryEmail',
        fields: { 'emails.primaryEmail': { from: 'email' }, jobTitle: { from: 'fonction' } },
      },
    }).mapping!;
    const state = stateFromMapping(mapping, FIELDS);
    const issues = editorIssues(t, state, catalogFor(mapping), FIELDS);
    const warning = issues.find((issue) => issue.level === 'warning')!;
    expect(warning.message).toContain('[mapping.issue.keptMissingQuestion');
    expect(warning.message).toContain('from=fonction');
  });
});

describe('aucun texte en dur dans le module', () => {
  it('les libellés du catalogue sont des codes, pas du français', () => {
    for (const option of TARGET_CATALOG) {
      expect(option.label).toMatch(/^mapping\./);
      expect(option.label).not.toMatch(/[éèêàç]/);
    }
  });

  it('fieldsFromSchema lit les questions du schéma (inchangé)', () => {
    const schema = {
      components: [
        { key: 'prenom', type: 'textfield', input: true, label: 'Prénom' },
        { key: 'submit', type: 'button', input: true, label: 'Envoyer' },
      ],
    };
    expect(fieldsFromSchema(schema)).toEqual([{ key: 'prenom', label: 'Prénom', type: 'textfield' }]);
  });
});
