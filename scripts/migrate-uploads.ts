// Transition de fichiers FLAT ↔ WORKSPACE (ADR 0001 §6.2.2), copiée et vérifiée, reprenable.
//
//   npx tsx scripts/migrate-uploads.ts --to workspace   # FLAT → WORKSPACE (par lots de 100)
//   npx tsx scripts/migrate-uploads.ts --finalize       # supprime les sources plates des lignes WORKSPACE
//   npx tsx scripts/migrate-uploads.ts --to flat        # retour arrière (espace unique)
//
// L'application doit être arrêtée ou restée en self-hosted ; sauvegarder le volume `uploads` avant.
// Base réelle uniquement (prisma migrate deploy au préalable). Ne jamais lancer sur une base Exemple de
// production sans validation du projet. Le disque est `UPLOAD_DIR` (même variable que l'application).
//
// La logique copie/vérifie/bascule vit dans `src/lib/uploads-migration.ts` (pure, testée) ; ce script
// fournit l'accès réel à la base.

import "dotenv/config";
import { db } from "../src/lib/db";
import {
  finalize,
  migrateToFlat,
  migrateToWorkspace,
  type MigrationFailure,
  type MigrationStore,
} from "../src/lib/uploads-migration";

type Row = { id: string; workspaceId: string; storageKey: string; storageLayout: "FLAT" | "WORKSPACE" };

const store: MigrationStore = {
  listFlat: async (afterId, take) => {
    // Borne « id > dernier traité », jamais `cursor` + `skip: 1` : la ligne du curseur vient de passer
    // en WORKSPACE, elle ne répond plus au filtre et `skip` sauterait la première pièce du lot suivant.
    const rows = await db.attachment.findMany({
      where: { storageLayout: "FLAT", ...(afterId ? { id: { gt: afterId } } : {}) },
      take,
      orderBy: { id: "asc" },
      select: { id: true, workspaceId: true, storageKey: true, storageLayout: true },
    });
    return rows as unknown as Row[];
  },
  listAll: async () => {
    const rows = await db.attachment.findMany({
      select: { id: true, workspaceId: true, storageKey: true, storageLayout: true },
    });
    return rows as unknown as Row[];
  },
  setLayout: async (id, from, to) => {
    const result = await db.attachment.updateMany({ where: { id, storageLayout: from }, data: { storageLayout: to } });
    return result.count;
  },
  countWorkspaces: async () => db.workspace.count(),
};

function reportFailures(label: string, failed: MigrationFailure[]): void {
  for (const failure of failed) {
    console.error(`  — ${failure.row.storageKey} (${failure.row.id}) : ${failure.reason}`);
  }
  console.error(`${label} : ${failed.length} pièce(s) n'ont pas pu être traitées.`);
  process.exitCode = 1;
}

async function main() {
  const sub = process.argv[2];
  const target = process.argv[3];

  if (sub === "--to" && target === "workspace") {
    const { failed, orphanFiles } = await migrateToWorkspace(store);
    if (orphanFiles.length > 0) {
      console.log(`Fichiers orphelins du disque plat (listés, non copiés) : ${orphanFiles.join(", ")}`);
    }
    if (failed.length > 0) {
      reportFailures("Migration FLAT → WORKSPACE incomplète", failed);
    } else {
      console.log("Migration FLAT → WORKSPACE terminée ; les sources plates ne sont pas supprimées.");
    }
  } else if (sub === "--finalize") {
    const failed = await finalize(store);
    if (failed.length > 0) {
      reportFailures("Finalize incomplet", failed);
    } else {
      console.log("Sources plates des lignes WORKSPACE supprimées.");
    }
  } else if (sub === "--to" && target === "flat") {
    try {
      const { failed } = await migrateToFlat(store);
      if (failed.length > 0) {
        reportFailures("Retour WORKSPACE → FLAT incomplet", failed);
      } else {
        console.log("Retour WORKSPACE → FLAT terminé.");
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  } else {
    console.error("Usage : npx tsx scripts/migrate-uploads.ts --to workspace | --finalize | --to flat");
    process.exitCode = 1;
  }

  await db.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
