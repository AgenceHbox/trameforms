// Envoi HTTP épinglé d'une livraison de point de terminaison (ADR 0001 §6.3) : la connexion est
// ouverte vers l'adresse IP résolue et validée par `checkSsrfUrl` (jamais de seconde résolution DNS,
// sinon une attaque par re-résolution — DNS rebinding — contournerait la garde), le SNI TLS porte le
// nom d'origine (`servername`) pour que le certificat soit vérifié contre le nom, et l'en-tête Host
// est posé explicitement (`hostHeader`). Aucune redirection n'est suivie ; le corps de réponse est
// drainé (jamais journalisé : il peut contenir des données personnelles).

import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { ConnectorRequest } from "../connectors/types";
import type { PinnedTarget } from "./ssrf";

export type PinnedResponse = { status: number; ok: boolean; redirected: boolean };

export function sendPinned(
  url: URL,
  target: PinnedTarget,
  request: ConnectorRequest,
  timeoutMs: number,
): Promise<PinnedResponse> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? httpsRequest : httpRequest;
    let settled = false;
    const settle = (result: PinnedResponse | Error) => {
      if (settled) return;
      settled = true;
      if (result instanceof Error) reject(result);
      else resolve(result);
    };

    const req = transport(
      {
        host: target.host, // adresse IP littérale (résolue et validée) — pas de re-résolution
        port: target.port,
        servername: target.servername, // nom d'origine, pour le SNI TLS et la validation du certificat
        method: "POST",
        // Chemin + requête de l'URL d'origine : sans lui, une URL /hook/path?x=1 serait envoyée à « / ».
        path: url.pathname + url.search,
        headers: { ...request.headers, Host: target.hostHeader }, // Host explicite (hébergement virtuel)
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Le corps est drainé sans être tamponné : seul le statut importe, jamais le contenu.
        res.resume();
        res.on("end", () => settle({ status, ok: status >= 200 && status < 300, redirected: status >= 300 && status < 400 }));
        res.on("error", (error) => settle(error));
      },
    );

    req.setTimeout(timeoutMs, () => req.destroy(new Error("Délai d'envoi dépassé")));
    req.on("error", (error) => settle(error));
    req.write(request.body);
    req.end();
  });
}
