"use client";

/**
 * Row types, labels and small building blocks shared by the Campaigns and
 * Pipeline screens (their tables, drawers and inline forms).
 */
import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronsUpDown, Info, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Chip, Disclosure, Prov, Th } from "@/components/ui";
import { act, useApi } from "@/lib/client";
import { title } from "@/lib/format";
import type { Opportunity } from "@/lib/metrics";

// ---------- Row shapes returned by the API ----------

export interface TeamData {
  team: { owner_id: string; owner_name: string; origin: string }[];
  campaigns: { sponsor_campaign_id: string; campaign_name: string; channel: string; status: string; owner_id: string | null }[];
}

export interface TaskRow {
  id: number;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  owner_id: string | null;
  owner_name: string | null;
  due_date: string | null;
  sponsor_campaign_id: string | null;
  brand_id: string | null;
  opportunity_id: string | null;
  source: string;
}

/** One row of brand_funnel_asof: how far a brand has travelled by the selected date. */
export interface BrandRow {
  brand_id: string;
  brand_name: string;
  industry: string | null;
  owner_id: string | null;
  owner_name: string | null;
  created_at: string;
  first_touch_at: string | null;
  first_touch_campaign_id: string | null;
  first_touch_campaign: string | null;
  first_touch_channel: string | null;
  attempts: number;
  outbound_attempts: number;
  contacts_touched: number;
  replied: boolean;
  positive_reply: boolean;
  first_reply_at: string | null;
  meeting_booked: boolean;
  meeting_held: boolean;
  first_meeting_held_at: string | null;
  opted_out: boolean;
  qualification_status: string | null;
  qualification_campaign_id: string | null;
  qualification_since: string | null;
  opportunities: number;
  open_opportunities: number;
  reached_proposal: boolean;
  confirmed_partnerships: number;
  confirmed_value_inr: number;
  confirmed_cash_value_inr: number;
  open_pipeline_value_inr: number;
  cash_received_inr: number;
}

/** An opportunity's state as of the selected date (without the list-only joins). */
export type OppState = Omit<Opportunity, "industry" | "channel" | "received_inr" | "invoiced_inr" | "activation">;

export interface OppVersion {
  history_id: string;
  stage: string;
  proposed_value_inr: number | null;
  confirmed_value_inr: number | null;
  owner_id: string | null;
  owner_name: string | null;
  effective_at: string;
  origin: string;
}

export interface InvoiceRow {
  id: number;
  label: string | null;
  amount_inr: number;
  issued_on: string;
  due_on: string | null;
  received_on: string | null;
  received_amount_inr: number | null;
  reference: string | null;
}

export interface OppDetail {
  opportunity: OppState;
  history: OppVersion[];
  later_versions: number;
  invoices: InvoiceRow[];
  activation: { attendee_campaign_name: string; activation_note: string | null; linked_at: string } | null;
  tasks: TaskRow[];
}

export interface ContactRow {
  contact_id: string;
  contact_name: string;
  job_title: string | null;
  created_at: string;
  origin: string;
}

export interface InteractionRow {
  interaction_id: string;
  attempt_id: string | null;
  origin_interaction_id: string | null;
  event_type: string;
  outcome: string | null;
  summary: string | null;
  occurred_at: string;
  campaign_name: string | null;
  sponsor_campaign_id: string | null;
  channel: string | null;
  contact_id: string | null;
  contact_name: string | null;
  origin: string;
}

export interface QualVersion {
  history_id: string;
  qualification_status: string;
  reason: string | null;
  source_campaign_name: string | null;
  sponsor_campaign_id: string | null;
  effective_at: string;
  origin: string;
}

export interface BrandDetail {
  brand: BrandRow;
  contacts: ContactRow[];
  interactions: InteractionRow[];
  qualification: QualVersion[];
  opportunities: OppState[];
  tasks: TaskRow[];
}

export interface Assumption {
  key: string;
  value: number;
  label: string;
}

// ---------- Labels ----------

export const OPEN_STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating"];
export const STAGES = [...OPEN_STAGES, "partner_confirmed", "lost", "withdrawn"];
export const QUAL_STATUSES = ["unreviewed", "engaged", "qualified", "unqualified", "dormant"];
export const CHANNELS = ["email", "linkedin", "introduction", "web_inbound"];

