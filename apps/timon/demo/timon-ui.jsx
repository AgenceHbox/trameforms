/**
 * Stand-in for the few @timon/ui exports the plugin uses, for the tests and the
 * demo page. Never shipped: in Timon, the app provides the real module.
 */

import React from 'react';

let locale = 'en';
export const setLocale = (next) => {
  locale = next;
};
export const getLocale = () => locale;

/** Subset of ICU MessageFormat used by the plugin: {name} and quoted braces. */
const format = (message, params) =>
  message.replace(/'([{}][^']*)'|\{(\w+)\}/g, (match, quoted, name) => quoted ?? String(params?.[name] ?? match));

const lookup = (messages, key) => key.split('.').reduce((node, part) => node?.[part], messages);

export const createTranslator = (languages) => (key, params) => {
  const message = lookup(languages[locale], key) ?? lookup(languages.en, key);
  return typeof message === 'string' ? format(message, params) : key;
};

export const formatDateTime = (value) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export const onAccountChange = () => () => {};

export function NavLink({ href, label, icon: NavIcon }) {
  return (
    <a href={href} className="demo-nav">
      <NavIcon className="demo-icon" />
      {label}
    </a>
  );
}

/** Same contract as Timon: true only on an explicit yes. Replaceable by the tests. */
let ask = showDialog;
export const setConfirm = (next) => {
  ask = next ?? showDialog;
};
export const confirmAction = (request) => ask(request);

function showDialog({ title, description, confirmLabel, cancelLabel }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'demo-dialog';
    const heading = document.createElement('h2');
    heading.textContent = title;
    const text = document.createElement('p');
    text.textContent = description ?? '';
    const actions = document.createElement('div');
    const finish = (answer) => {
      dialog.remove();
      resolve(answer);
    };
    for (const [label, answer] of /** @type {const} */ ([[cancelLabel ?? (locale === 'fr' ? 'Annuler' : 'Cancel'), false], [confirmLabel, true]])) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => finish(answer);
      actions.append(button);
    }
    dialog.append(heading, text, actions);
    // Escape.
    dialog.oncancel = () => finish(false);
    document.body.append(dialog);
    dialog.showModal();
  });
}
