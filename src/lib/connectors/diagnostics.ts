import { timingSafeEqual } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getMode, type Mode } from "../mode";
import { listActiveWorkspaceIds } from "../tenant/context";
import { tenantDb } from "../tenant/db";
import { systemContext } from "../tenant/types";
import { BREVO_TARGET, brevoConfig } from "./brevo";
import { buildDescribeRequest, TWENTY_TARGET, twentyConfig } from "./twenty";
import type { DescribeCatalog } from "@/lib/twenty-mapping";
import { checkWebhookUrl } from "../webhook-url";

type Env = Record<string, string | undefined>;

// Le connecteur Brevo n'existe qu'en self-hosted : en saas, il mélangerait les réponses de plusieurs
// espaces vers une destination commune (comme Twenty). Toute opération Brevo — diagnostic, requeue,
// reprise (retry) — échoue FERMÉE en saas ; self-hosted inchangé.
export class BrevoUnavailableError extends Error {
  constructor() {
    super("Connecteur Brevo indisponible en mode saas");
    this.name = "BrevoUnavailableError";
  }
}

function assertBrevoAllowed(mode: Mode): void {
  if (mode === "saas") throw new BrevoUnavailableError();
}

// Le connecteur Twenty n'existe qu'en self-hosted : en saas, il mélangerait les réponses de plusieurs
// espaces vers une destination commune (revue finale). Toute opération Twenty — diagnostic, requeue,
// reprise (retry) — échoue FERMÉE en saas ; self-hosted inchangé. L'erreur est typée pour que la route
// la traduise en 403 (jamais un traitement silencieux ni un succès partiel).
export class TwentyUnavailableError extends Error {
  constructor() {
    super("Connecteur Twenty indisponible en mode saas");
    this.name = "TwentyUnavailableError";
  }
}

function assertTwentyAllowed(mode: Mode): void {
  if (mode === "saas") throw new TwentyUnavailableError();
}

// Client minimal pour le diagnostic et les reprises (déclaré étroit pour rester testable sans
// PostgreSQL) : les livraisons du connecteur Twenty ne sont vues que pour l'espace courant.
export type DeliveryDb = {
  delivery: Pick<Prisma.TransactionClient["delivery"], "count" | "groupBy" | "findMany" | "findFirst" | "updateMany" | "createMany">;
};

