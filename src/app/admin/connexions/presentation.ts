import type { ReplayResult } from "@/lib/connectors/diagnostics";

export function failureReason(responseCode: number | null, lastError: string | null): string {
  if (responseCode === 401) return "Signature refusée par Twenty";
  if (responseCode === 409) return "Traitement déjà en cours dans Twenty";
  if (responseCode === 422) return "Mapping du formulaire invalide dans Twenty";
  if (responseCode !== null && responseCode >= 500) return "Twenty est temporairement indisponible";
  if (lastError?.includes("TWENTY_WEBHOOK_SECRET absent")) return "Secret de signature non configuré";
  if (lastError?.includes("TWENTY_WEBHOOK_URL")) return "Adresse Twenty absente ou invalide";
  if (lastError?.toLowerCase().includes("fetch failed") || lastError?.toLowerCase().includes("connexion")) {
    return "Connexion à Twenty impossible";
  }
  if (responseCode !== null) return `Réponse HTTP ${responseCode} de Twenty`;
  return "Échec de livraison à Twenty";
}

export function replaySummary(result: ReplayResult): string {
  const parts = [`${result.replayed.length} rejouée${result.replayed.length > 1 ? "s" : ""}`];
  if (result.skipped.length > 0) {
    const pending = result.skipped.filter((item) => item.reason === "pending").length;
    const unknown = result.skipped.filter((item) => item.reason === "unknown").length;
    parts.push(`${result.skipped.length} ignorée${result.skipped.length > 1 ? "s" : ""}`);
    const reasons = [
      pending ? `${pending} déjà en attente` : "",
      unknown ? `${unknown} inconnue${unknown > 1 ? "s" : ""} du connecteur` : "",
    ].filter(Boolean);
    if (reasons.length > 0) parts.push(`raison : ${reasons.join(", ")}`);
  }
  return `${parts.join(" ; ")}.`;
}
