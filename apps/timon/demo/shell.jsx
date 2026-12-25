/** Minimal Timon: a navigation, a scrolling page area, and the plugin's ctx. */

import React from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as ui from './timon-ui.jsx';

globalThis.__demo = { React, ReactDOM, ui };

const query = new URLSearchParams(window.location.search);
ui.setLocale(query.get('lang') === 'en' ? 'en' : 'fr');
document.documentElement.classList.toggle('light', query.get('theme') !== 'dark');

const slots = new Map();
const { apply } = await import(/* @vite-ignore */ `${window.location.origin}/plugins/trameforms/client.js`);
apply({
  id: 'trameforms',
  api: (path, init) => fetch(`/api/plugins/trameforms/${path}`, init),
  navigate: (href) => window.location.assign(href),
  slots: {
    register: ({ slot }, Component) => {
      slots.set(slot, Component);
      return () => slots.delete(slot);
    },
  },
});

const Page = slots.get('page');
const Nav = slots.get('nav.item');
createRoot(document.getElementById('app')).render(
  <React.StrictMode>
    <div className="demo-app">
      <nav>
        <Nav />
        <a href="/kanban" className="demo-nav">Kanban</a>
      </nav>
      <div className="demo-page"><Page /></div>
    </div>
  </React.StrictMode>,
);
