// Publie un schéma (sortie de import-jotform.ts) comme nouvelle version immuable d'un formulaire.
//
//   npx tsx scripts/publish-form.ts --slug contact-exemple --title "Exemple Formulaire contact" \
//     --schema contact.json [--webhook https://…] [--jotform-compat 200000000000001] \
//     [--close-at 2026-12-24T18:00Z] [--max-submissions 500] [--closed-message "Fermé."] [--draft] [--force]
//
// --draft dépose le schéma en brouillon : statut DRAFT (le formulaire n'est jamais servi
// publiquement) et FormVersion à publishedAt nul, sans épinglage (l'épinglage a lieu à la
// publication depuis l'admin). Utile pour importer un lot sans ouvrir les formulaires.
//
// Le formulaire est créé s'il n'existe pas. S'il existe déjà, SEULS les réglages explicitement
// fournis sont mis à jour : un appel sans --webhook n'efface pas le webhook existant (l'ancien
// upsert le remettait à null à chaque republication). Chaque appel crée une nouvelle FormVersion
// figée ; les versions publiées ne sont jamais réécrites. --close-at attend une date/heure ISO
// (interprétée en UTC) ; --max-submissions un entier >= 1 ; --closed-message 500 caractères au plus.
// Un slug existant est refusé par défaut ; --force autorise explicitement une nouvelle version.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { db } from "../src/lib/db";
import { publishSchema } from "../src/lib/drafts";
import { parseMode } from "../src/lib/mode";
import { checkWebhookUrl } from "../src/lib/webhook-url";

const { values } = parseArgs({
  options: {
    slug: { type: "string" },
    title: { type: "string" },
    schema: { type: "string" },
    webhook: { type: "string" },
    "jotform-compat": { type: "string" },
    "close-at": { type: "string" },
    "max-submissions": { type: "string" },
    "closed-message": { type: "string" },
    draft: { type: "boolean" },
    force: { type: "boolean", default: false },
  },
});

if (!values.slug || !values.title || !values.schema) {
  console.error(
    "Usage : --slug <slug> --title <titre> --schema <fichier.json> [--webhook <url>] [--jotform-compat <formID>] [--close-at <ISO>] [--max-submissions <n>] [--closed-message <texte>] [--draft] [--force]",
  );
  process.exit(1);
}

if (values.webhook !== undefined) {
  const check = checkWebhookUrl(values.webhook);
  if (!check.ok) {
    console.error(check.error);
    process.exit(1);
  }
}

const closeAt: Date | undefined = (() => {
  if (values["close-at"] === undefined) return undefined;
  const date = new Date(values["close-at"]);
  if (Number.isNaN(date.getTime())) {
    console.error("--close-at : date/heure invalide (format ISO attendu, ex. 2026-12-24T18:00Z).");
    process.exit(1);
  }
  return date;
})();

const maxSubmissions: number | undefined = (() => {
  if (values["max-submissions"] === undefined) return undefined;
  const n = Number(values["max-submissions"]);
  if (!Number.isInteger(n) || n < 1) {
    console.error("--max-submissions : entier >= 1 attendu.");
    process.exit(1);
  }
  return n;
})();

const closedMessage: string | undefined = (() => {
  if (values["closed-message"] === undefined) return undefined;
  if (values["closed-message"].length > 500) {
    console.error("--closed-message : 500 caractères au plus.");
    process.exit(1);
  }
  return values["closed-message"];
})();

const slug = values.slug;
const file = JSON.parse(readFileSync(values.schema, "utf-8"));
// Accepte la sortie complète d'import-jotform.ts ou un schéma Formio nu. Chaque widget est
// épinglé sur la version courante du registre (ADR 0002) : la FormVersion la garde à vie.
const schema = file.schema ?? file;
const thankYouUrl: string | undefined = file.thankYouUrl;

async function main() {
  // Le mode de l'instance est passé explicitement (parseMode, sans le verrou d'ouverture) : en
  // saas, publishSchema refuse tout schéma qui porte du code exécutable.
  const { form, version, created } = await publishSchema(
    db,
    {
      slug,
      title: values.title!,
      webhookUrl: values.webhook,
      thankYouUrl,
      legacyFormId: values["jotform-compat"],
      closeAt,
      maxSubmissions,
      closedMessage,
      draft: values.draft,
    },
    schema,
    undefined,
    undefined,
    values.force,
    parseMode(process.env.TRAMEFORMS_MODE),
  );

  const kept = created
    ? "formulaire créé"
    : "réglages non fournis conservés";
  const etat = values.draft ? "brouillon" : "publiée";
  const portee = values.draft ? "statut DRAFT, invisible publiquement" : `webhook : ${form.webhookUrl ?? "aucun"}`;
  console.log(`${form.slug} v${version.version} ${etat} (${form.payloadFormat}, ${portee} — ${kept}).`);
  await db.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await db.$disconnect();
  process.exit(1);
});
