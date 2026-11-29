/**
 * Creates the schema on first use and loads the original workbook.
 * Also owns "reset to original" and workbook imports.
 */
import seed from "@/data/seed.json";
import { getRawDb, type DB, type Queryable } from "./db";
import { APP_TABLES_DDL, DROP_ALL, SCHEMA_VERSION, SOURCE_TABLES_DDL, VIEWS_AND_FUNCTIONS } from "./schema";
import { TABLES, type ColType, type SourceData, type TableName } from "./workbook";
import { seedAppData } from "./seed-app";
import { nowIST } from "./time";

const PG_TYPE: Record<ColType, string> = { text: "text", int: "int", ts: "timestamp", date: "date", bool: "boolean" };

/** Workbook table -> physical table (raw tables keep import-retry duplicates). */
const PHYSICAL: Record<TableName, string> = {
  event: "event",
  targets: "targets",
  brands: "brands",
  contacts: "contacts",
  sponsor_campaigns: "sponsor_campaigns",
  sponsor_interactions: "sponsor_interactions_raw",
  brand_qualification_history: "brand_qualification_history_raw",
  opportunities: "opportunities",
  opportunity_history: "opportunity_history_raw",
  sponsor_activations: "sponsor_activations",
  field_guide: "field_guide",
  source_readme: "source_readme",
};

const SOURCE_ORDER = Object.keys(PHYSICAL) as TableName[];

async function insertRows(q: Queryable, table: TableName, rows: SourceData[TableName]) {
  if (!rows.length) return;
  const cols = Object.entries(TABLES[table].columns as Record<string, ColType>);
  const names = cols.map(([c]) => c).join(", ");
  const typed = cols.map(([c, t]) => `${c} ${PG_TYPE[t]}`).join(", ");
  const conflict = "idColumn" in TABLES[table] && !PHYSICAL[table].endsWith("_raw") ? " on conflict do nothing" : "";
  // Row order is preserved so the first copy of a repeated ID is the one kept by the dedupe views.
  await q.query(
    `insert into ${PHYSICAL[table]} (${names})
     select ${cols.map(([c]) => `x.${c}`).join(", ")}
     from jsonb_array_elements($1::text::jsonb) with ordinality as e(obj, ord)
     cross join lateral jsonb_to_record(e.obj) as x(${typed})
     order by e.ord${conflict}`,
    [JSON.stringify(rows)],
  );
}

/** Replaces all source tables with the given workbook data. App tables are untouched. */
export async function loadSource(q: Queryable, data: SourceData, label: string) {
  // Keep campaign settings entered in the app (budget, hours, status) across reloads.
  const kept = await q.query<{ sponsor_campaign_id: string; status: string; budget_inr: number; weekly_hours: number; notes: string | null }>(
    "select sponsor_campaign_id, status, budget_inr, weekly_hours, notes from sponsor_campaigns",
  );
  await q.exec(`truncate ${[...new Set(Object.values(PHYSICAL))].join(", ")}, team restart identity`);
  for (const t of SOURCE_ORDER) await insertRows(q, t, data[t] ?? []);
  for (const k of kept.rows) {
    await q.query("update sponsor_campaigns set status = $2, budget_inr = $3, weekly_hours = $4, notes = $5 where sponsor_campaign_id = $1", [
      k.sponsor_campaign_id,
      k.status,
      k.budget_inr,
      k.weekly_hours,
      k.notes,
    ]);
  }
  await q.exec(`
    insert into team (owner_id, owner_name)
    select owner_id, max(owner_name) from (
      select owner_id, owner_name from brands
      union all select owner_id, owner_name from sponsor_campaigns
      union all select owner_id, owner_name from opportunity_history_raw
    ) t where owner_id is not null and owner_name is not null
    group by owner_id on conflict do nothing;
  `);
  await setMeta(q, "source_label", label);
  await setMeta(q, "source_loaded_at", nowIST());
}

export async function setMeta(q: Queryable, key: string, value: string) {
  await q.query("insert into meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);
}

async function build(db: DB) {
  await db.tx(async (q) => {
    await q.exec("select pg_advisory_xact_lock(74210)");
    const has = await q.query<{ exists: boolean }>("select to_regclass('public.meta') is not null as exists");
    if (has.rows[0]?.exists) {
      const v = await q.query<{ value: string }>("select value from meta where key = 'schema_version'");
      if (v.rows[0]?.value === SCHEMA_VERSION) return; // another instance finished first
    }
    await q.exec(DROP_ALL);
    await q.exec(SOURCE_TABLES_DDL);
    await q.exec(APP_TABLES_DDL);
    await q.exec(VIEWS_AND_FUNCTIONS);
    await loadSource(q, seed.data as unknown as SourceData, "Original workbook: Sponsor Dataset.xlsx");
    await seedAppData(q);
    await setMeta(q, "schema_version", SCHEMA_VERSION);
  });
}

const g = globalThis as unknown as { __soundcheckReady?: Promise<DB> };

/** Returns a database that is guaranteed to have the schema and data loaded. */
export function getDb(): Promise<DB> {
  if (!g.__soundcheckReady) {
    g.__soundcheckReady = (async () => {
      const db = await getRawDb();
      let ok = false;
      try {
        const v = await db.query<{ value: string }>("select value from meta where key = 'schema_version'");
        ok = v.rows[0]?.value === SCHEMA_VERSION;
      } catch {
        ok = false;
      }
      if (!ok) await build(db);
      return db;
    })().catch((e) => {
      g.__soundcheckReady = undefined;
      throw e;
    });
  }
  return g.__soundcheckReady;
}

/** Restores the source tables from the original workbook. Tasks, ledger and chat are kept. */
export async function resetSourceToOriginal() {
  const db = await getDb();
  await db.tx(async (q) => {
    await loadSource(q, seed.data as unknown as SourceData, "Original workbook: Sponsor Dataset.xlsx");
  });
}

/** Wipes everything (including tasks, ledger and chat) and rebuilds from the original workbook. */
export async function factoryReset() {
  const db = await getRawDb();
  await db.tx(async (q) => {
    await q.exec("select pg_advisory_xact_lock(74210)");
    await q.exec(DROP_ALL);
  });
  g.__soundcheckReady = undefined;
  await getDb();
}

/** Replaces the source tables with an imported workbook. */
export async function importSource(data: SourceData, label: string) {
  const db = await getDb();
  await db.tx(async (q) => {
    await loadSource(q, data, label);
  });
}
