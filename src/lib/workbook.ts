/**
 * Parses the sponsor acquisition workbook (the provided "Sponsor Dataset.xlsx",
 * or any workbook with the same sheets) into plain rows.
 *
 * The same parser builds the bundled seed and handles user imports, so an
 * edited copy of the workbook goes through exactly the code path the original
 * did. Rows are kept as supplied: import-retry duplicates are NOT removed here.
 * Deduplication happens in the database views so the raw rows stay inspectable.
 *
 * This file only uses erasable TypeScript and package imports so it can also be
 * run directly by Node (scripts/build-seed.ts).
 */
import ExcelJS from "exceljs";

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type ColType = "text" | "int" | "ts" | "date" | "bool";

export interface TableSpec {
  /** Sheet names accepted for this table (case/spacing-insensitive). */
  sheets: string[];
  /** Column name -> type, in source order. */
  columns: Record<string, ColType>;
  /** Stable identity column used for import-retry deduplication. */
  idColumn?: string;
  optional?: boolean;
}

export const TABLES = {
  event: {
    sheets: ["Event", "event.csv", "event"],
    columns: {
      event_name: "text",
      history_start: "date",
      history_end: "date",
      event_starts_at: "ts",
      event_ends_at: "ts",
      timezone: "text",
      currency: "text",
      fictional: "bool",
    },
  },
  targets: {
    sheets: ["Targets", "targets.csv", "targets"],
    columns: {
      effective_at: "ts",
      qualified_brands_goal: "int",
      confirmed_partnerships_goal: "int",
      target_version: "text",
    },
  },
  brands: {
    sheets: ["Brands", "brands.csv", "brands"],
    idColumn: "brand_id",
    columns: {
      brand_name: "text",
      industry: "text",
      owner_name: "text",
      created_at: "ts",
      brand_id: "text",
      owner_id: "text",
    },
  },
  contacts: {
    sheets: ["Sponsor contacts", "contacts.csv", "contacts"],
    idColumn: "contact_id",
    columns: {
      contact_name: "text",
      job_title: "text",
      brand_name: "text",
      created_at: "ts",
      contact_id: "text",
      brand_id: "text",
    },
  },
  sponsor_campaigns: {
    sheets: ["Sponsor campaigns", "sponsor_campaigns.csv", "sponsor_campaigns"],
    idColumn: "sponsor_campaign_id",
    columns: {
      campaign_name: "text",
      channel: "text",
      objective: "text",
      audience: "text",
      owner_name: "text",
      planned_start_at: "ts",
      planned_end_at: "ts",
      created_at: "ts",
      sponsor_campaign_id: "text",
      owner_id: "text",
    },
  },
  sponsor_interactions: {
    sheets: ["Sponsor interactions", "sponsor_interactions.csv", "sponsor_interactions"],
    idColumn: "interaction_id",
    columns: {
      brand_name: "text",
      contact_name: "text",
      campaign_name: "text",
      channel: "text",
      event_type: "text",
      outcome: "text",
      summary: "text",
      occurred_at: "ts",
      interaction_id: "text",
      attempt_id: "text",
      origin_interaction_id: "text",
      brand_id: "text",
      contact_id: "text",
      sponsor_campaign_id: "text",
      owner_id: "text",
    },
  },
  brand_qualification_history: {
    sheets: ["Brand qualification", "brand_qualification_history.csv", "brand_qualification_history"],
    idColumn: "history_id",
    columns: {
      brand_name: "text",
      qualification_status: "text",
      reason: "text",
      source_campaign_name: "text",
      effective_at: "ts",
      history_id: "text",
      brand_id: "text",
      sponsor_campaign_id: "text",
    },
  },
  opportunities: {
    sheets: ["Partner opportunities", "opportunities.csv", "opportunities"],
    idColumn: "opportunity_id",
    columns: {
      opportunity_name: "text",
      brand_name: "text",
      primary_contact_name: "text",
      originating_campaign_name: "text",
      support_type: "text",
      created_at: "ts",
      opportunity_id: "text",
      brand_id: "text",
      primary_contact_id: "text",
      sponsor_campaign_id: "text",
    },
  },
  opportunity_history: {
    sheets: ["Opportunity history", "opportunity_history.csv", "opportunity_history"],
    idColumn: "history_id",
    columns: {
      opportunity_name: "text",
      brand_name: "text",
      stage: "text",
      proposed_value_inr: "int",
      confirmed_value_inr: "int",
      owner_name: "text",
      effective_at: "ts",
      history_id: "text",
      opportunity_id: "text",
      brand_id: "text",
      owner_id: "text",
    },
  },
  sponsor_activations: {
    sheets: ["Sponsor activations", "sponsor_activations.csv", "sponsor_activations"],
    idColumn: "activation_id",
    optional: true,
    columns: {
      brand_name: "text",
      opportunity_name: "text",
      attendee_campaign_name: "text",
      activation_note: "text",
      linked_at: "ts",
      activation_id: "text",
      brand_id: "text",
      opportunity_id: "text",
      attendee_campaign_id: "text",
    },
  },
  field_guide: {
    sheets: ["Field guide", "field_guide"],
    optional: true,
    columns: { source_table: "text", field: "text", data_type: "text", meaning: "text" },
  },
  source_readme: {
    sheets: ["Read me", "Readme", "README"],
    optional: true,
    columns: { topic: "text", description: "text" },
  },
} satisfies Record<string, TableSpec>;

