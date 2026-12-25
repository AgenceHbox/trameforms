import { describe, expect, it } from "vitest";
import { checkSsrfUrl, isBlockedIp, pinnedTarget } from "./ssrf";

describe("isBlockedIp (plages privées/métadonnées)", () => {
  const blocked = [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254", // métadonnées cloud
    "100.64.0.1", // CGNAT
    "224.0.0.1", // multicast
    "::1",
    "fe80::1",
    "fc00::1",
    "::ffff:169.254.169.254",
  ];
  const allowed = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"];

  it("refuse les plages privées, de bouclage, link-local, CGNAT, multicast et métadonnées", () => {
    for (const ip of blocked) expect(isBlockedIp(ip), ip).toBe(true);
  });

  it("autorise les adresses publiques", () => {
    for (const ip of allowed) expect(isBlockedIp(ip), ip).toBe(false);
  });
});

describe("checkSsrfUrl", () => {
  const resolveTo =
    (ip: string) =>
    async (hostname: string) =>
      hostname === "crm.example.com" ? [ip] : [];

  it("https requis (http refusé hors hôtes tolérés)", async () => {
    expect((await checkSsrfUrl("http://crm.example.com/x", { allowPrivate: false })).ok).toBe(false);
    expect((await checkSsrfUrl("ftp://crm.example.com/x", { allowPrivate: false })).ok).toBe(false);
  });

  it("hôte privé refusé en saas, autorisé en self-hosted", async () => {
    const privateResolver = resolveTo("10.0.0.1");
    expect((await checkSsrfUrl("https://crm.example.com/x", { allowPrivate: false, resolver: privateResolver })).ok).toBe(false);
    expect((await checkSsrfUrl("https://crm.example.com/x", { allowPrivate: true, resolver: privateResolver })).ok).toBe(true);
  });

  it("hôte public accepté", async () => {
    const result = await checkSsrfUrl("https://crm.example.com/x", { allowPrivate: false, resolver: resolveTo("93.184.216.34") });
    expect(result.ok).toBe(true);
  });

  it("métadonnées cloud refusées en saas, autorisées en self-hosted (ADR §11 test 7)", async () => {
    expect((await checkSsrfUrl("https://crm.example.com/x", { allowPrivate: false, resolver: resolveTo("169.254.169.254") })).ok).toBe(false);
    expect((await checkSsrfUrl("https://crm.example.com/x", { allowPrivate: true, resolver: resolveTo("169.254.169.254") })).ok).toBe(true);
  });

  it("hôte non résoluble → refusé", async () => {
    const result = await checkSsrfUrl("https://introuvable.example/x", { allowPrivate: false, resolver: async () => [] });
    expect(result.ok).toBe(false);
  });

  it("port non standard refusé (443 imposé en saas, ADR §6.3)", async () => {
    const r = await checkSsrfUrl("https://crm.example.com:8443/x", {
      allowPrivate: false,
      resolver: resolveTo("93.184.216.34"),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/port/);
  });

  it("port explicite autorisé uniquement via la liste blanche de l'opérateur", async () => {
    const denied = await checkSsrfUrl("https://crm.example.com:8443/x", {
      allowPrivate: false,
      resolver: resolveTo("93.184.216.34"),
    });
    expect(denied.ok).toBe(false);

    const allowed = await checkSsrfUrl("https://crm.example.com:8443/x", {
      allowPrivate: false,
      allowedPorts: [8443],
      resolver: resolveTo("93.184.216.34"),
    });
    expect(allowed.ok).toBe(true);
  });

  it("retourne les adresses résolues pour épingler la connexion (anti-rebinding)", async () => {
    const result = await checkSsrfUrl("https://crm.example.com/x", {
      allowPrivate: false,
      resolver: resolveTo("93.184.216.34"),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.addresses).toEqual(["93.184.216.34"]);
      expect(pinnedTarget(result.url, result.addresses[0])).toEqual({
        host: "93.184.216.34",
        port: 443,
        servername: "crm.example.com",
        hostHeader: "crm.example.com",
      });
    }
  });

  it("pinnedTarget reprend le port explicitement validé (8443) après acceptation par allowedPorts", async () => {
    const result = await checkSsrfUrl("https://crm.example.com:8443/x", {
      allowPrivate: false,
      allowedPorts: [8443],
      resolver: resolveTo("93.184.216.34"),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(pinnedTarget(result.url, result.addresses[0])).toEqual({
        host: "93.184.216.34",
        port: 8443,
        servername: "crm.example.com",
        hostHeader: "crm.example.com:8443",
      });
    }
  });

  it("hostHeader distingue Host HTTP, SNI et port (avec et sans port explicite)", async () => {
    const noPort = await checkSsrfUrl("https://crm.example.com/x", {
      allowPrivate: false,
      resolver: resolveTo("93.184.216.34"),
    });
    expect(noPort.ok).toBe(true);
    if (noPort.ok) {
      expect(pinnedTarget(noPort.url, noPort.addresses[0]).hostHeader).toBe("crm.example.com");
      expect(pinnedTarget(noPort.url, noPort.addresses[0]).servername).toBe("crm.example.com");
      expect(pinnedTarget(noPort.url, noPort.addresses[0]).port).toBe(443);
    }

    const withPort = await checkSsrfUrl("https://crm.example.com:8443/x", {
      allowPrivate: false,
      allowedPorts: [8443],
      resolver: resolveTo("93.184.216.34"),
    });
    expect(withPort.ok).toBe(true);
    if (withPort.ok) {
      expect(pinnedTarget(withPort.url, withPort.addresses[0]).hostHeader).toBe("crm.example.com:8443");
      expect(pinnedTarget(withPort.url, withPort.addresses[0]).servername).toBe("crm.example.com");
      expect(pinnedTarget(withPort.url, withPort.addresses[0]).port).toBe(8443);
    }
  });

  it("allowedPorts s'ajoute au port par défaut (443 reste autorisé)", async () => {
    const result = await checkSsrfUrl("https://crm.example.com/x", {
      allowPrivate: false,
      allowedPorts: [8443],
      resolver: resolveTo("93.184.216.34"),
    });
    expect(result.ok).toBe(true);
  });
});
