// Chemins de pièces selon la disposition (ADR 0001 §6.2.1) : FLAT → UPLOAD_DIR/<storageKey>,
// WORKSPACE → UPLOAD_DIR/<workspaceId>/<storageKey>, avec refus de traversée et confinement de chaque
// espace à son dossier. Tests sur dossiers temporaires réels (aucun accès à la base).

import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { systemContext } from "./tenant/types";
import { readStoredFile, removeFile, saveFile, storageLayoutForMode, workspaceStoragePath } from "./uploads";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const KEY = "K".repeat(32);

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), "trameforms-uploads-"));
  process.env.UPLOAD_DIR = tmp;
});

afterEach(async () => {
  delete process.env.UPLOAD_DIR;
  await rm(tmp, { recursive: true, force: true });
});

describe("storageLayoutForMode", () => {
  it("self-hosted reste FLAT, saas toujours WORKSPACE", () => {
    expect(storageLayoutForMode("self-hosted")).toBe("FLAT");
    expect(storageLayoutForMode("saas")).toBe("WORKSPACE");
  });
});

describe("workspaceStoragePath", () => {
  it("place la pièce sous UPLOAD_DIR/<workspaceId>/<storageKey>", () => {
    expect(workspaceStoragePath(WS_A, KEY)).toBe(path.join(tmp, WS_A, KEY));
  });

  it("refuse un identifiant d'espace qui n'est pas un UUID (traversée)", () => {
    expect(() => workspaceStoragePath("../../etc", KEY)).toThrow(/espace/);
    expect(() => workspaceStoragePath("not-a-uuid", KEY)).toThrow(/espace/);
  });

  it("refuse une clé de stockage invalide", () => {
    expect(() => workspaceStoragePath(WS_A, "../etc")).toThrow(/Clé de stockage/);
  });
});

describe("écriture/lecture/suppression selon la disposition", () => {
  it("écrit et relit une pièce WORKSPACE dans le dossier de SON espace, jamais ailleurs", async () => {
    const bytes = new Uint8Array(Buffer.from("contenu de A", "utf8"));
    await saveFile(systemContext(WS_A), KEY, "WORKSPACE", bytes);

    // Le fichier est dans UPLOAD_DIR/<WS_A>/<KEY>, pas sur le disque plat ni chez B.
    expect((await readFile(path.join(tmp, WS_A, KEY))).toString("utf8")).toBe("contenu de A");
    await expect(readFile(path.join(tmp, KEY))).rejects.toBeTruthy();
    await expect(readFile(path.join(tmp, WS_B, KEY))).rejects.toBeTruthy();

    expect((await readStoredFile(systemContext(WS_A), KEY, "WORKSPACE")).toString("utf8")).toBe("contenu de A");
  });

  it("écrit et relit une pièce FLAT sur le disque plat (comportement self-hosted)", async () => {
    await saveFile(systemContext(WS_A), KEY, "FLAT", new Uint8Array(Buffer.from("plat", "utf8")));
    expect((await readFile(path.join(tmp, KEY))).toString("utf8")).toBe("plat");
    expect((await readStoredFile(systemContext(WS_A), KEY, "FLAT")).toString("utf8")).toBe("plat");
  });

  it("une suppression chez A ne touche pas la pièce de B", async () => {
    const keyA = "A".repeat(32);
    const keyB = "B".repeat(32);
    await saveFile(systemContext(WS_A), keyA, "WORKSPACE", new Uint8Array(Buffer.from("a", "utf8")));
    await saveFile(systemContext(WS_B), keyB, "WORKSPACE", new Uint8Array(Buffer.from("b", "utf8")));

    await removeFile(systemContext(WS_A), keyA, "WORKSPACE");

    await expect(readFile(path.join(tmp, WS_A, keyA))).rejects.toBeTruthy();
    expect((await readFile(path.join(tmp, WS_B, keyB))).toString("utf8")).toBe("b");
  });
});
