import { useEffect, useReducer, useRef, useState } from 'react';

import { WidgetIcon, WidgetSettings } from 'src/console/LibraryWidget';
import { Btn, Section, styles, type Translate } from 'src/console/ui';
import type { FormDetail, WidgetOffer } from 'src/console/types';
import {
  canBeSubmitted, conditionSources, currentList, editorReducer, endIndex, initEditor, isDirty, newUid,
  optionRemovalImpact, pagesOf, removalImpact, selectedComponent, withRequired,
  type EditorState,
} from 'src/lib/form-editor/editor';
import {
  capabilities, contentText, createField, FIELD_DESCRIPTOR, GROUP_DESCRIPTOR, kindOf, optionsOf,
  paletteFor, PALETTE_GROUPS, titleOf, withContentText,
} from 'src/lib/form-editor/fields';
import { isExhausted, LIBRARY_TYPE, libraryKind, widgetOf, widgetOfKind } from 'src/lib/form-editor/library';
import { hasAdvancedSettings, readCondition, writeCondition, type Component, type Schema } from 'src/lib/form-editor/schema';

// Onglet « Éditeur » de la console Trameforms dans Twenty : construction visuelle du formulaire
// en glisser-déposer HTML5 natif (aucune bibliothèque), réutilisant le modèle pur porté du plugin
// Timon (src/lib/form-editor, tâche ca047e80).
//
// Gestes (étude 84ff9ccb, moteur 2.54) : dataTransfer est absent du bac à sable — l'élément
// glissé vit dans un useRef, remis à zéro dans onDragEnd ; le dépôt se fait sur dragover/drop.
// TOUTE action a aussi un équivalent clavier (clic palette, boutons Monter/Descendre, etc.) :
// le glisser n'est qu'un complément. Composants et réglages inconnus sont conservés à
// l'identique et signalés « à modifier dans Trameforms ». Aucun code d'un schéma n'est exécuté.

type Dragged = { kind: 'new'; fieldKind: string } | { kind: 'move'; uid: string };

type Props = {
  t: Translate;
  detail: FormDetail;
  busy: boolean;
  /** Incrémenté par le parent quand l'éditeur doit être rechargé depuis le serveur
   *  (après publication, dépublication, restauration) — jamais pour un simple enregistrement. */
  reloadToken: number;
  /** Enregistre le schéma affiché. Rend le brouillon stocké (id + schéma relu) en cas de
   *  succès, null en cas d'échec (l'erreur est déjà affichée par le parent). */
  onSaveDraft: (schema: unknown) => Promise<{ id: string; schema: unknown } | null>;
  /** Publie le brouillon désigné (celui qui vient d'être enregistré s'il y avait des changements). */
  onPublish: (draftId: string) => Promise<unknown>;
  /** Remonte « des changements non enregistrés » au parent, qui garde ce qui serait perdu. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Champs et widgets proposés par l'instance ; null tant qu'elle ne les a pas donnés. */
  widgetOffer?: WidgetOffer | null;
};

const schemaOf = (detail: FormDetail): unknown => detail.draft?.schema ?? detail.published?.schema ?? { display: 'form', components: [] };

