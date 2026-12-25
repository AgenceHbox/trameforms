// Destinations webhook autorisées. Le webhook reçoit le corps complet des soumissions (données
// personnelles) : hors développement, il doit être en HTTPS ET viser un hôte approuvé par
// l'instance (WEBHOOK_ALLOWED_HOSTS). La règle est appliquée à l'enregistrement (admin, script)
// et revérifiée à chaque envoi par l'outbox, qui ne suit jamais de redirection.

type Env = Record<string, string | undefined>;

export type WebhookUrlCheck = { ok: true; url: URL } | { ok: false; error: string };

// « n8n.exemple.fr » autorise exactement cet hôte ; « .exemple.fr » autorise ses sous-domaines.
export function allowedHosts(env: Env = process.env): string[] {
  return (env.WEBHOOK_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

function hostAllowed(hostname: string, hosts: string[]): boolean {
  return hosts.some((entry) => (entry.startsWith(".") ? hostname.endsWith(entry) : hostname === entry));
}

export function checkWebhookUrl(raw: string, env: Env = process.env): WebhookUrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "L'URL du webhook n'est pas une adresse valide." };
  }
  const production = env.NODE_ENV === "production";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && !production)) {
    return { ok: false, error: "Le webhook doit être une adresse HTTPS (http n'est accepté qu'en développement)." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "L'URL du webhook ne doit pas contenir d'identifiants." };
  }
  const hosts = allowedHosts(env);
  if (hosts.length === 0) {
    return production
      ? { ok: false, error: "Aucune destination webhook approuvée : renseignez WEBHOOK_ALLOWED_HOSTS sur l'instance." }
      : { ok: true, url };
  }
  if (!hostAllowed(url.hostname.toLowerCase(), hosts)) {
    return { ok: false, error: `Destination webhook non approuvée (${url.hostname}) : voir WEBHOOK_ALLOWED_HOSTS.` };
  }
  return { ok: true, url };
}
