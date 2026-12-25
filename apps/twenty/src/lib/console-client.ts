import { RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';
import type { RequestAccessTokenRefreshFunction } from 'twenty-sdk/front-component';

import { ConsoleError, errorCodeOf } from 'src/lib/console-error';

// Appel de la console Trameforms depuis le composant front Twenty : POST /s/trameforms/api,
// la route authentifiée de l'app qui relaie vers l'API v1 (clé tenue côté serveur).
//
// L'appel passe par `RestApiClient` (twenty-client-sdk/rest) et NON par un `fetch` direct :
// une adresse relative (« /s/trameforms/api ») échoue dans le bac à sable du composant front
// (« TypeError: Failed to parse URL »), ce qui rendait la console inutilisable malgré des tests
// verts. RestApiClient résout l'adresse ABSOLUE de la route (`/s/...` → `${TWENTY_API_URL}/s/...`,
// ou `TWENTY_FUNCTIONS_URL`), pose les en-têtes JSON et Authorization, et renouvelle le jeton
// tout seul sur un 401 (via requestAccessTokenRefresh de l'hôte).
//
// Le jeton Twenty vient de l'hôte (requestAccessTokenRefresh), comme avant : il est passé en
// option à RestApiClient, qui fonctionne ainsi que le bac à sable injecte ou non un jeton
// d'environnement. Les erreurs sont adaptées à `RestApiClientError` (status, body).
// `ConsoleError` et `errorCodeOf` vivent dans console-error.ts (re-exportés ici pour les
// appelants historiques).

export { ConsoleError, errorCodeOf } from 'src/lib/console-error';

export type ConsoleCallOptions = {
  // Jeton Twenty explicite (tests, ou appel hors composant front). À défaut, celui de l'hôte.
  token?: string;
  // fetch injecté (tests). À défaut, celui du bac à sable.
  fetch?: typeof globalThis.fetch;
  // Adresse de base Twenty explicite (tests). À défaut, TWENTY_API_URL du bac à sable.
  baseUrl?: string;
};

type HostCommunicationApi = {
  requestAccessTokenRefresh?: RequestAccessTokenRefreshFunction;
};

export async function callConsoleApi(
  action: string,
  params: Record<string, unknown> = {},
  options: ConsoleCallOptions = {},
): Promise<unknown> {
  const host = (globalThis as { frontComponentHostCommunicationApi?: HostCommunicationApi }).frontComponentHostCommunicationApi;
  const token = options.token ?? (host?.requestAccessTokenRefresh ? await host.requestAccessTokenRefresh() : undefined);
  if (!token) throw new ConsoleError('no_host_token', 0);

  const client = new RestApiClient({
    token,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
  });
  try {
    return await client.post('/s/trameforms/api', { action, ...params });
  } catch (caught) {
    if (caught instanceof RestApiClientError) {
      // Erreurs de configuration du client (pas de réponse HTTP) : messages stables du SDK.
      if (caught.status === undefined) {
        if (/Missing API url/.test(caught.message)) throw new ConsoleError('console_not_configured', 0);
        if (/Missing application access token/.test(caught.message)) throw new ConsoleError('no_host_token', 0);
      }
      throw new ConsoleError(errorCodeOf(caught.body, caught.status ?? 0), caught.status ?? 0);
    }
    // fetch lui-même a échoué (réseau, URL) : RestApiClient laisse passer l'erreur native.
    throw new ConsoleError('network_error', 0);
  }
}
