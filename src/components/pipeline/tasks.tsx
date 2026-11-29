"use client";

import clsx from "clsx";
import Link from "next/link";
import { ArrowRight, Check, Plus } from "lucide-react";
import { useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { act, api, useActor, useHref } from "@/lib/client";
import { addDays, fmtDate, title } from "@/lib/format";
import { Fold, FormActions, FormPanel, Section, useSubmit, useTeam, type TaskRow } from "./shared";

type TaskLink = { sponsor_campaign_id?: string; brand_id?: string; opportunity_id?: string };

/**
 * Tasks linked to a campaign, brand or deal, with a quick way to add one and tick one off.
 * `fold` renders it as a collapsed secondary section (for drawers where tasks are not the point).
 */
export function LinkedTasks({ tasks, link, clock, about, fold }: { tasks: TaskRow[]; link: TaskLink; clock: string; about: string; fold?: boolean }) {
  const [adding, setAdding] = useState(false);
  const href = useHref();
  const body = (
    <>
      {adding && <TaskForm link={link} clock={clock} about={about} onDone={() => setAdding(false)} />}
      {tasks.length > 0 && (
        <ul className={clsx("divide-y divide-line", adding && "mt-3")}>
          {tasks.map((t) => (
            <TaskLine key={t.id} t={t} clock={clock} />
          ))}
        </ul>
      )}
      {tasks.length === 0 && !adding && <p className="text-[13.5px] text-mute">None linked yet.</p>}
      <div className="mt-3 flex items-center gap-4">
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add task
          </Button>
        )}
        <Link href={href("/tasks")} className="inline-flex items-center gap-1 text-[13.5px] font-medium text-ink-soft hover:text-ink hover:underline">
          Tasks board <ArrowRight size={14} />
        </Link>
      </div>
    </>
  );
  if (fold) {
    return (
      <Fold title="Tasks" count={tasks.length}>
        {body}
      </Fold>
    );
  }
  return (
    <Section title="Tasks" count={tasks.length} hint="Tasks are live records and do not move with the selected date.">
      {body}
    </Section>
  );
}

function TaskLine({ t, clock }: { t: TaskRow; clock: string }) {
  const done = t.status === "done";
  const due = t.due_date ? t.due_date.slice(0, 10) : null;
  const overdue = !done && due != null && due < clock;
  const toggle = () => act(() => api(`/api/tasks/${t.id}`, { method: "PATCH", body: { status: done ? "todo" : "done" } }), done ? "Task reopened." : "Task marked done.");
  return (
    <li className="flex items-start gap-3 py-2.5">
      <button
        type="button"
        onClick={toggle}
        aria-label={done ? `Reopen task: ${t.title}` : `Mark task done: ${t.title}`}
        title={done ? "Reopen" : "Mark done"}
        className={clsx("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors", done ? "border-go bg-go text-white" : "border-mute text-transparent hover:border-ink hover:text-ink")}
      >
        <Check size={12} strokeWidth={3} />
      </button>
      <div className="min-w-0 flex-1">
        <div className={clsx("text-[14px] font-medium leading-snug", done && "text-mute line-through")}>{t.title}</div>
        <div className="mt-0.5 text-[12.5px] text-mute">
          {t.owner_name ?? "No owner"}
          {!done && t.status !== "todo" && ` · ${title(t.status).toLowerCase()}`}
          {due && <span className={clsx(overdue && "font-medium text-signal")}> · {overdue ? `overdue since ${fmtDate(due, true)}` : `due ${fmtDate(due, true)}`}</span>}
        </div>
      </div>
    </li>
  );
}

function TaskForm({ link, clock, about, onDone }: { link: TaskLink; clock: string; about: string; onDone: () => void }) {
  const { data: team } = useTeam();
  const { actor } = useActor();
  const { busy, run } = useSubmit();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState(actor.id);
  const [due, setDue] = useState(addDays(clock, 7));
  const [priority, setPriority] = useState("medium");
  const valid = name.trim().length >= 3;
  const submit = async () => {
    if (!valid) return;
    const ok = await run(() => api("/api/tasks", { body: { title: name.trim(), owner_id: owner || null, due_date: due || null, priority, ...link } }), "Task added. It is on the Tasks board.");
    if (ok) onDone();
  };
  return (
    <FormPanel title={`New task for ${about}`} onSubmit={submit}>
      <Field label="What needs to happen">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Send the revised proposal" maxLength={200} />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Owner">
          <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">No owner</option>
            {(team?.team ?? [{ owner_id: actor.id, owner_name: actor.name }]).map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Due">
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="Priority">
          <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </Select>
        </Field>
      </div>
      <FormActions busy={busy} submit="Add task" onCancel={onDone} disabled={!valid} />
    </FormPanel>
  );
}
