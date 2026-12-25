// Vérifie que chaque version de widget épinglée par une FormVersion publiée est encore au
// registre (ADR 0002) ou dans la bibliothèque de l'espace (ADR 0003). À lancer avant de retirer une
// version de widgets/registry.json :
//
//   npx tsx scripts/check-widget-pins.ts
//
// Sortie non nulle si un formulaire publié perdrait la version qu'il a figée.

import "dotenv/config";
import { db } from "../src/lib/db";
import type { FormioSchema } from "../src/lib/jotform/import";
import { pinnedLibraryWidgets } from "../src/lib/widgets/library-store";
import { schemaForRender } from "../src/lib/widgets/pinning";

async function main() {
  const versions = await db.formVersion.findMany({
    where: { publishedAt: { not: null } },
    select: { version: true, schema: true, workspaceId: true, form: { select: { slug: true } } },
  });
  let failures = 0;
  for (const version of versions) {
    const schema = version.schema as FormioSchema;
    const library = await pinnedLibraryWidgets(db, version.workspaceId, schema);
    const { errors } = schemaForRender(schema, undefined, library);
    for (const error of errors) {
      failures += 1;
      console.error(`${version.form.slug} v${version.version} : ${error}`);
    }
  }
  console.log(`${versions.length} versions publiées vérifiées, ${failures} référence(s) de widget introuvable(s).`);
  await db.$disconnect();
  if (failures > 0) process.exit(1);
}

main().catch(async (error) => {
  console.error(error);
  await db.$disconnect();
  process.exit(1);
});
