"use client";

import clsx from "clsx";
import { useState } from "react";
import { Play } from "lucide-react";
import { Button, Card, CardHead, Chip, Disclosure, Empty, ErrorNote, Loading, Textarea } from "@/components/ui";
import { num } from "@/lib/format";
import { DataTable } from "./data-table";
import type { SqlResult } from "./types";

const EXAMPLES: { label: string; sql: string }[] = [
  { label: "Headline numbers on 15 March", sql: "select * from kpis_asof('2025-03-15')" },
  {
    label: "Campaigns by signed value, latest data",
    sql: "select campaign_name, brands_touched, attempts, confirmed, confirmed_value_inr\nfrom campaign_metrics_asof('9999-12-31')\norder by confirmed_value_inr desc",
  },
  { label: "Deals by stage on 1 March", sql: "select stage, count(*), sum(proposed_value_inr)\nfrom opportunities_asof('2025-03-01')\ngroup by 1" },
  { label: "The workbook's own field definitions", sql: "select * from field_guide limit 20" },
];

const AS_OF = ["kpis_asof", "funnel_asof", "campaign_metrics_asof", "brand_funnel_asof", "opportunities_asof", "interactions_asof", "attempts_asof", "qualification_asof", "targets_asof", "plan_targets_asof", "cash_received_asof"];

/** A read-only SQL console over the same database the pages and the analyst read. */
export function SqlConsole() {
  const [sql, setSql] = useState(EXAMPLES[0].sql);
  const [ran, setRan] = useState<string | null>(null);
  const [result, setResult] = useState<SqlResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  // A query reads and never writes, so it is a plain request: there is nothing to refresh afterwards.
  const run = async (text: string) => {
    if (!text.trim() || running) return;
    setRunning(true);
    setError(null);
    try {
      const r = await fetch("/api/query", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sql: text }) });
      const j = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as SqlResult & { error?: string };
      if (!r.ok || j.error) {
        setError(j.error ?? `HTTP ${r.status}`);
        setResult(null);
      } else setResult(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
    }
    setRan(text);
    setRunning(false);
  };

  return (
    <div className="grid grid-cols-12 items-start gap-6">
      <Card className="col-span-12 p-6 xl:col-span-8">
        <CardHead title="SQL console" hint="The same read-only connection the analyst uses. One SELECT or WITH statement per run, inside a read-only transaction, stopped after 8 seconds, at most 500 rows." right={<Chip tone="ink">Read-only</Chip>} />
        <Textarea
          aria-label="SQL query"
          value={sql}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={7}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              run(sql);
            }
          }}
          className="!min-h-[168px] resize-y !bg-wash font-mono !text-[13px] !leading-relaxed"
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="tnum text-[13px] text-mute">
            {running ? "Running" : result ? `${num(result.rowCount)} ${result.rowCount === 1 ? "row" : "rows"} in ${num(result.ms)} ms${result.truncated ? `, first ${num(result.rows.length)} shown` : ""}${ran !== sql ? " (query edited since)" : ""}` : ""}
          </span>
          <Button variant="primary" disabled={running || !sql.trim()} title="Ctrl or Cmd + Enter" onClick={() => run(sql)}>
            <Play size={15} /> {running ? "Running" : "Run"}
          </Button>
        </div>

        {(error || result || running) && (
          <div className="mt-5">
            {error ? (
              <ErrorNote error={error} />
            ) : !result ? (
              <Loading label="Running the query" />
            ) : result.rows.length === 0 ? (
              <Empty title="The query returned no rows" />
            ) : (
              <div className={clsx(running && "opacity-60")}>
                <DataTable columns={result.columns} rows={result.rows} maxHeight={520} />
              </div>
            )}
          </div>
        )}
      </Card>

      <Card tone="wash" className="col-span-12 p-6 xl:col-span-4">
        <CardHead title="Examples" hint="Click one to load and run it." />
        <div className="space-y-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              disabled={running}
              title={ex.sql}
              onClick={() => {
                setSql(ex.sql);
                run(ex.sql);
              }}
              className={clsx("block w-full rounded-xl px-4 py-3 text-left text-[14px] leading-snug transition-colors", sql === ex.sql ? "bg-ink text-white" : "bg-paper hover:bg-mist")}
            >
              {ex.label}
            </button>
          ))}
        </div>
        <Disclosure label="Functions that take a date" className="mt-5">
          <p className="mb-2 text-[13px] leading-snug text-ink-soft">
            Each returns the data as it stood at the end of that day. Pass <code className="font-mono text-[12px] text-ink">&apos;9999-12-31&apos;</code> for the latest.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {AS_OF.map((f) => (
              <code key={f} className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[12px] text-ink-soft">
                {f}
              </code>
            ))}
          </div>
        </Disclosure>
      </Card>
    </div>
  );
}
