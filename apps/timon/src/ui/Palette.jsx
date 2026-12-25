import React from 'react';
import { t } from '../i18n.js';
import { paletteFor, PALETTE_GROUPS } from '../model/fields.js';
import { isExhausted, libraryKind } from '../model/library.js';
import { Icon, WidgetIcon } from './icons.jsx';

/**
 * One field to add. `placed`: it can only be there once, and it is. The button
 * stays reachable, and says so.
 */
function PaletteItem({ kind, label, icon, description = '', placed = false, onAdd, onDragStart, endsDrag }) {
  const id = React.useId();
  const note = placed ? t('palette.placed') : description;
  return (
    <li>
      <button
        type="button"
        className="tfx-palette-item"
        data-kind={kind}
        aria-label={t('palette.add', { field: label })}
        aria-describedby={note ? id : undefined}
        aria-disabled={placed || undefined}
        onPointerDown={(event) => {
          if (!placed) onDragStart(event, { kind }, label);
        }}
        onClick={(event) => {
          if (placed || !endsDrag(event)) onAdd(kind);
        }}
      >
        {icon}
        <span>
          {label}
          {note ? <small id={id}>{note}</small> : null}
        </span>
      </button>
    </li>
  );
}

/**
 * @param {{
 *   available: string[],
 *   library: import('../model/library.js').LibraryWidget[],
 *   schema: import('../model/schema.js').Schema,
 *   hideSubmit: boolean,
 *   onAdd: (kind: string) => void,
 *   onDragStart: (event: import('react').PointerEvent, source: { kind: string }, label: string) => void,
 *   endsDrag: (click: { detail: number }) => boolean,
 * }} props
 */
export function Palette({ available, library, schema, hideSubmit, onAdd, onDragStart, endsDrag }) {
  const drag = { onAdd, onDragStart, endsDrag };
  const widgets = library.filter((widget) => widget.active);
  return (
    <section className="tfx-palette" aria-label={t('palette.title')}>
      <div>
        <h2>{t('palette.title')}</h2>
        <p className="tfx-muted tfx-small">{t('palette.hint')}</p>
      </div>
      {PALETTE_GROUPS.map((group) => (
        <div key={group} className="tfx-palette-group">
          <h3>{t(`palette.${group}`)}</h3>
          <ul className="tfx-palette-items">
            {paletteFor(available).filter((entry) => entry.group === group && !(entry.kind === 'submit' && hideSubmit)).map(({ kind }) => (
              <PaletteItem key={kind} kind={kind} label={t(`fields.${kind}`)} icon={<Icon name={kind} />} {...drag} />
            ))}
          </ul>
        </div>
      ))}
      {widgets.length > 0 ? (
        <div className="tfx-palette-group">
          <h3>{t('palette.library')}</h3>
          <ul className="tfx-palette-items">
            {widgets.map((widget) => (
              <PaletteItem
                key={widget.id}
                kind={libraryKind(widget.id)}
                label={widget.label}
                description={widget.description}
                placed={isExhausted(widget, schema)}
                icon={<WidgetIcon widget={widget} />}
                {...drag}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