export function FormEditorTab({ t, detail, busy, reloadToken, onSaveDraft, onPublish, onDirtyChange, widgetOffer = null }: Props) {
  const schema = schemaOf(detail);
  const [state, dispatch] = useReducer(editorReducer, schema, (initial) => initEditor(initial));
  // Recharge depuis le serveur SEULEMENT quand le parent le demande (reloadToken) : un
  // enregistrement ne recharge jamais — l'action `saved` accuse réception du schéma envoyé et
  // de celui relu, sans écraser ce qui a été tapé pendant l'appel. Un simple renommage ou le
  // réglage d'un autre onglet ne recharge rien non plus.
  const loadedToken = useRef(reloadToken);
  useEffect(() => {
    if (loadedToken.current === reloadToken) return;
    loadedToken.current = reloadToken;
    dispatch({ type: 'load', state: initEditor(schemaOf(detail)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadToken]);

  const dirty = isDirty(state);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Élément glissé : useRef (dataTransfer absent du bac à sable), remis à zéro dans onDragEnd.
  const dragged = useRef<Dragged | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const resetDrag = () => {
    dragged.current = null;
    setOver(null);
  };

  const [removeUid, setRemoveUid] = useState<string | null>(null);
  const [publishConfirm, setPublishConfirm] = useState(false);
  const [newOption, setNewOption] = useState('');

  const list = currentList(state);
  const uids = state.uids[state.page] ?? [];
  const pages = pagesOf(state.schema);
  const selected = selectedComponent(state);
  const selectedUid = state.selected;
  const selectedCapabilities = selected ? capabilities(selected) : null;
  const selectedKind = selected ? kindOf(selected) : null;
  const impact = removeUid ? removalImpact(state, removeUid) : null;
  const library = widgetOffer?.library ?? [];
  const activeWidgets = library.filter((widget) => widget.active);
  const selectedWidget = selected ? widgetOf(selected, library) : undefined;

  const addField = (fieldKind: string, index?: number) => {
    const widget = widgetOfKind(fieldKind, library);
    if (widget && isExhausted(widget, state.schema)) return;
    dispatch({ type: 'add', component: createField(fieldKind, t, library), uid: newUid(), index });
  };

  const dropOn = (index: number) => (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
    const current = dragged.current;
    resetDrag();
    if (!current) return;
    if (current.kind === 'new') addField(current.fieldKind, index);
    else dispatch({ type: 'move', uid: current.uid, before: index });
  };

  const overRow = (index: number) => (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
    if (over !== index) setOver(index);
  };

  const patch = (uid: string, fn: (component: Component) => Component, tag?: string) =>
    dispatch({ type: 'patch', uid, patch: fn, tag });

  // Enregistrement : après succès SEULEMENT, `saved` accuse réception du schéma envoyé et de
  // celui relu. Ce qui a été tapé pendant l'appel reste « non enregistré » et n'est pas écrasé ;
  // un échec (null) laisse tout en l'état.
  const save = async () => {
    const sent = state.schema;
    const saved = await onSaveDraft(sent);
    // `stored` est le schéma Formio relu du serveur (frontière API, d'où le cast).
    if (saved !== null) dispatch({ type: 'saved', sent, stored: saved.schema as Schema });
  };

  // Publication : comme le plugin Timon, on enregistre d'abord les changements affichés, puis on
  // publie CE brouillon. Si l'enregistrement échoue, on ne publie pas.
  const publish = async () => {
    let draftId = detail.draft?.id ?? null;
    if (dirty || draftId === null) {
      const sent = state.schema;
      const saved = await onSaveDraft(sent);
      if (saved === null) return;
      dispatch({ type: 'saved', sent, stored: saved.schema as Schema });
      draftId = saved.id;
    }
    await onPublish(draftId);
  };

  return (
    <div style={styles.column}>
      <div style={styles.row}>
        {pages.length > 1 ? (
          <select
            style={styles.select}
            value={state.page}
            aria-label={t('Step')}
            onChange={(event) => dispatch({ type: 'page', page: Number(event.target.value) })}
          >
            {pages.map((page, index) => (
              <option key={index} value={index}>
                {page.title || t('Step {n}', { n: index + 1 })}
              </option>
            ))}
          </select>
        ) : null}
        <Btn disabled={state.past.length === 0} onClick={() => dispatch({ type: 'undo' })} title={t('Undo')}>
          {t('Undo')}
        </Btn>
        <Btn disabled={state.future.length === 0} onClick={() => dispatch({ type: 'redo' })} title={t('Redo')}>
          {t('Redo')}
        </Btn>
        <span style={styles.muted}>
          {dirty ? t('Unsaved changes') : t('No unsaved change')}
          {detail.draft ? ` · ${t('Draft version')} ${detail.draft.version}` : detail.published ? ` · ${t('Published version')} ${detail.published.version} · ${t('no draft open')}` : ` · ${t('no draft open')}`}
        </span>
      </div>

      {/* Palette : glisser vers la liste, ou clic pour ajouter (équivalent clavier). */}
      <Section labelledBy="trameforms-palette-title">
        <h3 id="trameforms-palette-title" style={styles.subtitle}>
          {t('Add a field')}
        </h3>
        <div style={styles.muted}>{t('Drag a field into the list, or click it to add it below the selected field.')}</div>
        {PALETTE_GROUPS.map((group) => (
          <div key={group} style={styles.column}>
            <div style={styles.muted}>{t(GROUP_DESCRIPTOR[group] ?? group)}</div>
            <div style={styles.row}>
              {paletteFor(widgetOffer?.types ?? []).filter((entry) => entry.group === group).map((entry) => (
                <button
                  key={entry.kind}
                  type="button"
                  className="trameforms-palette"
                  style={styles.paletteButton}
                  draggable
                  onDragStart={() => {
                    dragged.current = { kind: 'new', fieldKind: entry.kind };
                  }}
                  onDragEnd={resetDrag}
                  onClick={() => addField(entry.kind)}
                  title={t('Add: {field}', { field: t(FIELD_DESCRIPTOR[entry.kind] ?? entry.kind) })}
                >
                  {t(FIELD_DESCRIPTOR[entry.kind] ?? entry.kind)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {activeWidgets.length > 0 ? (
          <div style={styles.column}>
            <div style={styles.muted}>{t('Widget library')}</div>
            <div style={styles.row}>
              {activeWidgets.map((widget) => {
                const placed = isExhausted(widget, state.schema);
                const note = placed ? t('Already in the form') : widget.description;
                return (
                  <button
                    key={widget.id}
                    type="button"
                    className="trameforms-palette"
                    style={styles.widgetButton}
                    draggable={!placed}
                    disabled={placed}
                    onDragStart={() => {
                      dragged.current = { kind: 'new', fieldKind: libraryKind(widget.id) };
                    }}
                    onDragEnd={resetDrag}
                    onClick={() => addField(libraryKind(widget.id))}
                    title={t('Add: {field}', { field: widget.label })}
                  >
                    <WidgetIcon widget={widget} />
                    <span>
                      {widget.label}
                      {note ? <span style={{ ...styles.muted, display: 'block' }}>{note}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </Section>

      {/* Liste des champs : glisser pour réordonner, boutons pour tout faire au clavier. */}
      <Section labelledBy="trameforms-fields-title">
        <h3 id="trameforms-fields-title" style={styles.subtitle}>
          {t('Form fields')}
        </h3>
        {list.length === 0 ? <div style={styles.muted}>{t('No field yet: add one from the palette.')}</div> : null}
        <div style={styles.column}>
          {list.map((component, index) => {
            const uid = uids[index];
            const kind = kindOf(component);
            const condition = readCondition(component);
            const isSelected = state.selected === uid;
            const widget = widgetOf(component, library);
            // Une seule fois par formulaire : une copie serait refusée à la publication.
            const once = widget?.once === true;
            return (
              <div
                key={uid}
                className="trameforms-field-row"
                style={{ ...(isSelected ? styles.fieldRowSelected : styles.fieldRow), ...(over === index ? styles.dropTarget : {}) }}
                onDragOver={overRow(index)}
                onDrop={dropOn(index)}
                onDragEnd={resetDrag}
              >
                <span
                  style={styles.handle}
                  draggable
                  aria-label={t('Drag to reorder: {field}', { field: titleOf(component) })}
                  title={t('Drag to reorder')}
                  onDragStart={() => {
                    dragged.current = { kind: 'move', uid };
                  }}
                  onDragEnd={resetDrag}
                >
                  ⠿
                </span>
                <button
                  type="button"
                  style={{ ...styles.button, border: 'none', background: 'transparent', fontWeight: isSelected ? 600 : 400, textAlign: 'left', flex: 1, minWidth: '120px' }}
                  onClick={() => dispatch({ type: 'select', uid: isSelected ? null : uid })}
                  aria-pressed={isSelected}
                >
                  {titleOf(component) || t('(no title)')}
                </button>
                {kind === null ? <span style={styles.badgeWarn}>{t('Not editable here')}</span> : null}
                {kind === LIBRARY_TYPE ? (
                  <span style={{ ...styles.badge, display: 'inline-flex', gap: '4px', alignItems: 'center' }}>
                    <WidgetIcon widget={widget} size={13} />
                    {widget?.label ?? t('Widget')}
                  </span>
                ) : null}
                {/* Rien n'est affirmé quand l'instance n'a pas donné ses widgets. */}
                {kind === LIBRARY_TYPE && widgetOffer && !widget?.active ? (
                  <span style={styles.badgeWarn}>{widget ? t('Disabled in the library') : t('Not in the library')}</span>
                ) : null}
                {component.validate?.required === true ? <span style={styles.badge}>{t('Required')}</span> : null}
                {condition.kind !== 'none' ? <span style={styles.badge}>{t('Condition')}</span> : null}
                {hasAdvancedSettings(component) ? <span style={styles.badgeWarn}>{t('Advanced settings')}</span> : null}
                <Btn disabled={index === 0} onClick={() => dispatch({ type: 'moveBy', uid, delta: -1 })} title={t('Move up')}>
                  {t('Up')}
                </Btn>
                <Btn
                  disabled={index >= endIndex(list) - 1}
                  onClick={() => dispatch({ type: 'moveBy', uid, delta: 1 })}
                  title={t('Move down')}
                >
                  {t('Down')}
                </Btn>
                <Btn
                  disabled={kind === null || once}
                  title={
                    kind === null
                      ? t('Unknown components are kept as is')
                      : once
                        ? t('This widget can only appear once in a form.')
                        : t('Duplicate')
                  }
                  onClick={() => dispatch({ type: 'duplicate', uid, newUid: newUid(), label: t('{label} (copy)', { label: titleOf(component) }) })}
                >
                  {t('Duplicate')}
                </Btn>
                <Btn onClick={() => setRemoveUid(uid)} title={t('Delete')}>
                  {t('Delete')}
                </Btn>
              </div>
            );
          })}
          {/* Zone de dépôt en fin de liste. */}
          <div
            style={{ ...styles.muted, padding: '8px', border: '1px dashed #cbd2d9', borderRadius: '6px', ...(over === list.length ? styles.dropTarget : {}) }}
            onDragOver={overRow(list.length)}
            onDrop={dropOn(list.length)}
            onDragEnd={resetDrag}
          >
            {t('Drop here to add at the end')}
          </div>
        </div>

        {removeUid && impact ? (
          <div style={{ ...styles.section, borderColor: '#b42318' }} role="alert">
            <div style={styles.error}>{t('Delete this field?')}</div>
            {impact.simple.length > 0 ? (
              <div style={styles.muted}>
                {t('Its display conditions will be removed from: {fields}', { fields: impact.simple.map(titleOf).join(', ') })}
              </div>
            ) : null}
            {impact.locked.length > 0 ? (
              <div style={styles.error}>
                {t('Warning: code or advanced rules depend on it and will break: {fields}. Modify them in Trameforms first.', {
                  fields: impact.locked.map(titleOf).join(', '),
                })}
              </div>
            ) : null}
            <div style={styles.row}>
              <Btn
                primary
                onClick={() => {
                  dispatch({ type: 'remove', uid: removeUid });
                  setRemoveUid(null);
                }}
              >
                {t('Confirm delete')}
              </Btn>
              <Btn onClick={() => setRemoveUid(null)}>{t('Cancel')}</Btn>
            </div>
          </div>
        ) : null}
      </Section>

      {/* Panneau de réglages du champ sélectionné. */}
      {selected && selectedUid && selectedCapabilities ? (
        <Section labelledBy="trameforms-settings-title">
          <h3 id="trameforms-settings-title" style={styles.subtitle}>
            {t('Settings: {field}', { field: selectedWidget?.label ?? titleOf(selected) })}
          </h3>
          {selectedKind === null ? (
            <div style={styles.muted}>
              {t('This component is not editable here: it is kept exactly as is. Modify it in the Trameforms admin.')}
            </div>
          ) : (
            <div style={styles.column}>
              {selectedCapabilities.label ? (
                <label style={styles.column}>
                  <span style={styles.muted}>{t('Label')}</span>
                  <input
                    style={styles.input}
                    value={typeof selected.label === 'string' ? selected.label : ''}
                    onChange={(event) => dispatch({ type: 'label', uid: selectedUid, label: event.target.value })}
                  />
                </label>
              ) : null}
              {selectedKind === LIBRARY_TYPE ? (
                <label style={styles.row}>
                  <input
                    type="checkbox"
                    checked={selected.hideLabel === true}
                    onChange={(event) => patch(selectedUid, (component) => ({ ...component, hideLabel: event.target.checked }), 'hideLabel')}
                  />
                  <span>{t('Hide the label on the public page')}</span>
                </label>
              ) : null}
              {selectedCapabilities.content ? (
                <label style={styles.column}>
                  <span style={styles.muted}>{t('Text')}</span>
                  <textarea
                    style={{ ...styles.input, minHeight: '60px', width: '100%' }}
                    value={contentText(selected) ?? ''}
                    onChange={(event) => patch(selectedUid, (component) => withContentText(component, event.target.value), 'content')}
                  />
                </label>
              ) : null}
              {selectedCapabilities.help ? (
                <label style={styles.column}>
                  <span style={styles.muted}>{t('Help text')}</span>
                  <input
                    style={styles.input}
                    value={typeof selected.description === 'string' ? selected.description : ''}
                    onChange={(event) => patch(selectedUid, (component) => ({ ...component, description: event.target.value }), 'help')}
                  />
                </label>
              ) : null}
              {selectedCapabilities.placeholder ? (
                <label style={styles.column}>
                  <span style={styles.muted}>{t('Placeholder')}</span>
                  <input
                    style={styles.input}
                    value={typeof selected.placeholder === 'string' ? selected.placeholder : ''}
                    onChange={(event) => patch(selectedUid, (component) => ({ ...component, placeholder: event.target.value }), 'placeholder')}
                  />
                </label>
              ) : null}
              {selectedCapabilities.required ? (
                <label style={styles.row}>
                  <input
                    type="checkbox"
                    checked={selected.validate?.required === true}
                    onChange={(event) => patch(selectedUid, (component) => withRequired(component, event.target.checked), 'required')}
                  />
                  <span>{t('Required field')}</span>
                </label>
              ) : null}

              {selectedKind === LIBRARY_TYPE ? (
                <WidgetSettings
                  key={selectedUid}
                  t={t}
                  component={selected}
                  widget={selectedWidget}
                  read={widgetOffer !== null}
                  onPatch={(change, tag) => patch(selectedUid, change, tag)}
                />
              ) : null}

              {selectedCapabilities.options ? (
                <OptionsEditor
                  t={t}
                  state={state}
                  uid={selectedUid}
                  component={selected}
                  newOption={newOption}
                  setNewOption={setNewOption}
                  patch={patch}
                  dispatch={dispatch}
                />
              ) : null}

              {selectedCapabilities.condition ? <ConditionEditor t={t} state={state} uid={selectedUid} component={selected} patch={patch} /> : null}

              {hasAdvancedSettings(selected) ? (
                <div style={styles.muted}>
                  {t('This field has advanced settings (code, logic): they are kept as is. Modify them in the Trameforms admin.')}
                </div>
              ) : null}
            </div>
          )}
        </Section>
      ) : null}

      {/* Enregistrement et publication confirmée. */}
      <Section labelledBy="trameforms-save-title">
        <h3 id="trameforms-save-title" style={styles.subtitle}>
          {t('Save and publish')}
        </h3>
        {!canBeSubmitted(state.schema) ? (
          <div style={styles.error}>{t('The form has no send button: add one from the palette (Content group).')}</div>
        ) : null}
        <div style={styles.row}>
          <Btn primary disabled={busy || !dirty} onClick={() => void save()}>
            {t('Save draft')}
          </Btn>
          <Btn
            disabled={busy || (!dirty && !detail.draft)}
            onClick={() => setPublishConfirm(true)}
            title={dirty ? t('Your unsaved changes will be saved first.') : detail.draft ? t('Publish') : t('Save the draft first')}
          >
            {t('Publish')}
          </Btn>
        </div>
        {publishConfirm ? (
          <div style={{ ...styles.section, borderColor: '#1f2933' }} role="alert">
            <div>{t('Publish “{title}”? The public form will change immediately.', { title: detail.title })}</div>
            {dirty ? <div style={styles.muted}>{t('Your unsaved changes will be saved first.')}</div> : null}
            <div style={styles.row}>
              <Btn
                primary
                disabled={busy}
                onClick={() => {
                  setPublishConfirm(false);
                  void publish();
                }}
              >
                {t('Confirm publication')}
              </Btn>
              <Btn onClick={() => setPublishConfirm(false)}>{t('Cancel')}</Btn>
            </div>
          </div>
        ) : null}
      </Section>
    </div>
  );
}

// --- Éditeur d'options d'un champ à choix --------------------------------------------------------

function OptionsEditor({
  t,
  state,
  uid,
  component,
  newOption,
  setNewOption,
  patch,
  dispatch,
}: {
  t: Translate;
  state: EditorState;
  uid: string;
  component: Component;
  newOption: string;
  setNewOption: (value: string) => void;
  patch: (uid: string, fn: (component: Component) => Component, tag?: string) => void;
  dispatch: (action: Parameters<typeof editorReducer>[1]) => void;
}) {
  const options = optionsOf(component) ?? [];
  return (
    <div style={styles.column}>
      <span style={styles.muted}>{t('Options')}</span>
      {options.map((option, index) => {
        const impact = optionRemovalImpact(state, uid, index);
        return (
          <div key={index} style={styles.row}>
            <input
              style={styles.smallInput}
              value={option.label}
              aria-label={t('Option {n}', { n: index + 1 })}
              onChange={(event) => dispatch({ type: 'optionLabel', uid, index, label: event.target.value })}
            />
            <Btn disabled={index === 0} onClick={() => dispatch({ type: 'moveOption', uid, index, delta: -1 })} title={t('Move up')}>
              {t('Up')}
            </Btn>
            <Btn disabled={index === options.length - 1} onClick={() => dispatch({ type: 'moveOption', uid, index, delta: 1 })} title={t('Move down')}>
              {t('Down')}
            </Btn>
            <Btn
              title={impact.locked.length > 0 ? t('Code depends on this option: it will break') : t('Delete')}
              onClick={() => dispatch({ type: 'removeOption', uid, index })}
            >
              {t('Delete')}
            </Btn>
          </div>
        );
      })}
      <div style={styles.row}>
        <input
          style={styles.smallInput}
          value={newOption}
          placeholder={t('New option')}
          aria-label={t('New option')}
          onChange={(event) => setNewOption(event.target.value)}
        />
        <Btn
          disabled={newOption.trim() === ''}
          onClick={() => {
            dispatch({ type: 'addOption', uid, label: newOption.trim() });
            setNewOption('');
          }}
        >
          {t('Add option')}
        </Btn>
      </div>
    </div>
  );
}

// --- Éditeur de condition simple ------------------------------------------------------------------

function ConditionEditor({
  t,
  state,
  uid,
  component,
  patch,
}: {
  t: Translate;
  state: EditorState;
  uid: string;
  component: Component;
  patch: (uid: string, fn: (component: Component) => Component, tag?: string) => void;
}) {
  const condition = readCondition(component);
  if (condition.kind === 'advanced') {
    return <div style={styles.muted}>{t('This field has an advanced display condition (code, several rules): kept as is. Modify it in the Trameforms admin.')}</div>;
  }
  const sources = conditionSources(state.schema, component).filter((source) => source.key !== component.key);
  const current = condition.kind === 'simple' ? condition.condition : null;
  return (
    <div style={styles.column}>
      <span style={styles.muted}>{t('Display condition')}</span>
      {current === null ? (
        <select
          style={styles.select}
          value=""
          aria-label={t('Display condition')}
          onChange={(event) => {
            const when = event.target.value;
            if (when) patch(uid, (c) => writeCondition(c, { when, eq: '', negate: false }), 'condition');
          }}
        >
          <option value="">{t('Always shown')}</option>
          {sources.map((source) => (
            <option key={source.key} value={source.key}>
              {t('Show if {field}…', { field: titleOf(source) })}
            </option>
          ))}
        </select>
      ) : (
        <div style={styles.row}>
          <select
            style={styles.select}
            value={current.when}
            aria-label={t('Condition field')}
            onChange={(event) => patch(uid, (c) => writeCondition(c, { ...current, when: event.target.value }), 'condition')}
          >
            {sources.map((source) => (
              <option key={source.key} value={source.key}>
                {titleOf(source)}
              </option>
            ))}
          </select>
          <select
            style={styles.select}
            value={current.negate ? 'neq' : 'eq'}
            aria-label={t('Condition operator')}
            onChange={(event) => patch(uid, (c) => writeCondition(c, { ...current, negate: event.target.value === 'neq' }), 'condition')}
          >
            <option value="eq">{t('equals')}</option>
            <option value="neq">{t('does not equal')}</option>
          </select>
          <input
            style={styles.smallInput}
            value={current.eq}
            aria-label={t('Condition value')}
            placeholder={t('Value')}
            onChange={(event) => patch(uid, (c) => writeCondition(c, { ...current, eq: event.target.value }), 'condition')}
          />
          <Btn onClick={() => patch(uid, (c) => writeCondition(c, null), 'condition')}>{t('Remove condition')}</Btn>
        </div>
      )}
    </div>
  );
}
