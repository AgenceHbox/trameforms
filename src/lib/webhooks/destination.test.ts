import { describe, expect, it } from "vitest";
import { deliveryDestination } from "./destination";

describe("destination des livraisons (ADR 0001 §4)", () => {
  it("point de terminaison activé → livraison endpoint", () => {
    expect(
      deliveryDestination({
        webhookEndpointId: "e1",
        webhookUrl: null,
        endpoint: { id: "e1", url: "https://hook.example/x", enabled: true },
      }),
    ).toEqual({ kind: "endpoint", endpointId: "e1", url: "https://hook.example/x" });
  });

  it("point de terminaison désactivé → aucune livraison", () => {
    expect(
      deliveryDestination({
        webhookEndpointId: "e1",
        webhookUrl: null,
        endpoint: { id: "e1", url: "https://hook.example/x", enabled: false },
      }),
    ).toEqual({ kind: "none" });
  });

  it("URL historique → livraison legacy", () => {
    expect(
      deliveryDestination({ webhookEndpointId: null, webhookUrl: "https://n8n.example/hook", endpoint: null }),
    ).toEqual({ kind: "legacy", url: "https://n8n.example/hook" });
  });

  it("aucune destination → aucune livraison", () => {
    expect(deliveryDestination({ webhookEndpointId: null, webhookUrl: null, endpoint: null })).toEqual({ kind: "none" });
  });
});
