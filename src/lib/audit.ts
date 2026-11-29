import { getDb } from "./bootstrap";
import type { Queryable } from "./db";
import { nowIST } from "./time";

export interface AuditEntry {
  actor?: string | null;
  action: string;
  entity: string;
  entityId?: string | number | null;
  summary: string;
  detail?: unknown;
}

/** Every write goes through here: it records who changed what and bumps the data version. */
export async function logAudit(e: AuditEntry, q?: Queryable) {
  const run = q ?? (await getDb());
  await run.query(
    "insert into audit_log (at, actor, action, entity, entity_id, summary, detail) values ($1, $2, $3, $4, $5, $6, $7::text::jsonb)",
    [nowIST(), e.actor ?? "Unknown", e.action, e.entity, e.entityId == null ? null : String(e.entityId), e.summary, JSON.stringify(e.detail ?? null)],
  );
  await run.query(
    "insert into meta (key, value) values ('data_version', '1') on conflict (key) do update set value = (meta.value::bigint + 1)::text",
  );
}
