import React from 'react';
import { t } from '../i18n.js';
import { conditionSources, withRequired } from '../model/editor.js';
import { capabilities, contentText, kindOf, optionsOf, withContentText } from '../model/fields.js';
import { LIBRARY_TYPE, widgetOf } from '../model/library.js';
import { hasAdvancedSettings, isRecord, readCondition, textOf, writeCondition } from '../model/schema.js';
import { Field, Info } from './Field.jsx';
import { Icon } from './icons.jsx';
import { nameOf, typeLabel } from './labels.js';
import { WidgetSettings } from './WidgetSettings.jsx';

/** @typedef {import('../model/schema.js').Component} Component */

function Options({ component, uid, dispatch, onRemove }) {
  const options = optionsOf(component);
  const listRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusLast = React.useRef(false);
  React.useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    const inputs = listRef.current?.querySelectorAll('input');
    const last = inputs?.[inputs.length - 1];
    last?.focus();
    last?.select();
  });
  if (options === null) return <Info>{t('settings.optionsLocked')}</Info>;
  const add = () => {
    focusLast.current = true;
    dispatch({ type: 'addOption', uid, label: t('defaults.option', { n: String(options.length + 1) }) });
  };
  return (
    <>
      <div ref={listRef} style={{ display: 'grid', gap: 6 }}>
        {options.map((option, i) => {
          const n = String(i + 1);
          return (
            <div key={i} className="tfx-option">
              <input
                className="tfx-input"
                aria-label={t('settings.option', { n })}
                value={option.label}
                onChange={(event) => dispatch({ type: 'optionLabel', uid, index: i, label: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  add();
                }}
              />
              <button type="button" className="tfx-icon-btn" aria-label={t('settings.optionUp', { n })} disabled={i === 0} onClick={() => dispatch({ type: 'moveOption', uid, index: i, delta: -1 })}>
                <Icon name="up" size={14} />
              </button>
              <button type="button" className="tfx-icon-btn" aria-label={t('settings.optionDown', { n })} disabled={i === options.length - 1} onClick={() => dispatch({ type: 'moveOption', uid, index: i, delta: 1 })}>
                <Icon name="down" size={14} />
              </button>
              <button type="button" className="tfx-icon-btn" aria-label={t('settings.optionRemove', { n })} disabled={options.length === 1} onClick={() => void onRemove(uid, i, option.label || t('settings.option', { n }))}>
                <Icon name="close" size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <div>
        <button type="button" className="tfx-btn" onClick={add}><Icon name="plus" size={14} />{t('settings.optionAdd')}</button>
      </div>
    </>
  );
}

/** First answer proposed when a condition is based on a field. */
const firstAnswer = (source) =>
  kindOf(source) === 'checkbox' ? 'true' : String(optionsOf(source)?.[0]?.value ?? '');

function ConditionEditor({ component, schema, patch }) {
  const state = readCondition(component);
  if (state.kind === 'advanced') return <Info>{t('settings.conditionLocked')}</Info>;
  const sources = conditionSources(schema, component);
  const condition = state.kind === 'simple' ? state.condition : null;
  if (condition === null && sources.length === 0) return <p className="tfx-muted tfx-small">{t('settings.conditionNoSource')}</p>;

  const source = condition ? sources.find((item) => item.key === condition.when) : undefined;
  const sourceKind = source ? kindOf(source) : null;
  const options = source ? optionsOf(source) : null;
  const write = (next, tag) => patch((item) => writeCondition(item, next), tag);

  return (
    <>
      <Field label={t('settings.conditionSource')}>
        {(props) => (
          <select
            {...props}
            value={condition?.when ?? ''}
            onChange={(event) => {
              const next = sources.find((item) => item.key === event.target.value);
              write(next ? { when: next.key, eq: firstAnswer(next), negate: false } : null);
            }}
          >
            <option value="">{t('settings.conditionAlways')}</option>
            {condition && !source ? <option value={condition.when}>{t('settings.conditionMissing', { field: condition.when })}</option> : null}
            {sources.map((item) => <option key={item.key} value={item.key}>{t('settings.conditionWhen', { field: nameOf(item) })}</option>)}
          </select>
        )}
      </Field>
      {condition && source && sourceKind === 'checkbox' ? (
        <select
          className="tfx-input"
          aria-label={t('settings.conditionValue')}
          value={String((condition.eq === 'true') !== condition.negate)}
          onChange={(event) => write({ when: condition.when, eq: 'true', negate: event.target.value === 'false' })}
        >
          <option value="true">{t('settings.conditionChecked')}</option>
          <option value="false">{t('settings.conditionUnchecked')}</option>
        </select>
      ) : null}
      {condition && sourceKind !== 'checkbox' ? (
        <>
          <select
            className="tfx-input"
            aria-label={t('settings.conditionOperator')}
            value={String(condition.negate)}
            onChange={(event) => write({ ...condition, negate: event.target.value === 'true' })}
          >
            <option value="false">{t(sourceKind === 'selectboxes' ? 'settings.conditionHas' : 'settings.conditionIs')}</option>
            <option value="true">{t(sourceKind === 'selectboxes' ? 'settings.conditionHasNot' : 'settings.conditionIsNot')}</option>
          </select>
          {options ? (
            <select
              className="tfx-input"
              aria-label={t('settings.conditionValue')}
              value={condition.eq}
              onChange={(event) => write({ ...condition, eq: event.target.value })}
            >
              {options.some((option) => String(option.value) === condition.eq) ? null : <option value={condition.eq}>{condition.eq}</option>}
              {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
            </select>
          ) : (
            <input
              className="tfx-input"
              aria-label={t('settings.conditionValue')}
              placeholder={t('settings.conditionValue')}
              value={condition.eq}
              onChange={(event) => write({ ...condition, eq: event.target.value }, 'condition')}
            />
          )}
        </>
      ) : null}
    </>
  );
}

/**
 * Settings of the selected field.
 * @param {{
 *   component: Component | null,
 *   uid: string | null,
 *   schema: import('../model/schema.js').Schema,
 *   library: import('../model/library.js').LibraryWidget[] | null,
 *   dispatch: (action: import('../model/editor.js').EditorAction) => void,
 *   onRemoveOption: (uid: string, index: number, label: string) => Promise<void>,
 *   adminLink: import('react').ReactNode,
 * }} props `library`: null when the instance did not give its widgets.
 */
export function Settings({ component, uid, schema, library, dispatch, onRemoveOption, adminLink }) {
  if (!component || uid === null) {
    return (
      <section className="tfx-settings" aria-label={t('settings.title')}>
        <h2>{t('settings.none')}</h2>
        <p className="tfx-muted">{t('settings.noneHint')}</p>
      </section>
    );
  }
  const kind = kindOf(component);
  if (kind === null) {
    return (
      <section className="tfx-settings" aria-label={t('settings.title')}>
        <h2>{t('settings.lockedTitle')}</h2>
        <p>{t('settings.locked', { type: typeLabel(component) })}</p>
        {adminLink}
      </section>
    );
  }

  const can = capabilities(component);
  const patch = (change, tag = undefined) => dispatch({ type: 'patch', uid, patch: change, tag });
  const setText = (name) => (event) => {
    const { value } = event.target;
    patch((item) => ({ ...item, [name]: value }), name);
  };
  const isContent = kind === 'heading' || kind === 'paragraph';
  const rich = isContent ? !can.content : !can.label;
  const advanced = hasAdvancedSettings(component);
  const widget = widgetOf(component, library ?? []);

  return (
    <section className="tfx-settings" aria-label={t('settings.title')} key={uid}>
      <div>
        <h2>{widget?.label ?? typeLabel(component)}</h2>
      </div>
      {can.label ? (
        <Field label={t(kind === 'submit' ? 'settings.labelButton' : 'settings.label')}>
          {(props) => (
            <input
              {...props}
              data-control="label"
              value={textOf(component.label)}
              onChange={(event) => dispatch({ type: 'label', uid, label: event.target.value })}
            />
          )}
        </Field>
      ) : null}
      {can.content ? (
        <Field label={t('settings.content')} hint={kind === 'paragraph' ? t('settings.contentHint') : ''}>
          {(props) => {
            const control = {
              ...props,
              value: contentText(component) ?? '',
              onChange: (event) => {
                const { value } = event.target;
                patch((item) => withContentText(item, value), 'content');
              },
            };
            return kind === 'heading' ? <input {...control} /> : <textarea {...control} rows={5} />;
          }}
        </Field>
      ) : null}
      {rich ? <Info>{t('settings.rich')}</Info> : null}
      {kind === LIBRARY_TYPE ? (
        <label className="tfx-check">
          <input
            type="checkbox"
            checked={component.hideLabel === true}
            onChange={(event) => {
              const { checked } = event.target;
              patch((item) => ({ ...item, hideLabel: checked }));
            }}
          />
          {t('settings.hideLabel')}
        </label>
      ) : null}
      {can.required ? (
        <label className="tfx-check">
          <input
            type="checkbox"
            checked={isRecord(component.validate) && component.validate.required === true}
            onChange={(event) => {
              const { checked } = event.target;
              patch((item) => withRequired(item, checked));
            }}
          />
          {t('settings.required')}
        </label>
      ) : null}
      {can.help ? (
        <Field label={t('settings.help')} hint={t('settings.helpHint')}>
          {(props) => <input {...props} value={textOf(component.description)} onChange={setText('description')} />}
        </Field>
      ) : null}
      {can.placeholder ? (
        <Field label={t('settings.placeholder')}>
          {(props) => <input {...props} value={textOf(component.placeholder)} onChange={setText('placeholder')} />}
        </Field>
      ) : null}
      {kind === LIBRARY_TYPE ? <WidgetSettings component={component} widget={widget} read={library !== null} patch={patch} /> : null}
      {can.hasOptions ? (
        <div className="tfx-settings-group" role="group" aria-label={t('settings.options')}>
          <h3 className="tfx-legend">{t('settings.options')}</h3>
          <Options component={component} uid={uid} dispatch={dispatch} onRemove={onRemoveOption} />
        </div>
      ) : null}
      {can.condition ? (
        <div className="tfx-settings-group" role="group" aria-label={t('settings.condition')}>
          <h3 className="tfx-legend">{t('settings.condition')}</h3>
          <ConditionEditor component={component} schema={schema} patch={patch} />
        </div>
      ) : null}
      {advanced ? <Info>{t('settings.advanced')}</Info> : null}
      {advanced || rich ? adminLink : null}
    </section>
  );
}
