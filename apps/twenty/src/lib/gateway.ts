import { RestApiClient } from 'twenty-client-sdk/rest';

// Accès aux fiches Twenty dont le traitement a besoin. L'interface permet de tester le traitement
// avec un Twenty simulé en mémoire (aucune écriture dans un CRM réel pendant les tests).
export type TwentyRecord = Record<string, unknown> & { id: string };

export interface TwentyGateway {
  // Fiches dont le champ `path` (ex. `emails.primaryEmail`) vaut exactement `value`.
  findBy(collection: string, path: string, value: string, limit?: number): Promise<TwentyRecord[]>;
  create(collection: string, data: Record<string, unknown>): Promise<TwentyRecord>;
  update(collection: string, id: string, data: Record<string, unknown>): Promise<TwentyRecord>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Réponses REST Twenty : `{ data: { people: [...] } }` en lecture, `{ data: { createPerson: {...} } }`
// en écriture. On prend la première valeur de `data`, quel que soit son nom.
function unwrap(response: unknown): unknown {
  if (!isObject(response) || !isObject(response.data)) return undefined;
  return Object.values(response.data)[0];
}

export function extractList(response: unknown): TwentyRecord[] {
  const value = unwrap(response);
  return Array.isArray(value) ? value.filter((item): item is TwentyRecord => isObject(item) && typeof item.id === 'string') : [];
}

export function extractRecord(response: unknown): TwentyRecord {
  const value = unwrap(response);
  if (!isObject(value) || typeof value.id !== 'string') throw new Error('Réponse Twenty inattendue');
  return value as TwentyRecord;
}

// Valeur de filtre REST (`champ[eq]:"valeur"`). Une valeur contenant un guillemet ou une barre
// oblique inverse est refusée plutôt qu'échappée de façon incertaine : la fiche n'est pas rapprochée.
export function eqFilter(path: string, value: string): string | null {
  if (/["\\]/.test(value)) return null;
  return `${path}[eq]:"${value}"`;
}

export class RestTwentyGateway implements TwentyGateway {
  constructor(private readonly client: RestApiClient = new RestApiClient()) {}

  async findBy(collection: string, path: string, value: string, limit = 2): Promise<TwentyRecord[]> {
    const filter = eqFilter(path, value);
    if (!filter) return [];
    return extractList(await this.client.get(`/rest/${collection}`, { query: { filter, limit } }));
  }

  async create(collection: string, data: Record<string, unknown>): Promise<TwentyRecord> {
    return extractRecord(await this.client.post(`/rest/${collection}`, data));
  }

  async update(collection: string, id: string, data: Record<string, unknown>): Promise<TwentyRecord> {
    return extractRecord(await this.client.patch(`/rest/${collection}/${encodeURIComponent(id)}`, data));
  }
}
