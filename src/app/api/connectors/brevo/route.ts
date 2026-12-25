import type { NextRequest } from "next/server";
import {
  isAuthorized,
  brevoDiagnosticsAll,
  requeueFailedBrevoDeliveriesAll,
  BrevoUnavailableError,
} from "@/lib/connectors/diagnostics";

// Diagnostic du connecteur Brevo (configuration sans secret, état des livraisons) et reprise,
// agrégés sur tous les espaces (acteur `system`, une transaction par espace).
// Protégé par `Authorization: Bearer <OUTBOX_RUN_TOKEN>`.
//
// Connecteur Brevo indisponible en mode saas : toute opération échoue avec 403.
export async function GET(req: NextRequest) {
  if (!isAuthorized(req.headers.get("authorization"))) {
    return Response.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    return Response.json(await brevoDiagnosticsAll(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BrevoUnavailableError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
}

// Sans corps : remet en file les livraisons Brevo abandonnées (FAILED).
export async function POST(req: NextRequest) {
  if (!isAuthorized(req.headers.get("authorization"))) {
    return Response.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    return Response.json({ requeued: await requeueFailedBrevoDeliveriesAll() });
  } catch (error) {
    if (error instanceof BrevoUnavailableError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
}
