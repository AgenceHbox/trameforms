import { describe, expect, it } from "vitest";
import {
  isDueForPurge,
  lastOwnerBlockers,
  retentionCutoff,
  shouldAnonymizeIp,
  shouldPurgeDelivery,
  userExportPayload,
} from "./retention";

const NOW = new Date("2027-01-31T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3_600_000);

describe("retentionCutoff / isDueForPurge", () => {
  it("null ou unlimited → jamais purger (self-hosted, Exemple inchangé)", () => {
    expect(retentionCutoff(NOW, null)).toBeNull();
    expect(retentionCutoff(NOW, "unlimited")).toBeNull();
    expect(isDueForPurge(daysAgo(1000), null)).toBe(false);
  });

  it("retentionDays borne la purge par âge", () => {
    const cutoff = retentionCutoff(NOW, 30)!;
    expect(cutoff).toEqual(daysAgo(30));
    expect(isDueForPurge(daysAgo(31), cutoff)).toBe(true);
    expect(isDueForPurge(daysAgo(29), cutoff)).toBe(false);
  });

  it("retentionDays invalide → erreur", () => {
    expect(() => retentionCutoff(NOW, -1)).toThrow(/invalide/);
  });
});

describe("shouldAnonymizeIp", () => {
  it("efface ipHash/userAgent après 30 jours", () => {
    expect(shouldAnonymizeIp(daysAgo(31), NOW)).toBe(true);
    expect(shouldAnonymizeIp(daysAgo(29), NOW)).toBe(false);
  });
});

describe("shouldPurgeDelivery", () => {
  it("DELIVERED après 30 j, FAILED après 90 j, PENDING jamais (hors soumission)", () => {
    const noSubmissionCutoff = null;
    expect(shouldPurgeDelivery("DELIVERED", daysAgo(31), NOW, noSubmissionCutoff)).toBe(true);
    expect(shouldPurgeDelivery("DELIVERED", daysAgo(29), NOW, noSubmissionCutoff)).toBe(false);
    expect(shouldPurgeDelivery("FAILED", daysAgo(91), NOW, noSubmissionCutoff)).toBe(true);
    expect(shouldPurgeDelivery("FAILED", daysAgo(89), NOW, noSubmissionCutoff)).toBe(false);
    expect(shouldPurgeDelivery("PENDING", daysAgo(400), NOW, noSubmissionCutoff)).toBe(false);
  });

  it("jamais plus longtemps que la soumission porteuse", () => {
    const submissionCutoff = daysAgo(10);
    expect(shouldPurgeDelivery("DELIVERED", daysAgo(11), NOW, submissionCutoff)).toBe(true);
    expect(shouldPurgeDelivery("PENDING", daysAgo(11), NOW, submissionCutoff)).toBe(true);
  });
});

describe("userExportPayload", () => {
  it("exporte sans passwordHash, limité aux espaces dont l'utilisateur est membre", () => {
    const payload = userExportPayload(
      { id: "u1", email: "a@x.fr", createdAt: NOW },
      [{ workspaceId: "ws-a", role: "ADMIN" }],
      [
        { workspaceId: "ws-a", action: "form.publish", createdAt: NOW },
        { workspaceId: "ws-b", action: "form.publish", createdAt: NOW },
      ],
    ) as { auditLogs: { workspaceId: string }[] };

    expect(payload).not.toHaveProperty("passwordHash");
    expect(payload.auditLogs.map((a) => a.workspaceId)).toEqual(["ws-a"]);
  });
});

describe("lastOwnerBlockers", () => {
  it("refuse la suppression du dernier OWNER d'un espace", () => {
    const memberships = [
      { workspaceId: "ws-a", role: "OWNER" },
      { workspaceId: "ws-b", role: "VIEWER" },
    ];
    expect(lastOwnerBlockers(memberships, new Map([["ws-a", 1], ["ws-b", 2]]))).toEqual(["ws-a"]);
  });

  it("autorise la suppression s'il reste un autre OWNER", () => {
    const memberships = [{ workspaceId: "ws-a", role: "OWNER" }];
    expect(lastOwnerBlockers(memberships, new Map([["ws-a", 2]]))).toEqual([]);
  });
});
