import type { MappingTranslate } from 'src/lib/mapping-editor';
import type { Translate } from 'src/console/ui';

// Adaptateur entre les CODES du module partagé `mapping-editor.ts` et le système de traduction
// de l'app Twenty : `useTranslate` attend un descripteur source (anglais) et des valeurs,
// les catalogues locales/*.json donnant le français. L'admin Trameforms résout les mêmes codes
// avec son propre tableau français (tMappingFr) ; ici chaque code correspond à une phrase source.
//
// Les gabarits utilisent la syntaxe {param} interpolée par t() (valeurs passées telles quelles).

export const MAPPING_DESCRIPTOR: Record<string, string> = {
  'mapping.entity.person': 'Person',
  'mapping.entity.company': 'Company',
  'mapping.target.person.firstName': 'First name',
  'mapping.target.person.lastName': 'Last name',
  'mapping.target.person.email': 'Primary email',
  'mapping.target.person.phone': 'Phone',
  'mapping.target.person.jobTitle': 'Job title',
  'mapping.target.person.city': 'City',
  'mapping.target.company.name': 'Company name',
  'mapping.target.company.website': 'Website',
  'mapping.target.custom': 'Custom field “{path}”',
  'mapping.target.unknown': 'field “{path}”',
  'mapping.overwrite.ifEmpty': 'Fill if empty',
  'mapping.overwrite.ifEmpty.hint': 'only fills an empty field of the existing record',
  'mapping.overwrite.never': 'Never modify',
  'mapping.overwrite.never.hint': 'writes this field only when creating the record',
  'mapping.overwrite.always': 'Always replace',
  'mapping.overwrite.always.hint': 'replaces the value already present',
  'mapping.issue.sameTarget': '{names} fill the same field “{target}”. Keep a single question for this field.',
  'mapping.issue.questionName': '“{name}”',
  'mapping.issue.joinNames': ' and ',
  'mapping.issue.matchMissing.person': 'Choose how to find an existing Person: the key must be one of the filled fields (email is recommended).',
  'mapping.issue.matchMissing.company': 'Choose how to find an existing Company: the key must be one of the filled fields (website is recommended).',
  'mapping.issue.companyNameMatch': 'Matching a Company by its name can mix up two homonyms or create duplicates: prefer the website.',
  'mapping.issue.keptMissingQuestion': 'The question “{from}” was removed from the form: “{target}” will no longer be filled.',
  'mapping.error.invalidJson': 'The technical format is not valid JSON: check the quotes, commas and braces.',
  // Sans accolades littérales : elles sont incompatibles avec l'interpolation {param} de t().
  // L'admin garde sa phrase exacte via tMappingFr (son propre motif, sans ICU).
  'mapping.error.objectExpected': 'The technical format must be an object enclosed in braces.',
  'mapping.error.versionExpected': 'The technical format must start with "version": 1.',
  'mapping.error.noteObject': 'The “note” part must be an object (for example with an “enabled” key).',
  'mapping.error.matchBy': 'Choose how to find an existing {entity}: the key must be one of the filled fields.',
  'mapping.error.fieldsList': 'The {entity} part must list its fields in “fields”.',
  'mapping.error.entityObject': 'The {entity} part must be an object.',
  'mapping.error.fieldName': '“{field}”',
  'mapping.error.targetNotAllowed': '{field} cannot be filled by a form (system field or link to another record).',
  'mapping.error.fromInvalid': '{field} does not indicate a valid question.',
  'mapping.error.transformUnknown': '{field} uses an unknown transformation.',
  'mapping.error.overwriteUnknown': '{field} has an unknown “If the record exists” rule: choose fill if empty, never modify or always replace.',
  'mapping.preview.empty': 'No answer is copied to the CRM from Trameforms: the Twenty app will use its fallback setting, if any.',
  'mapping.preview.matchPhrase.email': 'their email',
  'mapping.preview.matchPhrase.website': 'their website',
  'mapping.preview.matchPhrase.name': 'their name',
  'mapping.preview.matchPhrase.other': '“{target}”',
  'mapping.preview.found.person': 'a Person found by {by}',
  'mapping.preview.found.company': 'the Company found by {by}',
  'mapping.preview.join': ', and ',
  'mapping.preview.link': '; the Person is attached to the Company',
  'mapping.preview.summary.withNote': 'Each answer creates or completes {entities}{link}, then adds a note with all the answers.',
  'mapping.preview.summary.noNote': 'Each answer creates or completes {entities}{link}.',
  'mapping.preview.key': 'matching key',
  // 'mapping.preview.noteDefault' volontairement ABSENT : son gabarit « Form “{form.title}” »
  // contient un {param} littéral destiné à être substitué plus tard (côté rendu), incompatible
  // avec l'interpolation de t(). La console n'affiche pas d'aperçu ; l'admin résout ce code via
  // tMappingFr. Si un jour la console affiche l'aperçu, traiter ce code à part.
  'mapping.kept.missingQuestion': 'Question “{from}” removed from the form: rule kept as is.',
  'mapping.kept.extraDestination': 'Question “{from}” already linked: extra destination kept as is.',
};

/** Traducteur de mapping pour la console : code → descripteur source → t() de Twenty. */
export const mappingTranslator = (t: Translate): MappingTranslate => {
  return (code, params) => t(MAPPING_DESCRIPTOR[code] ?? code, params);
};
