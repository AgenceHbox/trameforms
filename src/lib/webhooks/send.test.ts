import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendPinned } from "./send";

// L'envoi épinglé est vérifié contre un serveur local réel : la connexion va vers l'adresse IP fournie
// (jamais de re-résolution), l'en-tête Host est posé explicitement et aucun corps de réponse n'est lu.
describe("sendPinned", () => {
  let server: Server;
  let port: number;
  let receivedHost: string | undefined;
  let receivedTest: string | undefined;
  let receivedUrl: string | undefined;

  beforeAll(async () => {
    server = createServer((req, res) => {
      receivedHost = req.headers.host;
      receivedTest = req.headers["x-test"] as string | undefined;
      receivedUrl = req.url;
      res.statusCode = 204;
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("envoie vers l'adresse épinglée, pose le Host explicite, transmet le chemin et rend le statut", async () => {
    const url = new URL(`http://localhost:${port}/hook/path?x=1`);
    const target = { host: "127.0.0.1", port, servername: "localhost", hostHeader: `localhost:${port}` };
    const response = await sendPinned(
      url,
      target,
      { url: url.toString(), body: "{}", headers: { "Content-Type": "application/json", "X-Test": "zztest" } },
      5_000,
    );
    expect(response.status).toBe(204);
    expect(response.ok).toBe(true);
    expect(response.redirected).toBe(false);
    expect(receivedHost).toBe(`localhost:${port}`);
    expect(receivedTest).toBe("zztest");
    expect(receivedUrl).toBe("/hook/path?x=1");
  });
});
