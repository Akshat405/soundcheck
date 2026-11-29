/**
 * Read-only SQL for the analyst and the data console.
 * Protection is layered: one statement, SELECT/WITH only, a READ ONLY
 * transaction (the database itself refuses writes) and a statement timeout.
 */
import { getDb } from "./bootstrap";
import type { Row } from "./db";

export interface SqlResult {
  columns: string[];
  rows: Row[];
  rowCount: number;
  truncated: boolean;
  ms: number;
}

const DENY = /\b(pg_sleep|pg_read_\w+|pg_ls_\w+|pg_stat_file|lo_import|lo_export|dblink\w*|set_config|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|copy)\b/i;

export function checkSql(sql: string): { ok: true; sql: string } | { ok: false; error: string } {
  let s = sql.trim().replace(/;+\s*$/, "");
  if (!s) return { ok: false, error: "Empty query." };
  const bare = s
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""');
  if (bare.includes(";")) return { ok: false, error: "Only a single statement is allowed." };
  if (!/^\s*(select|with)\b/i.test(bare)) return { ok: false, error: "Only SELECT (or WITH ... SELECT) queries are allowed. This connection is read-only." };
  if (DENY.test(bare)) return { ok: false, error: "That function is not available on the read-only analyst connection." };
  if (/\b(chat_messages|chat_threads)\b/i.test(bare)) return { ok: false, error: "Conversation history is private and cannot be queried." };
  s = s.replace(/--[^\n]*$/g, "");
  return { ok: true, sql: s };
}

export async function runReadOnly(sql: string, maxRows = 500): Promise<SqlResult> {
  const checked = checkSql(sql);
  if (!checked.ok) throw new Error(checked.error);
  const db = await getDb();
  const t0 = Date.now();
  const res = await db.tx((q) => q.query(checked.sql), { readOnly: true, timeoutMs: 8000 });
  return {
    columns: res.fields,
    rows: res.rows.slice(0, maxRows),
    rowCount: res.rows.length,
    truncated: res.rows.length > maxRows,
    ms: Date.now() - t0,
  };
}
