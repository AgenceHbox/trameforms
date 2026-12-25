import React from 'react';
import { Icon } from './icons.jsx';

/** @param {{ kind?: 'info' | 'done' | 'error', text: string, stacked?: boolean, children?: import('react').ReactNode }} props */
export function Notice({ kind = 'info', text, stacked = false, children }) {
  return (
    <div className={`tfx-notice tfx-notice-${kind}${stacked ? ' tfx-notice-stacked' : ''}`} role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'info' ? null : <Icon name={kind === 'done' ? 'check' : 'alert'} size={18} />}
      <p>{text}</p>
      {children}
    </div>
  );
}
