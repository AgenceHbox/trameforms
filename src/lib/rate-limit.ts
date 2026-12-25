// Limitation de débit en mémoire du processus (une instance par client), en complément de celle de
// Traefik : fenêtre fixe par clé (empreinte d'IP).

export function createRateLimiter(options: { limit: number; windowMs: number; maxKeys?: number }) {
  const { limit, windowMs, maxKeys = 10_000 } = options;
  const hits = new Map<string, { count: number; resetAt: number }>();

  return function allow(key: string, now = Date.now()): boolean {
    if (hits.size >= maxKeys) {
      for (const [k, entry] of hits) if (entry.resetAt <= now) hits.delete(k);
      // Encore plein : on oublie les plus anciennes plutôt que de grossir sans fin.
      for (const k of hits.keys()) {
        if (hits.size < maxKeys) break;
        hits.delete(k);
      }
    }
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
