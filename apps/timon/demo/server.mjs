/**
 * Demo page: the shipped browser bundle (lib/client.js) and the real host half
 * (lib/index.js), in a page which imitates Timon, against the in-memory fake
 * Trameforms of the tests. No Timon, no instance, no key, nothing saved.
 *
 *   npm run demo            then open the printed address
 *   ?theme=light|dark  ?lang=fr|en
 *
 * The page is served with the Content-Security-Policy of Timon 0.1.17 and the
 * bundle as a single module: what loads here loads the same way there.
 */

import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { apply } from '../lib/index.js';
import { addSubmission, createFakeTrameforms } from '../test/fake-trameforms.js';
import { SAMPLE_LIBRARY } from '../test/sample-library.js';
import { SAMPLE_SCHEMA } from '../test/sample-schema.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const API_KEY = 'tfk_zztest_demo_only';
const port = Number(process.env.PORT ?? 4319);

// --- Host half, on a minimal PluginContext ---

const fake = createFakeTrameforms({ apiKey: API_KEY });
fake.state.library = SAMPLE_LIBRARY;
fake.state.forms.set('zztest-widgets', {
  slug: 'zztest-widgets',
  title: 'ZZTEST Widgets de la bibliothèque',
  status: 'draft',
  updatedAt: new Date().toISOString(),
  draft: {
    id: 'draft-zztest-widgets',
    version: 1,
    schema: {
      display: 'form',
      components: [
        { type: 'widgetBibliotheque', key: 'ancien', label: 'Ancien compteur', input: true, trameformsWidget: { id: 'zztest.ancien' }, widgetSettings: { max: 4 } },
        { type: 'widgetBibliotheque', key: 'perdu', label: 'Widget supprimé', input: true, trameformsWidget: { id: 'zztest.supprime' }, widgetSettings: {} },
        { type: 'button', key: 'submit', action: 'submit', label: 'Envoyer', input: true },
      ],
    },
  },
  published: null,
});
fake.state.forms.set('zztest-inscription', {
  slug: 'zztest-inscription',
  title: 'ZZTEST Inscription (repris de Trameforms)',
  status: 'published',
  updatedAt: new Date().toISOString(),
  draft: null,
  published: { version: 1, schema: SAMPLE_SCHEMA },
});
addSubmission(fake.state, 'zztest-inscription', { nom: 'ZZTEST Dupont', accord: true, jours: { lundi: true, mardi: false } });

/** @type {{ method: string, pattern: RegExp, handler: Function }[]} */
const routes = [];
const register = (method) => (path, handler) =>
  routes.push({ method, handler, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) });
await apply(
  /** @type {any} */ ({
    id: 'trameforms',
    settings: { get: () => undefined },
    user: () => ({ id: 'demo', email: 'demo@zztest.local', name: 'ZZTEST Demo', is_superadmin: true }),
    connections: {
      registerType: () => {},
      forUser: async () => [
        {
          id: 'demo-connection',
          type: 'trameforms:instance@1',
          url: 'https://trameforms.example.com',
          label: 'ZZTEST demo',
          approval: 'approved',
          enabled: true,
          secrets: ['apiKey'],
          config: {},
          allowPrivateNetwork: false,
          pluginId: 'trameforms',
          revision: 1,
          identity: {},
        },
      ],
      userSecret: async () => API_KEY,
    },
    router: () => ({ get: register('GET'), post: register('POST'), put: register('PUT') }),
    fetch: fake.fetch,
    log: { info() {}, warn() {} },
  }),
);

async function callHost(req, res, url) {
  const path = url.pathname.slice('/api/plugins/trameforms'.length);
  const route = routes.find(({ method, pattern }) => method === req.method && pattern.test(path));
  const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (!route) {
    send(404, { error: 'not_found' });
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  let status = 200;
  const reply = {
    status(code) {
      status = code;
      return reply;
    },
    json: (body) => send(status, body),
    end: () => res.writeHead(status).end(),
  };
  const params = Object.fromEntries(Object.entries(route.pattern.exec(path)?.groups ?? {}).map(([k, v]) => [k, decodeURIComponent(v)]));
  await route.handler({ query: Object.fromEntries(url.searchParams), params, body: text ? JSON.parse(text) : undefined }, reply);
}

// --- Page ---

const shell = await build({
  absWorkingDir: root,
  stdin: { contents: await readFile(new URL('./shell.jsx', import.meta.url), 'utf8'), loader: 'jsx', resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true,
  write: false,
  format: 'esm',
  jsx: 'transform',
  define: { 'process.env.NODE_ENV': '"development"' },
});

const page = (nonce) => `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ZZTEST Trameforms demo</title>
<link rel="stylesheet" href="/shell.css">
<script type="importmap" nonce="${nonce}">{"imports":{"react":"/shared/react.js","react-dom":"/shared/react-dom.js","@timon/ui":"/shared/ui.js"}}</script>
</head>
<body><div id="app"></div><script type="module" src="/shell.js"></script></body>
</html>`;

const SHARED = {
  '/shared/react.js': 'const R = globalThis.__demo.React; export default R;',
  '/shared/react-dom.js': 'export const { createPortal } = globalThis.__demo.ReactDOM;',
  '/shared/ui.js': 'export const { confirmAction, createTranslator, formatDateTime, NavLink, onAccountChange } = globalThis.__demo.ui;',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const script = (body) => res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }).end(body);
  try {
    if (url.pathname.startsWith('/api/plugins/trameforms/')) await callHost(req, res, url);
    else if (url.pathname === '/plugins/trameforms/client.js') script(await readFile(new URL('../lib/client.js', import.meta.url)));
    else if (url.pathname === '/shell.js') script(shell.outputFiles[0].text);
    else if (url.pathname === '/shell.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' }).end(await readFile(new URL('./shell.css', import.meta.url)));
    } else if (Object.hasOwn(SHARED, url.pathname)) script(SHARED[url.pathname]);
    else {
      const nonce = randomBytes(16).toString('base64');
      res
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy':
            `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; ` +
            "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; frame-src 'self'; object-src 'none'; " +
            "base-uri 'self'; form-action 'self'",
        })
        .end(page(nonce));
    }
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Demo: http://127.0.0.1:${port}/trameforms?lang=fr&theme=light`));
