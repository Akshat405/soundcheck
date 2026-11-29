"use client";

import clsx from "clsx";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, Card, Chip, STATUS_TONE, Td, Th } from "@/components/ui";
import { COLUMNS, STATUS_LABEL, dueInfo, type Task, type TaskStatus } from "./model";
import { Actions, HighMark, TaskCard } from "./task-card";

interface Handlers {
  clock: string;
  busy: number | null;
  onMove: (t: Task, to: TaskStatus) => void;
  onEdit: (t: Task) => void;
}

/** Cards shown per column before "Show more". Open columns are sorted by due date, so what is hidden is the least urgent. */
const PREVIEW = 6;

function Column({ status, label, tasks, clock, busy, onMove, onEdit, onAdd }: { status: TaskStatus; label: string; tasks: Task[]; onAdd: (s: TaskStatus) => void } & Handlers) {
  const [all, setAll] = useState(false);
  const capped = !all && tasks.length > PREVIEW;
  const shown = capped ? tasks.slice(0, PREVIEW) : tasks;
  return (
    <section aria-label={`${label}: ${tasks.length} tasks`} className="flex min-w-0 flex-col rounded-card bg-wash p-2.5">
      <header className="flex items-center justify-between gap-2 px-2 pb-2.5 pt-1.5">
        <div className="flex items-baseline gap-2">
          <h3 className="font-display text-[17px] font-extrabold leading-tight">{label}</h3>
          <span className="tnum text-[13px] text-mute">{tasks.length}</span>
        </div>
        <button onClick={() => onAdd(status)} aria-label={`New task in ${label}`} title={`New task in ${label}`} className="shrink-0 rounded-full p-1.5 text-mute transition-colors hover:bg-paper hover:text-ink">
          <Plus size={16} />
        </button>
      </header>
      <div className="flex flex-col gap-2.5">
        {shown.map((t) => (
          <TaskCard key={t.id} task={t} clock={clock} busy={busy === t.id} onMove={(to) => onMove(t, to)} onEdit={() => onEdit(t)} />
        ))}
        {tasks.length === 0 && <div className="px-2 pb-3 text-[13px] text-mute">Nothing here.</div>}
        {tasks.length > PREVIEW && (
          <Button size="sm" variant="ghost" aria-expanded={!capped} onClick={() => setAll((v) => !v)}>
            {capped ? `Show ${tasks.length - PREVIEW} more` : "Show fewer"}
          </Button>
        )}
      </div>
    </section>
  );
}

export function Board({ tasks, onAdd, ...h }: { tasks: Task[]; onAdd: (s: TaskStatus) => void } & Handlers) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((c) => {
        const rows = tasks.filter((t) => t.status === c.key);
        // Most recently finished first; the other columns keep the server order (earliest due date first).
        if (c.key === "done") rows.sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
        return <Column key={c.key} status={c.key} label={c.label} tasks={rows} onAdd={onAdd} {...h} />;
      })}
    </div>
  );
}

export function TaskTable({ tasks, clock, busy, onMove, onEdit }: { tasks: Task[] } & Handlers) {
  return (
    <Card className="overflow-x-auto p-6">
      <table className="w-full min-w-[720px] border-collapse">
        <thead>
          <tr>
            <Th>Task</Th>
            <Th>Owner</Th>
            <Th>Due</Th>
            <Th>Status</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const due = dueInfo(t, clock);
            return (
              <tr key={t.id}>
                <Td>
                  <div className="flex items-center gap-2">
                    <button onClick={() => onEdit(t)} className={clsx("text-left font-medium leading-snug hover:underline", t.status === "done" && "text-ink-soft")}>
                      {t.title}
                    </button>
                    <HighMark task={t} />
                  </div>
                </Td>
                <Td className="whitespace-nowrap text-ink-soft">{t.owner_name ?? "Unassigned"}</Td>
                <Td className={clsx("tnum whitespace-nowrap", due.overdue ? "font-semibold text-signal" : "text-ink-soft")}>{due.text}</Td>
                <Td>
                  <Chip tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Chip>
                </Td>
                <Td className="w-[150px]">
                  <Actions task={t} busy={busy === t.id} onMove={(to) => onMove(t, to)} onEdit={() => onEdit(t)} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
