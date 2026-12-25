import { describe, expect, it } from "vitest";
import { failureReason, replaySummary } from "./presentation";

describe("présentation de la page Connexions", () => {
  it("traduit les erreurs Twenty sans exposer le message réseau brut", () => {
    expect(failureReason(401, "HTTP 401")).toBe("Signature refusée par Twenty");
    expect(failureReason(422, "HTTP 422")).toBe("Mapping du formulaire invalide dans Twenty");
    expect(failureReason(503, "corps ZZTEST confidentiel")).toBe("Twenty est temporairement indisponible");
    expect(failureReason(null, "fetch failed: ZZTEST 192.0.2.1")).toBe("Connexion à Twenty impossible");
  });

  it("résume les rejeux et les raisons des soumissions ignorées", () => {
    expect(
      replaySummary({
        replayed: ["sub-zztest-1"],
        skipped: [
          { submissionId: "sub-zztest-2", reason: "pending" },
          { submissionId: "sub-zztest-3", reason: "unknown" },
        ],
      }),
    ).toBe("1 rejouée ; 2 ignorées ; raison : 1 déjà en attente, 1 inconnue du connecteur.");
  });
});
