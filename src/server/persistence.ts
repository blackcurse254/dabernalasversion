import { Pool } from 'pg';

export type PersistedState = {
  schemaVersion: 1;
  users: unknown[];
  transactions: unknown[];
  admins: unknown[];
  processedDepositCodes: string[];
  roomChats: [string, unknown[]][];
  siteSettings: object;
  rooms: unknown[];
  roomBags: [string, number[]][];
};

export interface StateStore {
  load(): Promise<PersistedState | null>;
  save(state: PersistedState): Promise<void>;
  ping?(): Promise<void>;
  close?(): Promise<void>;
}

export function createStatePersistence(store: StateStore) {
  let pendingWrite = Promise.resolve();

  return {
    load: () => store.load(),
    ping: () => store.ping?.() ?? Promise.resolve(),
    save(state: PersistedState) {
      const write = pendingWrite.then(() => store.save(state));
      pendingWrite = write.catch(() => undefined);
      return write;
    },
    async close() {
      await pendingWrite;
      await store.close?.();
    },
  };
}

export function createNeonStateStore(databaseUrl: string): StateStore {
  const pool = new Pool({ connectionString: databaseUrl, max: 5 });

  return {
    async ping() {
      await pool.query('SELECT 1');
    },
    async load() {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS application_state (
          id smallint PRIMARY KEY CHECK (id = 1),
          payload jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        )`
      );
      const result = await pool.query<{ payload: PersistedState }>(
        'SELECT payload FROM application_state WHERE id = 1'
      );
      return result.rows[0]?.payload ?? null;
    },
    async save(state) {
      await pool.query(
        `INSERT INTO application_state (id, payload, updated_at)
         VALUES (1, $1::jsonb, now())
         ON CONFLICT (id) DO UPDATE
         SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
        [JSON.stringify(state)]
      );
    },
    async close() {
      await pool.end();
    },
  };
}
