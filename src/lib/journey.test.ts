import { expect, it } from "vitest";
import { journeyTimeline } from "./journey";

it("conserve chaque tentative après un rejeu, même une fois la réponse confirmée", () => {
  const failedAttemptsAt = Array.from({ length: 8 }, (_, i) => new Date(i + 1));
  const events = journeyTimeline({ createdAt: new Date(0), deliveries: [{
    status: "DELIVERED", attempts: 9, createdAt: new Date(0), failedAttemptsAt,
    failedAttemptNumbers: [1,2,3,4,5,6,7,8], replaysAt: [new Date(10)], deliveredAt: new Date(11), lastError: null,
  }] });
  expect(events.filter(e => e.label.startsWith("Tentative")).map(e => e.at)).toEqual(failedAttemptsAt);
  expect(events.slice(-3).map(e => e.label)).toEqual([
    "Alerte d’échec dans la liste des formulaires", "Transmission rejouée", "Transmission confirmée",
  ]);
});

it("présente le total historique sans inventer d’heures", () => {
  const events = journeyTimeline({ createdAt: new Date(0), deliveries: [{
    status: "FAILED", attempts: 8, createdAt: new Date(0), failedAttemptsAt: [],
    failedAttemptNumbers: [], replaysAt: [], deliveredAt: null, lastError: null,
  }] });
  expect(events[2]).toMatchObject({ label: expect.stringContaining("8 tentative"), at: null });
});
