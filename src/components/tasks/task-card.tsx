"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Flag, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui";
import { MOVES, dueInfo, type Task, type TaskStatus } from "./model";

/** A small flag, shown only on high-priority tasks. */
export function HighMark({ task }: { task: Task }) {
  if (task.priority !== "high") return null;
  return (
    <span title="High priority" className="inline-flex shrink-0 items-center text-ink">
      <Flag size={12} fill="currentColor" aria-hidden />
      <span className="sr-only">High priority</span>
    </span>
  );
}

/** The most likely next step as one button; the other moves and Edit sit behind a small menu. */
export function Actions({ task, busy, onMove, onEdit }: { task: Task; busy: boolean; onMove: (to: TaskStatus) => void; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const [next, ...rest] = MOVES[task.status];
  const item = "block w-full rounded-lg px-3 py-1.5 text-left text-[13.5px] hover:bg-wash disabled:opacity-50";
  return (
    <div className="flex items-center justify-between gap-2">
      <Button size="sm" title={next.title} disabled={busy} onClick={() => onMove(next.to)}>
        {next.label}
      </Button>
      <div ref={menu} className="relative">
        <button aria-haspopup="menu" aria-expanded={open} aria-label={`More actions: ${task.title}`} onClick={() => setOpen((o) => !o)} className="rounded-full p-1.5 text-mute transition-colors hover:bg-wash hover:text-ink">
          <MoreHorizontal size={16} />
        </button>
        {open && (
          <div role="menu" className="rise absolute right-0 top-full z-20 mt-1 min-w-[168px] rounded-xl border border-line bg-paper p-1 text-ink shadow-pop">
            {rest.map((m) => (
              <button
                key={m.to}
                role="menuitem"
                disabled={busy}
                className={item}
                onClick={() => {
                  setOpen(false);
                  onMove(m.to);
                }}
              >
                {m.title}
              </button>
            ))}
            <button
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              Edit task
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Title, one line of who and when, one action. Everything else is in the edit dialog. */
export function TaskCard({ task, clock, busy, onMove, onEdit }: { task: Task; clock: string; busy: boolean; onMove: (to: TaskStatus) => void; onEdit: () => void }) {
  const due = dueInfo(task, clock);
  return (
    <article className={clsx("rounded-2xl border bg-paper p-4", due.overdue ? "border-signal/50" : "border-line")}>
      <button onClick={onEdit} className={clsx("block w-full text-left text-[14.5px] font-medium leading-snug hover:underline", task.status === "done" && "text-ink-soft")}>
        {task.title}
      </button>
      <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink-soft">
        <HighMark task={task} />
        <span className="truncate">{task.owner_name ?? "Unassigned"}</span>
        <span aria-hidden className="text-mute">
          ·
        </span>
        <span className={clsx("tnum whitespace-nowrap", due.overdue && "font-semibold text-signal")}>{due.text}</span>
      </div>
      <div className="mt-3">
        <Actions task={task} busy={busy} onMove={onMove} onEdit={onEdit} />
      </div>
    </article>
  );
}
