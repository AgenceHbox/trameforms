// Mode d'exécution de Trameforms : « self-hosted » (défaut, une instance = un client) ou « saas »
// (multi-espace, explicite). Le mode est lu une seule fois au chargement, validé strictement — une
// valeur inconnue fait échouer le démarrage, jamais de repli silencieux (ADR 0001 §3). Aucune route
// ne reçoit le mode en paramètre.

export type Mode = "self-hosted" | "saas";

// Variables dont l'absence doit faire échouer le démarrage en mode saas (ADR 0001 §3).
export const SAAS_REQUIRED_ENV = [
  "TRAMEFORMS_ROOT_DOMAIN",
  "TRAMEFORMS_ENCRYPTION_KEY",
  "SESSION_SECRET",
  "ALTCHA_HMAC_KEY",
  "OUTBOX_RUN_TOKEN",
  "BILLING_PROVIDER",
] as const;

export function parseMode(raw: string | undefined): Mode {
  const value = raw?.trim();
  if (!value) return "self-hosted";
  if (value === "self-hosted" || value === "saas") return value;
  throw new Error(`TRAMEFORMS_MODE invalide : « ${value} » (attendu « self-hosted » ou « saas »)`);
}

// Contrôle de démarrage en mode saas : lève si une variable exigée manque, ou si le fournisseur de
// facturation n'est pas le fournisseur simulé (ADR 0001 §3 et §8.3). N'est appelée qu'en mode saas.
export function assertSaasConfig(env: Record<string, string | undefined>): void {
  const missing = SAAS_REQUIRED_ENV.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Mode saas : configuration incomplète — variables manquantes : ${missing.join(", ")}`);
  }
  if (env.BILLING_PROVIDER !== "simulated") {
    throw new Error("Mode saas : BILLING_PROVIDER doit valoir « simulated » (seul fournisseur accepté)");
  }
}

// Le mode saas reste FERMÉ (échec fermé) par décision du projet. Ce qui est prouvé, ce qui manque et
// l'ordre d'action sont tenus dans docs/saas-ouverture-etat.md, seule référence de l'état d'ouverture.
export const SAAS_AVAILABLE = false;

// Refuse le démarrage en saas tant que l'ouverture n'est pas décidée (échec fermé, pas de repli).
export function assertSaasAvailable(): void {
  if (!SAAS_AVAILABLE) {
    throw new Error(
      "Mode saas : indisponible dans cette version — son ouverture n'est pas autorisée. Voir docs/saas-ouverture-etat.md.",
    );
  }
}

// Validation complète au démarrage : parse le mode puis, seulement en saas, contrôle la configuration
// exigée puis refuse le démarrage tant que l'isolation n'est pas complète. En self-hosted, aucune
// variable supplémentaire n'est requise (comportement actuel inchangé).
export function validateStartup(env: Record<string, string | undefined>): Mode {
  const mode = parseMode(env.TRAMEFORMS_MODE);
  if (mode === "saas") {
    assertSaasConfig(env);
    assertSaasAvailable();
  }
  return mode;
}

// Mode courant, mémoïsé par processus. En saas, refuse (même défense que `validateStartup`) tant que
// l'isolation n'est pas complète.
let cached: Mode | undefined;

export function getMode(): Mode {
  if (cached === undefined) {
    const mode = parseMode(process.env.TRAMEFORMS_MODE);
    if (mode === "saas") assertSaasAvailable();
    cached = mode;
  }
  return cached;
}

// ---------------------------------------------------------------------------------------------
// Préalables de fichiers au démarrage en saas (ADR 0001 §6.2.2)

// Hôte (minuscules, sans port ni point final) de `FORMS_PUBLIC_URL`, l'hôte qui figure dans les liens
// de pièces jointes déjà transmis à n8n. `null` si l'URL manque ou est invalide.
export function publicUrlHostname(publicUrl: string | null | undefined): string | null {
  if (!publicUrl) return null;
  try {
    const host = new URL(publicUrl).hostname.replace(/\.$/, "");
    return host || null;
  } catch {
    return null;
  }
}

// Dépendances injectées (base de données) pour que le contrôle reste testable sans PostgreSQL.
export type SaasUploadsCheck = {
  // Nombre de pièces encore en disposition FLAT (doit être 0 avant d'ouvrir la résolution par hôte).
  countFlatAttachments(): Promise<number>;
  // Lookup du domaine vérifié pour un hôte (même source que la résolution publique, §5).
  findDomainByHostname(hostname: string): Promise<{ workspaceId: string; verifiedAt: Date | null } | null>;
  // Espace propriétaire des pièces (l'espace `default` après M1).
  owningWorkspaceId: string;
  // Valeur de FORMS_PUBLIC_URL (l'hôte des liens déjà émis).
  publicUrl: string | null;
};

// Refuse le démarrage en saas tant que la transition de fichiers n'est pas terminée (ADR 0001 §6.2.2) :
// aucune pièce FLAT ne doit subsister, et l'hôte de FORMS_PUBLIC_URL doit être un domaine vérifié de
// l'espace propriétaire — sinon les liens déjà transmis à n8n répondraient 404 une fois la résolution
// par hôte active. Chaque refus nomme la commande à lancer.
export async function assertSaasUploadsReady(check: SaasUploadsCheck): Promise<void> {
  const flat = await check.countFlatAttachments();
  if (flat > 0) {
    throw new Error(
      `Mode saas : ${flat} pièce(s) jointe(s) encore en disposition FLAT — lancez ` +
        `« npx tsx scripts/migrate-uploads.ts --to workspace » puis relancez.`,
    );
  }

  const hostname = publicUrlHostname(check.publicUrl);
  if (!hostname) {
    throw new Error(
      "Mode saas : FORMS_PUBLIC_URL est requis pour vérifier l'hôte des liens de pièces jointes déjà émis.",
    );
  }
  const domain = await check.findDomainByHostname(hostname);
  if (!domain || !domain.verifiedAt) {
    throw new Error(
      `Mode saas : l'hôte de FORMS_PUBLIC_URL (« ${hostname} ») n'est pas un domaine vérifié de l'espace — ` +
        "ajoutez et vérifiez ce domaine dans l'administration, puis relancez.",
    );
  }
  if (domain.workspaceId !== check.owningWorkspaceId) {
    throw new Error(
      `Mode saas : l'hôte de FORMS_PUBLIC_URL (« ${hostname} ») appartient à un autre espace que celui des pièces.`,
    );
  }
}
