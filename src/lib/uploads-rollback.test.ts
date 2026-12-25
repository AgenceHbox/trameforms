// Contrôle disque préalable au retour vers l'image antérieure (ADR 0001 §10.1) : chaque pièce FLAT a
// son fichier présent, de même taille et SHA-256 que la copie WORKSPACE quand elle existe.

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkFlatAttachment, rollbackCheck } from "./uploads-rollback";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "trameforms-rollback-"));
  process.env.UPLOAD_DIR = tmp;
});

afterEach(async () => {
  delete process.env.UPLOAD_DIR;
  await rm(tmp, { recursive: true, force: true });
});

const flatFile = (key: string) => path.join(tmp, key);
const wsFile = (key: string) => path.join(tmp, WS_A, key);

const row = (id: string, key: string) => ({ id, workspaceId: WS_A, storageKey: key, storageLayout: "FLAT" as const });

describe("checkFlatAttachment", () => {
  it("passe quand le fichier plat est présent et qu'aucune copie WORKSPACE n'existe", async () => {
    await writeFile(flatFile("a".repeat(32)), "alpha");
    expect(await checkFlatAttachment(row("1", "a".repeat(32)))).toEqual({ ok: true });
  });

  it("échoue quand le fichier plat est absent", async () => {
    const result = await checkFlatAttachment(row("1", "a".repeat(32)));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("absent");
  });

  it("passe quand le fichier plat concorde avec la copie WORKSPACE", async () => {
    const key = "a".repeat(32);
    await writeFile(flatFile(key), "alpha");
    await mkdir(path.join(tmp, WS_A), { recursive: true });
    await writeFile(wsFile(key), "alpha");
    expect(await checkFlatAttachment(row("1", key))).toEqual({ ok: true });
  });

  it("échoue quand la copie WORKSPACE diverge du fichier plat", async () => {
    const key = "a".repeat(32);
    await writeFile(flatFile(key), "alpha");
    await mkdir(path.join(tmp, WS_A), { recursive: true });
    await writeFile(wsFile(key), "BETA");
    const result = await checkFlatAttachment(row("1", key));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("divergence");
  });
});

describe("rollbackCheck", () => {
  it("ne liste que les pièces FLAT en échec, dans l'ordre", async () => {
    const good = "a".repeat(32);
    const missing = "b".repeat(32);
    await writeFile(flatFile(good), "alpha");
    const store = {
      listAll: async () => [
        { ...row("1", good) },
        { ...row("2", missing) },
        { ...row("3", "c".repeat(32)), storageLayout: "WORKSPACE" as const }, // ignorée
      ],
    };

    const failed = await rollbackCheck(store);

    expect(failed.map((f) => f.row.id)).toEqual(["2"]);
  });
});
