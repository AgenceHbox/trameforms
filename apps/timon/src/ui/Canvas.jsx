import React from 'react';
import { t } from '../i18n.js';
import { contentText, kindOf, optionsOf } from '../model/fields.js';
import { LIBRARY_TYPE, widgetOf } from '../model/library.js';
import { excerpt, hasAdvancedSettings, isRecord, textOf } from '../model/schema.js';
import { Grip, Icon, WidgetIcon } from './icons.jsx';
import { conditionLabel, containedNames, nameOf, typeLabel } from './labels.js';

const MOCK_OPTIONS = 4;

/**
 * Stands for a library widget, whose code never runs in Timon.
 * @param {{ widget: import('../model/library.js').LibraryWidget | undefined }} props
 */
export function WidgetThumbnail({ widget }) {
  return (
    <div className="tfx-mock-box tfx-mock-pad tfx-widget">
      <WidgetIcon widget={widget} size={22} />
      <span>
        <strong>{widget?.label ?? t('fields.widgetBibliotheque')}</strong>
        <small>{t('canvas.widgetPrompt')}</small>
      </span>
    </div>
  );
}

/** Drawing of the control respondents will see. Decorative: nothing in it reacts. */
function Mock({ component, widget }) {
  const kind = kindOf(component);
  const placeholder = textOf(component.placeholder);
  const options = optionsOf(component) ?? [];
  switch (kind) {
    case 'heading':
    case 'paragraph':
      return null;
    case 'submit':
      return <div><span className="tfx-mock-send">{nameOf(component)}</span></div>;
    case 'checkbox':
      return null;
    case 'textarea':
      return <div className="tfx-mock-box tfx-mock-area">{placeholder}</div>;
    case 'select':
      return (
        <div className="tfx-mock-box">
          <span>{options.map((option) => option.label).join(', ')}</span>
          <Icon name="down" size={14} />
        </div>
      );
    case 'radio':
    case 'selectboxes':
    case 'listeClassable':
      return (
        <div className="tfx-mock-choices">
          {options.slice(0, MOCK_OPTIONS).map((option, i) => (
            <div key={i}>
              {kind === 'listeClassable' ? <Icon name="listeClassable" size={14} /> : <span className="tfx-mock-mark" data-round={kind === 'radio'} />}
              {option.label}
            </div>
          ))}
          {options.length > MOCK_OPTIONS ? <div>{t('canvas.moreOptions', { count: String(options.length - MOCK_OPTIONS) })}</div> : null}
        </div>
      );
    case 'date':
      return (
        <div className="tfx-mock-row">
          {['day', 'month', 'year'].map((part) => <div key={part} className="tfx-mock-box">{t(`preview.${part}`)}</div>)}
        </div>
      );
    case LIBRARY_TYPE:
      return <WidgetThumbnail widget={widget} />;
    case 'file':
    case 'carte':
    case 'signatureDessin': {
      const prompt = { file: 'canvas.filePrompt', carte: 'canvas.mapPrompt', signatureDessin: 'canvas.signPrompt' }[kind];
      return (
        <div className="tfx-mock-box tfx-mock-pad">
          <Icon name={kind} />
          <span>{t(prompt)}</span>
        </div>
      );
    }
    default:
      return (
        <div className="tfx-mock-box">
          <span>{placeholder}</span>
          <Icon name={kind ?? 'form'} size={14} />
        </div>
      );
  }
}

function LockedBody({ component }) {
  const contained = containedNames(component);
  const text = excerpt(isRecord(component) ? component.content || component.html : '');
  return (
    <>
      <p className="tfx-muted tfx-small">
        {contained ? t('canvas.lockedContains', { fields: contained }) : text || typeLabel(component)}
      </p>
      <p className="tfx-tags">
        <span><Icon name="lock" size={13} />{t('canvas.locked')}</span>
      </p>
    </>
  );
}

function CardBody({ component, library, findByKey }) {
  const kind = kindOf(component);
  const widget = widgetOf(component, library ?? []);
  // Publishing would refuse this widget. Nothing is claimed when the list could not be read.
  const missing = kind === LIBRARY_TYPE && library !== null && !widget?.active;
  const rich = (kind === 'heading' || kind === 'paragraph') && contentText(component) === null;
  const condition = conditionLabel(component, findByKey);
  return (
    <>
      {textOf(component.description) && kind !== 'submit' ? <p className="tfx-muted tfx-small">{excerpt(component.description)}</p> : null}
      <div className="tfx-mock" aria-hidden="true"><Mock component={component} widget={widget} /></div>
      {missing || condition || rich || component.hidden === true || hasAdvancedSettings(component) ? (
        <p className="tfx-tags">
          {missing ? <span className="tfx-warn"><Icon name="alert" size={13} />{t(widget ? 'canvas.widgetDisabled' : 'canvas.widgetUnknown')}</span> : null}
          {condition ? <span><Icon name="eye" size={13} />{condition}</span> : null}
          {component.hidden === true ? <span><Icon name="eye" size={13} />{t('canvas.hidden')}</span> : null}
          {rich ? <span><Icon name="lock" size={13} />{t('canvas.locked')}</span> : null}
          {hasAdvancedSettings(component) ? <span><Icon name="lock" size={13} />{t('canvas.advanced')}</span> : null}
        </p>
      ) : null}
    </>
  );
}

