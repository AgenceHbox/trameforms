import { useEffect, useMemo, useRef, useState } from 'react';

import { mappingTranslator } from 'src/console/mapping-i18n';
import type { FormDetail } from 'src/console/types';
import { Btn, Section, styles, type Translate } from 'src/console/ui';
import { parseMapping } from 'src/lib/mapping';
import {
  buildMapping, catalogFor, editorIssues, ENTITIES, entityLabel, fieldsFromSchema, mappingToJson, overwriteChoices,
  RECOMMENDED_MATCH, selectedPaths, stateFromMapping, targetName, targetLabel,
  type EditorState, type Entity, type TargetOption,
} from 'src/lib/mapping-editor';

// Onglet « Correspondances CRM » de la console : une ligne par question avec la liste déroulante
// du champ Twenty cible (parcours principal, 100 % clavier), le glisser en complément (une
// pastille de champ CRM déposée sur une ligne la relie). Logique pure du module partagé
// `mapping-editor.ts` ; textes resolus par codes via l'adaptateur mapping-i18n.
//
// Limite assumée et affichée : les champs PERSONNALISÉS du CRM ne sont pas découverts
// automatiquement — le catalogue est fixe (champs standards) complété des champs personnalisés
// déjà présents dans le mapping enregistré (`catalogFor`).
//
// L'état survit aux changements d'onglet (le parent garde l'onglet monté) et un enregistrement
// accuse réception sans recharger : ce qui a été changé pendant l'appel reste « non enregistré ».

type Props = {
  t: Translate;
  detail: FormDetail;
  mapping: unknown;
  revision: number;
  busy: boolean;
  /** Enregistre le mapping construit. Rend true en cas de succès, false en cas d'échec
   *  (l'erreur est déjà affichée par le parent). */
  onSave: (mapping: unknown | null) => Promise<boolean>;
  /** Remonte « des changements non enregistrés » au parent, qui garde ce qui serait perdu. */
  onDirtyChange?: (dirty: boolean) => void;
};

const schemaOf = (detail: FormDetail): unknown => detail.draft?.schema ?? detail.published?.schema ?? { display: 'form', components: [] };

