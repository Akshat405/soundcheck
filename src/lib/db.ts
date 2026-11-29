/**
 * One small query interface over two Postgres engines:
 *  - DATABASE_URL set   -> hosted Postgres (Neon / Supabase) via postgres.js
 *  - DATABASE_URL unset -> embedded Postgres (PGlite) persisted in ./.data
 *
 * JSON parameters are always sent as text and cast in SQL ($1::text::jsonb), because the two
 * drivers encode a jsonb-typed parameter differently.
 *
 * Both return the same shapes: bigint/numeric as JS numbers and
 * timestamps/dates as plain "YYYY-MM-DD HH:MM:SS" / "YYYY-MM-DD" strings.
 * Every timestamp in this app is an India Standard Time wall-clock value, so
 * no timezone conversion ever happens between the workbook and the screen.
 */
import path from "node:path";
import fs from "node:fs";

export type Row = Record<string, unknown>;
export interface QueryResult<T = Row> {
  rows: T[];
  fields: string[];
  rowCount: number;
}
export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Runs one or more statements with no parameters and no result. */
  exec(sql: string): Promise<void>;
}
export interface DB extends Queryable {
  kind: "pglite" | "postgres";
  tx<T>(fn: (q: Queryable) => Promise<T>, opts?: { readOnly?: boolean; timeoutMs?: number }): Promise<T>;
}

const OID = { int8: 20, numeric: 1700, timestamp: 1114, timestamptz: 1184, date: 1082 };

async function createPglite(): Promise<DB> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error("DATABASE_URL is not set. Serverless hosts have no persistent disk, so the embedded database cannot be used here. Add a Postgres connection string (Neon or Supabase) as DATABASE_URL and redeploy.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const parsers = {
    [OID.int8]: (v: string) => Number(v),
    [OID.numeric]: (v: string) => Number(v),
    [OID.timestamp]: (v: string) => v,
    [OID.timestamptz]: (v: string) => v,
    [OID.date]: (v: string) => v,
  };
  const pg = new PGlite(dir, { parsers });
  await pg.waitReady;

  type Runner = {
    query: (sql: string, params?: unknown[], opts?: object) => Promise<{ rows: Row[]; fields: { name: string }[]; affectedRows?: number }>;
    exec: (sql: string) => Promise<unknown>;
  };
  const wrap = (runner: Runner): Queryable => ({
    async query<T = Row>(sql: string, params: unknown[] = []) {
      const r = await runner.query(sql, params, { parsers });
      return { rows: r.rows as T[], fields: r.fields.map((f) => f.name), rowCount: r.rows.length || r.affectedRows || 0 };
    },
    async exec(sql: string) {
      await runner.exec(sql);
    },
  });

  return {
    kind: "pglite",
    ...wrap(pg as unknown as Runner),
    async tx<T>(fn: (q: Queryable) => Promise<T>, opts: { readOnly?: boolean; timeoutMs?: number } = {}) {
      return (await pg.transaction(async (t) => {
        const q = wrap(t as unknown as Runner);
        if (opts.readOnly) await q.exec("SET TRANSACTION READ ONLY");
        if (opts.timeoutMs) await q.exec(`SET LOCAL statement_timeout = ${Math.floor(opts.timeoutMs)}`);
        return fn(q);
      })) as T;
    },
  };
}

async function createPostgres(url: string): Promise<DB> {
  const { default: postgres } = await import("postgres");
  const passthrough = (x: unknown) => x;
  const sql = postgres(url, {
    max: 4,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false, // works through transaction poolers (Supabase / Neon pooled URLs)
    onnotice: () => {},
    types: {
      bigint: { to: OID.int8, from: [OID.int8], serialize: String, parse: Number },
      numeric: { to: OID.numeric, from: [OID.numeric], serialize: String, parse: Number },
      wallclock: { to: OID.timestamp, from: [OID.timestamp, OID.timestamptz, OID.date], serialize: passthrough, parse: passthrough },
    },
  });

  type Sql = typeof sql;
  const wrap = (s: Sql): Queryable => ({
    async query<T = Row>(text: string, params: unknown[] = []) {
      const r = await s.unsafe(text, params as never[]);
      return {
        rows: Array.from(r) as T[],
        fields: (r.columns ?? []).map((c: { name: string }) => c.name),
        rowCount: r.length || r.count || 0,
      };
    },
    async exec(text: string) {
      await s.unsafe(text);
    },
  });

  return {
    kind: "postgres",
    ...wrap(sql),
    async tx<T>(fn: (q: Queryable) => Promise<T>, opts: { readOnly?: boolean; timeoutMs?: number } = {}) {
      const run = async (t: unknown) => {
        const q = wrap(t as Sql);
        if (opts.timeoutMs) await q.exec(`SET LOCAL statement_timeout = ${Math.floor(opts.timeoutMs)}`);
        return fn(q);
      };
      return (opts.readOnly ? await sql.begin("read only", run) : await sql.begin(run)) as T;
    },
  };
}

// Survive dev hot reloads and reuse the connection across serverless invocations.
const g = globalThis as unknown as { __soundcheckDb?: Promise<DB> };

export function getRawDb(): Promise<DB> {
  if (!g.__soundcheckDb) {
    const url = process.env.DATABASE_URL;
    g.__soundcheckDb = (url ? createPostgres(url) : createPglite()).catch((e) => {
      g.__soundcheckDb = undefined;
      throw e;
    });
  }
  return g.__soundcheckDb;
}
