import React from 'react';
import { confirmAction } from '@timon/ui';
import { createPortal } from 'react-dom';
import { callApi, formPath, t } from '../i18n.js';
import {
  canBeSubmitted, currentList, editableComponents, editorReducer, EMPTY_SCHEMA, initEditor, isDirty, newUid, pagesOf,
  optionRemovalImpact, removalImpact, selectedComponent,
} from '../model/editor.js';
import { createField, kindOf } from '../model/fields.js';
import { isExhausted, readLibrary, widgetOf, widgetOfKind } from '../model/library.js';
import { hasAdvancedSettings } from '../model/schema.js';
import { Canvas } from './Canvas.jsx';
import { Icon, WidgetIcon } from './icons.jsx';
import { listNames, nameOf } from './labels.js';
import { Notice } from './Notice.jsx';
import { Palette } from './Palette.jsx';
import { Preview } from './Preview.jsx';
import { Settings } from './Settings.jsx';
import { useFieldDrag } from './useFieldDrag.js';

/** @typedef {{ slug: string, title: string, status: string, draftId: string | null, publicUrl: string | null }} FormMeta */

/**
 * Work left in an editor which closed without asking (back button, command
 * palette…), per form: found again when the form is reopened. In memory only.
 * @type {Map<string, { state: import('../model/editor.js').EditorState, meta: FormMeta }>}
 */
const unsaved = new Map();
export const forgetUnsaved = () => unsaved.clear();

/** Public address of a form, only when it really is on the configured instance. */
export function publicUrl(instanceUrl, path) {
  if (typeof path !== 'string' || !URL.canParse(path, instanceUrl)) return null;
  const url = new URL(path, instanceUrl);
  return url.origin === new URL(instanceUrl).origin ? url.href : null;
}

/** Refusals which mean the form changed elsewhere since it was opened. */
const OUTDATED = new Set(['stale_draft', 'draft_id_required', 'no_draft']);

const isTyping = (target) => target instanceof HTMLElement && target.matches('input:not([type="checkbox"]):not([type="radio"]), textarea');

/** Ask before leaving with unsaved changes: closing the tab, or following a link of Timon. */
function useLeaveGuard(dirty, confirmLeave, navigate) {
  const latest = React.useRef({ confirmLeave, navigate });
  latest.current = { confirmLeave, navigate };
  React.useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event) => event.preventDefault();
    const onClick = (/** @type {MouseEvent} */ event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank') return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      void latest.current.confirmLeave().then((leave) => {
        if (leave) latest.current.navigate(url.pathname + url.search + url.hash);
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}

/**
 * Loads a form, then hands it to the editor.
 * @param {{
 *   ctx: import('@timon-ai/sdk').ClientContext,
 *   slug: string,
 *   instanceUrl: string,
 *   onClose: () => void,
 * }} props
 */
export function EditorView({ ctx, slug, instanceUrl, onClose }) {
  const [kept] = React.useState(() => unsaved.get(slug));
  const [opened, setOpened] = React.useState(kept ? { ...kept, restored: true, notice: '' } : null);
  const [failure, setFailure] = React.useState(/** @type {string | null} */ (null));
  const [attempt, setAttempt] = React.useState(0);

  const load = React.useCallback(
    async (notice = '') => {
      setFailure(null);
      const result = await callApi(ctx, formPath(slug, '/draft'));
      if (result.failure) {
        setFailure(result.failure.message);
        return false;
      }
      const { data } = result;
      // No open draft: start from the published version, saving opens a draft.
      const state = initEditor(data.draft?.schema ?? data.published?.schema ?? EMPTY_SCHEMA);
      const meta = {
        slug,
        title: data.title ?? slug,
        status: data.status,
        draftId: data.draft?.id ?? null,
        publicUrl: publicUrl(instanceUrl, data.publicPath),
      };
      setOpened({ state, meta, restored: false, notice });
      setAttempt((n) => n + 1);
      return true;
    },
    [ctx, slug, instanceUrl],
  );

  React.useEffect(() => {
    if (!kept) void load();
  }, [load, kept]);

  if (!opened) {
    return (
      <div className="tfx-wrap">
        <div><button type="button" className="tfx-btn" onClick={onClose}><Icon name="back" />{t('page.backToForms')}</button></div>
        {failure ? (
          <Notice kind="error" text={failure}>
            <button type="button" className="tfx-btn" onClick={() => void load()}>{t('page.retry')}</button>
          </Notice>
        ) : (
          <p role="status">{t('editor.loading')}</p>
        )}
      </div>
    );
  }
  return (
    <Editor
      key={attempt}
      ctx={ctx}
      instanceUrl={instanceUrl}
      initial={opened.state}
      meta={opened.meta}
      restored={opened.restored}
      initialNotice={opened.notice}
      loadFailure={failure}
      onReload={load}
      onClose={onClose}
    />
  );
}