// Jeton d'administration (même jeton que le cron de l'outbox), comparé en temps constant.
export function isAuthorized(header: string | null, env: Env = process.env): boolean {
  const token = env.OUTBOX_RUN_TOKEN;
  if (!token || !header) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

// État de la configuration Brevo sans aucune valeur secrète.
export function brevoConfigReport(env: Env = process.env) {
  const config = brevoConfig(env);
  return {
    enabled: Boolean(config.apiKey && config.attributesMapping),
    configured: Boolean(config.apiKey && config.attributesMapping),
    attributesConfigured: config.attributesMapping !== null,
    listIds: config.listIds,
  };
}

// État de la configuration sans aucune valeur secrète : seule l'origine de l'adresse est montrée.
export function twentyConfigReport(env: Env = process.env) {
  const config = twentyConfig(env);
  let origin: string | null = null;
  if (config.url && !config.urlError) origin = new URL(config.url).origin;
  return {
    enabled: Boolean(config.url),
    configured: Boolean(config.url && !config.urlError && config.secrets.length > 0),
    targetOrigin: origin,
    urlError: config.urlError,
    secretConfigured: config.secrets.length > 0,
    rotationInProgress: config.rotating,
  };
}

// Diagnostic d'un espace donné : configuration (globale) et livraisons Brevo de cet espace.
export async function brevoDiagnostics(db: DeliveryDb, env: Env = process.env) {
  const [byStatus, recentFailures, oldestPending] = await Promise.all([
    db.delivery.groupBy({ by: ["status"], where: { targetUrl: BREVO_TARGET }, _count: { _all: true } }),
    db.delivery.findMany({
      where: { targetUrl: BREVO_TARGET, lastError: { not: null }, status: { not: "DELIVERED" } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, submissionId: true, status: true, attempts: true, responseCode: true, lastError: true, nextAttemptAt: true, createdAt: true },
    }),
    db.delivery.findFirst({
      where: { targetUrl: BREVO_TARGET, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  const counts = { PENDING: 0, DELIVERED: 0, FAILED: 0 };
  for (const row of byStatus) counts[row.status] = row._count._all;
  return {
    config: brevoConfigReport(env),
    deliveries: counts,
    oldestPendingAt: oldestPending?.createdAt ?? null,
    recentFailures,
  };
}

// Diagnostic agrégé sur tous les espaces pour Brevo (acteur `system`, une transaction par espace).
export async function brevoDiagnosticsAll(env: Env = process.env) {
  const mode = getMode();
  assertBrevoAllowed(mode);
  const workspaceIds = await listActiveWorkspaceIds();
  const deliveries = { PENDING: 0, DELIVERED: 0, FAILED: 0 };
  let oldestPendingAt: Date | null = null;
  const recentFailures: Awaited<ReturnType<typeof brevoDiagnostics>>["recentFailures"] = [];
  for (const workspaceId of workspaceIds) {
    await tenantDb(systemContext(workspaceId, mode), async (db) => {
      const report = await brevoDiagnostics(db, env);
      deliveries.PENDING += report.deliveries.PENDING;
      deliveries.DELIVERED += report.deliveries.DELIVERED;
      deliveries.FAILED += report.deliveries.FAILED;
      if (report.oldestPendingAt && (!oldestPendingAt || report.oldestPendingAt < oldestPendingAt)) {
        oldestPendingAt = report.oldestPendingAt;
      }
      recentFailures.push(...report.recentFailures);
    });
  }
  return { config: brevoConfigReport(env), deliveries, oldestPendingAt, recentFailures: recentFailures.slice(0, 10) };
}

// Reprise manuelle des livraisons Brevo abandonnées d'un espace (après correction d'une
// configuration) : elles repartent pour un cycle complet de tentatives.
export async function requeueFailedBrevoDeliveries(db: DeliveryDb): Promise<number> {
  const { count } = await db.delivery.updateMany({
    where: { targetUrl: BREVO_TARGET, status: "FAILED" },
    data: { status: "PENDING", attempts: 0, replaysAt: { push: new Date() }, nextAttemptAt: new Date() },
  });
  return count;
}

// Remise en file sur tous les espaces pour Brevo (acteur `system`).
export async function requeueFailedBrevoDeliveriesAll(): Promise<number> {
  const mode = getMode();
  assertBrevoAllowed(mode);
  const workspaceIds = await listActiveWorkspaceIds();
  let total = 0;
  for (const workspaceId of workspaceIds) {
    total += await tenantDb(systemContext(workspaceId, mode), (db) => requeueFailedBrevoDeliveries(db));
  }
  return total;
}

// Diagnostic d'un espace donné : configuration (globale) et livraisons Twenty de cet espace.
export async function twentyDiagnostics(db: DeliveryDb, env: Env = process.env) {
  const [waiting, retrying, delivered, abandoned, recentFailures, oldestPending] = await Promise.all([
    db.delivery.count({ where: { targetUrl: TWENTY_TARGET, status: "PENDING", lastError: null } }),
    db.delivery.count({ where: { targetUrl: TWENTY_TARGET, status: "PENDING", lastError: { not: null } } }),
    db.delivery.count({ where: { targetUrl: TWENTY_TARGET, status: "DELIVERED" } }),
    db.delivery.count({ where: { targetUrl: TWENTY_TARGET, status: "FAILED" } }),
    db.delivery.findMany({
      where: { targetUrl: TWENTY_TARGET, lastError: { not: null }, status: { not: "DELIVERED" } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        submissionId: true,
        status: true,
        attempts: true,
        responseCode: true,
        lastError: true,
        nextAttemptAt: true,
        createdAt: true,
        submission: { select: { form: { select: { title: true } } } },
      },
    }),
    db.delivery.findFirst({
      where: { targetUrl: TWENTY_TARGET, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  return {
    config: twentyConfigReport(env),
    deliveries: {
      // Clés historiques conservées pour la route d'exploitation /api/connectors/twenty.
      PENDING: waiting + retrying,
      DELIVERED: delivered,
      FAILED: abandoned,
      waiting,
      retrying,
      delivered,
      abandoned,
    },
    oldestPendingAt: oldestPending?.createdAt ?? null,
    recentFailures,
  };
}

// Diagnostic agrégé sur tous les espaces (acteur `system`, une transaction par espace).
export async function twentyDiagnosticsAll(env: Env = process.env) {
  const mode = getMode();
  assertTwentyAllowed(mode);
  const workspaceIds = await listActiveWorkspaceIds();
  const deliveries = { PENDING: 0, DELIVERED: 0, FAILED: 0, waiting: 0, retrying: 0, delivered: 0, abandoned: 0 };
  let oldestPendingAt: Date | null = null;
  const recentFailures: Awaited<ReturnType<typeof twentyDiagnostics>>["recentFailures"] = [];
  for (const workspaceId of workspaceIds) {
    await tenantDb(systemContext(workspaceId, mode), async (db) => {
      const report = await twentyDiagnostics(db, env);
      deliveries.waiting += report.deliveries.waiting;
      deliveries.retrying += report.deliveries.retrying;
      deliveries.delivered += report.deliveries.delivered;
      deliveries.abandoned += report.deliveries.abandoned;
      deliveries.PENDING += report.deliveries.PENDING;
      deliveries.DELIVERED += report.deliveries.DELIVERED;
      deliveries.FAILED += report.deliveries.FAILED;
      if (report.oldestPendingAt && (!oldestPendingAt || report.oldestPendingAt < oldestPendingAt)) {
        oldestPendingAt = report.oldestPendingAt;
      }
      recentFailures.push(...report.recentFailures);
    });
  }
  recentFailures.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return { config: twentyConfigReport(env), deliveries, oldestPendingAt, recentFailures: recentFailures.slice(0, 10) };
}

export type TwentyConnectionTest =
  | { ok: true; status: number; latencyMs: number }
  | { ok: false; reason: "disabled" | "configuration" | "destination" | "timeout" | "network"; message: string };

// Test volontairement léger : une requête HEAD sans secret ni donnée vérifie que l'adresse est
// autorisée et qu'un serveur HTTP répond. Elle ne suit aucune redirection et ne déclenche aucun
// traitement Twenty. Un code 4xx/5xx prouve tout de même que l'hôte est joignable.
export async function testTwentyConnection(
  env: Env = process.env,
  fetcher: typeof fetch = fetch,
): Promise<TwentyConnectionTest> {
  const mode = getMode();
  assertTwentyAllowed(mode);
  const config = twentyConfig(env);
  if (!config.url) return { ok: false, reason: "disabled", message: "Le connecteur Twenty n'est pas activé." };
  if (config.urlError || config.secrets.length === 0) {
    return { ok: false, reason: "configuration", message: config.urlError ?? "Le secret de signature Twenty est absent." };
  }
  const destination = checkWebhookUrl(config.url, env);
  if (!destination.ok) return { ok: false, reason: "destination", message: destination.error };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  const startedAt = performance.now();
  try {
    const response = await fetcher(destination.url, {
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });
    return { ok: true, status: response.status, latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, reason: "timeout", message: "Twenty n'a pas répondu dans les 5 secondes." };
    }
    return { ok: false, reason: "network", message: "L'adresse Twenty est inaccessible depuis Trameforms." };
  } finally {
    clearTimeout(timeout);
  }
}

export type TwentyCatalogResult =
  | { ok: true; catalog: DescribeCatalog; appVersion: string; capabilities: string[] }
  | {
      ok: false;
      reason: "disabled" | "configuration" | "destination" | "timeout" | "network" | "update_required" | "refused";
      message: string;
    };

function isDescribeCatalog(value: unknown): value is DescribeCatalog {
  if (typeof value !== "object" || value === null) return false;
  const catalog = value as Record<string, unknown>;
  return Array.isArray(catalog.person) && Array.isArray(catalog.company);
}

// Requête signée `crm.describe` vers l'app Twenty (lot M5) : la liste des champs autorisés (chemin,
// libellé, type) que l'éditeur de mapping propose. Aucune écriture côté Twenty. Une app trop ancienne
// répond 422 (unsupported_event) → message « mettez à jour ». En saas, échec fermé comme les
// livraisons (le connecteur est commun à tous les espaces) : l'éditeur est alors désactivé.
export async function describeTwentyCatalog(
  env: Env = process.env,
  fetcher: typeof fetch = fetch,
): Promise<TwentyCatalogResult> {
  if (getMode() === "saas") {
    return { ok: false, reason: "disabled", message: "Le connecteur Twenty n'est pas disponible en mode SaaS." };
  }
  const config = twentyConfig(env);
  if (!config.url) return { ok: false, reason: "disabled", message: "Le connecteur Twenty n'est pas activé." };
  if (config.urlError || config.secrets.length === 0) {
    return { ok: false, reason: "configuration", message: config.urlError ?? "Le secret de signature Twenty est absent." };
  }
  const destination = checkWebhookUrl(config.url, env);
  if (!destination.ok) return { ok: false, reason: "destination", message: destination.error };

  const request = buildDescribeRequest(env);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetcher(destination.url, {
      method: "POST",
      redirect: "manual",
      cache: "no-store",
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
    });
    if (response.status === 422) {
      return {
        ok: false,
        reason: "update_required",
        message: "Cette app Trameforms est trop ancienne : mettez-la à jour dans Twenty pour relier les réponses au CRM.",
      };
    }
    if (response.status === 401) {
      return { ok: false, reason: "refused", message: "Le secret de signature ne correspond pas à celui de l'app Twenty." };
    }
    if (!response.ok) {
      return { ok: false, reason: "refused", message: `L'app Twenty a répondu ${response.status} au lieu de la liste des champs.` };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, reason: "refused", message: "L'app Twenty a répondu sans liste de champs lisible." };
    }
    const raw = body as { catalog?: unknown; appVersion?: unknown; capabilities?: unknown };
    if (!isDescribeCatalog(raw.catalog)) {
      return { ok: false, reason: "refused", message: "L'app Twenty a répondu sans liste de champs lisible." };
    }
    return {
      ok: true,
      catalog: raw.catalog,
      appVersion: typeof raw.appVersion === "string" ? raw.appVersion : "",
      capabilities: Array.isArray(raw.capabilities) ? raw.capabilities.filter((c): c is string => typeof c === "string") : [],
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, reason: "timeout", message: "Twenty n'a pas répondu dans les 5 secondes." };
    }
    return { ok: false, reason: "network", message: "L'adresse Twenty est inaccessible depuis Trameforms." };
  } finally {
    clearTimeout(timeout);
  }
}

// Reprise manuelle des livraisons Twenty abandonnées d'un espace (après correction d'une
// configuration ou d'une rotation de secret) : elles repartent pour un cycle complet de tentatives.
export async function requeueFailedTwentyDeliveries(db: DeliveryDb): Promise<number> {
  const { count } = await db.delivery.updateMany({
    where: { targetUrl: TWENTY_TARGET, status: "FAILED" },
    data: { status: "PENDING", attempts: 0, replaysAt: { push: new Date() }, nextAttemptAt: new Date() },
  });
  return count;
}

// Remise en file sur tous les espaces (acteur `system`).
export async function requeueFailedTwentyDeliveriesAll(): Promise<number> {
  const mode = getMode();
  assertTwentyAllowed(mode);
  const workspaceIds = await listActiveWorkspaceIds();
  let total = 0;
  for (const workspaceId of workspaceIds) {
    total += await tenantDb(systemContext(workspaceId, mode), (db) => requeueFailedTwentyDeliveries(db));
  }
  return total;
}

export const MAX_REPLAY_SUBMISSIONS = 100;

export type ReplayResult = {
  replayed: string[];
  skipped: { submissionId: string; reason: "unknown" | "pending" }[];
};

// Reprise ciblée de soumissions déjà livrées à Twenty (après résolution d'une ambiguïté ou
// correction d'un mapping qui avait laissé la soumission PARTIAL) : une NOUVELLE livraison est
// créée pour chacune. Son identifiant diffère de la livraison d'origine, ce qui signale à l'app
// Twenty une reprise explicite (une soumission PARTIAL est alors retraitée ; une soumission SYNCED
// reste acquittée comme doublon). Seules les soumissions déjà destinées au connecteur sont
// acceptées, et jamais deux livraisons Twenty en attente pour la même soumission.
export async function replayTwentySubmissions(submissionIds: string[]): Promise<ReplayResult> {
  const mode = getMode();
  assertTwentyAllowed(mode);
  const ids = [...new Set(submissionIds)].slice(0, MAX_REPLAY_SUBMISSIONS);
  const workspaceIds = await listActiveWorkspaceIds();

  // Livraisons Twenty de chaque espace, indexées par soumission : l'espace d'une soumission est
  // celui de SES livraisons (aucune requête globale, une transaction par espace).
  const bySubmission = new Map<string, { workspaceId: string; statuses: string[] }>();
  for (const workspaceId of workspaceIds) {
    await tenantDb(systemContext(workspaceId, mode), async (db) => {
      const rows = await db.delivery.findMany({
        where: { targetUrl: TWENTY_TARGET, submissionId: { in: ids } },
        select: { submissionId: true, status: true },
      });
      for (const row of rows) {
        const entry = bySubmission.get(row.submissionId) ?? { workspaceId, statuses: [] };
        entry.statuses.push(row.status);
        bySubmission.set(row.submissionId, entry);
      }
    });
  }

  const result: ReplayResult = { replayed: [], skipped: [] };
  for (const submissionId of ids) {
    const entry = bySubmission.get(submissionId);
    if (!entry) {
      result.skipped.push({ submissionId, reason: "unknown" });
      continue;
    }
    if (entry.statuses.some((status) => status === "PENDING")) {
      result.skipped.push({ submissionId, reason: "pending" });
      continue;
    }
    result.replayed.push(submissionId);
    await tenantDb(systemContext(entry.workspaceId, mode), async (db) => {
      // Une reprise ciblée est une nouvelle livraison : elle prend le mapping courant, alors que
      // les tentatives de la livraison d'origine conservent leur instantané.
      const submission = await db.submission.findFirstOrThrow({
        where: { id: submissionId },
        include: { form: { select: { crmMapping: true, crmMappingRevision: true } } },
      });
      await db.delivery.createMany({ data: [{
        submissionId,
        targetUrl: TWENTY_TARGET,
        replaysAt: [new Date()],
        workspaceId: entry.workspaceId,
        crmMapping: submission.form.crmMapping ?? undefined,
        crmMappingRevision: submission.form.crmMapping ? submission.form.crmMappingRevision : null,
      }] });
    });
  }
  return result;
}

// Corps optionnel de POST /api/connectors/twenty : { "submissionIds": ["…"] }.
export function parseReplayBody(raw: unknown): { ok: true; submissionIds: string[] | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, submissionIds: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Corps attendu : { \"submissionIds\": [...] }" };
  const ids = (raw as { submissionIds?: unknown }).submissionIds;
  if (ids === undefined) return { ok: true, submissionIds: null };
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 64)) {
    return { ok: false, error: "submissionIds doit être une liste non vide d'identifiants." };
  }
  if (ids.length > MAX_REPLAY_SUBMISSIONS) {
    return { ok: false, error: `Au plus ${MAX_REPLAY_SUBMISSIONS} soumissions par reprise.` };
  }
  return { ok: true, submissionIds: ids };
}
