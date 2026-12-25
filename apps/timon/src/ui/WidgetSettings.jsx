import React from 'react';
import { t } from '../i18n.js';
import { settingValues, shownSettings, withSetting } from '../model/library.js';
import { Field, Info } from './Field.jsx';

/** @typedef {import('../model/library.js').WidgetSetting} WidgetSetting */

/** A number being typed is not always one ("", "-"): the text stays until the field is left. */
function NumberInput({ value, onChange, ...props }) {
  const [text, setText] = React.useState(/** @type {string | null} */ (null));
  return (
    <input
      {...props}
      type="number"
      step="any"
      value={text ?? value ?? ''}
      onChange={(event) => {
        const typed = event.target.value;
        setText(typed);
        onChange(typed === '' ? undefined : Number(typed));
      }}
      onBlur={() => setText(null)}
    />
  );
}

/**
 * One setting, as a visual control.
 * @param {{ setting: WidgetSetting, value: any, onChange: (value: unknown) => void }} props
 */
function Setting({ setting, value, onChange }) {
  const { type, label, help = '', options = [] } = setting;
  const id = React.useId();
  if (type === 'boolean') {
    return (
      <div className="tfx-field">
        <label className="tfx-check">
          <input type="checkbox" checked={value === true} aria-describedby={help ? id : undefined} onChange={(event) => onChange(event.target.checked)} />
          {label}
        </label>
        {help ? <p id={id} className="tfx-muted tfx-small">{help}</p> : null}
      </div>
    );
  }
  return (
    <Field label={label} hint={help}>
      {(props) => {
        if (type === 'number') return <NumberInput {...props} value={value} onChange={onChange} />;
        if (type === 'select') {
          return (
            <select {...props} value={value ?? ''} onChange={(event) => onChange(event.target.value === '' && !options.includes('') ? undefined : event.target.value)}>
              {value === undefined ? <option value="">{t('preview.selectEmpty')}</option> : null}
              {options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          );
        }
        const control = { ...props, value: value ?? '', onChange: (event) => onChange(event.target.value) };
        if (type === 'text') return <textarea {...control} rows={4} />;
        return type === 'color' ? <input {...control} type="color" value={value ?? '#000000'} /> : <input {...control} />;
      }}
    </Field>
  );
}

/**
 * What is particular to a library widget: its description, what would stop the
 * form from being published, and its own settings.
 * @param {{
 *   component: import('../model/schema.js').Component,
 *   widget: import('../model/library.js').LibraryWidget | undefined,
 *   read: boolean,
 *   patch: (change: (component: import('../model/schema.js').Component) => import('../model/schema.js').Component, tag?: string) => void,
 * }} props `read`: whether the instance gave its widgets.
 */
export function WidgetSettings({ component, widget, read, patch }) {
  if (!widget) return <Info icon="alert">{t(read ? 'settings.widgetUnknown' : 'settings.widgetUnread')}</Info>;
  const values = settingValues(widget, component);
  const shown = shownSettings(widget, values);
  return (
    <>
      {widget.active ? null : <Info icon="alert">{t('settings.widgetDisabled')}</Info>}
      <div className="tfx-settings-group" role="group" aria-label={t('settings.widget')}>
        <h3 className="tfx-legend">{t('settings.widget')}</h3>
        {widget.description ? <p className="tfx-muted tfx-small">{widget.description}</p> : null}
        {shown.map((setting) => (
          <Setting
            key={setting.key}
            setting={setting}
            value={values[setting.key]}
            onChange={(value) => patch((item) => withSetting(item, setting.key, value), `widget.${setting.key}`)}
          />
        ))}
        {shown.length === 0 ? <p className="tfx-muted tfx-small">{t('settings.widgetNoSetting')}</p> : null}
        {widget.isStatic ? <p className="tfx-muted tfx-small">{t('settings.widgetStatic')}</p> : null}
        {widget.hosts.length > 0 ? <Info icon="alert">{t('settings.widgetHosts', { hosts: widget.hosts.join(', ') })}</Info> : null}
        <p className="tfx-muted tfx-small">{t('settings.widgetVersion', { version: widget.version })}</p>
      </div>
    </>
  );
}
