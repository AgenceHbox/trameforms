// Fermeture et limite de réponses d'un formulaire (src/lib/forms.ts). La forme SQL exacte du verrou
// consultatif est celle des quotas (src/lib/tenant/quotas-sql.ts) ; ici on vérifie le contrat de la
// couche : état de fermeture, message, verrou posé avant comptage, et non-dépassement sous concurrence.

import { describe, expect, it, vi } from "vitest";
import { assertWithinSubmissionLimit, closedMessage, CLOSED_DEFAULT_MESSAGE, formClosure, FormClosedError } from "./forms";

const NOW = new Date("2026-12-07T12:00:00.000Z");

describe("formClosure", () => {
  it("ferme par date passée", () => {
    expect(formClosure({ closeAt: new Date("2026-12-07T11:59:59Z"), maxSubmissions: null }, 0, NOW)).toEqual({
      closed: true,
      reason: "date",
    });
  });

  it("reste ouvert avant la date (borne incluse : ferme à l'heure dite)", () => {
    expect(formClosure({ closeAt: new Date("2026-12-07T12:00:00Z"), maxSubmissions: null }, 0, NOW)).toEqual({
      closed: true,
      reason: "date",
    });
    expect(formClosure({ closeAt: new Date("2026-12-07T12:00:01Z"), maxSubmissions: null }, 0, NOW)).toEqual({
      closed: false,
      reason: null,
    });
  });

  it("ferme par limite de réponses atteinte", () => {
    expect(formClosure({ closeAt: null, maxSubmissions: 5 }, 5, NOW)).toEqual({ closed: true, reason: "limit" });
    expect(formClosure({ closeAt: null, maxSubmissions: 5 }, 6, NOW)).toEqual({ closed: true, reason: "limit" });
    expect(formClosure({ closeAt: null, maxSubmissions: 5 }, 4, NOW)).toEqual({ closed: false, reason: null });
  });

  it("sans réglage : jamais fermé (rendu inchangé)", () => {
    expect(formClosure({ closeAt: null, maxSubmissions: null }, 0, NOW)).toEqual({ closed: false, reason: null });
  });

  it("la date prime sur la limite quand les deux ferment", () => {
    expect(formClosure({ closeAt: new Date("2026-12-01T00:00:00Z"), maxSubmissions: 1 }, 1, NOW)).toEqual({
      closed: true,
      reason: "date",
    });
  });
});

describe("closedMessage", () => {
  it("rend le message personnalisé, trimé", () => {
    expect(closedMessage({ closedMessage: "  Fermé pour travaux.  " })).toBe("Fermé pour travaux.");
  });

  it("retombe sur le message neutre par défaut", () => {
    expect(closedMessage({ closedMessage: null })).toBe(CLOSED_DEFAULT_MESSAGE);
    expect(closedMessage({ closedMessage: "" })).toBe(CLOSED_DEFAULT_MESSAGE);
    expect(closedMessage({ closedMessage: "   " })).toBe(CLOSED_DEFAULT_MESSAGE);
  });
});

describe("assertWithinSubmissionLimit", () => {
  function tx(rows: { n: number }[]) {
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

  it("pose le verrou consultatif avant de compter, et accepte sous la limite", async () => {
    const t = tx([{ n: 3 }]);
    await assertWithinSubmissionLimit(t, { workspaceId: "w", formId: "f", maxSubmissions: 5 });
    expect(t.lockCalls).toBe(1);
    expect(t.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(t.$queryRaw.mock.invocationCallOrder[0]);
  });

  it("refuse (FormClosedError) dès que la limite est atteinte ou dépassée", async () => {
    await expect(assertWithinSubmissionLimit(tx([{ n: 5 }]), { workspaceId: "w", formId: "f", maxSubmissions: 5 })).rejects.toBeInstanceOf(FormClosedError);
    await expect(assertWithinSubmissionLimit(tx([{ n: 6 }]), { workspaceId: "w", formId: "f", maxSubmissions: 5 })).rejects.toBeInstanceOf(FormClosedError);
  });

  it("compte 0 quand aucun comptage n'est retourné", async () => {
    const t = tx([]);
    await assertWithinSubmissionLimit(t, { workspaceId: "w", formId: "f", maxSubmissions: 1 });
    expect(t.lockCalls).toBe(1);
  });

  it("sous concurrence : N soumissions parallèles, limite M < N, jamais plus de M créées", async () => {
    const M = 5;
    const N = 20;
    const state = { submissions: 0 };
    // Le verrou consultatif est simulé par un mutex tenu pendant la transaction : verrou → comptage →
    // création (dans la même transaction), relâché au « commit ». Le comptage lit l'état courant.
    let tail: Promise<unknown> = Promise.resolve();
    const lock = {
      run<T>(fn: () => Promise<T>): Promise<T> {
        const run = tail.then(fn, fn);
        tail = run.then(() => undefined, () => undefined);
        return run;
      },
    };
    const makeTx = () => ({
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => [{ n: state.submissions }]),
    });

    const submit = () =>
      lock.run(async () => {
        const t = makeTx();
        await assertWithinSubmissionLimit(t, { workspaceId: "w", formId: "f", maxSubmissions: M });
        state.submissions += 1; // création de la soumission, dans la même transaction
      });

    const results = await Promise.allSettled(Array.from({ length: N }, submit));
    const created = results.filter((r) => r.status === "fulfilled").length;
    const refused = results.filter((r) => r.status === "rejected" && r.reason instanceof FormClosedError).length;

    expect(state.submissions).toBe(M);
    expect(created).toBe(M);
    expect(refused).toBe(N - M);
  });
});
