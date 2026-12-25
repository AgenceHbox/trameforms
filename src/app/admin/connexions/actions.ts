"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-dal";
import {
  parseReplayBody,
  replayTwentySubmissions,
  requeueFailedTwentyDeliveriesAll,
  testTwentyConnection,
  TwentyUnavailableError,
} from "@/lib/connectors/diagnostics";
import { replaySummary } from "./presentation";

export type ConnectionActionResult = { ok: true; message: string } | { ok: false; message: string };

function safeFailure(error: unknown): ConnectionActionResult {
  if (error instanceof TwentyUnavailableError) return { ok: false, message: error.message };
  return { ok: false, message: "L'action n'a pas pu aboutir. Réessayez ou consultez les journaux du serveur." };
}

export async function requeueAbandoned(): Promise<ConnectionActionResult> {
  await requireAdmin();
  try {
    const count = await requeueFailedTwentyDeliveriesAll();
    revalidatePath("/admin/connexions");
    return {
      ok: true,
      message: count === 0 ? "Aucune livraison abandonnée à reprendre." : `${count} livraison${count > 1 ? "s" : ""} remise${count > 1 ? "s" : ""} en attente.`,
    };
  } catch (error) {
    return safeFailure(error);
  }
}

export async function replaySubmissions(submissionIds: string[]): Promise<ConnectionActionResult> {
  await requireAdmin();
  const parsed = parseReplayBody({ submissionIds });
  if (!parsed.ok || !parsed.submissionIds) return { ok: false, message: parsed.ok ? "Sélection vide." : parsed.error };
  try {
    const result = await replayTwentySubmissions(parsed.submissionIds);
    revalidatePath("/admin/connexions");
    return { ok: true, message: replaySummary(result) };
  } catch (error) {
    return safeFailure(error);
  }
}

export async function runConnectionTest(): Promise<ConnectionActionResult> {
  await requireAdmin();
  try {
    const result = await testTwentyConnection();
    if (!result.ok) return { ok: false, message: result.message };
    return { ok: true, message: `Adresse Twenty joignable : réponse HTTP ${result.status} en ${result.latencyMs} ms.` };
  } catch (error) {
    return safeFailure(error);
  }
}
