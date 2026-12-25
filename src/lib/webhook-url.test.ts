import { describe, expect, it } from "vitest";
import { checkWebhookUrl } from "./webhook-url";

const prod = { NODE_ENV: "production", WEBHOOK_ALLOWED_HOSTS: "n8n.zztest.fr, .hooks.zztest.fr" };

describe("checkWebhookUrl", () => {
  it("accepte une destination HTTPS approuvée en production (hôte exact ou sous-domaine)", () => {
    expect(checkWebhookUrl("https://n8n.zztest.fr/webhook/abc", prod).ok).toBe(true);
    expect(checkWebhookUrl("https://a.hooks.zztest.fr/x", prod).ok).toBe(true);
  });

  it("refuse http en production, même vers un hôte approuvé", () => {
    expect(checkWebhookUrl("http://n8n.zztest.fr/webhook/abc", prod).ok).toBe(false);
  });

  it("refuse un hôte non approuvé ou qui ne fait que ressembler à un hôte approuvé", () => {
    expect(checkWebhookUrl("https://evil.example/hook", prod).ok).toBe(false);
    expect(checkWebhookUrl("https://n8n.zztest.fr.evil.example/hook", prod).ok).toBe(false);
    expect(checkWebhookUrl("https://hooks.zztest.fr.evil.example/hook", prod).ok).toBe(false);
  });

  it("refuse tout en production si aucune destination n'est approuvée", () => {
    expect(checkWebhookUrl("https://n8n.zztest.fr/hook", { NODE_ENV: "production" }).ok).toBe(false);
  });

  it("refuse les identifiants dans l'URL et les schémas exotiques", () => {
    expect(checkWebhookUrl("https://user:pw@n8n.zztest.fr/hook", prod).ok).toBe(false);
    expect(checkWebhookUrl("ftp://n8n.zztest.fr/hook", { NODE_ENV: "development" }).ok).toBe(false);
    expect(checkWebhookUrl("pas une url", { NODE_ENV: "development" }).ok).toBe(false);
  });

  it("accepte http en développement, avec la liste d'hôtes si elle est renseignée", () => {
    expect(checkWebhookUrl("http://localhost:5678/webhook", { NODE_ENV: "development" }).ok).toBe(true);
    const dev = { NODE_ENV: "development", WEBHOOK_ALLOWED_HOSTS: "localhost" };
    expect(checkWebhookUrl("http://localhost:5678/webhook", dev).ok).toBe(true);
    expect(checkWebhookUrl("http://other:5678/webhook", dev).ok).toBe(false);
  });
});
