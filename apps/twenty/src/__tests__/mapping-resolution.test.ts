import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAllowedTargetPath, parseMapping, resolveMapping } from 'src/lib/mapping';

const mapping = (from: string) => ({ version: 1, person: { matchBy: 'emails.primaryEmail', fields: { 'emails.primaryEmail': { from } } } });

describe('priorité du mapping', () => {
  it('choisit payload, puis fiche, puis défaut', () => {
    expect(resolveMapping(mapping('payload'), mapping('form'), mapping('default')).source).toBe('payload');
    expect(resolveMapping(null, mapping('form'), mapping('default')).source).toBe('form');
    expect(resolveMapping(null, null, mapping('default')).source).toBe('default');
    expect(resolveMapping(null, null, null).source).toBe('none');
  });
  it('permet à Twenty de refuser le mapping du payload', () => {
    expect(resolveMapping(mapping('payload'), mapping('form'), mapping('default'), false).source).toBe('form');
  });
});

// Même jeu de cas que src/lib/twenty-mapping.test.ts (Trameforms) : la validation n'est pas copiée,
// c'est le même module. Les deux suites doivent rendre exactement les mêmes erreurs.
const sharedCases = JSON.parse(readFileSync(new URL('../../fixtures/mapping-cases.zztest.json', import.meta.url), 'utf8')).cases as {
  name: string;
  input: unknown;
  errors: string[];
}[];

describe('validation commune du mapping (jeu de cas partagé avec Trameforms)', () => {
  it.each(sharedCases)('cas « $name »', ({ input, errors }) => {
    expect(parseMapping(input).errors).toEqual(errors);
  });
  it('refuse les champs système et les relations', () => {
    expect(isAllowedTargetPath('id')).toBe(false);
    expect(isAllowedTargetPath('companyId')).toBe(false);
    expect(isAllowedTargetPath('emails.primaryEmail')).toBe(true);
  });
});
