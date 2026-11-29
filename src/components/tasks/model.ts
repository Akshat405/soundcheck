import { addDays, diffDays, fmtDate } from "@/lib/format";

export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type TaskPriority = "low" | "medium" | "high";
export type TaskSource = "manual" | "analyst" | "alert" | "seed";

/** One row of GET /api/tasks. */
export interface Task {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  owner_id: string | null;
  due_date: string | null;
  sponsor_campaign_id: string | null;
  brand_id: string | null;
  opportunity_id: string | null;
  bet_id: string | null;
  source: TaskSource;
  source_note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  owner_name: string | null;
  campaign_name: string | null;
  brand_name: string | null;
  opportunity_name: string | null;
  bet_name: string | null;
}

export interface TeamMember {
  owner_id: string;
  owner_name: string;
}
export interface CampaignOption {
  sponsor_campaign_id: string;
  campaign_name: string;
}
export interface BetOption {
  bet_id: string;
  name: string;
}

export const COLUMNS: { key: TaskStatus; label: string; empty: string }[] = [
  { key: "todo", label: "To do", empty: "Nothing waiting to start." },
  { key: "doing", label: "Doing", empty: "Nothing in progress." },
  { key: "blocked", label: "Blocked", empty: "Nothing is blocked." },
  { key: "done", label: "Done", empty: "Nothing finished yet." },
];

export const STATUS_LABEL: Record<TaskStatus, string> = { todo: "To do", doing: "Doing", blocked: "Blocked", done: "Done" };
export const PRIORITY_LABEL: Record<TaskPriority, string> = { high: "High", medium: "Medium", low: "Low" };
export const SOURCE_LABEL: Record<TaskSource, string> = { analyst: "From the analyst", alert: "From a diagnosis", manual: "Manual", seed: "Demo" };

/** One-click moves offered on a task, most likely next step first. */
export const MOVES: Record<TaskStatus, { to: TaskStatus; label: string; title: string }[]> = {
  todo: [
    { to: "doing", label: "Start", title: "Move to Doing" },
    { to: "blocked", label: "Block", title: "Move to Blocked" },
    { to: "done", label: "Done", title: "Mark as done" },
  ],
  doing: [
    { to: "done", label: "Done", title: "Mark as done" },
    { to: "blocked", label: "Block", title: "Move to Blocked" },
    { to: "todo", label: "Pause", title: "Move back to To do" },
  ],
  blocked: [
    { to: "doing", label: "Unblock", title: "Move to Doing" },
    { to: "done", label: "Done", title: "Mark as done" },
  ],
  done: [{ to: "todo", label: "Reopen", title: "Move back to To do" }],
};

const day = (s: string) => s.slice(0, 10);

/** Overdue is measured against the selected date (the clock), never the browser's date. */
export const isOverdue = (t: Task, clock: string) => t.status !== "done" && t.due_date != null && day(t.due_date) < clock;
export const isDueSoon = (t: Task, clock: string) => t.status !== "done" && t.due_date != null && day(t.due_date) >= clock && day(t.due_date) <= addDays(clock, 7);

/** The due date in as few words as will do. Only an open task can be overdue. */
export function dueInfo(t: Task, clock: string): { text: string; overdue: boolean } {
  if (!t.due_date) return { text: "No due date", overdue: false };
  const d = day(t.due_date);
  if (t.status === "done") return { text: fmtDate(d, true), overdue: false };
  const gap = diffDays(d, clock);
  if (gap < 0) return { text: `${fmtDate(d, true)}, ${-gap} ${gap === -1 ? "day" : "days"} late`, overdue: true };
  if (gap === 0) return { text: "Today", overdue: false };
  return { text: fmtDate(d, true), overdue: false };
}

export interface TaskFilters {
  owner: string; // "all" | "none" | owner_id
  campaign: string; // "all" | sponsor_campaign_id
  bet: string; // "all" | bet_id
  source: "all" | TaskSource;
  q: string;
}
export const NO_FILTERS: TaskFilters = { owner: "all", campaign: "all", bet: "all", source: "all", q: "" };

export function matches(t: Task, f: TaskFilters): boolean {
  if (f.owner !== "all" && (f.owner === "none" ? t.owner_id != null : t.owner_id !== f.owner)) return false;
  if (f.campaign !== "all" && t.sponsor_campaign_id !== f.campaign) return false;
  if (f.bet !== "all" && t.bet_id !== f.bet) return false;
  if (f.source !== "all" && t.source !== f.source) return false;
  const q = f.q.trim().toLowerCase();
  if (q && ![t.title, t.description, t.owner_name, t.campaign_name, t.brand_name, t.opportunity_name, t.bet_name].some((x) => x?.toLowerCase().includes(q))) return false;
  return true;
}

export type Focus = "all" | "open" | "overdue" | "soon" | "blocked" | "done";
export const FOCUS_LABEL: Record<Focus, string> = { all: "All tasks", open: "Open", overdue: "Overdue", soon: "Due in the next 7 days", blocked: "Blocked", done: "Done" };

export function inFocus(t: Task, focus: Focus, clock: string): boolean {
  switch (focus) {
    case "open":
      return t.status !== "done";
    case "overdue":
      return isOverdue(t, clock);
    case "soon":
      return isDueSoon(t, clock);
    case "blocked":
      return t.status === "blocked";
    case "done":
      return t.status === "done";
    default:
      return true;
  }
}