export function MappingTab({ t, detail, mapping, revision, busy, onSave, onDirtyChange }: Props) {
  const mt = useMemo(() => mappingTranslator(t), [t]);
  const fields = useMemo(() => fieldsFromSchema(schemaOf(detail)), [detail]);
  // Initialisé au montage (le parent remonte l'onglet par formulaire, key={slug}) : plus de
  // réinitialisation silencieuse au gré des rechargements du parent.
  const [catalog] = useState<TargetOption[]>(() => catalogFor(parseMapping(mapping).mapping));
  const [state, setState] = useState<EditorState>(() => stateFromMapping(parseMapping(mapping).mapping, fields));
  // Référence de ce qui est enregistré (chargé au montage, ou envoyé lors du dernier
  // enregistrement réussi) : ce qui en diffère est « non enregistré ».
  const baseline = useRef<string | null>(null);
  const [, setTick] = useState(0);

  const built = buildMapping(state, catalog);
  if (baseline.current === null) baseline.current = mappingToJson(built);
  const dirty = mappingToJson(built) !== baseline.current;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Enregistrement : après succès SEULEMENT, la référence avance jusqu'au mapping envoyé. Ce
  // qui a été changé pendant l'appel reste « non enregistré » ; un échec laisse tout en l'état.
  const save = async () => {
    const sent = built;
    if (await onSave(sent)) {
      baseline.current = mappingToJson(sent);
      setTick((n) => n + 1);
    }
  };

  // Glisser en complément : pastille de champ CRM → ligne de question.
  const dragged = useRef<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const resetDrag = () => {
    dragged.current = null;
    setOverKey(null);
  };

  const edit = (update: (current: EditorState) => EditorState) => setState(update);
  const setRow = (key: string, patch: { target?: string; overwrite?: EditorState['rows'][string]['overwrite'] }) =>
    edit((current) => {
      const row = { ...current.rows[key], ...patch };
      // Nouvelle destination : la transformation suit le champ choisi (minuscules pour l'e-mail…).
      if (patch.target !== undefined) delete row.transform;
      return { ...current, rows: { ...current.rows, [key]: row } };
    });

  const issues = editorIssues(mt, state, catalog, fields);
  const errors = issues.filter((issue) => issue.level === 'error');
  const warnings = issues.filter((issue) => issue.level === 'warning');
  const choices = overwriteChoices(mt);

  if (fields.length === 0) {
    return <div style={styles.muted}>{t('Add questions to the form before linking them to the CRM.')}</div>;
  }

  return (
    <div style={styles.column}>
      <Section labelledBy="trameforms-mapping-title">
        <h3 id="trameforms-mapping-title" style={styles.subtitle}>
          {t('Link answers to CRM fields')}
        </h3>
        <div style={styles.muted}>
          {t('For each question, choose the Twenty field it fills. Drag a field chip onto a row as a shortcut, or use the drop-down lists (fully keyboard accessible).')}
        </div>
        <div style={{ ...styles.muted, color: '#b54708' }}>
          {t('Custom CRM fields are not discovered automatically: only standard fields are offered, plus the custom fields already present in the saved mapping.')}
        </div>

        {/* Pastilles de champs CRM : glisser vers une ligne (complément des listes). */}
        <div style={styles.column}>
          <span style={styles.muted}>{t('CRM fields (drag onto a row)')}</span>
          {ENTITIES.map((entity) => (
            <div key={entity} style={styles.row}>
              <span style={styles.badge}>{entityLabel(mt, entity)}</span>
              {catalog
                .filter((option) => option.entity === entity)
                .map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="trameforms-chip"
                    style={{ ...styles.button, cursor: 'grab' }}
                    draggable
                    onDragStart={() => {
                      dragged.current = option.id;
                    }}
                    onDragEnd={resetDrag}
                    onClick={() => {
                      // Clic : relie à la première question sans destination (équivalent clavier).
                      const free = fields.find((field) => !state.rows[field.key]?.target);
                      if (free) setRow(free.key, { target: option.id });
                    }}
                    title={t('Link to the first unlinked question')}
                  >
                    {targetName(mt, catalog, option.entity, option.path)}
                  </button>
                ))}
            </div>
          ))}
        </div>

        {/* Une ligne par question. */}
        <div style={styles.column}>
          {fields.map((field) => {
            const row = state.rows[field.key];
            return (
              <div
                key={field.key}
                style={{ ...styles.fieldRow, ...(overKey === field.key ? styles.dropTarget : {}) }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (dragged.current && overKey !== field.key) setOverKey(field.key);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const target = dragged.current;
                  resetDrag();
                  if (target) setRow(field.key, { target });
                }}
                onDragEnd={resetDrag}
              >
                <span style={{ flex: 1, minWidth: '140px' }}>
                  {field.label}
                  <span style={styles.muted}> · {field.type || t('text')}</span>
                </span>
                <select
                  style={styles.select}
                  value={row?.target ?? ''}
                  aria-label={t('CRM field filled by “{question}”', { question: field.label })}
                  onChange={(event) => setRow(field.key, { target: event.target.value })}
                >
                  <option value="">{t('Do not copy')}</option>
                  {ENTITIES.map((entity) => (
                    <optgroup key={entity} label={entityLabel(mt, entity)}>
                      {catalog
                        .filter((option) => option.entity === entity)
                        .map((option) => (
                          <option key={option.id} value={option.id}>
                            {targetName(mt, catalog, option.entity, option.path)}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                <select
                  style={styles.select}
                  value={row?.overwrite ?? 'ifEmpty'}
                  disabled={!row?.target}
                  aria-label={t('If the record already exists, for “{question}”', { question: field.label })}
                  onChange={(event) => setRow(field.key, { overwrite: event.target.value as EditorState['rows'][string]['overwrite'] })}
                >
                  {choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        <div style={styles.muted}>{choices.map((choice) => `« ${choice.label} » ${choice.hint}`).join(' ; ')}.</div>

        {/* Règles conservées hors du tableau (kept) : affichées, retirables, jamais perdues. */}
        {state.kept.length > 0 ? (
          <div style={styles.column}>
            <span style={styles.subtitle}>{t('Rules kept outside the table')}</span>
            {state.kept.map((kept, index) => (
              <div key={`${kept.entity}-${kept.path}`} style={styles.row}>
                <span style={styles.muted}>
                  {kept.reason === 'missing_question'
                    ? mt('mapping.kept.missingQuestion', { from: kept.rule.from })
                    : mt('mapping.kept.extraDestination', { from: fields.find((f) => f.key === kept.rule.from)?.label ?? kept.rule.from })}
                  {' → '}
                  {targetLabel(mt, catalog, kept.entity, kept.path)}
                </span>
                <Btn onClick={() => edit((current) => ({ ...current, kept: current.kept.filter((_, i) => i !== index) }))}>{t('Remove')}</Btn>
              </div>
            ))}
          </div>
        ) : null}

        {/* Clé de rapprochement par fiche. */}
        <div style={styles.column}>
          <span style={styles.subtitle}>{t('Find an existing record by')}</span>
          {ENTITIES.map((entity) => (
            <MatchSelect
              key={entity}
              t={t}
              mt={mt}
              entity={entity}
              catalog={catalog}
              paths={selectedPaths(state, catalog, entity)}
              value={state.match[entity]}
              onChange={(value) => edit((current) => ({ ...current, match: { ...current.match, [entity]: value } }))}
            />
          ))}
          <div style={styles.muted}>{t('Without a value for this key, no record is created or updated. A Company name is not a reliable key: two companies can share the same name.')}</div>
        </div>

        <label style={styles.row}>
          <input type="checkbox" checked={state.note} onChange={(event) => edit((current) => ({ ...current, note: event.target.checked }))} />
          <span>{t('Add a note with all the answers')}</span>
        </label>
        {state.note ? (
          <label style={styles.column}>
            <span style={styles.muted}>{t('Note title (optional)')}</span>
            <input
              style={styles.input}
              value={state.noteTitle ?? ''}
              placeholder={t('Leave empty for the default title')}
              onChange={(event) => edit((current) => ({ ...current, noteTitle: event.target.value }))}
            />
          </label>
        ) : null}
        {selectedPaths(state, catalog, 'company').length > 0 && selectedPaths(state, catalog, 'person').length > 0 ? (
          <label style={styles.row}>
            <input type="checkbox" checked={state.linkPerson} onChange={(event) => edit((current) => ({ ...current, linkPerson: event.target.checked }))} />
            <span>{t('Attach the Person to their Company')}</span>
          </label>
        ) : null}

        {errors.length > 0 ? (
          <div style={styles.error} role="alert">
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {errors.map((issue, index) => (
                <li key={index}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <div style={{ ...styles.muted, color: '#b54708' }} role="note">
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {warnings.map((issue, index) => (
                <li key={index}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div style={styles.row}>
          <Btn primary disabled={busy || errors.length > 0} onClick={() => void save()} title={errors.length > 0 ? t('Fix the errors first') : t('Save mapping')}>
            {t('Save mapping')}
          </Btn>
          <span style={styles.muted}>{t('Saved revision: {n}', { n: revision })}</span>
          <span style={styles.muted}>{dirty ? t('Unsaved changes') : t('No unsaved change')}</span>
        </div>
      </Section>
    </div>
  );
}

function MatchSelect({
  t,
  mt,
  entity,
  catalog,
  paths,
  value,
  onChange,
}: {
  t: Translate;
  mt: ReturnType<typeof mappingTranslator>;
  entity: Entity;
  catalog: TargetOption[];
  paths: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `trameforms-match-${entity}`;
  const disabled = paths.length === 0;
  return (
    <div style={styles.row}>
      <label htmlFor={id} style={{ ...styles.muted, minWidth: '90px' }}>
        {entityLabel(mt, entity)}
      </label>
      <select id={id} style={styles.select} value={paths.includes(value) ? value : ''} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{disabled ? t('No filled field') : t('Choose a key')}</option>
        {paths.map((path) => (
          <option key={path} value={path}>
            {targetName(mt, catalog, entity, path)}
            {path === RECOMMENDED_MATCH[entity] ? t(' (recommended)') : entity === 'company' && path === 'name' ? t(' (duplicate risk)') : ''}
          </option>
        ))}
      </select>
    </div>
  );
}