function Editor({ ctx, instanceUrl, initial, meta, restored, initialNotice, loadFailure, onReload, onClose }) {
  const [state, dispatch] = React.useReducer(editorReducer, initial);
  const [draftId, setDraftId] = React.useState(meta.draftId);
  const [busy, setBusy] = React.useState(/** @type {'saving' | 'publishing' | null} */ (null));
  const [failure, setFailure] = React.useState(/** @type {import('../i18n.js').Failure | null} */ (null));
  const [notice, setNotice] = React.useState(initialNotice);
  const [mode, setMode] = React.useState('edit');
  const [announcement, setAnnouncement] = React.useState('');
  // Extra modules of this instance and widgets of its library. An older Trameforms
  // has no such list, or a list without library: none is shown.
  const [offer, setOffer] = React.useState(/** @type {{ types: string[], library: import('../model/library.js').LibraryWidget[] } | null} */ (null));
  React.useEffect(() => {
    let active = true;
    void callApi(ctx, 'widgets').then((result) => {
      if (active && Array.isArray(result.data)) setOffer({ types: result.data.map((widget) => widget?.type), library: readLibrary(result.data) });
    });
    return () => {
      active = false;
    };
  }, [ctx]);
  const library = offer?.library ?? [];
  const zoneRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusAfter = React.useRef(/** @type {{ uid: string, control: string } | null} */ (null));

  const list = currentList(state);
  const uids = state.uids[state.page] ?? [];
  const pages = pagesOf(state.schema);
  const dirty = isDirty(state);
  const findByKey = (key) => [...editableComponents(state.schema)].find((component) => component?.key === key);

  // --- Unsaved work ---

  const latest = React.useRef({ state, meta, draftId });
  latest.current = { state, meta, draftId };
  const abandoned = React.useRef(false);
  React.useEffect(() => {
    abandoned.current = false;
    unsaved.delete(meta.slug);
    return () => {
      const { state: last, draftId: lastDraft } = latest.current;
      if (isDirty(last) && !abandoned.current) unsaved.set(meta.slug, { state: last, meta: { ...meta, draftId: lastDraft } });
    };
  }, [meta]);

  const confirmLeave = async () => {
    if (!isDirty(latest.current.state)) return true;
    const leave = await confirmAction({
      title: t('editor.leaveTitle'),
      description: t('editor.leaveHint', { title: meta.title }),
      confirmLabel: t('editor.leaveConfirm'),
      cancelLabel: t('editor.stay'),
      destructive: true,
    });
    abandoned.current = leave;
    return leave;
  };
  useLeaveGuard(dirty, confirmLeave, ctx.navigate);

  const discard = async () => {
    const yes = await confirmAction({
      title: t('editor.discardTitle'),
      description: t('editor.discardHint'),
      confirmLabel: t('editor.discard'),
      cancelLabel: t('editor.stay'),
      destructive: true,
    });
    if (!yes) return;
    // Still there if the form could not be read again.
    abandoned.current = true;
    abandoned.current = await onReload();
  };

  // --- Save and publish ---

  /** @returns {Promise<string | null>} The id of the saved draft, or null when it failed. */
  const saveDraft = async () => {
    const sent = latest.current.state.schema;
    const result = await callApi(ctx, formPath(meta.slug, '/draft'), 'PUT', { schema: sent, ...(draftId ? { draftId } : {}) });
    if (result.failure) {
      setFailure(result.failure);
      return null;
    }
    const { draft } = result.data;
    dispatch({ type: 'saved', sent, stored: draft?.schema });
    setDraftId(draft?.id ?? null);
    return draft?.id ?? null;
  };

  const save = async () => {
    if (busy || !isDirty(latest.current.state)) return;
    setBusy('saving');
    setFailure(null);
    setNotice('');
    if (await saveDraft()) setNotice(t('editor.saved'));
    setBusy(null);
  };

  const publish = async () => {
    if (busy) return;
    const hints = [
      t(meta.status === 'published' ? 'editor.publishHintUpdate' : 'editor.publishHint'),
      ...(dirty ? [t('editor.publishHintSave')] : []),
      ...(canBeSubmitted(state.schema) ? [] : [t('editor.publishHintNoSubmit')]),
    ];
    const yes = await confirmAction({
      title: t('editor.publishTitle', { title: meta.title }),
      description: hints.join(' '),
      confirmLabel: t('editor.publishConfirm'),
    });
    if (!yes) return;
    setBusy('publishing');
    setFailure(null);
    setNotice('');
    const id = isDirty(latest.current.state) || !draftId ? await saveDraft() : draftId;
    if (id) {
      const result = await callApi(ctx, formPath(meta.slug, '/publish'), 'POST', { draftId: id });
      if (result.failure) setFailure(result.failure);
      else await onReload(t('editor.published', { title: meta.title }));
    }
    setBusy(null);
  };

  // --- Fields ---

  const add = (kind, index = undefined) => {
    const widget = widgetOfKind(kind, library);
    if (widget && isExhausted(widget, state.schema)) {
      setAnnouncement(t('canvas.once', { field: widget.label }));
      return;
    }
    const uid = newUid();
    const action = /** @type {const} */ ({ type: 'add', component: createField(kind, t, library), uid, index });
    const next = editorReducer(state, action);
    dispatch(action);
    const position = (next.uids[next.page] ?? []).indexOf(uid) + 1;
    const field = widget?.label ?? t(`fields.${kind}`);
    setAnnouncement(t('announce.added', { field, position: String(position), total: String(currentList(next).length) }));
  };

  const announceMove = (uid, next) => {
    const after = next.uids[next.page] ?? [];
    setAnnouncement(
      t('announce.moved', {
        field: nameOf(currentList(next)[after.indexOf(uid)]),
        position: String(after.indexOf(uid) + 1),
        total: String(after.length),
      }),
    );
  };

  const move = (uid, delta, control) => {
    const action = /** @type {const} */ ({ type: 'moveBy', uid, delta });
    const next = editorReducer(state, action);
    if (next === state) return;
    focusAfter.current = { uid, control };
    dispatch(action);
    announceMove(uid, next);
  };

  const duplicate = (uid) => {
    const component = list[uids.indexOf(uid)];
    const copy = newUid();
    focusAfter.current = { uid: copy, control: 'name' };
    dispatch({ type: 'duplicate', uid, newUid: copy, label: t('defaults.copy', { label: nameOf(component) }) });
    setAnnouncement(t('announce.duplicated', { field: nameOf(component) }));
  };

  /**
   * Whether a field or an option can be deleted: refused when something this
   * editor cannot fix depends on it, asked when other fields change with it.
   */
  const allowRemoval = async (field, { simple, locked }, irreplaceable = false) => {
    if (locked.length > 0) {
      await confirmAction({
        title: t('canvas.removeLockedTitle', { field }),
        description: t('canvas.removeLocked', { fields: listNames(locked) }),
        confirmLabel: t('canvas.understood'),
      });
      return false;
    }
    if (simple.length === 0 && !irreplaceable) return true;
    return confirmAction({
      title: t('canvas.removeTitle', { field }),
      description: [
        ...(simple.length > 0 ? [t('canvas.removeDependents', { fields: listNames(simple) })] : []),
        ...(irreplaceable ? [t('canvas.removeAdvanced')] : []),
      ].join(' '),
      confirmLabel: t('canvas.removeConfirm'),
      destructive: true,
    });
  };

  const removeOption = async (uid, index, label) => {
    if (await allowRemoval(label, optionRemovalImpact(state, uid, index))) dispatch({ type: 'removeOption', uid, index });
  };

  const remove = async (uid) => {
    const component = list[uids.indexOf(uid)];
    const field = nameOf(component);
    const irreplaceable = kindOf(component) === null || hasAdvancedSettings(component);
    if (!(await allowRemoval(field, removalImpact(state, uid), irreplaceable))) return;
    const at = uids.indexOf(uid);
    const neighbour = uids[at + 1] ?? uids[at - 1];
    if (neighbour) focusAfter.current = { uid: neighbour, control: 'name' };
    dispatch({ type: 'remove', uid });
    setAnnouncement(t('announce.removed', { field }));
  };

  // Moving a field in the page makes the browser drop the focus: give it back.
  React.useLayoutEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const item = zoneRef.current?.querySelector(`[data-tfx-uid="${target.uid}"] [data-control="${target.control}"]`);
    if (item instanceof HTMLElement) item.focus();
  }, [state]);

  const { drag, start, endsDrag } = useFieldDrag({
    zoneRef,
    onDrop: (source, index) => {
      if ('kind' in source) {
        add(source.kind, index);
        return;
      }
      const action = /** @type {const} */ ({ type: 'move', uid: source.uid, before: index });
      const next = editorReducer(state, action);
      if (next === state) return;
      dispatch(action);
      announceMove(source.uid, next);
    },
  });

  const source = drag?.source;
  const draggedWidget = !source ? undefined : 'kind' in source ? widgetOfKind(source.kind, library) : widgetOf(list[uids.indexOf(source.uid)], library);

  const undo = () => {
    dispatch({ type: 'undo' });
    setAnnouncement(t('announce.undone'));
  };
  const redo = () => {
    dispatch({ type: 'redo' });
    setAnnouncement(t('announce.redone'));
  };

  const onKeyDown = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      void save();
    } else if (mode === 'edit' && !isTyping(event.target) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    }
  };

  const canPublish = dirty || draftId !== null;
  const status = dirty ? 'stateDirty' : draftId ? 'stateSaved' : meta.status === 'published' ? 'stateOnline' : 'stateNew';
  const adminLink = (
    <div>
      <a className="tfx-btn" href={`${instanceUrl}/admin`} target="_blank" rel="noopener noreferrer">{t('editor.openTrameforms')}</a>
    </div>
  );
  const editable = pages.length > 0;

  return (
    <div className="tfx-editor" onKeyDown={onKeyDown} inert={busy === 'publishing'}>
      <header className="tfx-bar">
        <button
          type="button"
          className="tfx-icon-btn"
          aria-label={t('page.backToForms')}
          title={t('page.backToForms')}
          onClick={() => void confirmLeave().then((leave) => leave && onClose())}
        >
          <Icon name="back" size={18} />
        </button>
        <div className="tfx-bar-title">
          <h1 title={meta.title}>{meta.title}</h1>
          <p className="tfx-muted tfx-small" role="status">{t(`editor.${status}`)}</p>
        </div>
        <div className="tfx-switch" role="group" aria-label={t('editor.modes')}>
          <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>{t('editor.modeEdit')}</button>
          <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>{t('editor.modePreview')}</button>
        </div>
        <div>
          <button type="button" className="tfx-icon-btn" aria-label={t('editor.undo')} title={t('editor.undo')} disabled={mode !== 'edit' || state.past.length === 0} onClick={undo}><Icon name="undo" size={18} /></button>
          <button type="button" className="tfx-icon-btn" aria-label={t('editor.redo')} title={t('editor.redo')} disabled={mode !== 'edit' || state.future.length === 0} onClick={redo}><Icon name="redo" size={18} /></button>
        </div>
        <div className="tfx-actions">
          <button type="button" className="tfx-btn" disabled={!dirty || busy !== null} onClick={() => void save()}>
            {t(busy === 'saving' ? 'editor.saving' : 'editor.save')}
          </button>
          <button type="button" className="tfx-btn tfx-btn-main" disabled={!canPublish || busy !== null} onClick={() => void publish()}>
            {t(busy === 'publishing' ? 'editor.publishing' : 'editor.publish')}
          </button>
        </div>
      </header>

      <div className="tfx-stack">
        {failure || loadFailure ? (
          <Notice kind="error" text={failure?.message ?? loadFailure}>
            {dirty ? (
              <button type="button" className="tfx-btn" onClick={() => void discard()}>{t('editor.discard')}</button>
            ) : loadFailure || OUTDATED.has(failure?.code) ? (
              <button type="button" className="tfx-btn" onClick={() => void onReload()}>{t('editor.reload')}</button>
            ) : null}
          </Notice>
        ) : null}
        {restored && dirty ? (
          <Notice text={t('editor.restored')}>
            <button type="button" className="tfx-btn" onClick={() => void discard()}>{t('editor.discard')}</button>
          </Notice>
        ) : null}
        {notice && !dirty ? (
          <Notice kind="done" text={notice}>
            {meta.publicUrl && !draftId ? (
              <a className="tfx-btn" href={meta.publicUrl} target="_blank" rel="noopener noreferrer">{t('page.openPublicPage')}</a>
            ) : null}
          </Notice>
        ) : null}
        {state.schema.display === 'wizard' && editable && mode === 'edit' ? (
          <>
            <nav className="tfx-steps" aria-label={t('editor.steps')}>
              {pages.map((page, i) => (
                <button key={page.index} type="button" className="tfx-btn" aria-current={i === state.page ? 'step' : undefined} onClick={() => dispatch({ type: 'page', page: i })}>
                  {page.title || t('editor.step', { n: String(i + 1) })}
                </button>
              ))}
            </nav>
            {pages.length < (state.schema.components?.length ?? 0) ? <p className="tfx-muted tfx-small">{t('editor.outsideSteps')}</p> : null}
          </>
        ) : null}
        {editable ? null : <Notice text={t('editor.noSteps')}>{adminLink}</Notice>}
      </div>

      {mode === 'preview' ? (
        <Preview schema={state.schema} title={meta.title} library={library} />
      ) : editable ? (
        <div className="tfx-cols">
          <div className="tfx-side">
            <Palette
              available={offer?.types ?? []}
              library={library}
              schema={state.schema}
              hideSubmit={canBeSubmitted(state.schema)}
              onAdd={(kind) => add(kind)}
              onDragStart={start}
              endsDrag={endsDrag}
            />
          </div>
          <Canvas
            list={list}
            library={offer?.library ?? null}
            uids={uids}
            selected={state.selected}
            drag={drag}
            zoneRef={zoneRef}
            findByKey={findByKey}
            onSelect={(uid) => dispatch({ type: 'select', uid })}
            onMove={move}
            onDuplicate={duplicate}
            onRemove={(uid) => void remove(uid)}
            onDragStart={start}
          />
          <div className="tfx-side tfx-side-settings">
            <Settings component={selectedComponent(state)} uid={state.selected} schema={state.schema} library={offer?.library ?? null} dispatch={dispatch} onRemoveOption={removeOption} adminLink={adminLink} />
          </div>
        </div>
      ) : null}

      <div className="tfx-sr" role="status" aria-live="polite">{announcement}</div>
      {drag
        ? createPortal(
            <div className="tfx tfx-ghost" style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 10}px)` }} aria-hidden="true">
              {draggedWidget ? <WidgetIcon widget={draggedWidget} /> : <Icon name={'kind' in drag.source ? drag.source.kind : 'form'} />}
              <span>{drag.label}</span>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
