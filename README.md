# Trameforms

*[Version française](README.fr.md)*

Self-hosted, open source forms: build them by drag and drop, publish them on your own address, keep the
answers in your own database.

- **Visual editor** with multi-step forms, simple conditions, file upload, and widgets: French address,
  map, signature, ranking.
- **Your own widgets**: paste HTML, CSS and JavaScript in the administration, try it, activate it. Widgets
  written for Jotform often work unchanged. They are shared as files and run in an isolated frame:
  [`Create a widget`](docs/guide/create-a-widget.md).
- **Publishing**: each published version is frozen; editing opens a new draft. Public page or iframe
  (`/embed/<slug>`).
- **Answers**: list, detail, CSV and PDF, sensitive fields masked, webhooks (HMAC-signed), e-mails through Brevo.
- **API v1** to create, edit, publish and read: [`docs/api-v1.md`](docs/api-v1.md) (in French).
- **Moving from Jotform**: webhooks can keep the Jotform format, so existing automations keep working.
- **Free plugins**: [WordPress](apps/wordpress/README.md) (block and shortcode to show a form),
  [Timon](apps/timon/README.md) (build and manage forms from Timon), and a
  [Twenty CRM app](apps/twenty/README.md). Ready-to-install files for WordPress and Timon are on the
  [releases page](https://github.com/AgenceHbox/trameforms/releases).

**Status:** young project, first public version. The administration interface is in French only for now; the
Timon and Twenty apps are in English and French.

## Install

You need Git, Docker with Compose, `openssl` and `bash`.

```bash
git clone https://github.com/AgenceHbox/trameforms.git && cd trameforms
bash deploy/install.sh
```

The script builds the images, creates the secrets in `deploy/.env`, starts PostgreSQL and Trameforms on
`127.0.0.1:3000`, then asks for the administrator's e-mail and password. Use `PORT=3210 bash
deploy/install.sh` for another port.

To open it to the internet, put a reverse proxy with HTTPS in front and set `FORMS_PUBLIC_URL` in
`deploy/.env`. Every setting is described in [`deploy/.env.example`](deploy/.env.example). Back up with
`deploy/backup.sh`, and keep `deploy/.env` with the backup.

## Extra modules

A widget you build for one project can stay out of the default palette: set `"extra": true` on its entry in
`widgets/registry.json`. To offer it in the editors of an instance, list its identifier in `deploy/.env`,
then restart. This edition ships none.

```bash
TRAMEFORMS_EXTRA_WIDGETS=mycompany.my-widget
```

A form that already uses an extra module keeps working when it is disabled.

## Develop

Node.js 24 and PostgreSQL. Copy `.env.example` to `.env` and fill it in.

```bash
npm ci
npx prisma generate && npx prisma migrate dev
npm run dev        # http://localhost:3000
npm test
npm run licenses   # permissive dependencies only
```

Add a widget to the application code: [`docs/widgets/creer-un-widget.md`](docs/widgets/creer-un-widget.md). How
the widget library works: [`docs/widgets/bibliotheque.md`](docs/widgets/bibliotheque.md). User guide:
[`docs/guide/`](docs/guide/README.md) (all in French).

## Questions and problems

Open an [issue](https://github.com/AgenceHbox/trameforms/issues), in English or French. Never paste a key, a
password or real answers in it.

## License

Trameforms is made by [H-Box](https://h-box.fr). It is an independent project, not affiliated with Jotform or
with the other products it connects to; their names belong to their owners.

Copyright © 2026 H-Box SAS. [AGPL-3.0-only](LICENSE), without warranty. If you modify Trameforms and offer
it over a network, you must offer your users the modified source code. The WordPress plugin
(`apps/wordpress/trameforms/`) is a separate program under GPL-2.0-or-later. Third-party components:
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