const STAGE_LABEL: Record<string, string> = {
  prospecting: "Prospecting",
  contacted: "Contacted",
  proposal_sent: "Proposal sent",
  negotiating: "Negotiating",
  partner_confirmed: "Signed",
  lost: "Lost",
  withdrawn: "Withdrawn",
};
export const stageLabel = (s: string | null | undefined) => (s ? (STAGE_LABEL[s] ?? title(s)) : "No stage recorded");
export const isOpenStage = (s: string | null | undefined) => s == null || OPEN_STAGES.includes(s);

const CHANNEL_LABEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", introduction: "Introduction", web_inbound: "Web inbound" };
export const channelLabel = (c: string | null | undefined) => (c ? (CHANNEL_LABEL[c] ?? title(c)) : "No channel");
/** Introductions and inbound requests are warm; email and LinkedIn outreach are cold. */
export const isWarmChannel = (c: string | null | undefined) => c === "introduction" || c === "web_inbound";

export function ChannelChip({ channel }: { channel: string | null | undefined }) {
  if (!channel) return null;
  return <Chip tone={isWarmChannel(channel) ? "mist" : "neutral"}>{channel.replace(/_/g, " ")}</Chip>;
}

/** Marks a record that was entered in this product rather than read from the workbook. */
export function AppTag({ origin }: { origin: string | null | undefined }) {
  if (!origin || origin === "source") return null;
  if (origin === "demo") return <Prov kind="demo" />;
  return (
    <Chip tone="mist" title="Entered in this product. Not part of the source workbook.">
      Added in app
    </Chip>
  );
}

// ---------- Data hooks ----------

export const useTeam = () => useApi<TeamData>("/api/team");

/** Days an open deal may sit in one stage before it counts as stalled (an editable rule). */
export function useStallDays(): number {
  const { data } = useApi<Assumption[]>("/api/assumptions");
  const v = data?.find((a) => a.key === "rule_stall_days")?.value;
  return v != null && Number.isFinite(Number(v)) ? Number(v) : 14;
}

/**
 * A piece of view state (which drawer or tab is open) that is also written to
 * the URL, so a link to an open campaign, deal or brand can be shared.
 */
export function useUrlState(key: string): [string | null, (v: string | null) => void] {
  const params = useSearchParams();
  const [value, setValue] = useState<string | null>(() => params.get(key));
  const set = useCallback(
    (v: string | null) => {
      setValue(v);
      try {
        const next = new URLSearchParams(window.location.search);
        if (v) next.set(key, v);
        else next.delete(key);
        const qs = next.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
      } catch {
        // The URL is a convenience; the view still works without it.
      }
    },
    [key],
  );
  return [value, set];
}

/** Runs a write with a toast and tracks whether it is in flight. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    const ok = await act(fn, done);
    setBusy(false);
    return ok;
  }, []);
  return { busy, run };
}

/** Whole rupees from a text field, or null when it is empty or not a valid amount. */
export function rupees(v: string): number | null {
  const s = v.replace(/[,\s₹]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// ---------- Sorting ----------

export interface SortState<K extends string> {
  key: K;
  dir: "asc" | "desc";
}
type SortValue = number | string | boolean | null | undefined;

export function nextSort<K extends string>(cur: SortState<K> | null, key: K, first: "asc" | "desc" = "desc"): SortState<K> {
  if (cur?.key === key) return { key, dir: cur.dir === "asc" ? "desc" : "asc" };
  return { key, dir: first };
}

/** Sorts a copy of the rows. Missing values always go last, whichever way the sort runs. */
export function sortRows<T, K extends string>(rows: T[], sort: SortState<K> | null, get: Record<K, (r: T) => SortValue>): T[] {
  if (!sort) return rows;
  const f = get[sort.key];
  const m = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = f(a);
    const y = f(b);
    const xn = x == null || x === "";
    const yn = y == null || y === "";
    if (xn || yn) return xn === yn ? 0 : xn ? 1 : -1;
    if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * m;
    return (Number(x) - Number(y)) * m;
  });
}

export function SortTh<K extends string>({ k, sort, onSort, right, className, hint, children }: { k: K; sort: SortState<K> | null; onSort: (k: K) => void; right?: boolean; className?: string; hint?: string; children: React.ReactNode }) {
  const active = sort?.key === k;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Th right={right} className={className}>
      <button type="button" title={hint} onClick={() => onSort(k)} className={clsx("inline-flex items-end gap-1 uppercase leading-[1.3] transition-colors hover:text-ink", right ? "flex-row-reverse text-right" : "text-left", active && "text-ink")}>
        <span>{children}</span>
        <Icon size={12} aria-hidden className={clsx("mb-[2px] shrink-0", active ? "text-signal" : "text-mute/70")} />
        <span className="sr-only">{active ? (sort.dir === "asc" ? "sorted ascending" : "sorted descending") : "not sorted"}</span>
      </button>
    </Th>
  );
}

