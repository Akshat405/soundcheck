"use client";

import clsx from "clsx";
import { useState } from "react";
import { Search } from "lucide-react";
import { Card, CardHead, Disclosure, Empty, ErrorNote, Input, Loading, Prov, Td, Th } from "@/components/ui";
import { useApi } from "@/lib/client";
import { num } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { DataTable, cellText } from "./data-table";
import { ImportCard, ResetCard } from "./source-admin";
import type { DataOverview, TableInfo, TableRows } from "./types";

const LAYERS: { kind: "source" | "app" | "model"; text: string }[] = [
  { kind: "source", text: "From the sponsor workbook. No receipts or payments." },
  { kind: "app", text: "Added here by the team: tasks, invoices, spend, goals." },
  { kind: "model", text: "Computed from sourced counts and editable assumptions." },
];

/** The three layers in one row. Sourced figures carry no badge elsewhere, so this is the only place the Source mark shows. */
function Layers() {
  return (
    <Card tone="wash" className="col-span-12 grid grid-cols-1 gap-x-8 gap-y-3 px-6 py-5 lg:grid-cols-3">
      {LAYERS.map((l) => (
        <div key={l.kind} className="flex items-baseline gap-2.5 text-[13.5px] leading-snug text-ink-soft">
          <Prov kind={l.kind} always className="shrink-0 self-center" />
          <span>{l.text}</span>
        </div>
      ))}
    </Card>
  );
}

function Quality({ snap }: { snap: Snapshot }) {
  const q = snap.meta.quality;
  return (
    <Card className="col-span-12 p-6">
      <CardHead title="Import retries removed" hint="A repeated ID is the same record supplied twice. It is kept in the raw table and counted once everywhere else. Nothing is deleted." />
      {q.length === 0 ? (
        <Empty title="Nothing to check" />
      ) : (
        <table className="w-full max-w-2xl border-collapse">
          <thead>
            <tr>
              <Th>Table</Th>
              <Th right>Rows supplied</Th>
              <Th right>Unique IDs</Th>
              <Th right>Retries</Th>
            </tr>
          </thead>
          <tbody>
            {q.map((r) => (
              <tr key={r.table}>
                <Td className="font-mono !text-[13px]">{r.table}</Td>
                <Td right className="text-ink-soft">
                  {num(r.raw)}
                </Td>
                <Td right>{num(r.unique)}</Td>
                <Td right className={r.raw > r.unique ? "font-semibold text-amber" : "text-mute"}>
                  {num(r.raw - r.unique)}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function TableButton({ t, active, onPick }: { t: TableInfo; active: boolean; onPick: (t: string) => void }) {
  return (
    <button
      onClick={() => onPick(t.table)}
      aria-pressed={active}
      title={t.app_rows > 0 ? `${t.note} ${num(t.app_rows)} rows entered in the app.` : t.note}
      className={clsx("flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-1.5 text-left transition-colors", active ? "bg-ink text-white" : "hover:bg-wash")}
    >
      <span className="truncate font-mono text-[13px]">{t.table}</span>
      <span className={clsx("tnum shrink-0 text-[12.5px]", active ? "text-white/70" : "text-mute")}>{num(t.rows)}</span>
    </button>
  );
}

function TableBrowser({ overview, error }: { overview: DataOverview | undefined; error: unknown }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const tables = overview?.tables ?? [];
  const table = picked ?? (tables.some((t) => t.table === "opportunities") ? "opportunities" : (tables[0]?.table ?? null));
  const info = tables.find((t) => t.table === table);
  const { data, error: rowsError, isLoading } = useApi<TableRows>(table ? `/api/data/${table}` : null, { keepPreviousData: false });

  const needle = q.trim().toLowerCase();
  const rows = data ? (needle ? data.rows.filter((r) => data.columns.some((c) => cellText(r[c]).toLowerCase().includes(needle))) : data.rows) : [];
  const pick = (t: string) => {
    setPicked(t);
    setQ("");
  };

  return (
    <Card className="col-span-12 p-6">
      <CardHead title="Tables" hint="Every table as stored. Timestamps are India time and nothing is reformatted. The browser loads the first 500 rows of a table; the SQL tab reaches the rest." />
      {error ? (
        <ErrorNote error={error} />
      ) : !overview ? (
        <Loading label="Listing tables" />
      ) : (
        <div className="grid grid-cols-12 gap-6">
          <nav aria-label="Tables" className="scroll-thin col-span-12 max-h-[620px] space-y-4 overflow-y-auto lg:col-span-4 xl:col-span-3">
            {(["source", "app"] as const).map((layer) => (
              <div key={layer}>
                <div className="mb-1 px-3 text-[12px] font-medium text-mute">{layer === "source" ? "Workbook" : "Entered in the app"}</div>
                {tables
                  .filter((t) => t.layer === layer)
                  .map((t) => (
                    <TableButton key={t.table} t={t} active={t.table === table} onPick={pick} />
                  ))}
              </div>
            ))}
          </nav>

          <div className="col-span-12 min-w-0 lg:col-span-8 xl:col-span-9">
            {!table || !info ? (
              <Empty title="No table to show" />
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 text-[13.5px] leading-snug text-ink-soft">{info.note}</p>
                  <div className="relative w-full sm:w-[240px]">
                    <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                    <Input aria-label={`Filter ${info.table}`} placeholder="Filter rows" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
                  </div>
                </div>
                {rowsError ? (
                  <ErrorNote error={rowsError} />
                ) : !data || isLoading ? (
                  <Loading label={`Loading ${info.table}`} />
                ) : data.rows.length === 0 ? (
                  <Empty title="This table is empty" />
                ) : rows.length === 0 ? (
                  <Empty title="No row matches" />
                ) : (
                  <DataTable columns={data.columns} rows={rows} maxHeight={520} />
                )}
                {data && !rowsError && data.rows.length > 0 && (
                  <p className="tnum mt-3 text-[13px] text-mute">
                    {needle
                      ? `${num(rows.length)} of ${num(data.rows.length)} rows match`
                      : data.total > data.rows.length
                        ? `First ${num(data.rows.length)} of ${num(data.total)} rows`
                        : `${num(data.rows.length)} rows`}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

/** Sources tab: what each layer is, the retry check, the table browser, and the import and reset controls behind a disclosure. */
export function SourcesTab({ snap }: { snap: Snapshot }) {
  const { data: overview, error } = useApi<DataOverview>("/api/data");
  return (
    <div className="grid grid-cols-12 gap-6">
      <Layers />
      <Quality snap={snap} />
      <TableBrowser overview={overview} error={error} />
      <Disclosure label="Replace or restore the data" className="col-span-12">
        <div className="grid grid-cols-12 gap-6">
          <ImportCard overview={overview} />
          <ResetCard overview={overview} />
        </div>
      </Disclosure>
    </div>
  );
}
