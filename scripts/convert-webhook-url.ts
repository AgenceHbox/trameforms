// Conversion d'URL webhook historique ↔ WebhookEndpoint (ADR 0001 §4, §9).
//
// Dry-run par défaut ; --apply exécute UNE transaction atomique. La logique (refus, transaction) est
// dans src/lib/webhooks/convert.ts, testée avec une base simulée. Le secret généré n'est jamais affiché.
//
// Usage :
//   npx tsx scripts/convert-webhook-url.ts --form <slug> [--workspace <slug>] [--reverse] [--apply]
//
// Base réelle uniquement (schéma migré). Ne jamais lancer sur la base Exemple de production sans
// validation du projet.

import "dotenv/config";

import { db } from "../src/lib/db";
import { getMode } from "../src/lib/mode";
import { DEFAULT_WORKSPACE_ID } from "../src/lib/tenant/types";
import { applyConversion, planConversion, type ConvertStore } from "../src/lib/webhooks/convert";
import { parseConvertFlags } from "../src/lib/webhooks/convert-flags";

function fail(message: string): never {
  console.error(`Refusé : ${message}.`);
  process.exit(1);
}

const store: ConvertStore = {
  transaction: (fn) =>
    db.$transaction((tx) =>
      fn({
        findEndpointByUrl: (workspaceId, url) =>
          tx.webhookEndpoint.findFirst({ where: { workspaceId, url }, select: { id: true } }),
        createEndpoint: (data) => tx.webhookEndpoint.create({ data, select: { id: true } }),
        countFormsOnEndpoint: (workspaceId, endpointId) =>
          tx.form.count({ where: { workspaceId, webhookEndpointId: endpointId } }),
        updateForm: async (formId, data) => {
          // `select` obligatoire : en retour arrière (`--reverse`), la base peut être à l'état M3, sans
          // les colonnes ajoutées depuis, que Prisma relirait toutes par défaut.
          await tx.form.update({ where: { id: formId }, data, select: { id: true } });
        },
      }),
    ),
};

async function main() {
  const parsed = parseConvertFlags(process.argv.slice(2));
  if (!parsed.ok) fail(parsed.error);
  const flags = parsed.flags;
  const formSlug = flags.form;
  const workspaceSlug = flags.workspace;
  const direction = flags.reverse ? "reverse" : "forward";
  const apply = flags.apply;

  if (!formSlug) fail("--form <slug> requis");

  const encryptionKey = process.env.TRAMEFORMS_ENCRYPTION_KEY;
  if (direction === "forward" && !encryptionKey) fail("TRAMEFORMS_ENCRYPTION_KEY manquant : impossible de chiffrer le secret");

  let workspaceId = DEFAULT_WORKSPACE_ID;
  if (workspaceSlug) {
    const workspace = await db.workspace.findUnique({ where: { slug: workspaceSlug }, select: { id: true } });
    if (!workspace) fail(`espace « ${workspaceSlug} » introuvable`);
    workspaceId = workspace.id;
  }

  const form = await db.form.findUnique({
    where: { workspaceId_slug: { workspaceId, slug: formSlug } },
    select: {
      id: true,
      slug: true,
      workspaceId: true,
      webhookUrl: true,
      webhookEndpointId: true,
      webhookEndpoint: { select: { id: true, url: true } },
    },
  });
  if (!form) fail(`formulaire « ${formSlug} » introuvable dans l'espace ${workspaceId}`);

  const plan = planConversion({ form, direction, mode: getMode() });
  if (!plan.ok) fail(plan.error);

  const label = direction === "forward" ? "Conversion" : "Conversion inverse";
  if (!apply) {
    console.log(`[DRY-RUN] ${label} à appliquer : formulaire ${form.slug} (${form.id}), URL ${plan.url}`);
    console.log("Aucune écriture. Pour appliquer, relancez avec --apply.");
    return;
  }

  const result = await applyConversion(store, form, plan, encryptionKey ?? "");
  console.log(`✓ ${label} appliquée : formulaire ${form.slug} (${form.id}), point de terminaison ${result.endpointId}`);
}

main()
  .catch((error: unknown) => {
    console.error("Échec :", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
