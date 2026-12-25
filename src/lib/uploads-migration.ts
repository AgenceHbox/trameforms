// Logique pure de transition de fichiers FLAT ↔ WORKSPACE (ADR 0001 §6.2.2), testable sans base :
// copie vérifiée (taille + SHA-256), fsync, rename atomique, reprise idempotente, finalize et retour
// arrière. Le `store` injecté fournit les lignes et les bascules de colonne ; le disque est
// `UPLOAD_DIR` (lu à l'exécution, comme dans `uploads.ts`).

import { createHash } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { STORAGE_KEY_PATTERN, uploadDir, workspaceStoragePath } from "./uploads";

export type MigrationLayout = "FLAT" | "WORKSPACE";

export type MigrationRow = {
  id: string;
  workspaceId: string;
  storageKey: string;
  storageLayout: MigrationLayout;
};

export type MigrationStore = {
  // Lignes FLAT, paginées par id (curseur), pour migrer vers WORKSPACE.
  listFlat(afterId: string | null, take: number): Promise<MigrationRow[]>;
  // Toutes les lignes (finalize, retour arrière, orphelins du disque plat).
  listAll(): Promise<MigrationRow[]>;
  // Bascule la disposition d'une ligne, conditionnée sur l'état courant (atomique, idempotente).
  setLayout(id: string, from: MigrationLayout, to: MigrationLayout): Promise<number>;
  // Nombre d'espaces distincts (garde du retour arrière).
  countWorkspaces(): Promise<number>;
};

export const MIGRATION_BATCH = 100;

// --- Outils fs -------------------------------------------------------------

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sameContent(a: string, b: string): Promise<boolean> {
  const [ab, bb] = await Promise.all([readFile(a).catch(() => null), readFile(b).catch(() => null)]);
  if (!ab || !bb) return false;
  if (ab.byteLength !== bb.byteLength) return false;
  return sha256Hex(ab) === sha256Hex(bb);
}

// Supprime les temporaires `.tmp-*` restés d'une passe interrompue (reprise idempotente).
async function cleanupTmp(dir: string): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return; // dossier inexistant : rien à nettoyer
  }
  for (const entry of entries) {
    if (entry.startsWith(".tmp-")) await unlink(path.join(dir, entry)).catch(() => undefined);
  }
}

// Copie source → temporaire, fsync, puis contrôle taille + SHA-256 de la copie contre la source.
async function copyVerified(src: string, tmp: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  let data: Buffer;
  try {
    data = await readFile(src);
  } catch (error) {
    return { ok: false, reason: `source absente : ${error instanceof Error ? error.message : String(error)}` };
  }
  try {
    const handle = await open(tmp, "wx");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    return { ok: false, reason: `écriture du temporaire : ${error instanceof Error ? error.message : String(error)}` };
  }
  if (!(await sameContent(src, tmp))) return { ok: false, reason: "contrôle taille/SHA-256 échoué" };
  return { ok: true };
}

// --- Migrer FLAT → WORKSPACE -------------------------------------------------