// ---------- Drawer building blocks ----------

export function Section({ title, count, hint, right, children, className }: { title: string; count?: number; hint?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx("mt-8 first:mt-0", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h4 className="flex min-w-0 items-center gap-2 font-display text-[17px] font-extrabold leading-tight">
          {title}
          {count != null && <span className="tnum text-[14px] font-semibold text-mute">{count}</span>}
          {hint && (
            <span title={hint} className="cursor-help">
              <Info size={14} className="text-fog" aria-hidden />
              <span className="sr-only">{hint}</span>
            </span>
          )}
        </h4>
        {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
      </div>
      {children}
    </section>
  );
}

/** A secondary drawer section. With a count it starts closed when empty or long, and open when short. */
export function Fold({ title, count, open, children }: { title: string; count?: number; open?: boolean; children: React.ReactNode }) {
  return (
    <Disclosure
      className="mt-5 border-t border-line pt-5"
      defaultOpen={open ?? (count != null && count > 0 && count <= 4)}
      label={
        <span className="font-display text-[16px] font-extrabold leading-tight text-ink">
          {title}
          {count != null && <span className="tnum ml-2 text-[13.5px] font-semibold text-mute">{count}</span>}
        </span>
      }
    >
      {children}
    </Disclosure>
  );
}

/** A small figure with its definition underneath, for drawer KPI grids. */
export function Tile({ label, value, sub, prov, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; prov?: "source" | "app" | "model" | "demo"; tone?: "signal" }) {
  return (
    <div className="rounded-2xl bg-wash p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-ink-soft">{label}</span>
        {prov && <Prov kind={prov} />}
      </div>
      <div className={clsx("tnum mt-2 font-display text-[24px] font-extrabold leading-none", tone === "signal" && "text-signal")}>{value}</div>
      {sub && <div className="mt-1.5 text-[12.5px] leading-snug text-mute">{sub}</div>}
    </div>
  );
}

/** Label and value pair for summary blocks. */
export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-mute">{label}</dt>
      <dd className="mt-0.5 text-[14px] font-medium leading-snug">{children}</dd>
    </div>
  );
}

export function Timeline({ children }: { children: React.ReactNode }) {
  return <ol className="ml-1.5 space-y-4 border-l border-line pl-5">{children}</ol>;
}

export function TimelineItem({ tone = "ink", children }: { tone?: "ink" | "fog" | "signal" | "go" | "amber"; children: React.ReactNode }) {
  const dot = { ink: "bg-ink", fog: "bg-fog", signal: "bg-signal", go: "bg-go", amber: "bg-amber" }[tone];
  return (
    <li className="relative">
      <span aria-hidden className={clsx("absolute -left-[25.5px] top-[5px] h-2.5 w-2.5 rounded-full ring-4 ring-paper", dot)} />
      {children}
    </li>
  );
}

/** The mist panel an inline form sits in, so a form reads as one grouped action. */
export function FormPanel({ title, onSubmit, children }: { title?: string; onSubmit: () => void; children: React.ReactNode }) {
  return (
    <form
      className="rise space-y-3 rounded-2xl bg-mist p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {title && <div className="font-display text-[15.5px] font-extrabold leading-tight text-deep">{title}</div>}
      {children}
    </form>
  );
}

export function FormActions({ busy, submit, onCancel, disabled, note }: { busy: boolean; submit: string; onCancel?: () => void; disabled?: boolean; note?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 pt-1">
      <div className="min-w-0 text-[12.5px] leading-snug text-deep/80">{note}</div>
      <div className="flex shrink-0 items-center gap-2">
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" variant="ink" disabled={busy || disabled}>
          {busy ? "Saving" : submit}
        </Button>
      </div>
    </div>
  );
}

/** A delete control that asks once before it acts. */
export function ConfirmDelete({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  if (armed) {
    return (
      <Button
        type="button"
        size="sm"
        variant="danger"
        className="!h-7 !px-2.5 !text-[12.5px]"
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        Confirm delete
      </Button>
    );
  }
  return (
    <button type="button" aria-label={label} title={label} onClick={() => setArmed(true)} className="rounded-full p-1.5 text-mute transition-colors hover:bg-signal-soft hover:text-signal">
      <Trash2 size={15} />
    </button>
  );
}

/** Quiet inline message for an empty list inside a drawer. */
export function Blank({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-fog px-4 py-4 text-[13.5px] leading-snug text-ink-soft">{children}</div>;
}
