"use client";

import { useState } from "react";
import { Plus, Search, Sparkles, X } from "lucide-react";
import { Board, TaskTable } from "@/components/tasks/board";
import { NO_FILTERS, SOURCE_LABEL, STATUS_LABEL, inFocus, isOverdue, matches, type BetOption, type CampaignOption, type Focus, type Task, type TaskFilters, type TaskSource, type TaskStatus, type TeamMember } from "@/components/tasks/model";
import { SummaryLine, Workload, type WorkloadRow } from "@/components/tasks/summary";
import { DeleteTaskModal, TaskModal } from "@/components/tasks/task-modal";
import { Button, Card, Disclosure, Empty, ErrorNote, Input, Loading, Page, Select, Tabs } from "@/components/ui";
import { act, api, useActor, useAnalyst, useApi } from "@/lib/client";
import { addDays } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";

const SOURCES: TaskSource[] = ["analyst", "alert", "manual", "seed"];

export default function Tasks() {
  const { data: s, error: snapError } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const { data: tasks, error } = useApi<Task[]>("/api/tasks");
  const { data: teamData } = useApi<{ team: TeamMember[]; campaigns: CampaignOption[] }>("/api/team");
  const { data: betData } = useApi<BetOption[]>("/api/bets", { asOf: true });
  const { ask } = useAnalyst();
  const { actor } = useActor();
  const [view, setView] = useState<"board" | "list">("board");
  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [focus, setFocus] = useState<Focus>("all");
  const [creating, setCreating] = useState<TaskStatus | null>(null);
  const [editing, setEditing] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  if (error || snapError) return <Page title="Tasks"><ErrorNote error={error ?? snapError} /></Page>;
  if (!tasks || !s) return <Page title="Tasks"><Loading label="Loading the board" /></Page>;

  // The selected date is the app's "today": overdue and default due dates are measured from it.
  const clock = s.meta.clock;
  const team = teamData?.team ?? [];
  const campaigns = teamData?.campaigns ?? [];
  const bets = betData ?? [];
  const set = <K extends keyof TaskFilters>(k: K, v: TaskFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));

  const filtered = tasks.filter((t) => matches(t, filters));
  const shown = filtered.filter((t) => inFocus(t, focus, clock));
  const extra = [filters.campaign, filters.bet, filters.source].filter((v) => v !== "all").length;
  const filtering = extra > 0 || filters.owner !== "all" || filters.q.trim() !== "" || focus !== "all";
  const clear = () => {
    setFilters(NO_FILTERS);
    setFocus("all");
  };

  const move = async (t: Task, to: TaskStatus) => {
    setBusy(t.id);
    await act(() => api(`/api/tasks/${t.id}`, { method: "PATCH", body: { status: to } }), `Moved to ${STATUS_LABEL[to]}.`);
    setBusy(null);
  };

  // Everyone on the team appears, including people with nothing open: that is where the spare capacity is.
  const load = (pick: (t: Task) => boolean, owner_id: string | null, owner_name: string): WorkloadRow => {
    const mine = tasks.filter((t) => pick(t) && t.status !== "done");
    return { owner_id, owner_name, open: mine.length, overdue: mine.filter((t) => isOverdue(t, clock)).length };
  };
  const known = new Set(team.map((m) => m.owner_id));
  const workload = team.map((m) => load((t) => t.owner_id === m.owner_id, m.owner_id, m.owner_name)).sort((a, b) => b.open - a.open);
  const unassigned = load((t) => t.owner_id == null || !known.has(t.owner_id), null, "Unassigned");
  if (teamData && unassigned.open > 0) workload.push(unassigned);

  return (
    <Page
      title="Tasks"
      lede={<SummaryLine tasks={filtered} clock={clock} focus={focus} onFocus={setFocus} />}
      actions={
        <>
          <Button variant="ghost" onClick={() => ask("Given everything as of the selected date, what are the three highest-impact things the team should do this week? Back each with numbers and propose them as tasks with an owner and a due date.")}>
            <Sparkles size={15} /> Suggest tasks
          </Button>
          <Button variant="primary" onClick={() => setCreating("todo")}>
            <Plus size={16} /> New task
          </Button>
        </>
      }
    >
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[260px]">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <Input aria-label="Search tasks" placeholder="Search tasks" value={filters.q} onChange={(e) => set("q", e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Owner" value={filters.owner} onChange={(e) => set("owner", e.target.value)} className="!w-auto min-w-[150px]">
            <option value="all">Everyone</option>
            {team.map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
            <option value="none">Unassigned</option>
          </Select>
          {filtering && (
            <Button size="sm" variant="ghost" onClick={clear}>
              <X size={14} /> Clear
            </Button>
          )}
          <div className="ml-auto">
            <Tabs value={view} onChange={setView} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} />
          </div>
        </div>
        <Disclosure label={extra > 0 ? `More filters (${extra} on)` : "More filters"} className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Campaign" value={filters.campaign} onChange={(e) => set("campaign", e.target.value)} className="!w-auto min-w-[170px]">
              <option value="all">Every campaign</option>
              {campaigns.map((c) => (
                <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                  {c.campaign_name}
                </option>
              ))}
            </Select>
            <Select aria-label="Bet" value={filters.bet} onChange={(e) => set("bet", e.target.value)} className="!w-auto min-w-[150px]">
              <option value="all">Every bet</option>
              {bets.map((b) => (
                <option key={b.bet_id} value={b.bet_id}>
                  {b.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Source" value={filters.source} onChange={(e) => set("source", e.target.value as TaskFilters["source"])} className="!w-auto min-w-[150px]">
              <option value="all">Every source</option>
              {SOURCES.map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABEL[src]}
                </option>
              ))}
            </Select>
          </div>
        </Disclosure>
      </div>

      {tasks.length === 0 ? (
        <Empty title="No tasks yet">
          <Button variant="ink" className="mt-3" onClick={() => setCreating("todo")}>
            <Plus size={15} /> New task
          </Button>
        </Empty>
      ) : shown.length === 0 ? (
        <Empty title="No task matches">
          <Button className="mt-3" onClick={clear}>
            Clear filters
          </Button>
        </Empty>
      ) : view === "board" ? (
        <Board tasks={shown} clock={clock} busy={busy} onMove={move} onEdit={setEditing} onAdd={setCreating} />
      ) : (
        <TaskTable tasks={shown} clock={clock} busy={busy} onMove={move} onEdit={setEditing} />
      )}

      <Disclosure label="Workload by person" className="mt-10">
        <Card className="max-w-3xl p-6">{workload.length ? <Workload rows={workload} active={filters.owner} onPick={(o) => set("owner", o)} /> : <Loading label="Loading the team" />}</Card>
      </Disclosure>

      {(creating || editing) && (
        <TaskModal
          key={editing ? `edit-${editing.id}` : `new-${creating}`}
          task={editing}
          defaults={{ status: creating ?? "todo", owner_id: team.some((m) => m.owner_id === actor.id) ? actor.id : "", due_date: addDays(clock, 7) }}
          team={team}
          campaigns={campaigns}
          bets={bets}
          onClose={() => {
            setCreating(null);
            setEditing(null);
          }}
          onDelete={(t) => {
            setEditing(null);
            setDeleting(t);
          }}
        />
      )}
      {deleting && <DeleteTaskModal task={deleting} onClose={() => setDeleting(null)} onDeleted={() => setDeleting(null)} />}
    </Page>
  );
}
