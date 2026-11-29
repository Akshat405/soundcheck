"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Field, Input, Modal, Note, Prov, Select, Textarea } from "@/components/ui";
import { act, api, useApi } from "@/lib/client";
import { fmtDateTime } from "@/lib/format";
import { COLUMNS, PRIORITY_LABEL, SOURCE_LABEL, type BetOption, type CampaignOption, type Task, type TaskPriority, type TaskSource, type TaskStatus, type TeamMember } from "./model";

interface BrandOption {
  brand_id: string;
  brand_name: string;
}
interface OpportunityOption {
  opportunity_id: string;
  opportunity_name: string;
  brand_id: string;
  brand_name: string;
  sponsor_campaign_id: string | null;
  stage: string;
}

interface Form {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  owner_id: string;
  due_date: string;
  sponsor_campaign_id: string;
  brand_id: string;
  opportunity_id: string;
  bet_id: string;
  source: TaskSource;
}

export interface TaskDefaults {
  status: TaskStatus;
  owner_id: string;
  due_date: string;
}

const fromTask = (t: Task): Form => ({
  title: t.title,
  description: t.description ?? "",
  status: t.status,
  priority: t.priority,
  owner_id: t.owner_id ?? "",
  due_date: t.due_date?.slice(0, 10) ?? "",
  sponsor_campaign_id: t.sponsor_campaign_id ?? "",
  brand_id: t.brand_id ?? "",
  opportunity_id: t.opportunity_id ?? "",
  bet_id: t.bet_id ?? "",
  source: t.source,
});

/**
 * Create or edit a task. Mount it only while it is open (and key it by task)
 * so the form always starts from the row that was clicked.
 */
