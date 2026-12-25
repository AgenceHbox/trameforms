import type { ConsoleAction, ConsoleActionParams } from './console-actions';
import { resolveAction } from './console-actions';

// Console Trameforms dans Twenty : relais authentifié vers l'API d'écriture v1 de Trameforms.
// Handler pur, indépendant du runtime Twenty (testable seul) : corps de la requête → action de
// l'allowlist → appel HTTP à l'API v1 avec la clé tenue côté serveur. La clé n'apparait jamais
// dans un journal ni dans une réponse ; l'URL de base et la clé ne viennent que des réglages de
// l'app (jamais de la requête), et le slug/l'identifiant sont validés avant d'entrer dans un chemin.
//
// Authentification : la route Twenty est déclarée `isAuthRequired: true` — Twenty refuse tout
// appel sans jeton de membre de l'espace avant d'invoquer ce handler. L'en-tête Authorization
// n'est pas posé automatiquement par le navigateur (contrairement à un cookie), donc pas de CSRF.

export type ConsoleApiEnv = Record<string, string | undefined>;

export type UpstreamResponse = { status: number; body: unknown };

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<UpstreamResponse>;

export type ConsoleApiResult = { status: number; body: Record<string, unknown> };

export const MAX_ACTION_PARAMS_BYTES = 900_000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const reject = (status: number, error: string): ConsoleApiResult => ({ status, body: { ok: false, error } });

// Réglages de l'app. La clé est un secret : jamais journalisée, jamais renvoyée.
export function consoleApiSecrets(env: ConsoleApiEnv): { baseUrl: string; apiKey: string } | null {
  const rawUrl = env.TRAMEFORMS_API_URL?.trim() ?? '';
  const apiKey = env.TRAMEFORMS_API_KEY?.trim() ?? '';
  if (!rawUrl || !apiKey || apiKey === '[REDACTED]') return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  // L'API v1 sert à la racine de l'instance : un chemin dans le réglage est refusé plutôt
  // qu'ignoré silencieusement.
  if (url.pathname !== '/' && url.pathname !== '') return null;
  return { baseUrl: url.origin, apiKey };
}

// Corps attendu : `{ "action": "forms.create", ...paramètres de l'action }`.
export function parseConsoleRequest(body: unknown): { action: ConsoleAction; params: ConsoleActionParams } | ConsoleApiResult {
  if (!isObject(body)) return reject(400, 'invalid_body');
  const action = body.action;
  if (typeof action !== 'string') return reject(400, 'invalid_body');
  const resolved = resolveAction(action);
  if (!resolved) return reject(400, 'unknown_action');
  const params = { ...body };
  delete params.action;
  const checked = resolved.check(params);
  if (typeof checked === 'string') return reject(400, checked);
  return { action: action as ConsoleAction, params: checked };
}

export async function handleConsoleApi(options: {
  body: unknown;
  env: ConsoleApiEnv;
  fetchImpl: FetchLike;
  log?: (message: string) => void;
}): Promise<ConsoleApiResult> {
  const { body, env, fetchImpl, log = () => undefined } = options;
  const secrets = consoleApiSecrets(env);
  if (!secrets) {
    log('trameforms: console refusée (TRAMEFORMS_API_URL ou TRAMEFORMS_API_KEY non configuré)');
    return reject(503, 'console_not_configured');
  }

  const parsed = parseConsoleRequest(body);
  if ('status' in parsed) return parsed;

  const target = resolveAction(parsed.action);
  if (!target) return reject(400, 'unknown_action');
  const { method, path, body: upstreamBody } = target.build(parsed.params);

  // L'API v1 refuse les corps de plus de 1 Mo : on s'arrête avant, avec un code stable.
  if (upstreamBody !== undefined && JSON.stringify(upstreamBody).length > MAX_ACTION_PARAMS_BYTES) {
    return reject(413, 'params_too_large');
  }

  let upstream: UpstreamResponse;
  try {
    upstream = await fetchImpl(`${secrets.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${secrets.apiKey}`,
        'content-type': 'application/json',
      },
      ...(upstreamBody === undefined ? {} : { body: JSON.stringify(upstreamBody) }),
    });
  } catch {
    log(`trameforms: console ${parsed.action} — instance Trameforms injoignable`);
    return reject(502, 'trameforms_unreachable');
  }

  if (!isObject(upstream.body)) {
    log(`trameforms: console ${parsed.action} — réponse non JSON de Trameforms (${upstream.status})`);
    return reject(502, 'invalid_upstream_response');
  }
  // Le corps de l'API v1 ne contient jamais de secret ({ error, code } ou data) : relais tel quel.
  return { status: upstream.status, body: upstream.body };
}
