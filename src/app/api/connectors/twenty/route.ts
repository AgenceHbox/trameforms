import type { NextRequest } from "next/server";
import {
  isAuthorized,
  parseReplayBody,
  replayTwentySubmissions,
  requeueFailedTwentyDeliveriesAll,
  TwentyUnavailableError,
  twentyDiagnosticsAll,
} from "@/lib/connectors/diagnostics";

// Diagnostic du connecteur Twenty (configuration sans secret, état des livraisons) et reprises,
// agrégés sur tous les espaces (acteur `system`, une transaction par espace).
// Protégé par `Authorization: Bearer <OUTBOX_RUN_TOKEN>`.
export async function GET(req: NextRequest) {
  if (!isAuthorized(req.headers.get("authorization"))) {
    return Response.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    return Response.json(await twentyDiagnosticsAll(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof TwentyUnavailableError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
}

// Sans corps : remet en file les livraisons Twenty abandonnées (FAILED).
// Avec { "submissionIds": [...] } : crée une nouvelle livraison pour chaque soumission citée
// (reprise explicite d'une soumission restée PARTIAL côté Twenty).
export async function POST(req: NextRequest) {
  if (!isAuthorized(req.headers.get("authorization"))) {
    return Response.json({ error: "Non autorisé" }, { status: 401 });
  }
  const text = await req.text();
  let raw: unknown = null;
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      return Response.json({ error: "Corps JSON invalide" }, { status: 400 });
    }
  }
  const body = parseReplayBody(raw);
  if (!body.ok) return Response.json({ error: body.error }, { status: 400 });
  try {
    if (body.submissionIds) return Response.json(await replayTwentySubmissions(body.submissionIds));
    return Response.json({ requeued: await requeueFailedTwentyDeliveriesAll() });
  } catch (error) {
    if (error instanceof TwentyUnavailableError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
}
