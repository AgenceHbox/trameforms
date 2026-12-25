// Mapping Twenty côté Trameforms : AUCUNE copie. Validation (`parseMapping`, celle qui s'applique
// à la reception) et logique de l'éditeur (catalogue, contrôles, messages, aperçu ZZTEST) vivent
// dans l'app Twenty, en modules purs sans dépendance (ni React, ni Next, ni DOM), pour que l'admin
// Trameforms et l'app Twenty partagent exactement les mêmes règles et les mêmes messages.
// L'image Docker copie tout le dépôt : `apps/twenty/src/lib` est donc disponible au build Next.
//
// Les messages du module partagé sont des CODES (aucun texte en dur) : chacun des deux hôtes
// fournit son traducteur. L'admin Trameforms est monolingue français : le sien est `tMappingFr`
// ci-dessous. L'app Twenty adapte les mêmes codes à ses catalogues locales/*.json.

export {
  computeValues,
  getPath,
  isAllowedTargetPath,
  MAX_MAPPING_BYTES,
  parseMapping,
  type EntityMapping,
  type FieldRule,
  type Mapping,
  type OverwritePolicy,
  type ParsedMapping,
  type Transform,
} from "../../apps/twenty/src/lib/mapping";
export * from "../../apps/twenty/src/lib/mapping-editor";

import type { MappingTranslate } from "../../apps/twenty/src/lib/mapping-editor";

// Textes français de l'admin, indexés par le code du module partagé. Reprendre à l'identique les
// phrases d'avant la mise en codes : l'expérience de l'admin ne change pas.
const MAPPING_FR: Record<string, string> = {
  "mapping.entity.person": "Personne",
  "mapping.entity.company": "Entreprise",
  "mapping.target.person.firstName": "Prénom",
  "mapping.target.person.lastName": "Nom",
  "mapping.target.person.email": "E-mail principal",
  "mapping.target.person.phone": "Téléphone",
  "mapping.target.person.jobTitle": "Poste",
  "mapping.target.person.city": "Ville",
  "mapping.target.company.name": "Nom de l'Entreprise",
  "mapping.target.company.website": "Site web",
  "mapping.target.custom": "Champ « {path} »",
  "mapping.target.unknown": "champ « {path} »",
  "mapping.overwrite.ifEmpty": "Compléter si vide",
  "mapping.overwrite.ifEmpty.hint": "ne remplit qu'un champ vide de la fiche existante",
  "mapping.overwrite.never": "Ne jamais modifier",
  "mapping.overwrite.never.hint": "n'écrit ce champ qu'à la création de la fiche",
  "mapping.overwrite.always": "Toujours remplacer",
  "mapping.overwrite.always.hint": "remplace la valeur déjà présente",
  "mapping.issue.sameTarget": "{names} remplissent le même champ « {target} ». Gardez une seule question pour ce champ.",
  "mapping.issue.questionName": "« {name} »",
  "mapping.issue.joinNames": " et ",
  "mapping.issue.matchMissing.person":
    "Choisissez comment retrouver une Personne existante : la clé doit être un des champs remplis (l'e-mail est conseillé).",
  "mapping.issue.matchMissing.company":
    "Choisissez comment retrouver une Entreprise existante : la clé doit être un des champs remplis (le site web est conseillé).",
  "mapping.issue.companyNameMatch":
    "Retrouver une Entreprise par son nom peut mélanger deux homonymes ou créer des doublons : préférez le site web.",
  "mapping.issue.keptMissingQuestion":
    "La question « {from} » a été supprimée du formulaire : « {target} » ne sera plus rempli.",
  "mapping.error.invalidJson":
    "Le format technique n'est pas un JSON valide : vérifiez les guillemets, les virgules et les accolades.",
  "mapping.error.objectExpected": "Le format technique doit être un objet entre accolades { }.",
  "mapping.error.versionExpected": 'Le format technique doit commencer par "version": 1.',
  "mapping.error.noteObject": 'La partie « note » doit être un objet, par exemple { "enabled": true }.',
  "mapping.error.matchBy": "Choisissez comment retrouver une {entity} existante : la clé doit être un des champs remplis.",
  "mapping.error.fieldsList": "La partie {entity} doit lister ses champs dans « fields ».",
  "mapping.error.entityObject": "La partie {entity} doit être un objet.",
  "mapping.error.fieldName": "« {field} »",
  "mapping.error.targetNotAllowed": "{field} ne peut pas être rempli par un formulaire (champ système ou lien vers une autre fiche).",
  "mapping.error.fromInvalid": "{field} n'indique pas de question valide.",
  "mapping.error.transformUnknown": "{field} utilise une transformation inconnue.",
  "mapping.error.overwriteUnknown":
    "{field} a une règle « Si la fiche existe » inconnue : choisissez compléter si vide, ne jamais modifier ou toujours remplacer.",
  "mapping.preview.empty":
    "Aucune réponse n'est copiée dans le CRM depuis Trameforms : l'app Twenty utilisera son réglage de secours, s'il existe.",
  "mapping.preview.matchPhrase.email": "son e-mail",
  "mapping.preview.matchPhrase.website": "son site web",
  "mapping.preview.matchPhrase.name": "son nom",
  "mapping.preview.matchPhrase.other": "« {target} »",
  "mapping.preview.found.person": "une Personne retrouvée par {by}",
  "mapping.preview.found.company": "l'Entreprise retrouvée par {by}",
  "mapping.preview.join": ", et ",
  "mapping.preview.link": " ; la Personne est rattachée à l'Entreprise",
  "mapping.preview.summary.withNote":
    "Chaque réponse crée ou complète {entities}{link}, puis ajoute une note avec toutes les réponses.",
  "mapping.preview.summary.noNote": "Chaque réponse crée ou complète {entities}{link}.",
  "mapping.preview.key": "clé de rapprochement",
  // Gabarit de titre de note : {form.title} est substitué plus tard, côté rendu. Le motif
  // ci-dessous ne capture que des caractères « mot » : il laisse ce gabarit intact.
  "mapping.preview.noteDefault": "Formulaire « {form.title} »",
  "mapping.kept.missingQuestion": "Question « {from} » supprimée du formulaire : règle conservée telle quelle.",
  "mapping.kept.extraDestination": "Question « {from} » déjà reliée : destination supplémentaire conservée telle quelle.",
};

/** Traducteur français de l'admin : résout les codes du module partagé, paramètres {name} inclus.
 *  Un code inconnu est rendu tel quel (dégradation lisible, ex. libellé français d'une app plus
 *  ancienne) et un gabarit sans paramètre fourni (ex. {form.title}) traverse intact. */
export const tMappingFr: MappingTranslate = (code, params = {}) =>
  (MAPPING_FR[code] ?? code).replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