// Copie vérifiée d'une pièce FLAT vers UPLOAD_DIR/<workspaceId>/<storageKey>. Idempotente : un
// `.tmp-*` restant est supprimé, une cible déjà présente et conforme est réutilisée, une cible déjà
// présente et divergente est un échec. La source n'est jamais supprimée.
export async function copyAttachmentToWorkspace(
  row: Pick<MigrationRow, "workspaceId" | "storageKey">,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const src = path.join(uploadDir(), row.storageKey);
    const destDir = path.join(uploadDir(), row.workspaceId);
    const dest = workspaceStoragePath(row.workspaceId, row.storageKey);
    const tmp = path.join(destDir, `.tmp-${row.storageKey}`);

    await mkdir(destDir, { recursive: true });
    await cleanupTmp(destDir);

    if (await exists(dest)) {
      // Reprise après un rename sans UPDATE : la cible existe déjà, on la vérifie.
      return (await sameContent(src, dest)) ? { ok: true } : { ok: false, reason: "copie existante divergente" };
    }

    const copied = await copyVerified(src, tmp);
    if (!copied.ok) {
      await unlink(tmp).catch(() => undefined);
      return copied;
    }
    await rename(tmp, dest);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export type MigrationFailure = { row: MigrationRow; reason: string };

// Fichiers du disque plat (UPLOAD_DIR/<storageKey>) qu'aucune ligne ne cite : listés, jamais copiés
// (la purge normale s'en charge).
export async function listOrphanFlatFiles(store: Pick<MigrationStore, "listAll">): Promise<string[]> {
  const rows = await store.listAll();
  const known = new Set(rows.map((row) => row.storageKey));
  let entries: string[];
  try {
    entries = await readdir(uploadDir());
  } catch {
    return [];
  }
  return entries.filter((entry) => STORAGE_KEY_PATTERN.test(entry) && !known.has(entry));
}

// Migre toutes les lignes FLAT vers WORKSPACE, par lots. Une pièce dont la source manque ou dont le
// contrôle échoue reste FLAT et est listée ; la passe échoue (liste non vide) en fin de commande.
export async function migrateToWorkspace(store: MigrationStore): Promise<{ failed: MigrationFailure[]; orphanFiles: string[] }> {
  const failed: MigrationFailure[] = [];
  let afterId: string | null = null;
  for (;;) {
    const rows = await store.listFlat(afterId, MIGRATION_BATCH);
    if (rows.length === 0) break;
    for (const row of rows) {
      const result = await copyAttachmentToWorkspace(row);
      if (!result.ok) {
        failed.push({ row, reason: result.reason });
        continue;
      }
      // Seulement alors la colonne bascule (conditionnée sur FLAT : idempotente, jamais une ligne
      // WORKSPACE sans fichier vérifié).
      await store.setLayout(row.id, "FLAT", "WORKSPACE");
    }
    afterId = rows[rows.length - 1].id;
  }
  const orphanFiles = await listOrphanFlatFiles(store);
  return { failed, orphanFiles };
}

// --- Finalize (suppression des sources plates des lignes WORKSPACE) ---------

// Supprime la source plate d'une ligne WORKSPACE, après revérification du SHA-256 de la copie.
export async function finalizeAttachment(
  row: Pick<MigrationRow, "workspaceId" | "storageKey">,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const src = path.join(uploadDir(), row.storageKey);
  const copy = workspaceStoragePath(row.workspaceId, row.storageKey);
  if (!(await exists(copy))) return { ok: false, reason: "copie WORKSPACE absente" };
  if (!(await exists(src))) return { ok: false, reason: "source plate absente" };
  if (!(await sameContent(src, copy))) return { ok: false, reason: "SHA-256 divergent entre source et copie" };
  await unlink(src).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  return { ok: true };
}

export async function finalize(store: MigrationStore): Promise<MigrationFailure[]> {
  const failed: MigrationFailure[] = [];
  const rows = await store.listAll();
  for (const row of rows) {
    if (row.storageLayout !== "WORKSPACE") continue;
    const result = await finalizeAttachment(row);
    if (!result.ok) failed.push({ row, reason: result.reason });
  }
  return failed;
}

// --- Retour arrière WORKSPACE → FLAT ----------------------------------------

// Recopie vérifiée d'une pièce WORKSPACE vers le disque plat, ou simple contrôle du SHA-256 si la
// source plate est encore présente (cas sans --finalize).
export async function copyAttachmentToFlat(
  row: Pick<MigrationRow, "workspaceId" | "storageKey">,
): Promise<{ ok: true; copied: boolean } | { ok: false; reason: string }> {
  try {
    const srcFlat = path.join(uploadDir(), row.storageKey);
    const srcWs = workspaceStoragePath(row.workspaceId, row.storageKey);
    const tmp = path.join(uploadDir(), `.tmp-${row.storageKey}`);

    if (await exists(srcFlat)) {
      return (await sameContent(srcFlat, srcWs)) ? { ok: true, copied: false } : { ok: false, reason: "source plate divergente" };
    }

    await mkdir(uploadDir(), { recursive: true });
    await cleanupTmp(uploadDir());
    const copied = await copyVerified(srcWs, tmp);
    if (!copied.ok) {
      await unlink(tmp).catch(() => undefined);
      return copied;
    }
    await rename(tmp, srcFlat);
    return { ok: true, copied: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

// Retour arrière d'un espace unique (ADR 0001 §3) : refusé s'il existe plus d'un espace.
export async function migrateToFlat(store: MigrationStore): Promise<{ failed: MigrationFailure[] }> {
  if ((await store.countWorkspaces()) > 1) {
    throw new Error("Retour refusé : plus d'un espace — revenez d'abord à un seul espace avant « --to flat ».");
  }
  const failed: MigrationFailure[] = [];
  const rows = await store.listAll();
  for (const row of rows) {
    if (row.storageLayout !== "WORKSPACE") continue;
    const result = await copyAttachmentToFlat(row);
    if (!result.ok) {
      failed.push({ row, reason: result.reason });
      continue;
    }
    await store.setLayout(row.id, "WORKSPACE", "FLAT");
  }
  return { failed };
}
