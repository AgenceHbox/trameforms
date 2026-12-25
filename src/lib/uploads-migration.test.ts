// Transition de fichiers FLAT ↔ WORKSPACE (ADR 0001 §6.2.2) : copie vérifiée, reprise idempotente,
// finalize et retour arrière. Tests sur dossiers temporaires réels et store injecté (aucune base).

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  finalize,
  listOrphanFlatFiles,
  migrateToFlat,
  migrateToWorkspace,
  sha256Hex,
  type MigrationRow,
  type MigrationStore,
} from "./uploads-migration";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "trameforms-migrate-"));
  process.env.UPLOAD_DIR = tmp;
});

afterEach(async () => {
  delete process.env.UPLOAD_DIR;
  await rm(tmp, { recursive: true, force: true });
});

const flatFile = (key: string) => path.join(tmp, key);
const wsFile = (workspaceId: string, key: string) => path.join(tmp, workspaceId, key);
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

const row = (id: string, key: string, workspaceId = WS_A, layout: "FLAT" | "WORKSPACE" = "FLAT"): MigrationRow => ({
  id,
  workspaceId,
  storageKey: key,
  storageLayout: layout,
});

function makeStore(rows: MigrationRow[]) {
  const state = rows.map((r) => ({ ...r }));
  const store: MigrationStore & { get: (id: string) => MigrationRow | undefined } = {
    async listFlat(afterId, take) {
      const flat = state.filter((r) => r.storageLayout === "FLAT").sort((a, b) => a.id.localeCompare(b.id));
      const start = afterId == null ? 0 : flat.findIndex((r) => r.id > afterId);
      if (start < 0) return [];
      return flat.slice(start, start + take).map((r) => ({ ...r }));
    },
    async listAll() {
      return state.map((r) => ({ ...r }));
    },
    async setLayout(id, from, to) {
      const found = state.find((r) => r.id === id);
      if (!found || found.storageLayout !== from) return 0;
      found.storageLayout = to;
      return 1;
    },
    async countWorkspaces() {
      return new Set(state.map((r) => r.workspaceId)).size;
    },
    get(id) {
      return state.find((r) => r.id === id);
    },
  };
  return store;
}

describe("migrateToWorkspace", () => {
  it("copie vers WORKSPACE, bascule la colonne, conserve la source, ne laisse aucun .tmp-*", async () => {
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    const c = "c".repeat(32);
    await writeFile(flatFile(a), "alpha");
    await writeFile(flatFile(b), "beta");
    await writeFile(flatFile(c), "gamma");
    const store = makeStore([row("1", a), row("2", b), row("3", c)]);

    const { failed, orphanFiles } = await migrateToWorkspace(store);

    expect(failed).toEqual([]);
    expect(orphanFiles).toEqual([]);
    for (const id of ["1", "2", "3"]) expect(store.get(id)?.storageLayout).toBe("WORKSPACE");
    expect((await readFile(wsFile(WS_A, a))).toString("utf8")).toBe("alpha");
    expect((await readFile(flatFile(a))).toString("utf8")).toBe("alpha"); // source conservée
    expect(sha256Hex(await readFile(wsFile(WS_A, b)))).toBe(sha256("beta")); // SHA-256 identique
    expect((await readdir(path.join(tmp, WS_A))).filter((e) => e.startsWith(".tmp-"))).toEqual([]);
  });

  it("est reprenable : un .tmp-* restant est supprimé, une cible déjà présente est réutilisée", async () => {
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    await writeFile(flatFile(a), "alpha");
    await writeFile(flatFile(b), "beta");
    // Simule une interruption à mi-lot : un .tmp-* traîne et une copie valide existe déjà.
    await mkdir(path.join(tmp, WS_A), { recursive: true });
    await writeFile(path.join(tmp, WS_A, `.tmp-${b}`), "reste d'une passe interrompue");
    await writeFile(wsFile(WS_A, a), "alpha");
    const store = makeStore([row("1", a), row("2", b)]);

    const { failed } = await migrateToWorkspace(store);

    expect(failed).toEqual([]);
    expect(store.get("1")?.storageLayout).toBe("WORKSPACE");
    expect(store.get("2")?.storageLayout).toBe("WORKSPACE");
    expect((await readFile(wsFile(WS_A, b))).toString("utf8")).toBe("beta");
    expect((await readdir(path.join(tmp, WS_A))).filter((e) => e.startsWith(".tmp-"))).toEqual([]);
  });

  it("une source manquante reste FLAT, est listée, et la commande échoue", async () => {
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    await writeFile(flatFile(a), "alpha");
    // b : aucune source sur le disque.
    const store = makeStore([row("1", a), row("2", b)]);

    const { failed } = await migrateToWorkspace(store);

    expect(failed.map((f) => f.row.id)).toEqual(["2"]);
    expect(store.get("1")?.storageLayout).toBe("WORKSPACE");
    expect(store.get("2")?.storageLayout).toBe("FLAT");
  });
});

describe("finalize", () => {
  it("supprime les sources plates des lignes WORKSPACE après revérification", async () => {
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    await writeFile(flatFile(a), "alpha");
    await writeFile(flatFile(b), "beta");
    const store = makeStore([row("1", a), row("2", b)]);
    await migrateToWorkspace(store);

    const failed = await finalize(store);

    expect(failed).toEqual([]);
    await expect(readFile(flatFile(a))).rejects.toBeTruthy();
    await expect(readFile(flatFile(b))).rejects.toBeTruthy();
    expect((await readFile(wsFile(WS_A, a))).toString("utf8")).toBe("alpha");
  });
});

describe("migrateToFlat", () => {
  it("refuse le retour arrière avec plus d'un espace", async () => {
    const store = makeStore([row("1", "a".repeat(32), WS_A, "WORKSPACE"), row("2", "b".repeat(32), WS_B, "WORKSPACE")]);
    await expect(migrateToFlat(store)).rejects.toThrow(/plus d'un espace/);
  });

  it("recopie la copie WORKSPACE vers le disque plat après finalize", async () => {
    const a = "a".repeat(32);
    await writeFile(flatFile(a), "alpha");
    const store = makeStore([row("1", a)]);
    await migrateToWorkspace(store);
    await finalize(store); // source plate supprimée

    const { failed } = await migrateToFlat(store);

    expect(failed).toEqual([]);
    expect(store.get("1")?.storageLayout).toBe("FLAT");
    expect((await readFile(flatFile(a))).toString("utf8")).toBe("alpha");
  });

  it("simple bascule quand la source plate est encore présente (sans finalize)", async () => {
    const a = "a".repeat(32);
    await writeFile(flatFile(a), "alpha");
    const store = makeStore([row("1", a)]);
    await migrateToWorkspace(store); // source plate conservée

    const { failed } = await migrateToFlat(store);

    expect(failed).toEqual([]);
    expect(store.get("1")?.storageLayout).toBe("FLAT");
    expect((await readFile(flatFile(a))).toString("utf8")).toBe("alpha");
  });
});

describe("listOrphanFlatFiles", () => {
  it("liste les fichiers orphelins du disque plat, sans les copier", async () => {
    const a = "a".repeat(32);
    const orphan = "o".repeat(32);
    await writeFile(flatFile(a), "alpha");
    await writeFile(flatFile(orphan), "orphelin");
    const store = makeStore([row("1", a)]);

    expect(await listOrphanFlatFiles(store)).toEqual([orphan]);
  });
});
