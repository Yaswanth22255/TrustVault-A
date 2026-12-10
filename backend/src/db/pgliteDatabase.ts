import { PGlite } from '@electric-sql/pglite';
import type { Database, DbClient, DbQueryResult } from './types.js';

export class PgliteDatabase implements Database {
  private readonly pg: PGlite;

  constructor(dataDir?: string) {
    this.pg = dataDir ? new PGlite(dataDir) : new PGlite();
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<DbQueryResult<T>> {
    const res = await this.pg.query<T>(sql, params);
    return {
      rows: res.rows,
      rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
    };
  }

  async exec(sql: string): Promise<void> {
    await this.pg.exec(sql);
  }

  async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      const txClient: DbClient = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await tx.query<R>(sql, params);
          return {
            rows: res.rows,
            rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
          };
        },
        async exec(sql: string) {
          await tx.exec(sql);
        },
      };
      return fn(txClient);
    });
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}
