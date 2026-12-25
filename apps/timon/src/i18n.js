import { createTranslator } from '@timon/ui';
import en from './locales/en.json';
import fr from './locales/fr.json';

export const t = createTranslator({ en, fr });

/** @typedef {{ code?: string, message: string }} Failure */

/**
 * Error of a plugin route, in the reader's language. An unknown code shows the
 * server's own sentence (French) rather than nothing.
 * @param {{ error?: unknown, code?: unknown } | null} body
 * @param {number} status
 * @returns {Failure}
 */
export function failureOf(body, status) {
  const codes = [body?.code, `http_${status}`].filter((code) => typeof code === 'string');
  const code = codes.find((candidate) => Object.hasOwn(en.errors, candidate));
  if (code) return { code, message: t(`errors.${code}`) };
  if (typeof body?.error === 'string') return { message: t('errors.generic', { message: body.error }) };
  return { message: t('errors.unknown') };
}

/**
 * Call a route of the plugin's host half.
 * @param {import('@timon-ai/sdk').ClientContext} ctx
 * @param {string} path
 * @param {string} [method]
 * @param {unknown} [body]
 * @returns {Promise<{ data: any, failure?: undefined } | { data?: undefined, failure: Failure }>}
 */
export async function callApi(ctx, path, method = 'GET', body) {
  let response;
  try {
    response = await ctx.api(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    return { failure: { message: t('errors.offline') } };
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.error) return { failure: failureOf(payload, response.status) };
  return { data: payload.data ?? payload };
}

export const formPath = (slug, rest = '') => `forms/${encodeURIComponent(slug)}${rest}`;
