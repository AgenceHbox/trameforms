// L'outbox mémorise les échecs et les rejeux dans la même écriture que leur état.
export const MAX_ATTEMPTS = 8;

type JourneyDelivery = {
  status: "PENDING" | "DELIVERED" | "FAILED";
  attempts: number;
  createdAt: Date;
  deliveredAt: Date | null;
  failedAttemptsAt: Date[];
  failedAttemptNumbers: number[];
  replaysAt: Date[];
  lastError: string | null;
};

type JourneyEvent = { label: string; at: Date | null; tone?: "error" };
export function journeyTimeline(input: { createdAt: Date; deliveries: JourneyDelivery[] }): JourneyEvent[] {
  const events: JourneyEvent[] = [{ label: "Réponse reçue et vérifiée", at: input.createdAt }];
  for (const delivery of input.deliveries) {
    events.push({ label: "Transmission mise en attente", at: delivery.createdAt });
    const failures = delivery.attempts - Number(delivery.status === "DELIVERED");
    const historical = delivery.failedAttemptNumbers.length ? delivery.failedAttemptNumbers[0] - 1 : failures;
    if (historical > 0) {
      events.push({ label: `${historical} tentative${historical > 1 ? "s" : ""} en échec avant le suivi détaillé`, at: null, tone: "error" });
    }
    delivery.failedAttemptsAt.forEach((at, index) => {
      const n = delivery.failedAttemptNumbers[index];
      const cause = n === failures && delivery.lastError ? ` · ${delivery.lastError}` : "";
      events.push({ label: `Tentative ${n} · Échec de transmission${cause}`, at, tone: "error" });
      if (n >= MAX_ATTEMPTS) events.push({ label: "Alerte d’échec dans la liste des formulaires", at, tone: "error" });
    });
    if (delivery.status === "FAILED" && !delivery.failedAttemptsAt.length) {
      events.push({ label: "Alerte d’échec dans la liste des formulaires", at: null, tone: "error" });
    }
    for (const at of delivery.replaysAt) events.push({ label: "Transmission rejouée", at });
    if (delivery.status === "DELIVERED") events.push({ label: "Transmission confirmée", at: delivery.deliveredAt });
  }
  // Les anciens événements sans horodatage conservent leur position relative.
  if (events.every((e) => e.at)) events.sort((a, b) => a.at!.getTime() - b.at!.getTime());
  return events;
}
