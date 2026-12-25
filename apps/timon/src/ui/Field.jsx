import React from 'react';
import { Icon } from './icons.jsx';

/** Label, control and hint tied together. `children` receives the props of the control. */
export function Field({ label, hint = '', children }) {
  const id = React.useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="tfx-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, className: 'tfx-input', 'aria-describedby': hintId })}
      {hint ? <p id={hintId} className="tfx-muted tfx-small">{hint}</p> : null}
    </div>
  );
}

export function Info({ children, icon = 'lock' }) {
  return <div className="tfx-info"><Icon name={icon} /><p>{children}</p></div>;
}
