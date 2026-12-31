import { Pool } from "pg";
import { SCHEMA_SQL } from "./schema";

export type QueryResult<T> = { rows: T[]; rowCount: number };

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  withTx<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

export async function migrate(db: Db): Promise<void> {
  await db.query(SCHEMA_SQL);
}

type GlobalWithPool = typeof globalThis & { __postboxPool?: Pool; __postboxReady?: Promise<Db> };
const g = globalThis as GlobalWithPool;

function makePgDb(pool: Pool): Db {
  return {
    async query<T>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
      const res = await pool.query(text, params as unknown[] | undefined);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
    },
    async withTx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: Db = {
          async query<U>(text: string, params?: unknown[]): Promise<QueryResult<U>> {
            const res = await client.query(text, params as unknown[] | undefined);
            return { rows: res.rows as U[], rowCount: res.rowCount ?? 0 };
          },
          withTx() {
            throw new Error("Nested transactions are not supported");
          },
        };
        const out = await fn(tx);
        await client.query("COMMIT");
        return out;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // ignore rollback failure, keep the original error
        }
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

export async function getDb(): Promise<Db> {
  if (g.__postboxReady) return g.__postboxReady;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!g.__postboxPool) {
    g.__postboxPool = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
    });
  }
  const db = makePgDb(g.__postboxPool);
  g.__postboxReady = migrate(db).then(
    () => db,
    (err) => {
      g.__postboxReady = undefined;
      throw err;
    },
  );
  return g.__postboxReady;
}
