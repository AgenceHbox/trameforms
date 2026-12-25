import { dbPing } from "@/lib/tenant/db";

// Sonde de santé (Docker HEALTHCHECK, supervision) : 200 si l'app répond et que la base accepte
// une requête, 503 sinon. Aucune donnée ni détail d'erreur dans la réponse (route publique).
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await dbPing();
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Message constant + code d'erreur expurgé : le message brut d'un pilote peut contenir l'URL de
    // connexion (donc le mot de passe), il ne doit jamais finir dans les logs.
    console.error("Healthcheck : base injoignable", { code: errorCode(error) });
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

// Seul un code court et alphanumérique (ex. ECONNREFUSED, P1001) est journalisé.
function errorCode(error: unknown): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code) ? code : "UNKNOWN";
}
