import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export type SqlValue = string | number | boolean | Date | null | Uint8Array;

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Db {
  dialect: 'postgres' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<QueryResult<T>>;
  one<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function wrapPgClient(client: pg.PoolClient | pg.Pool): Db {
  return {
    dialect: 'postgres',
    async query<T>(sql: string, params: SqlValue[] = []) {
      const result = await client.query(sql, params as unknown[]);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length };
    },
    async one<T>(sql: string, params: SqlValue[] = []) {
      const result = await client.query(sql, params as unknown[]);
      return (result.rows[0] as T | undefined) ?? null;
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>) {
      // Nested calls simply run within the already-open transaction.
      return fn(wrapPgClient(client));
    },
    async close() {
      // Pool/client lifecycle owned by the outer factory.
    },
  };
}

export interface CreateDbOptions {
  databaseUrl?: string;
  dataDir?: string;
  memory?: boolean;
}

export async function createDb(options: CreateDbOptions = {}): Promise<Db> {
  const databaseUrl = options.databaseUrl ?? config.databaseUrl;
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    await pool.query('select 1');
    return {
      ...wrapPgClient(pool),
      async transaction<T>(fn: (tx: Db) => Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const result = await fn(wrapPgClient(client));
          await client.query('commit');
          return result;
        } catch (error) {
          await client.query('rollback').catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  const dataDir = options.dataDir ?? config.dataDir;
  mkdirSync(dataDir, { recursive: true });
  const pglite = options.memory
    ? await PGlite.create()
    : await PGlite.create(path.join(dataDir, 'pgdata'));

  const wrapPglite = (instance: { query: Function; exec: Function }): Db => ({
    dialect: 'pglite',
    async query<T>(sql: string, params: SqlValue[] = []) {
      const result = (await instance.query(sql, params)) as { rows: T[]; affectedRows?: number };
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async one<T>(sql: string, params: SqlValue[] = []) {
      const result = (await instance.query(sql, params)) as { rows: T[] };
      return result.rows[0] ?? null;
    },
    async exec(sql: string) {
      await instance.exec(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>) {
      return (instance as unknown as PGlite).transaction(async (tx) => {
        const txDb = wrapPglite(tx as unknown as { query: Function; exec: Function });
        return fn(txDb);
      }) as Promise<T>;
    },
    async close() {
      // Owned by outer factory.
    },
  });

  return {
    ...wrapPglite(pglite),
    async close() {
      await pglite.close();
    },
  };
}

let singleton: Db | null = null;

export async function getDb(): Promise<Db> {
  if (!singleton) singleton = await createDb();
  return singleton;
}

export async function closeDb(): Promise<void> {
  if (singleton) {
    await singleton.close();
    singleton = null;
  }
}
