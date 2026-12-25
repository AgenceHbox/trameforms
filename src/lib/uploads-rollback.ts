// Vérification disque préalable au retour vers l'image antérieure (ADR 0001 §10.1) : chaque pièce
// FLAT a son fichier `UPLOAD_DIR/<storageKey>` présent, de même taille et SHA-256 que la copie
// WORKSPACE quand elle existe (cas d'un `--to flat` après `--finalize`, qui recopie). L'ancienne
// image ne sachant pas se protéger elle-même, ce contrôle est une étape de procédure à réussir avant
// `down.sql` M3/M2 et avant tout démarrage de l'image antérieure.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { sha256Hex, type MigrationRow, type MigrationStore } from "./uploads-migration";
import { uploadDir, workspaceStoragePath } from "./uploads";

export type RollbackFailure = { row: MigrationRow; reason: string };

async function fileMeta(filePath: string): Promise<{ size: number; sha256: string } | null> {
  try {
    const data = await readFile(filePath);
    return { size: data.byteLength, sha256: sha256Hex(data) };
  } catch {
    return null;
  }
}

export async function checkFlatAttachment(
  row: Pick<MigrationRow, "workspaceId" | "storageKey">,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const flat = path.join(uploadDir(), row.storageKey);
  const flatMeta = await fileMeta(flat);
  if (!flatMeta) return { ok: false, reason: "fichier plat absent" };

  let wsPath: string | null;
  try {
    wsPath = workspaceStoragePath(row.workspaceId, row.storageKey);
  } catch {
    wsPath = null; // espace invalide : aucune copie à comparer, le fichier plat reste exigé
  }
  const wsMeta = wsPath ? await fileMeta(wsPath) : null;
  if (wsMeta && (wsMeta.size !== flatMeta.size || wsMeta.sha256 !== flatMeta.sha256)) {
    return { ok: false, reason: "divergence avec la copie WORKSPACE" };
  }
  return { ok: true };
}

export async function rollbackCheck(store: Pick<MigrationStore, "listAll">): Promise<RollbackFailure[]> {
  const failed: RollbackFailure[] = [];
  const rows = await store.listAll();
  for (const row of rows) {
    if (row.storageLayout !== "FLAT") continue;
    const result = await checkFlatAttachment(row);
    if (!result.ok) failed.push({ row, reason: result.reason });
  }
  return failed;
}
