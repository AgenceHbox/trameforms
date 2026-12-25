// Envoi d'un événement de test vers un point de terminaison (ADR 0001 §12 « Webhooks »).
//
// Un « test d'envoi » envoie au point de terminaison un événement factice, signé avec le secret
// du point, de type `trameforms.test.v1`. Le corps ne reprend AUCUNE donnée de soumission.
//
// Règles :
//   - Signature : `X-Trameforms-Signature: t=<unix>,v1=<hex>` via le helper PARTAGÉ des livraisons
//     réelles (src/lib/connectors/signature.ts, même algorithme que src/lib/outbox.ts) : un
//     récepteur qui vérifie les vraies livraisons accepte donc aussi l'événement de test ;
//   - SSRF : passe par `checkSsrfUrl` avec la même garde qu'une livraison réelle (en saas, une
//     URL privée est refusée) ;
//   - Envoi : utilise `sendPinned` avec la cible épinglée pour éviter la re-résolution DNS ;
//   - Tracé : succès (`webhook.test`) et échec (`webhook.test_failed`) sont tracés dans `AuditLog`,
//     la raison étant portée par `targetId` (ni URL ni secret dans le journal) ;
//   - Réponse : code HTTP et latence sont renvoyés à l'appelant ; en cas d'échec, seule une raison
//     d'un ensemble fermé est renvoyée (JAMAIS de message réseau brut, qui peut contenir une IP).

import { signatureHeader } from "../connectors/signature";
import { getMode, type Mode } from "../mode";
import { tenantDb } from "../tenant/db";
import type { TenantContext } from "../tenant/types";
import { decryptSecret } from "./crypto";
import { sendPinned } from "./send";
import { checkSsrfUrl, pinnedTarget, type DnsResolver } from "./ssrf";

// Type de l'événement de test.
export const TEST_EVENT_TYPE = "trameforms.test.v1";

// Corps de l'événement de test : uniquement des métadonnées, aucune donnée de soumission.
export interface TestEventBody {
  type: typeof TEST_EVENT_TYPE;
  timestamp: string;
  workspaceId: string;
  endpointId: string;
}

// Raisons d'échec d'un test d'envoi. Ensemble FERMÉ : rien d'autre ne franchit la frontière
// serveur → navigateur (un message réseau brut peut contenir une adresse IP interne).
export type TestSendReason =
  | "invalid_url"
  | "https_required"
  | "port_refused"
  | "host_not_found"
  | "ssrf_private"
  | "timeout"
  | "network"
  | "redirect"
  | "http";

// Résultat d'un test d'envoi : code HTTP, latence (ms), succès, raison optionnelle.
export interface TestSendResult {
  ok: boolean;
  status: number | null;
  latencyMs: number | null;
  reason?: TestSendReason;
}

// Points d'injection (tests unitaires) ; les valeurs par défaut sont celles de la production.
export interface TestSendDeps {
  mode?: Mode;
  encryptionKey?: string;
  resolver?: DnsResolver;
  send?: typeof sendPinned;
}

const SEND_TIMEOUT_MS = 30_000;

function buildTestBody(workspaceId: string, endpointId: string): TestEventBody {
  return { type: TEST_EVENT_TYPE, timestamp: new Date().toISOString(), workspaceId, endpointId };
}

// Traduit une erreur de `checkSsrfUrl` en raison de l'ensemble fermé (le texte libre n'est jamais
// transmis : il peut nommer l'adresse résolue).
export function ssrfReason(error: string): TestSendReason {
  if (error.includes("adresse privée")) return "ssrf_private";
  if (error.includes("hôte introuvable")) return "host_not_found";
  if (error.includes("port refusé")) return "port_refused";
  if (error.includes("URL invalide")) return "invalid_url";
  // « https requis » et « protocole refusé (https uniquement) ».
  return "https_required";
}

// Traduit une erreur d'envoi (réseau, délai) en raison de l'ensemble fermé.
function sendReason(error: unknown): TestSendReason {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Délai") ? "timeout" : "network";
}

