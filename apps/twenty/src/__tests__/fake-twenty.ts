import type { TwentyGateway, TwentyRecord } from 'src/lib/gateway';
import { getPath } from 'src/lib/mapping';

// Twenty simulé en mémoire : mêmes collections REST, contraintes d'unicité des champs uniques de
// l'app (et des index uniques note→personne / note→entreprise de Twenty), et possibilité de faire
// échouer une écriture pour tester les reprises. Chaque appel rend la main à l'événementiel comme
// une requête HTTP : deux livraisons concurrentes s'entrelacent à chaque écriture.
const UNIQUE: Record<string, string[][]> = {
  trameformsSubmissions: [['idempotencyKey']],
  trameformsForms: [['formKey']],
  trameformsProcessingRuns: [['claimKey']],
  notes: [['trameformsKey']],
  noteTargets: [
    ['noteId', 'targetPersonId'],
    ['noteId', 'targetCompanyId'],
  ],
};

export type Write = { op: 'create' | 'update'; collection: string; id: string; data: Record<string, unknown> };
export type PendingWrite = Omit<Write, 'id'> & { id?: string };
type Predicate = (write: PendingWrite) => boolean;

export class FakeTwenty implements TwentyGateway {
  readonly collections = new Map<string, TwentyRecord[]>();
  readonly writes: Write[] = [];
  // Écriture suivante refusée (avant d'être appliquée), ou appliquée mais sans réponse (réponse perdue).
  failNext: Predicate | null = null;
  loseResponseNext: Predicate | null = null;
  // Appelé avant l'écriture : simule une écriture concurrente qui arrive entre une lecture et l'écriture.
  beforeWrite: ((write: PendingWrite) => void) | null = null;
  private sequence = 0;

  seed(collection: string, record: Record<string, unknown>): TwentyRecord {
    const created = { id: `${collection}-${++this.sequence}`, ...structuredClone(record) } as TwentyRecord;
    this.list(collection).push(created);
    return created;
  }

  list(collection: string): TwentyRecord[] {
    if (!this.collections.has(collection)) this.collections.set(collection, []);
    return this.collections.get(collection)!;
  }

  async findBy(collection: string, path: string, value: string, limit = 2): Promise<TwentyRecord[]> {
    return this.list(collection)
      .filter((record) => getPath(record, path) === value)
      .slice(0, limit)
      .map((record) => structuredClone(record));
  }

  async create(collection: string, data: Record<string, unknown>): Promise<TwentyRecord> {
    const pending: PendingWrite = { op: 'create', collection, data };
    this.beforeWrite?.(pending);
    if (this.failNext?.(pending)) {
      this.failNext = null;
      throw Object.assign(new Error('Service Unavailable'), { status: 503 });
    }
    // Un index unique ne laisse pas passer deux lignes de même clé (les valeurs nulles ne comptent
    // pas, comme en SQL) : la seconde création est refusée par la base.
    const conflicts = (record: TwentyRecord, fields: string[]) =>
      fields.every((field) => data[field] != null && record[field] === data[field]);
    for (const fields of UNIQUE[collection] ?? []) {
      if (this.list(collection).some((record) => conflicts(record, fields))) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), { status: 400 });
      }
    }
    const record = this.seed(collection, data);
    this.recordWrite({ op: 'create', collection, id: record.id, data });
    if (this.loseResponseNext?.(pending)) {
      this.loseResponseNext = null;
      throw Object.assign(new Error('fetch failed'), { status: undefined });
    }
    return structuredClone(record);
  }

  async update(collection: string, id: string, data: Record<string, unknown>): Promise<TwentyRecord> {
    const pending: PendingWrite = { op: 'update', collection, id, data };
    this.beforeWrite?.(pending);
    if (this.failNext?.(pending)) {
      this.failNext = null;
      throw Object.assign(new Error('Service Unavailable'), { status: 503 });
    }
    const record = this.list(collection).find((item) => item.id === id);
    if (!record) throw Object.assign(new Error('not found'), { status: 404 });
    Object.assign(record, structuredClone(data));
    this.recordWrite({ op: 'update', collection, id, data });
    return structuredClone(record);
  }

  private recordWrite(write: Write) {
    this.writes.push({ ...write, data: structuredClone(write.data) });
  }
}
