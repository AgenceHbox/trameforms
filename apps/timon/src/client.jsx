/**
 * Trameforms plugin — browser half (source of lib/client.js, see
 * scripts/build.mjs).
 *
 * The API key never reaches this half: the page calls the plugin's own host
 * routes through ctx.api, and the host half adds the key.
 */

import React from 'react';
import { NavLink as TimonNavLink, onAccountChange } from '@timon/ui';
import { t } from './i18n.js';
import { installStyles } from './styles.js';
import { forgetUnsaved } from './ui/EditorView.jsx';
import { FormsPage } from './ui/FormsPage.jsx';

// The SDK types the platform's components loosely, without React's types.
const NavLink = /** @type {import('react').ComponentType<any>} */ (TimonNavLink);
const ROUTE = '/trameforms';

function NavIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />
    </svg>
  );
}

/** @param {import('@timon-ai/sdk').ClientContext} ctx */
export function apply(ctx) {
  const cleanups = [
    installStyles(),
    // What another account left unsaved must not show up for the next one.
    onAccountChange(forgetUnsaved),
    ctx.slots.register({ slot: 'page', key: ROUTE }, () => (
      <main className="tfx tfx-page">
        <FormsPage ctx={ctx} />
      </main>
    )),
    ctx.slots.register({ slot: 'nav.item', key: ROUTE }, () => <NavLink href={ROUTE} label={t('nav.label')} icon={NavIcon} />),
  ];
  return () => cleanups.forEach((cleanup) => cleanup());
}