export type TableName = keyof typeof TABLES;
export type SourceData = Record<TableName, Row[]>;

export interface ParseReport {
  tables: { table: TableName; sheet: string | null; rows: number; duplicateIds: number; missingColumns: string[] }[];
  errors: string[];
  warnings: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Formats a Date whose UTC fields hold the wall-clock value. */
function fmtUTC(d: Date, withTime: boolean): string {
  const r = new Date(Math.round(d.getTime() / 1000) * 1000); // Excel serials carry float noise
  const date = `${r.getUTCFullYear()}-${pad(r.getUTCMonth() + 1)}-${pad(r.getUTCDate())}`;
  return withTime ? `${date} ${pad(r.getUTCHours())}:${pad(r.getUTCMinutes())}:${pad(r.getUTCSeconds())}` : date;
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/**
 * All timestamps are stored as India Standard Time wall-clock values
 * ("YYYY-MM-DD HH:MM:SS"). Typed spreadsheet dates are already wall-clock;
 * ISO strings with an explicit offset are converted to IST.
 */
function toTimestamp(v: unknown, withTime: boolean): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return fmtUTC(v, withTime);
  if (typeof v === "number") {
    // Excel serial date (days since 1899-12-30).
    return fmtUTC(new Date(Math.round((v - 25569) * 86400 * 1000)), withTime);
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) {
    const d = new Date(s);
    if (isNaN(d.getTime())) return null;
    return fmtUTC(new Date(d.getTime() + IST_OFFSET_MS), withTime);
  }
  const [, date, hm, sec, off] = m;
  if (off && off !== "+05:30" && off !== "+0530") {
    const d = new Date(`${date}T${hm ?? "00:00"}:${sec ?? "00"}${off === "Z" ? "Z" : off}`);
    return fmtUTC(new Date(d.getTime() + IST_OFFSET_MS), withTime);
  }
  return withTime ? `${date} ${hm ?? "00:00"}:${sec ?? "00"}` : date;
}

function plain(v: unknown): unknown {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if ("result" in o) return plain(o.result);
    if ("text" in o) return plain(o.text);
    if ("error" in o) return null;
  }
  return v;
}

function coerce(v: unknown, type: ColType): Cell {
  v = plain(v);
  if (v == null || v === "") return null;
  switch (type) {
    case "ts":
      return toTimestamp(v, true);
    case "date":
      return toTimestamp(v, false);
    case "int": {
      const n = typeof v === "number" ? v : Number(String(v).replace(/[, ₹]/g, ""));
      return Number.isFinite(n) ? Math.round(n) : null;
    }
    case "bool":
      if (typeof v === "boolean") return v;
      return /^(true|yes|1)$/i.test(String(v).trim());
    default: {
      if (v instanceof Date) return fmtUTC(v, true);
      const s = String(v).trim();
      return s === "" || s.toLowerCase() === "nan" ? null : s;
    }
  }
}

export async function parseSponsorWorkbook(
  data: ArrayBuffer | Uint8Array,
): Promise<{ data: SourceData; report: ParseReport }> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(data as any);
  const byName = new Map<string, ExcelJS.Worksheet>();
  wb.eachSheet((ws) => byName.set(norm(ws.name), ws));

  const out = {} as SourceData;
  const report: ParseReport = { tables: [], errors: [], warnings: [] };

  for (const table of Object.keys(TABLES) as TableName[]) {
    const spec: TableSpec = TABLES[table];
    const ws = spec.sheets.map((n) => byName.get(norm(n))).find(Boolean);
    out[table] = [];
    if (!ws) {
      if (!spec.optional) report.errors.push(`Missing sheet for "${table}" (expected one of: ${spec.sheets.join(", ")}).`);
      report.tables.push({ table, sheet: null, rows: 0, duplicateIds: 0, missingColumns: [] });
      continue;
    }
    const header: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
      header[col] = String(plain(cell.value) ?? "").trim();
    });
    const colIndex = new Map<string, number>();
    header.forEach((h, i) => h && colIndex.set(norm(h), i));
    const missing = Object.keys(spec.columns).filter((c) => !colIndex.has(norm(c)));
    if (missing.length && !spec.optional) {
      report.errors.push(`Sheet "${ws.name}" is missing column(s): ${missing.join(", ")}.`);
    }
    const seen = new Set<string>();
    let dup = 0;
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const rec: Row = {};
      let empty = true;
      for (const [col, type] of Object.entries(spec.columns)) {
        const idx = colIndex.get(norm(col));
        const val = idx ? coerce(row.getCell(idx).value, type) : null;
        if (val !== null) empty = false;
        rec[col] = val;
      }
      if (empty) continue;
      if (spec.idColumn) {
        const id = String(rec[spec.idColumn] ?? "");
        if (seen.has(id)) dup++;
        seen.add(id);
      }
      out[table].push(rec);
    }
    report.tables.push({ table, sheet: ws.name, rows: out[table].length, duplicateIds: dup, missingColumns: missing });
    if (dup) report.warnings.push(`${ws.name}: ${dup} repeated ID(s) (import retries). They are kept raw and counted once in analytics.`);
  }
  return { data: out, report };
}
