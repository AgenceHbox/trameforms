// Reprise d'un brouillon « Reprendre plus tard » (?draft=<jeton>). Les valeurs lues deviennent les données
// initiales de Formio (jamais du HTML) et priment sur le préremplissage par l'URL.

export type ResumedDraft = { data: Record<string, unknown>; expired: boolean };

// Le formulaire attend cette lecture pour s'afficher : au-delà, il s'ouvre sans le brouillon.
const READ_TIMEOUT_MS = 10_000;

/** Jeton inconnu ou réseau indisponible : aucune valeur ; le brouillon reste côté serveur. */
export async function loadDraft(slug: string, token: string): Promise<ResumedDraft> {
  try {
    const response = await fetch(`/api/forms/${encodeURIComponent(slug)}/drafts?token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!response.ok) return { data: {}, expired: response.status === 410 };
    const { data } = (await response.json()) as { data?: unknown };
    const valid = data !== null && typeof data === "object" && !Array.isArray(data);
    return { data: valid ? (data as Record<string, unknown>) : {}, expired: false };
  } catch {
    return { data: {}, expired: false };
  }
}