/** Icon button which stays focusable when it has nothing to do (first or last field). */
function Tool({ control, icon, label, disabled = false, onClick }) {
  return (
    <button
      type="button"
      className="tfx-icon-btn"
      data-control={control}
      aria-label={label}
      title={label}
      aria-disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled) onClick();
      }}
    >
      <Icon name={icon} />
    </button>
  );
}

/**
 * The form being built: its fields, in order, as respondents will see them.
 * @param {{
 *   list: import('../model/schema.js').Component[],
 *   library: import('../model/library.js').LibraryWidget[] | null,
 *   uids: string[],
 *   selected: string | null,
 *   drag: import('./useFieldDrag.js').DragState | null,
 *   zoneRef: import('react').Ref<HTMLDivElement>,
 *   findByKey: (key: string) => import('../model/schema.js').Component | undefined,
 *   onSelect: (uid: string) => void,
 *   onMove: (uid: string, delta: -1 | 1, control: string) => void,
 *   onDuplicate: (uid: string) => void,
 *   onRemove: (uid: string) => void,
 *   onDragStart: (event: import('react').PointerEvent, source: { uid: string }, label: string) => void,
 * }} props
 */
export function Canvas({ list, library, uids, selected, drag, zoneRef, findByKey, onSelect, onMove, onDuplicate, onRemove, onDragStart }) {
  const movingAt = drag && 'uid' in drag.source ? uids.indexOf(drag.source.uid) : -1;
  // Dropping a field next to itself changes nothing: no mark then.
  const mark = drag && drag.index !== movingAt && !(movingAt !== -1 && drag.index === movingAt + 1) ? drag.index : null;

  return (
    <section className="tfx-canvas" aria-label={t('canvas.title')}>
      <div className="tfx-sheet" ref={zoneRef} data-dragging={Boolean(drag)} data-testid="tfx-canvas">
        <ol className="tfx-list">
          {list.map((component, i) => {
            const uid = uids[i];
            const kind = kindOf(component);
            const name = nameOf(component);
            const once = widgetOf(component, library ?? [])?.once === true;
            const required = isRecord(component) && isRecord(component.validate) && component.validate.required === true;
            return (
              <li
                key={uid}
                className="tfx-item"
                data-tfx-item=""
                data-tfx-uid={uid}
                data-moving={i === movingAt}
                data-drop={mark === i ? 'before' : mark === list.length && i === list.length - 1 ? 'after' : undefined}
                onKeyDown={(event) => {
                  if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                    event.preventDefault();
                    event.stopPropagation();
                    onMove(uid, event.key === 'ArrowUp' ? -1 : 1, 'name');
                  } else if (event.key === 'Delete') {
                    event.preventDefault();
                    onRemove(uid);
                  }
                }}
              >
                <div
                  className="tfx-card"
                  data-selected={uid === selected}
                  data-locked={kind === null}
                  onClick={() => onSelect(uid)}
                  onPointerDown={(event) => {
                    const target = /** @type {Element} */ (event.target);
                    if (target.closest('.tfx-tools')) return;
                    // A finger scrolls the page from the card; it drags from the grip.
                    if (event.pointerType === 'touch' && !target.closest('.tfx-grip')) return;
                    onDragStart(event, { uid }, name);
                  }}
                >
                  <span className="tfx-grip" title={t('canvas.drag', { field: name })}><Grip /></span>
                  <div className="tfx-card-body">
                    <button
                      type="button"
                      className="tfx-card-name"
                      data-control="name"
                      data-kind={kind ?? 'locked'}
                      aria-label={t('canvas.select', { field: name })}
                      aria-current={uid === selected ? 'true' : undefined}
                    >
                      {kind === 'checkbox' ? <span className="tfx-mock-mark" style={{ display: 'inline-block', marginRight: 8, verticalAlign: -2 }} /> : null}
                      {kind === 'paragraph' ? (contentText(component) ?? name) : kind === 'submit' ? typeLabel(component) : name}
                      {required ? <span className="tfx-required"> * <span className="tfx-sr">{t('canvas.required')}</span></span> : null}
                    </button>
                    {kind === null ? <LockedBody component={component} /> : <CardBody component={component} library={library} findByKey={findByKey} />}
                  </div>
                  <div className="tfx-tools">
                    <Tool control="up" icon="up" label={t('canvas.up', { field: name })} disabled={i === 0} onClick={() => onMove(uid, -1, 'up')} />
                    <Tool control="down" icon="down" label={t('canvas.down', { field: name })} disabled={i === list.length - 1} onClick={() => onMove(uid, 1, 'down')} />
                    {kind !== null && kind !== 'submit' ? (
                      <Tool control="copy" icon="copy" label={t(once ? 'canvas.once' : 'canvas.duplicate', { field: name })} disabled={once} onClick={() => onDuplicate(uid)} />
                    ) : null}
                    <Tool control="remove" icon="trash" label={t('canvas.remove', { field: name })} onClick={() => onRemove(uid)} />
                  </div>
                </div>
              </li>
            );
          })}
          {list.every((component) => kindOf(component) === 'submit') ? (
            <li className="tfx-empty" style={{ order: -1 }}>
              <strong>{t('canvas.empty')}</strong>
              <span className="tfx-muted">{t('canvas.emptyHint')}</span>
            </li>
          ) : null}
        </ol>
      </div>
      <p className="tfx-muted tfx-small">{t('canvas.keyboard')}</p>
    </section>
  );
}
