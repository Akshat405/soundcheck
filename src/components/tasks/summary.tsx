"use client";

import clsx from "clsx";
import { isDueSoon, isOverdue, type Focus, type Task } from "./model";

/** One quiet line of counts. Each count is also a quick filter: click it to see only those tasks. */
export function SummaryLine({ tasks, clock, focus, onFocus }: { tasks: Task[]; clock: string; focus: Focus; onFocus: (f: Focus) => void }) {
  const count = (f: (t: Task) => boolean) => tasks.filter(f).length;
  const overdue = count((t) => isOverdue(t, clock));
  const items: { key: Focus; n: number; label: string; alert?: boolean }[] = [
    { key: "open", n: count((t) => t.status !== "done"), label: "open" },
    { key: "overdue", n: overdue, label: "overdue", alert: overdue > 0 },
    { key: "soon", n: count((t) => isDueSoon(t, clock)), label: "due in 7 days" },
    { key: "blocked", n: count((t) => t.status === "blocked"), label: "blocked" },
    { key: "done", n: count((t) => t.status === "done"), label: "done" },
  ];
  return (
    <span className="tnum">
      {items.map((it, i) => {
        const on = focus === it.key;
        return (
          <span key={it.key}>
            {i > 0 && <span aria-hidden> · </span>}
            <button
              aria-pressed={on}
              title={on ? "Show all tasks again" : `Show only these ${it.n}`}
              onClick={() => onFocus(on ? "all" : it.key)}
              className={clsx("underline-offset-4 hover:underline", on ? "font-medium text-ink underline" : it.alert ? "font-medium text-signal" : "hover:text-ink")}
            >
              {it.n} {it.label}
            </button>
          </span>
        );
      })}
    </span>
  );
}

export interface WorkloadRow {
  owner_id: string | null;
  owner_name: string;
  open: number;
  overdue: number;
}

/** Open tasks per person; the overdue part of each bar is red. Click a row to filter the board to that person. */
export function Workload({ rows, active, onPick }: { rows: WorkloadRow[]; active: string; onPick: (owner: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.open));
  return (
    <div className="space-y-1">
      {rows.map((r) => {
        const key = r.owner_id ?? "none";
        const on = active === key;
        return (
          <button
            key={key}
            aria-pressed={on}
            title={on ? "Show everyone again" : `Show only ${r.owner_name}'s tasks`}
            onClick={() => onPick(on ? "all" : key)}
            className={clsx("grid w-full grid-cols-[150px_1fr_auto] items-center gap-4 rounded-xl px-3 py-2 text-left transition-colors", on ? "bg-mist" : "hover:bg-wash")}
          >
            <span className="truncate text-[14px] font-medium">{r.owner_name}</span>
            <span className="flex h-2 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`${r.open} open, ${r.overdue} overdue`}>
              <span className="h-full bg-signal" style={{ width: `${(r.overdue / max) * 100}%` }} />
              <span className="h-full bg-ink" style={{ width: `${((r.open - r.overdue) / max) * 100}%` }} />
            </span>
            <span className="tnum w-[120px] text-right text-[13px] text-ink-soft">
              {r.open} open
              {r.overdue > 0 && <span className="font-semibold text-signal"> · {r.overdue} late</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