export function TaskModal({
  task,
  defaults,
  team,
  campaigns,
  bets,
  onClose,
  onDelete,
}: {
  task: Task | null;
  defaults: TaskDefaults;
  team: TeamMember[];
  campaigns: CampaignOption[];
  bets: BetOption[];
  onClose: () => void;
  onDelete: (t: Task) => void;
}) {
  const [f, setF] = useState<Form>(() =>
    task ? fromTask(task) : { title: "", description: "", priority: "medium", sponsor_campaign_id: "", brand_id: "", opportunity_id: "", bet_id: "", source: "manual", ...defaults },
  );
  const [saving, setSaving] = useState(false);
  const { data: brands } = useApi<BrandOption[]>("/api/brands");
  const { data: opps } = useApi<OpportunityOption[]>("/api/opportunities");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  // Until the lists arrive, keep the task's current links selectable.
  const brandOptions: BrandOption[] = brands ?? (task?.brand_id ? [{ brand_id: task.brand_id, brand_name: task.brand_name ?? task.brand_id }] : []);
  const allOpps: Pick<OpportunityOption, "opportunity_id" | "opportunity_name" | "brand_id" | "sponsor_campaign_id">[] =
    opps ?? (task?.opportunity_id ? [{ opportunity_id: task.opportunity_id, opportunity_name: task.opportunity_name ?? task.opportunity_id, brand_id: task.brand_id ?? "", sponsor_campaign_id: null }] : []);
  const oppOptions = f.brand_id ? allOpps.filter((o) => o.brand_id === f.brand_id || o.opportunity_id === f.opportunity_id) : allOpps;

  const pickOpportunity = (id: string) => {
    const o = allOpps.find((x) => x.opportunity_id === id);
    // A deal belongs to one brand and one campaign, so fill those in when they are still blank.
    setF((x) => ({ ...x, opportunity_id: id, brand_id: x.brand_id || o?.brand_id || "", sponsor_campaign_id: x.sponsor_campaign_id || o?.sponsor_campaign_id || "" }));
  };

  const titleOk = f.title.trim().length >= 3;
  const save = async () => {
    if (!titleOk || saving) return;
    setSaving(true);
    const body = {
      title: f.title.trim(),
      description: f.description.trim() || null,
      status: f.status,
      priority: f.priority,
      owner_id: f.owner_id || null,
      due_date: f.due_date || null,
      sponsor_campaign_id: f.sponsor_campaign_id || null,
      brand_id: f.brand_id || null,
      opportunity_id: f.opportunity_id || null,
      bet_id: f.bet_id || null,
      source: f.source,
    };
    const ok = await act(() => (task ? api(`/api/tasks/${task.id}`, { method: "PATCH", body }) : api("/api/tasks", { body })), task ? "Task saved." : "Task created.");
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={task ? "Edit task" : "New task"}
      footer={
        <>
          {task && (
            <Button variant="danger" className="mr-auto" onClick={() => onDelete(task)}>
              <Trash2 size={15} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ink" type="submit" form="task-form" disabled={!titleOk || saving}>
            {saving ? "Saving" : task ? "Save changes" : "Create task"}
          </Button>
        </>
      }
    >
      <form
        id="task-form"
        className="grid grid-cols-2 gap-x-4 gap-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Title" hint={f.title.length > 0 && !titleOk ? "At least 3 characters." : undefined} className="col-span-2">
          <Input autoFocus value={f.title} maxLength={200} placeholder="What needs to happen" onChange={(e) => set("title", e.target.value)} />
        </Field>
        <Field label="Details" className="col-span-2">
          <Textarea value={f.description} maxLength={2000} rows={4} placeholder="Context, the numbers behind it, what done looks like" onChange={(e) => set("description", e.target.value)} />
        </Field>
        <Field label="Status">
          <Select value={f.status} onChange={(e) => set("status", e.target.value as TaskStatus)}>
            {COLUMNS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority">
          <Select value={f.priority} onChange={(e) => set("priority", e.target.value as TaskPriority)}>
            {(["high", "medium", "low"] as const).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <Select value={f.owner_id} onChange={(e) => set("owner_id", e.target.value)}>
            <option value="">Unassigned</option>
            {team.map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Due date">
          <Input type="date" value={f.due_date} onChange={(e) => set("due_date", e.target.value)} />
        </Field>
        <Field label="Campaign">
          <Select value={f.sponsor_campaign_id} onChange={(e) => set("sponsor_campaign_id", e.target.value)}>
            <option value="">None</option>
            {campaigns.map((c) => (
              <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                {c.campaign_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Bet">
          <Select value={f.bet_id} onChange={(e) => set("bet_id", e.target.value)}>
            <option value="">None</option>
            {bets.map((b) => (
              <option key={b.bet_id} value={b.bet_id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Brand">
          <Select value={f.brand_id} onChange={(e) => set("brand_id", e.target.value)}>
            <option value="">None</option>
            {brandOptions.map((b) => (
              <option key={b.brand_id} value={b.brand_id}>
                {b.brand_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Deal" hint={f.brand_id && oppOptions.length === 0 ? "This brand has no deal yet." : undefined}>
          <Select value={f.opportunity_id} onChange={(e) => pickOpportunity(e.target.value)}>
            <option value="">None</option>
            {oppOptions.map((o) => (
              <option key={o.opportunity_id} value={o.opportunity_id}>
                {o.opportunity_name} ({o.opportunity_id})
              </option>
            ))}
          </Select>
        </Field>
        {task && (
          <div className="col-span-2 rounded-2xl bg-wash px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
              <span className="text-ink-soft">Where it came from</span>
              {f.source === "seed" ? <Prov kind="demo" /> : <span className="font-medium">{SOURCE_LABEL[f.source]}</span>}
              {task.source_note && <span className="text-ink-soft">· {task.source_note}</span>}
              {f.source === "seed" && (
                <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => set("source", "manual")}>
                  Keep as a real task
                </Button>
              )}
            </div>
            <Note className="mt-1">
              {task.source === "seed" && f.source === "manual" ? "The demo mark is removed when you save. " : ""}
              Added by {task.created_by ?? "the team"}, {fmtDateTime(task.created_at)}.
            </Note>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function DeleteTaskModal({ task, onClose, onDeleted }: { task: Task; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    const ok = await act(() => api(`/api/tasks/${task.id}`, { method: "DELETE" }), "Task deleted.");
    setBusy(false);
    if (ok) onDeleted();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete this task?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="primary" disabled={busy} onClick={remove}>
            <Trash2 size={15} /> {busy ? "Deleting" : "Delete task"}
          </Button>
        </>
      }
    >
      <p className="text-[15px] font-medium leading-snug">{task.title}</p>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">The task, its details and its links are removed for everyone. This cannot be undone.</p>
    </Modal>
  );
}
