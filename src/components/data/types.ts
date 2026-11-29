/** Row shapes returned by the data, assumptions, targets, audit and query routes. */

export interface Assumption {
  key: string;
  value: number;
  label: string;
  unit: string | null;
  grp: string;
  description: string | null;
  default_value: number;
  updated_at: string | null;
}

export type Layer = "source" | "app";

export interface TableInfo {
  table: string;
  layer: Layer;
  note: string;
  rows: number;
  /** Rows in a source table that were entered in the app (origin other than "source"). */
  app_rows: number;
}
export interface DataOverview {
  source_label: string;
  source_loaded_at: string;
  tables: TableInfo[];
}

export type Cell = string | number | boolean | null | Record<string, unknown> | unknown[];
export type DataRow = Record<string, Cell>;

export interface TableRows {
  table: string;
  layer: Layer;
  note: string;
  columns: string[];
  rows: DataRow[];
  total: number;
}

export interface ParseReport {
  tables: { table: string; sheet: string | null; rows: number; duplicateIds: number; missingColumns: string[] }[];
  errors: string[];
  warnings: string[];
}

export interface TargetVersion {
  effective_at: string;
  qualified_brands_goal: number | null;
  confirmed_partnerships_goal: number | null;
  target_version: string | null;
  origin: string;
}
export interface PlanTargetVersion {
  effective_at: string;
  signed_value_goal_inr: number | null;
  cash_collected_goal_inr: number | null;
  target_version: string | null;
  origin: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  summary: string | null;
}

export interface SqlResult {
  columns: string[];
  rows: DataRow[];
  rowCount: number;
  truncated: boolean;
  ms: number;
}
