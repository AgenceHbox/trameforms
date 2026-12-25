// Tests unitaires des primitives SQL de quotas (src/lib/tenant/quotas-sql.ts). La forme SQL exacte
// (INSERT … ON CONFLICT … WHERE … RETURNING, pg_advisory_xact_lock) est vérifiée par le script
// scripts/quotas-concurrency-check.ts sur une base réelle ; ici on vérifie le contrat de la couche
// (valeur renvoyée / null, verrou posé avant comptage) sur un client injecté.

import { describe, expect, it, vi } from "vitest";
import { countUnderLock, incrementConditional, type SqlClient } from "./quotas-sql";

function client(rows: { value?: bigint; n?: number }[]): SqlClient & { lockCalls: number } {
  const c = {
    lockCalls: 0,
    $executeRaw: vi.fn(async () => {
      c.lockCalls += 1;
      return 1;
    }),
    $queryRaw: vi.fn(async () => rows),
  };
  return c;
}

describe("incrementConditional", () => {
  it("renvoie la nouvelle valeur quand une ligne est retournée", async () => {
    const tx = client([{ value: BigInt(42) }]);
    await expect(incrementConditional(tx, { workspaceId: "w", metric: "submissions", period: "2027-01", by: 1, limit: 11 })).resolves.toBe(42);
  });

  it("renvoie null quand aucune ligne n'est retournée (quota atteint)", async () => {
    const tx = client([]);
    await expect(incrementConditional(tx, { workspaceId: "w", metric: "submissions", period: "2027-01", by: 1, limit: 11 })).resolves.toBeNull();
  });
});

describe("countUnderLock", () => {
  it("pose le verrou consultatif puis renvoie le comptage", async () => {
    const tx = client([{ n: 5 }]);
    await expect(countUnderLock(tx, { workspaceId: "w", metric: "forms" })).resolves.toBe(5);
    expect(tx.lockCalls).toBe(1);
  });

  it("renvoie 0 quand le comptage est vide", async () => {
    const tx = client([]);
    await expect(countUnderLock(tx, { workspaceId: "w", metric: "forms" })).resolves.toBe(0);
  });

  it("refuse un métrique dénombrable inconnu", async () => {
    const tx = client([]);
    await expect(countUnderLock(tx, { workspaceId: "w", metric: "inconnu" })).rejects.toThrow("Métrique dénombrable inconnue");
  });
});
