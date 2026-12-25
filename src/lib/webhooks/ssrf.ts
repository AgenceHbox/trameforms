// Garde SSRF (ADR 0001 §6.3) : en mode saas, un client saisit l'URL de son point de terminaison
// webhook ; elle ne doit pas atteindre le réseau privé de l'opérateur. Contrôles, à chaque tentative
// (pas seulement à la saisie) :
//   - `https` uniquement (port 443) ; `http` toléré pour localhost ;
//   - résolution DNS puis refus des plages privées, de bouclage, link-local, CGNAT, multicast et des
//     métadonnées cloud (IPv4 et IPv6) ;
//   - connexion à l'adresse résolue (jamais de seconde résolution) ; redirections non suivies.
//
// En self-hosted (`allowPrivate`), ces plages sont autorisées : les webhooks pointent vers le réseau
// interne (n8n d'Exemple). La résolution DNS est injectée (`resolver`) pour rester déterministe en test ;
// la production utilise `dns.promises.lookup`.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export type DnsResolver = (hostname: string) => Promise<string[]>;

// Résultat d'une validation réussie : l'URL d'origine ET les adresses IP résolues, validées et à
// épingler. L'appelant ne doit jamais re-résoudre le nom : il se connecte à une adresse de `addresses`
// via `pinnedTarget`, sinon une attaque par re-résolution DNS (rebinding) contournerait la garde.
export type SsrfResult = { ok: true; url: URL; addresses: string[] } | { ok: false; error: string };

// Cible de connexion épinglée. Trois champs distincts, à ne pas confondre :
//   - `host` : l'adresse IP littérale (résolue et validée) vers laquelle la connexion TCP/TLS est ouverte ;
//   - `servername` : le nom d'origine, utilisé uniquement pour le SNI TLS (jamais pour l'en-tête HTTP Host) ;
//   - `hostHeader` : la valeur à fixer explicitement pour l'en-tête HTTP `Host` (`url.host`). Node enverrait
//     sinon `Host: <ip>` par défaut et casserait les endpoints HTTPS derrière un hébergement virtuel.
// Le port est celui validé par `checkSsrfUrl` (défaut du protocole ou port de la liste blanche `allowedPorts`).
export type PinnedTarget = {
  host: string; // adresse IP littérale, jamais un nom
  port: number;
  servername: string; // nom d'origine, pour le SNI TLS uniquement
  hostHeader: string; // en-tête HTTP Host à envoyer (url.host, port explicite inclus s'il est non standard)
};

// Port effectif de l'URL : le port explicite s'il est présent, sinon le port par défaut du protocole.
// C'est exactement le port validé par `checkSsrfUrl` avant retour ; `pinnedTarget` le reprend donc tel quel.
function resolvedPort(url: URL): number {
  return url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
}

export function pinnedTarget(url: URL, address: string): PinnedTarget {
  return {
    host: address,
    port: resolvedPort(url),
    servername: url.hostname,
    hostHeader: url.host,
  };
}

// Plages refusées en saas : réseau privé, bouclage, link-local, CGNAT, benchmark, multicast, réservé,
// métadonnées cloud (IPv4) ; non spécifié, bouclage, IPv4-mapped, NAT64, documentation, ULA,
// link-local, multicast (IPv6). La correspondance CIDR est déléguée à `node:net` BlockList.
const blockList = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockList.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  // Bouclage et métadonnées sous forme IPv4-mappée (la plage large ::ffff:0:0/96 est volontairement
  // évitée : BlockList l'appliquerait à toute adresse IPv4).
  ["::ffff:127.0.0.1", 128],
  ["::ffff:169.254.169.254", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blockList.addSubnet(network, prefix, "ipv6");
}

// Une adresse appartient-elle à une plage refusée ? `ip` doit être une IP littérale (IPv4 ou IPv6).
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return false;
  return blockList.check(ip, family === 4 ? "ipv4" : "ipv6");
}

export type SsrfOptions = {
  // Autoriser le réseau privé (self-hosted, webhooks n8n internes d'Exemple).
  allowPrivate: boolean;
  // Hôtes supplémentaires tolérés en http (ex. localhost en self-hosted).
  allowInsecureHosts?: readonly string[];
  // Ports acceptés, en plus du port par défaut du protocole (443 en https, 80 en http). Une URL qui
  // porte un port explicite hors de cette liste est refusée (ADR 0001 §6.3 : port 443 imposé en saas).
  allowedPorts?: readonly number[];
  resolver?: DnsResolver;
};

const DEFAULT_INSECURE_HOSTS = ["localhost", "127.0.0.1", "::1"];

export async function checkSsrfUrl(rawUrl: string, options: SsrfOptions): Promise<SsrfResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, error: "URL invalide" };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "protocole refusé (https uniquement)" };
  }

  const insecureAllowed = (options.allowInsecureHosts ?? DEFAULT_INSECURE_HOSTS).includes(url.hostname);
  if (url.protocol === "http:" && !insecureAllowed) {
    return { ok: false, error: "https requis" };
  }

  // Port imposé : https → 443, http (hôtes tolérés) → 80. Le port par défaut du protocole est toujours
  // autorisé ; `allowedPorts` ajoute des ports non standards à la liste blanche de l'opérateur. Un port
  // hors de cette liste est refusé avant toute résolution (ADR 0001 §6.3).
  const defaultPort = url.protocol === "https:" ? 443 : 80;
  const port = resolvedPort(url);
  const allowedPorts = new Set([defaultPort, ...(options.allowedPorts ?? [])]);
  if (!allowedPorts.has(port)) {
    return { ok: false, error: `port refusé : ${port}` };
  }

  // Résolution DNS (une seule fois) ; connexion à l'adresse résolue (jamais de seconde résolution).
  const resolver = options.resolver ?? ((hostname) => lookup(hostname, { all: true }).then((r) => r.map((a) => a.address)));
  let addresses: string[];
  try {
    addresses = await resolver(url.hostname);
  } catch {
    return { ok: false, error: `hôte introuvable : ${url.hostname}` };
  }
  if (addresses.length === 0) return { ok: false, error: `hôte introuvable : ${url.hostname}` };

  // En saas uniquement : refus des plages privées/métadonnées. En self-hosted, réseau interne autorisé.
  if (!options.allowPrivate) {
    for (const address of addresses) {
      if (isBlockedIp(address)) {
        return { ok: false, error: `adresse privée refusée : ${address}` };
      }
    }
  }

  return { ok: true, url, addresses };
}
