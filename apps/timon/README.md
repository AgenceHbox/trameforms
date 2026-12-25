# Trameforms plugin for Timon

Build and manage [Trameforms](https://github.com/AgenceHbox/trameforms) forms from Timon: create, edit by drag and
drop, publish and read responses — from a page in the Timon app and from agent tools (MCP).

The plugin needs a Trameforms instance: it is an editor and a client, not a form server.
The API it uses is described in `docs/api-v1.md` of the Trameforms sources.

## What it does

- **Page `/trameforms`** in the Timon navigation: list forms (all statuses, or published only when
  the key lacks `forms:write`), create one from a title, build it in the visual editor, publish,
  withdraw, read responses. No JSON anywhere.
- **Agent tools** (MCP server `trameforms`, declared by the plugin): `trameforms_list_forms`,
  `trameforms_get_form`, `trameforms_create_form`, `trameforms_get_draft`, `trameforms_save_draft`,
  `trameforms_publish_form`, `trameforms_unpublish_form`, `trameforms_list_submissions`.
- **Multilingual**: English and French ship complete; the structure (one file per language in
  `src/locales/`, `createTranslator`) is ready for more. No hard-coded UI string in the page.
- **Free, nothing locked**: the plugin has no paid feature, no license check, no countdown. Quotas and
  premium features are enforced by the Trameforms server, not by the plugin.

The plugin stores nothing: forms, drafts, versions and responses stay on the Trameforms instance.
It only relays calls to the **Trameforms API v1**.

## The visual editor

- **Palette**: short and long text, email, phone, number, date, file, drop-down list, single choice,
  checkboxes, single checkbox, heading, text, send button, and the Trameforms widgets (address,
  signature, ranking, map).
- **Extra modules**: a made-to-measure widget appears in the palette only when the connected instance
  has it enabled (`TRAMEFORMS_EXTRA_WIDGETS` on the Trameforms server).
- **Widget library**: the active widgets of the workspace's library, with their icon, name and description.
  Their settings appear as visual controls, following the display conditions their author set, along with the
  external services a widget contacts when the instance lists them. A widget
  limited to one per form is no longer offered once placed; a disabled one leaves the palette but stays
  editable where it is. Its code never runs in Timon: a thumbnail stands for it, in the editor and in the
  preview. An older Trameforms has no library: nothing else changes.
- **Drag a field** into the form, or click it. Drag to reorder (from the grip on a touch screen).
  Duplicate, delete, undo and redo.
- **Settings** of the selected field: label, help text, example, required, options, and one simple
  display condition (another field is, or is not, a given answer).
- **Preview**, **save the draft**, **publish** after a confirmation. Leaving with unsaved changes asks first.
- **Keyboard**: Enter on a palette entry adds it; Alt + ↑/↓ moves the selected field, Delete removes
  it; every action also has a button. Ctrl/⌘ + S saves, Ctrl/⌘ + Z undoes.
- **Nothing is lost**: layouts, unknown components, advanced logic, rich text and unknown properties
  are sent back exactly as received, and marked "To edit in Trameforms". They can be moved, not edited.
- **Deleting never breaks a form silently**: removing a field, a layout or an option also removes the simple
  display conditions based on what disappears (a layout takes the keys of the fields it holds), after naming
  the fields concerned. When code, advanced logic or a field this editor cannot patch depends on it, the
  deletion is refused and names them. While another option keeps the same value, nothing changes.
- **No code of a form runs in Timon**: the editor and the preview draw the schema as plain text and
  data. HTML, scripts, calculated values and custom conditions it may hold are never evaluated.

## Each account connects its own instance

The plugin declares a **per-user connection type** (`trameforms:instance@1`). Every person adds their
own Trameforms instance in **Settings → Secrets → Connections**:

- the **address** of the instance and an **API key**, which goes to the vault (created in the
  Trameforms administration; scopes: `forms:read`, `forms:write`, `forms:publish`, `submissions:read`) ;
- Timon's own **“This service is on my machine or local network”** checkbox, for a local address ;
- the plugin's **Test** button, which makes a real API v1 call (`GET /api/v1/forms`) and reports
  whether the address and the key work.

Nothing is written in `timon.config.json`, and no operator allowlist entry is needed: an approved
connection opens its address to the plugin's `ctx.fetch` through Timon's own address checks. A
connection saved by a superadmin is approved at once; other accounts wait for an administrator's
approval in the same pane. A missing, pending, refused or disabled connection — or one with no key —
gets a clear message in the page, with a link to the connection settings
(`/settings/connections?type=…&new=1`).

**The key stays server-side.** The browser half never sees it: the **host half** (inside the Timon
daemon) reads it from the vault with `ctx.connections.userSecret` and places it only in the
`Authorization: Bearer` header of outgoing requests. It is never sent to the browser, never logged,
never part of a tool schema or response.

**Read in the request, never cached, never shared.** Every route resolves the connection of the
account behind the call (`ctx.user()` → `connections.forUser` → `connections.userSecret`), again on
every request. Inside a request Timon bounds these reads to the caller's own account, and the plugin
never passes an account id that is not the caller's: one account never gets another account's key.
When several connections of this type exist for one account, the first approved and enabled one is used.

**Agent tools** reach the plugin through Timon's internal MCP relay. The relay hands the request over
with the identity of the conversation, and `ctx.user()` names the account it acts for: the plugin
resolves that account's connection exactly like for a page request. `tools/list` and `initialize`
need no connection; a `tools/call` without a usable one answers a clear tool error naming the code
(`no_connection`, `connection_pending`, …). The agent never sees the key.

**Publishing is an explicit action**: a confirmation button in the page, a distinct tool
(`trameforms_publish_form`) for agents.

**Plain http stays refused** outside loopback hosts: the plugin re-checks the connection address
(`normalizeBaseUrl`: `invalid_url`, `insecure_url`), and Timon refuses plain http itself except
towards loopback and Tailscale addresses — the Bearer key must never travel in cleartext.

### Settings kept from 0.2.0

`instanceUrl` and `apiKey` in **Settings → Plugins → Trameforms** are deprecated: a test version used
them for every account. They are never used to authenticate a call; leave them empty.

## Permissions

| Permission | Why |
|---|---|
| `connections:register` | Declare the per-user connection type (address + API key). |
| `connections:users:read` | **Sensitive.** Read the connection of the account behind the call and place its vault key in the `Authorization` header. Inside a request Timon bounds `forUser`/`userSecret` to the caller's own account, so no other account's connection or key is ever read; the plugin never passes an account id that is not the caller's, and a refusal is reported, never worked around. |
| `http:outbound` | Call the Trameforms API v1 from the host half. An approved connection opens its address even outside the operator's allowlist. |
| `settings` | Read the deprecated 0.2.0 settings only to detect an upgrade and say so — never to authenticate a call. |
| `mcp-servers:write` | **Sensitive.** Declare the MCP server that gives agents Trameforms tools; without it, no agent tools. |

## Operator configuration

None is needed for a connected instance: **an approved connection's address is reachable by the
plugin's `ctx.fetch` through Timon's address checks**, without any `pluginPolicy.http` entry. If an
operator still allows hosts by hand, the shape is a **list of hostnames**:

```json
{
  "pluginPolicy": {
    "http": {
      "byPlugin": {
        "trameforms": ["forms.example.com"]
      }
    }
  }
}
```

## Install

You need Timon with plugin API 22 or later, and a running Trameforms instance with an API key.

1. Download the `.tgz` file of the release and keep it in a **stable folder**: a package installed
   from a temporary folder disappears at the next restart.
2. The package is **not signed**. Turn on developer mode (`developer.unsignedPlugins: true`) on your
   Timon first, as explained in its documentation (`/plugins/testing`).
3. Install it from **Plugins → Install**, or in a terminal:

   ```bash
   timon plugin add ./hbox-trameforms-timon-0.5.0.tgz
   ```
4. In Trameforms, create an API key (**Mon compte → Clés API**) with the scopes `forms:read`,
   `forms:write`, `forms:publish` and `submissions:read`.
5. In Timon, open **Settings → Secrets → Connections** and add a **Trameforms** connection: the
   address of your instance and the key. For a local address, tick **This service is on my machine or
   local network**. Press **Test**. If you are not a superadmin, an administrator approves it there.
6. Open **Trameforms** in the navigation. To give agents the tools, attach the **trameforms** MCP
   server to an agent.

To build the archive from the sources: `npm pack` in this folder.

## Develop

```bash
npm install        # dev dependencies only
npm run build      # src/ → lib/client.js, to run after any change in src/
npm test           # unit tests against an in-memory fake Trameforms
npm run typecheck  # JSDoc type checking
npm run demo       # the page in a browser, without Timon nor Trameforms
timon plugin check .   # manifest and shipped files, installs nothing
```

The host half (`lib/index.js`) is plain ESM JavaScript. The browser half is written in `src/` and
bundled by esbuild into **one file**, `lib/client.js`: Timon serves that single file, so styles and
translations are inside it. It imports only `react`, `react-dom` and `@timon/ui`, all provided by Timon.
**`lib/client.js` is generated but committed**: Timon runs no build when it installs a plugin. A test
fails when it is out of date.

`npm run demo` serves the real bundle and the real host half against the fake Trameforms, under the
Content-Security-Policy of Timon, with a demo connection. Add `?theme=dark` or `?lang=en` to the address.

**Reusing the editor logic**: `src/model/` has no DOM, no network, no React and no interface text
(the caller passes its translator). It holds the field catalogue, insertion, move,
copy, deletion, undo, conditions and drop position, and can serve another host.

## Files

| Path | Content |
|---|---|
| `lib/index.js` | Host half: connection type declaration, HTTP routes for the page, MCP endpoint, MCP server declaration. |
| `lib/client.js` | Browser half, **generated** by `npm run build`: do not edit. |
| `src/client.jsx`, `src/ui/` | Browser half: page `/trameforms`, navigation item, visual editor. |
| `src/model/` | Editor logic on a Formio schema, pure and reusable. |
| `src/locales/` | Translations (en/fr). |
| `scripts/build.mjs` | Bundles the browser half (`--check`: compare only). |
| `demo/` | Demo page and stand-in for `@timon/ui`, never shipped. |
| `lib/trameforms.js` | Trameforms API v1 client — pure functions, injectable `fetch`. |
| `lib/mcp.js` | MCP protocol handler (`tools/list`, `tools/call`) — pure functions. |
| `test/fake-trameforms.js` | In-memory fake Trameforms server (same response shapes and error codes, with scope enforcement). |
| `test/sample-library.js` | ZZTEST library widgets, for the tests and the demo page. |
| `test/trameforms.test.js` | API client tests. |
| `test/index.test.js` | Host-half route tests (per-account connections, two accounts isolated, connection states, no key leak, MCP endpoint). |
| `test/mcp.test.js` | MCP protocol tests. |
| `test/model.test.js` | Editor logic: round trip, new fields, order, options, conditions, translations, up-to-date bundle. |
| `test/page.test.jsx` | The page in jsdom: drag and drop, keyboard, save, publish, preview, unsaved changes, refusals, connection states. |
| `../../src/lib/timon-plugin-contract.test.ts` | What the editor creates, checked with the real server code. |

## License

AGPL-3.0-only (see `LICENSE`). The icons of library widgets come from Lucide (ISC and MIT, see
`THIRD-PARTY-NOTICES.md`).