// Trace un test dans le journal d'audit de l'espace. Succès et échec sont DISTINGUABLES :
//   - succès : action `webhook.test`, targetId `endpoint:<id>` ;
//   - échec  : action `webhook.test_failed`, targetId `endpoint:<id>:<raison | http-<code>>`.
// Ni l'URL du point ni le secret ne sont journalisés.
async function traceTest(
  ctx: TenantContext,
  endpointId: string,
  outcome: { ok: true } | { ok: false; detail: string },
): Promise<void> {
  const action = outcome.ok ? "webhook.test" : "webhook.test_failed";
  const targetId = outcome.ok ? `endpoint:${endpointId}` : `endpoint:${endpointId}:${outcome.detail}`;
  await tenantDb(ctx, async (db) => {
    await db.auditLog.create({
      data: {
        workspaceId: ctx.workspaceId,
        actorType: ctx.actor.type,
        actorId: ctx.actor.type === "user" ? ctx.actor.userId : null,
        action,
        targetId,
      },
    });
  });
}

// Envoie un événement de test à un point de terminaison et trace le résultat dans AuditLog.
// Jette si le point de terminaison n'existe pas, est désactivé, ou si la clé de chiffrement manque.
export async function sendTestEvent(
  ctx: TenantContext,
  endpointId: string,
  deps: TestSendDeps = {},
): Promise<TestSendResult> {
  const start = Date.now();

  const endpoint = await tenantDb(ctx, (db) =>
    db.webhookEndpoint.findUnique({
      where: { id: endpointId },
      select: { id: true, url: true, enabled: true, secretCiphertext: true },
    }),
  );

  if (!endpoint) throw new Error(`Point de terminaison introuvable : ${endpointId}`);
  if (!endpoint.enabled) throw new Error(`Point de terminaison désactivé : ${endpointId}`);

  const encryptionKey = deps.encryptionKey ?? process.env.TRAMEFORMS_ENCRYPTION_KEY;
  if (!encryptionKey) throw new Error("TRAMEFORMS_ENCRYPTION_KEY manquant : impossible de déchiffrer le secret.");

  let secret: string;
  try {
    secret = decryptSecret(endpoint.secretCiphertext, encryptionKey);
  } catch {
    throw new Error(`Secret du point de terminaison illisible : ${endpointId}`);
  }

  // Garde SSRF : en saas, les URLs privées sont refusées ; en self-hosted, autorisées.
  const mode = deps.mode ?? getMode();
  const ssrf = await checkSsrfUrl(endpoint.url, { allowPrivate: mode !== "saas", resolver: deps.resolver });
  if (!ssrf.ok) {
    const reason = ssrfReason(ssrf.error);
    await traceTest(ctx, endpointId, { ok: false, detail: reason });
    // Aucun texte libre : l'adresse résolue (réseau interne) ne quitte jamais le serveur.
    return { ok: false, status: null, latencyMs: null, reason };
  }

  const now = new Date();
  const body = JSON.stringify(buildTestBody(ctx.workspaceId, endpoint.id));
  // MÊME helper que les livraisons réelles : `t=<unix>,v1=<hmac(secret, "t.corps")>`.
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Trameforms-Timestamp": String(Math.floor(now.getTime() / 1000)),
    "X-Trameforms-Signature": signatureHeader([secret], body, now),
  };

  const send = deps.send ?? sendPinned;
  let response;
  try {
    response = await send(
      ssrf.url,
      pinnedTarget(ssrf.url, ssrf.addresses[0]),
      { url: ssrf.url.toString(), body, headers },
      SEND_TIMEOUT_MS,
    );
  } catch (error) {
    const reason = sendReason(error);
    await traceTest(ctx, endpointId, { ok: false, detail: reason });
    return { ok: false, status: null, latencyMs: Date.now() - start, reason };
  }

  const latencyMs = Date.now() - start;

  if (!response.ok) {
    const reason: TestSendReason = response.redirected ? "redirect" : "http";
    await traceTest(ctx, endpointId, { ok: false, detail: response.redirected ? reason : `http-${response.status}` });
    return { ok: false, status: response.status, latencyMs, reason };
  }

  await traceTest(ctx, endpointId, { ok: true });
  return { ok: true, status: response.status, latencyMs };
}
