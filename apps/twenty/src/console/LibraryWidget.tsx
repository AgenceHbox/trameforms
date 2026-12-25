import { useId, useState } from 'react';

import { styles, type Translate } from 'src/console/ui';
import { settingValues, shownSettings, withSetting, type LibraryWidget, type WidgetSetting } from 'src/lib/form-editor/library';
import type { Component } from 'src/lib/form-editor/schema';
import { WIDGET_ICON_PATHS } from 'src/lib/form-editor/widget-icons';

// Widgets de la bibliothèque dans l'éditeur de Twenty : dessin, vignette et réglages visuels.
// Le code d'un widget ne s'exécute jamais ici : la vignette le remplace.

/** Dessin choisi par l'auteur ; celui par défaut quand le widget ou l'icône est inconnu ici. */
export function WidgetIcon({ widget, size = 16 }: { widget?: LibraryWidget; size?: number }) {
  const name = widget && Object.hasOwn(WIDGET_ICON_PATHS, widget.icon) ? widget.icon : 'puzzle';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: 'none' }}
    >
      <path d={WIDGET_ICON_PATHS[name]} />
    </svg>
  );
}

function WidgetThumbnail({ t, widget }: { t: Translate; widget?: LibraryWidget }) {
  return (
    <div style={styles.widgetThumbnail}>
      <WidgetIcon widget={widget} size={22} />
      <div>
        <strong>{widget?.label ?? t('Widget')}</strong>
        <div style={styles.muted}>{t('Works on the public page')}</div>
      </div>
    </div>
  );
}

/** Un nombre en cours de frappe n'en est pas toujours un (« », « - ») : le texte reste jusqu'à la sortie du champ. */
function NumberInput({ value, onChange, describedBy }: { value: unknown; onChange: (value: unknown) => void; describedBy?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number"
      step="any"
      style={styles.input}
      aria-describedby={describedBy}
      value={text ?? (typeof value === 'number' ? String(value) : '')}
      onChange={(event) => {
        const typed = event.target.value;
        setText(typed);
        onChange(typed === '' ? undefined : Number(typed));
      }}
      onBlur={() => setText(null)}
    />
  );
}

function Setting({ t, setting, value, onChange }: { t: Translate; setting: WidgetSetting; value: any; onChange: (value: unknown) => void }) {
  const id = useId();
  const { type, label, options = [] } = setting;
  const describedBy = setting.help ? id : undefined;
  const help = setting.help ? (
    <span id={id} style={styles.muted}>
      {setting.help}
    </span>
  ) : null;

  if (type === 'boolean') {
    return (
      <div style={styles.column}>
        <label style={styles.row}>
          <input type="checkbox" checked={value === true} aria-describedby={describedBy} onChange={(event) => onChange(event.target.checked)} />
          <span>{label}</span>
        </label>
        {help}
      </div>
    );
  }

  const text = typeof value === 'string' ? value : '';
  let control;
  if (type === 'number') control = <NumberInput value={value} onChange={onChange} describedBy={describedBy} />;
  else if (type === 'select') {
    control = (
      <select
        style={styles.select}
        value={text}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value === '' && !options.includes('') ? undefined : event.target.value)}
      >
        {value === undefined ? <option value="">{t('Choose…')}</option> : null}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  } else if (type === 'text') {
    control = (
      <textarea style={{ ...styles.input, minHeight: '60px', width: '100%' }} value={text} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />
    );
  } else if (type === 'color') {
    control = <input type="color" value={text || '#000000'} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />;
  } else {
    control = <input style={styles.input} value={text} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />;
  }
  return (
    <div style={styles.column}>
      <label style={styles.column}>
        <span style={styles.muted}>{label}</span>
        {control}
      </label>
      {help}
    </div>
  );
}

/**
 * Ce qui est propre à un widget de bibliothèque : sa vignette, ce qui empêcherait de publier, ses
 * paramètres. `read` : l'instance a donné la liste de ses widgets.
 */
export function WidgetSettings({
  t,
  component,
  widget,
  read,
  onPatch,
}: {
  t: Translate;
  component: Component;
  widget?: LibraryWidget;
  read: boolean;
  onPatch: (change: (component: Component) => Component, tag: string) => void;
}) {
  if (!widget) {
    return (
      <div style={styles.column}>
        <WidgetThumbnail t={t} />
        <div style={styles.error}>
          {read
            ? t('This widget is no longer in the library of your Trameforms workspace. Remove it before publishing the form.')
            : t('Trameforms did not give the settings of this widget. They are kept as they are; reopen the form to try again.')}
        </div>
      </div>
    );
  }
  const values = settingValues(widget, component);
  const shown = shownSettings(widget, values);
  return (
    <div style={styles.column} role="group" aria-label={t('Widget settings')}>
      <WidgetThumbnail t={t} widget={widget} />
      {widget.active ? null : (
        <div style={styles.error}>
          {t('This widget is disabled in the library. Enable it again in Trameforms, or remove it before publishing the form.')}
        </div>
      )}
      {widget.description ? <div style={styles.muted}>{widget.description}</div> : null}
      {shown.map((setting) => (
        <Setting
          key={setting.key}
          t={t}
          setting={setting}
          value={values[setting.key]}
          onChange={(value) => onPatch((current) => withSetting(current, setting.key, value), `widget.${setting.key}`)}
        />
      ))}
      {shown.length === 0 ? <div style={styles.muted}>{t('This widget has nothing to set.')}</div> : null}
      {widget.isStatic ? <div style={styles.muted}>{t('Content shown only: no answer is recorded.')}</div> : null}
      {widget.hosts.length > 0 ? (
        <div>
          {t('This widget contacts: {hosts}. They may receive the IP address of the respondent and what is typed in it; say so in your privacy notice.', { hosts: widget.hosts.join(', ') })}
        </div>
      ) : null}
      <div style={styles.muted}>{t('Version {version}, fixed when the form is published.', { version: widget.version })}</div>
    </div>
  );
}
