import React from 'react';
import { t } from '../i18n.js';
import { pagesOf } from '../model/editor.js';
import { contentText, kindOf, optionsOf } from '../model/fields.js';
import { LIBRARY_TYPE, widgetOf } from '../model/library.js';
import { conditionMet, excerpt, initialValues, isRecord, readCondition, textOf } from '../model/schema.js';
import { WidgetThumbnail } from './Canvas.jsx';
import { Icon } from './icons.jsx';
import { nameOf } from './labels.js';

/** @typedef {import('../model/schema.js').Component} Component */

const INPUT_TYPES = { email: 'email', phoneNumber: 'tel', number: 'number', currency: 'number', time: 'time', url: 'url', file: 'file' };

function Control({ component, id, value, onChange }) {
  const kind = kindOf(component);
  const placeholder = textOf(component.placeholder);
  const options = optionsOf(component) ?? [];
  const common = { id, className: 'tfx-input' };
  if (kind === 'textarea') return <textarea {...common} placeholder={placeholder} value={value ?? ''} onChange={(event) => onChange(event.target.value)} />;
  if (kind === 'select') {
    return (
      <select {...common} value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder || t('preview.selectEmpty')}</option>
        {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
      </select>
    );
  }
  if (kind === 'listeClassable') {
    return <ol className="tfx-preview-choices" id={id}>{options.map((option, i) => <li key={i} className="tfx-mock-box">{option.label}</li>)}</ol>;
  }
  if (kind === 'carte' || kind === 'signatureDessin') {
    return (
      <div id={id} className="tfx-mock-box tfx-mock-pad" style={{ minHeight: 120 }}>
        <Icon name={kind} />
        <span>{t(kind === 'carte' ? 'canvas.mapPrompt' : 'canvas.signPrompt')}</span>
      </div>
    );
  }
  if (kind === 'file') return <input {...common} type="file" />;
  return (
    <input {...common} type={INPUT_TYPES[kind ?? ''] ?? 'text'} placeholder={placeholder} value={value ?? ''} onChange={(event) => onChange(event.target.value)} />
  );
}

/** Fields made of several controls: one legend for the group. */
function Group({ component, name, value, onChange }) {
  const kind = kindOf(component);
  if (kind === 'date') {
    return (
      <div className="tfx-preview-date">
        {['day', 'month', 'year'].map((part) => <input key={part} className="tfx-input" inputMode="numeric" aria-label={t(`preview.${part}`)} placeholder={t(`preview.${part}`)} />)}
      </div>
    );
  }
  return (optionsOf(component) ?? []).map((option) => {
    const key = String(option.value);
    return (
      <label key={key} className="tfx-check">
        {kind === 'radio' ? (
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
        ) : (
          <input
            type="checkbox"
            checked={isRecord(value) && value[key] === true}
            onChange={(event) => onChange({ ...(isRecord(value) ? value : {}), [key]: event.target.checked })}
          />
        )}
        {option.label}
      </label>
    );
  });
}

function PreviewField({ component, library, value, onChange }) {
  const id = React.useId();
  const kind = kindOf(component);
  const name = nameOf(component);
  if (kind === null) return <p className="tfx-info"><Icon name="lock" />{t('preview.locked', { field: name })}</p>;
  if (kind === 'heading') return <h2>{name}</h2>;
  if (kind === 'paragraph') return <p className="tfx-preview-text">{contentText(component) ?? excerpt(component.html, 2000)}</p>;
  if (kind === 'submit') return <div><button type="button" className="tfx-btn tfx-btn-main">{name}</button></div>;

  const required = isRecord(component.validate) && component.validate.required === true;
  const label = <>{name}{required ? <span className="tfx-required"> * <span className="tfx-sr">{t('canvas.required')}</span></span> : null}</>;
  const help = textOf(component.description) ? <p className="tfx-muted tfx-small">{excerpt(component.description, 500)}</p> : null;
  if (kind === LIBRARY_TYPE) {
    return (
      <div className="tfx-field" role="group" aria-label={name}>
        {component.hideLabel === true ? null : <p className="tfx-legend">{label}</p>}
        <WidgetThumbnail widget={widgetOf(component, library)} />
        {help}
      </div>
    );
  }
  if (kind === 'checkbox') {
    return (
      <div className="tfx-field">
        <label className="tfx-check"><input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>
        {help}
      </div>
    );
  }
  if (kind === 'radio' || kind === 'selectboxes' || kind === 'date') {
    return (
      <fieldset className="tfx-preview-choices">
        <legend className="tfx-legend">{label}</legend>
        <Group component={component} name={id} value={value} onChange={onChange} />
        {help}
      </fieldset>
    );
  }
  return (
    <div className="tfx-field">
      <label htmlFor={id}>{label}</label>
      <Control component={component} id={id} value={value} onChange={onChange} />
      {help}
    </div>
  );
}

/**
 * Preview drawn by the plugin itself. It reads the schema as data: texts are
 * shown as text, simple conditions are compared here, and no code, HTML or
 * remote content carried by the schema ever runs in the Timon page.
 * @param {{
 *   schema: import('../model/schema.js').Schema,
 *   title: string,
 *   library: import('../model/library.js').LibraryWidget[],
 * }} props
 */
export function Preview({ schema, title, library }) {
  const [values, setValues] = React.useState(() => initialValues(schema));
  const [step, setStep] = React.useState(0);
  const pages = pagesOf(schema);
  const page = pages[Math.min(step, pages.length - 1)];
  const shown = (page?.components ?? []).filter((component) => {
    if (!isRecord(component)) return false;
    if (component.hidden === true) return false;
    const state = readCondition(component);
    return state.kind !== 'simple' || conditionMet(state.condition, values);
  });
  return (
    <div className="tfx-preview">
      <p className="tfx-muted tfx-small">{t('preview.hint')}</p>
      <div className="tfx-preview-sheet" data-testid="tfx-preview">
        <h1>{title}</h1>
        {page?.title ? <h2>{page.title}</h2> : null}
        {shown.length === 0 ? <p className="tfx-muted">{t('preview.empty')}</p> : null}
        {shown.map((component, i) => (
          <PreviewField
            key={textOf(component.key) || i}
            component={component}
            library={library}
            value={values[component.key]}
            onChange={(value) => setValues((current) => ({ ...current, [component.key]: value }))}
          />
        ))}
        {pages.length > 1 ? (
          <div className="tfx-actions">
            <button type="button" className="tfx-btn" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('preview.previous')}</button>
            <button type="button" className="tfx-btn" disabled={step >= pages.length - 1} onClick={() => setStep(step + 1)}>{t('preview.next')}</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
