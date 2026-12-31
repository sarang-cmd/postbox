import { PGlite } from "@electric-sql/pglite";
import type { Db } from "@/lib/db";
import { SCHEMA_SQL } from "@/lib/schema";

type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
};

// Test adapter: real Postgres (PGlite, Postgres compiled to WASM) with the same SQL as production.
export async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite();
  const wrap = (q: Queryable): Db => ({
    async query<T>(text: string, params?: unknown[]) {
      const res = await q.query(text, params);
      const rows = res.rows as T[];
      return { rows, rowCount: typeof res.affectedRows === "number" ? res.affectedRows : rows.length };
    },
    async withTx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => fn(wrap(tx as unknown as Queryable)));
    },
  });
  const db = wrap(pg as unknown as Queryable);
  await pg.exec(SCHEMA_SQL);
  return { db, close: () => pg.close() };
}
