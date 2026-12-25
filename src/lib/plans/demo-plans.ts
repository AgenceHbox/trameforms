// Paliers de démonstration (ADR 0001 §8.1). Aucun prix, aucune offre commerciale : ce sont des
// chiffres de test. Chaque plan porte `demo: true` et un libellé « Démo — » ; `simulatedMonthlyPrice`
// est toujours `null`. Le site public n'importe jamais ce fichier.

export type PlanLimitKey =
  | "forms"
  | "submissionsPerMonth"
  | "storageBytes"
  | "uploadMaxBytes"
  | "members"
  | "apiKeys"
  | "webhookEndpoints"
  | "retentionDays"
  | "graceRatio";

export type Plan = {
  code: string;
  name: string;
  demo: boolean;
  simulatedMonthlyPrice: null;
  limits: Record<PlanLimitKey, number | "unlimited">;
};

const UNLIMITED = "unlimited" as const;

export const DEMO_PLANS: Record<string, Plan> = {
  "demo-free": {
    code: "demo-free",
    name: "Démo — Gratuit",
    demo: true,
    simulatedMonthlyPrice: null,
    limits: {
      forms: 3,
      submissionsPerMonth: 100,
      storageBytes: 100 * 1024 * 1024,
      uploadMaxBytes: 5 * 1024 * 1024,
      members: 2,
      apiKeys: 0,
      webhookEndpoints: 1,
      retentionDays: 30,
      graceRatio: 0.1,
    },
  },
  "demo-pro": {
    code: "demo-pro",
    name: "Démo — Pro",
    demo: true,
    simulatedMonthlyPrice: null,
    limits: {
      forms: 50,
      submissionsPerMonth: 5_000,
      storageBytes: 10 * 1024 * 1024 * 1024,
      uploadMaxBytes: 10 * 1024 * 1024,
      members: 10,
      apiKeys: 5,
      webhookEndpoints: 10,
      retentionDays: 365,
      graceRatio: 0.1,
    },
  },
  "self-hosted": {
    code: "self-hosted",
    name: "Auto-hébergé",
    demo: false,
    simulatedMonthlyPrice: null,
    limits: {
      forms: UNLIMITED,
      submissionsPerMonth: UNLIMITED,
      storageBytes: UNLIMITED,
      // Plafonné par UPLOAD_MAX_BYTES (aucun plafond de plan en self-hosted).
      uploadMaxBytes: UNLIMITED,
      members: UNLIMITED,
      apiKeys: UNLIMITED,
      webhookEndpoints: UNLIMITED,
      retentionDays: UNLIMITED,
      graceRatio: 0,
    },
  },
};

// Plan pour un `planCode` donné. Échec fermé : un code inconnu **lève** (jamais de repli sur le plan
// self-hosted illimité, qui serait un contournement des limites — ADR 0001 §8). `self-hosted` reste un
// code valide, réservé à l'espace `default` en self-hosted.
export function planFor(code: string): Plan {
  const plan = DEMO_PLANS[code];
  if (!plan) throw new Error(`Plan inconnu : « ${code} »`);
  return plan;
}

// Variante non levante pour l'affichage : `null` = code inconnu (l'interface affiche « plan inconnu »,
// elle ne substitue jamais un plan illimité).
export function planForOrNull(code: string): Plan | null {
  return DEMO_PLANS[code] ?? null;
}

// Un code de plan de démonstration (souscriptible en saas) : `demo: true`. « self-hosted » n'est pas
// une offre souscriptible et ne doit jamais être accepté par `changePlan`.
export function isDemoPlan(code: string): boolean {
  const plan = DEMO_PLANS[code];
  return Boolean(plan && plan.demo);
}

export function limitOf(plan: Plan, key: PlanLimitKey): number | "unlimited" {
  return plan.limits[key];
}
