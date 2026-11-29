"use client";

import clsx from "clsx";
import Link from "next/link";
import { ArrowRight, Check, Plus, Sparkles, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Blank, ConfirmDelete, Fact, FormActions, FormPanel, Section, Tile, channelLabel, rupees, useSubmit, useTeam, type TaskRow } from "@/components/pipeline/shared";
import { LinkedTasks } from "@/components/pipeline/tasks";
import { Button, Chip, Disclosure, Drawer, ErrorNote, Field, Input, Loading, Meter, Prov, QUAL_TONE, Select, Tabs, Td, Textarea, Th, VerdictChip } from "@/components/ui";
import { act, api, useAnalyst, useApi, useAsOf, useHref } from "@/lib/client";
import { addDays, fmtDate, fmtDateTime, inr, inrFull, num, pct, title } from "@/lib/format";
import type { Campaign } from "@/lib/metrics";

interface Week {
  week: string;
  attempts: number;
  replies: number;
  meetings: number;
}
interface TouchedBrand {
  brand_id: string;
  brand_name: string;
  industry: string | null;
  qualification_status: string | null;
  attempts: number;
  replied: boolean;
  meeting_held: boolean;
  opportunities: number;
  confirmed_partnerships: number;
  confirmed_value_inr: number;
}
interface Expense {
  id: number;
  spent_on: string;
  amount_inr: number;
  category: string | null;
  note: string | null;
  origin: string;
  created_by: string | null;
}
interface Decision {
  id: number;
  decided_at: string;
  as_of: string | null;
  verdict: string;
  rationale: string | null;
  decided_by: string | null;
}
interface Detail {
  weekly: Week[];
  brands: TouchedBrand[];
  expenses: Expense[];
  tasks: TaskRow[];
  decisions: Decision[];
}
/** The campaign's own row, which carries the fields the scorecard does not (brief and notes). */
interface CampaignMeta {
  sponsor_campaign_id: string;
  objective: string | null;
  audience: string | null;
  planned_start_at: string | null;
  planned_end_at: string | null;
  notes: string | null;
  origin: string;
}

type Tab = "diagnosis" | "brands" | "spend" | "tasks" | "decisions" | "settings";

export function CampaignDrawer({ campaign, clock, onClose }: { campaign: Campaign | null; clock: string; onClose: () => void }) {
  return (
    <Drawer open={!!campaign} onClose={onClose} width={640} kicker={campaign ? `${channelLabel(campaign.channel)} campaign` : undefined} title={campaign?.campaign_name ?? ""}>
      {campaign && <Body key={campaign.sponsor_campaign_id} c={campaign} clock={clock} onClose={onClose} />}
    </Drawer>
  );
}

function Body({ c, clock, onClose }: { c: Campaign; clock: string; onClose: () => void }) {
  const { data, error } = useApi<Detail>(`/api/campaigns/${c.sponsor_campaign_id}`, { asOf: true });
  const [tab, setTab] = useState<Tab>("diagnosis");
  const { ask } = useAnalyst();
  const tabsTop = useRef<HTMLDivElement>(null);

  // A new tab starts at its top: if the drawer is scrolled past the tab bar, pull it back to it.
  const pickTab = (t: Tab) => {
    setTab(t);
    const mark = tabsTop.current;
    const scroller = mark?.parentElement;
    if (mark && scroller) scroller.scrollTop = Math.min(scroller.scrollTop, Math.max(0, mark.offsetTop - scroller.offsetTop));
  };

  const askAnalyst = () => {
    ask(
      `Look at the campaign "${c.campaign_name}" as of the selected date. The rules give it ${c.verdict.code}. Where does it lose brands between first touch and signature, what do the numbers say is behind that, and should we scale, change or stop it this week? Propose the follow-ups as tasks.`,
    );
    onClose();
  };

  return (
    <>
      <div className="flex items-start gap-3">
        <VerdictChip code={c.verdict.code} className="mt-0.5 w-[74px] shrink-0 justify-center" />
        <p className="text-[15px] leading-snug">{c.verdict.reason}</p>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[13px] text-mute">
          {title(c.status)} · {c.owner_name ?? "No owner"}
        </span>
        <Button size="sm" variant="ink" onClick={askAnalyst}>
          <Sparkles size={14} /> Ask the analyst
        </Button>
      </div>

      <div ref={tabsTop} className="mt-5" aria-hidden />
      <div className="sticky top-0 z-10 -mx-6 border-b border-line bg-paper px-6 py-3">
        <Tabs<Tab>
          value={tab}
          onChange={pickTab}
          options={[
            { value: "diagnosis", label: "Diagnosis" },
            { value: "brands", label: "Brands", count: c.brands_touched },
            { value: "spend", label: "Spend" },
            { value: "tasks", label: "Tasks", count: data?.tasks.length },
            { value: "decisions", label: "Decisions", count: data?.decisions.length },
            { value: "settings", label: "Settings" },
          ]}
        />
      </div>

      <div className="pt-6">
        {tab === "diagnosis" && <Diagnosis c={c} weekly={data?.weekly} error={error} clock={clock} />}
        {tab === "settings" && <Settings c={c} />}
        {tab !== "diagnosis" && tab !== "settings" && (error ? <ErrorNote error={error} /> : !data ? <Loading label="Loading the campaign record" /> : null)}
        {data && !error && (
          <>
            {tab === "brands" && <Brands brands={data.brands} clock={clock} />}
            {tab === "spend" && <Spend c={c} expenses={data.expenses} clock={clock} onEditBudget={() => pickTab("settings")} />}
            {tab === "tasks" && <LinkedTasks tasks={data.tasks} link={{ sponsor_campaign_id: c.sponsor_campaign_id }} clock={clock} about={c.campaign_name} />}
            {tab === "decisions" && <Decisions c={c} decisions={data.decisions} clock={clock} />}
          </>
        )}
      </div>
    </>
  );
}

// ---------- Diagnosis ----------

function Diagnosis({ c, weekly, error, clock }: { c: Campaign; weekly: Week[] | undefined; error: unknown; clock: string }) {
  const href = useHref();
  return (
    <>
      <Section
        title="Why this verdict"
        hint="The rules run in this order. Sample and maturity must both be met; after that the first rule that is met sets the verdict, and if none is met the verdict is HOLD."
        right={
          <Link href={href("/playbook")} className="text-[13px] font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline">
            Edit thresholds
          </Link>
        }
      >
        <ul className="divide-y divide-line border-y border-line">
          {c.verdict.checks.map((k) => (
            <li key={k.label} className="flex items-start gap-3 py-3">
              <span aria-hidden className={clsx("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full", k.pass ? "bg-ink text-white" : "bg-wash text-mute ring-1 ring-inset ring-fog")}>
                {k.pass ? <Check size={12} strokeWidth={3} /> : <X size={12} strokeWidth={2.5} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className={clsx("text-[14px] leading-snug", !k.pass && "text-ink-soft")}>
                  {k.label}
                  <span className="sr-only">{k.pass ? " (met)" : " (not met)"}</span>
                </div>
                <div className="tnum mt-0.5 text-[13px] text-mute">{k.value}</div>
              </div>
            </li>
          ))}
        </ul>
        {c.bottleneck && <p className="mt-4 text-[13.5px] leading-snug">{c.bottleneck.text}.</p>}
      </Section>

      <Disclosure label="The numbers" className="mt-7">
        <div className="grid grid-cols-3 gap-2.5">
          <Tile label="Brands touched" value={c.brands_touched} sub={`${c.attempts} attempts`} />
          <Tile label="Reply rate" value={pct(c.reply_rate)} sub={`${c.attempts_replied} of ${c.attempts} attempts`} />
          <Tile label="Meetings held" value={c.brands_met} sub={`${pct(c.meeting_rate)} of brands`} />
          <Tile label="Qualified brands" value={c.brands_qualified} sub={`${pct(c.qualified_rate)} of brands`} />
          <Tile label="Opportunities" value={c.opportunities} sub={`${c.proposals} reached a proposal`} />
          <Tile label="Signed" value={c.confirmed} sub={`${pct(c.close_rate)} of opportunities`} tone={c.confirmed === 0 && c.proposals > 0 ? "signal" : undefined} />
          <Tile label="Signed value" value={inr(c.confirmed_value_inr)} sub={c.confirmed_in_kind_value_inr > 0 ? `${inr(c.confirmed_in_kind_value_inr)} in-kind` : "Reported, not cash"} />
          <Tile label="Open pipeline" value={inr(c.open_pipeline_value_inr)} sub={c.open_opportunities ? `${c.stalled_open} of ${c.open_opportunities} stalled` : "No open deal"} tone={c.stalled_open > 0 ? "signal" : undefined} />
          <Tile label="Cash received" value={inr(c.cash_received_inr)} prov="app" />
          <Tile label="Hours" value={`${num(c.hours)} h`} prov="model" />
          <Tile label="Value per hour" value={c.value_per_hour == null ? "n/a" : inr(c.value_per_hour)} prov="model" />
          <Tile label="Opt-outs" value={c.opt_outs} sub={`${c.negative_replies} replies said no`} />
        </div>
      </Disclosure>

      <Disclosure label="Weekly activity" className="mt-4">
        {error ? <ErrorNote error={error} /> : !weekly ? <Loading label="Loading weekly activity" /> : weekly.length === 0 ? <Blank>No attempt recorded by {fmtDate(clock)}.</Blank> : <WeeklyBars weekly={weekly} />}
      </Disclosure>
    </>
  );
}

function fillWeeks(weekly: Week[]): Week[] {
  if (weekly.length < 2) return weekly;
  const by = new Map(weekly.map((w) => [w.week.slice(0, 10), w]));
  const last = weekly[weekly.length - 1].week.slice(0, 10);
  const out: Week[] = [];
  for (let d = weekly[0].week.slice(0, 10), n = 0; d <= last && n < 80; d = addDays(d, 7), n++) out.push(by.get(d) ?? { week: d, attempts: 0, replies: 0, meetings: 0 });
  return out;
}

function WeeklyBars({ weekly }: { weekly: Week[] }) {
  const weeks = useMemo(() => fillWeeks(weekly), [weekly]);
  const max = Math.max(1, ...weeks.map((w) => w.attempts));
  const H = 116;
  const every = weeks.length > 9 ? 2 : 1;
  const total = (f: (w: Week) => number) => weeks.reduce((a, w) => a + f(w), 0);
  return (
    <div>
      <ol className="flex items-end gap-1.5" style={{ height: H + 22 }}>
        {weeks.map((w) => (
          <li key={w.week} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`Week of ${fmtDate(w.week)}: ${w.attempts} attempts, ${w.replies} replied, ${w.meetings} led to a meeting held`}>
            <span className={clsx("tnum mb-1 text-[12px] font-semibold leading-none", w.attempts === 0 && "text-mute")}>{w.attempts}</span>
            <span className="relative block w-full max-w-[36px] overflow-hidden rounded-t-[5px] bg-ink/10" style={{ height: w.attempts ? Math.max(4, (w.attempts / max) * H) : 2 }}>
              {w.attempts > 0 && <span className="absolute inset-x-0 bottom-0 bg-fog" style={{ height: `${Math.min(100, (w.replies / w.attempts) * 100)}%` }} />}
              {w.attempts > 0 && <span className="absolute inset-x-0 bottom-0 bg-ink" style={{ height: `${Math.min(100, (w.meetings / w.attempts) * 100)}%` }} />}
            </span>
            <span className="sr-only">
              Week of {fmtDate(w.week)}: {w.attempts} attempts, {w.replies} replied, {w.meetings} led to a meeting held
            </span>
          </li>
        ))}
      </ol>
      <div className="flex gap-1.5 border-t-[1.5px] border-ink pt-1.5" aria-hidden>
        {weeks.map((w, i) => (
          <div key={w.week} className="min-w-0 flex-1 whitespace-nowrap text-center text-[12px] text-mute">
            {i % every === 0 ? fmtDate(w.week, true) : ""}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-ink-soft">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-ink/10 ring-1 ring-inset ring-ink/10" /> Attempts <b className="tnum text-ink">{total((w) => w.attempts)}</b>
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-fog" /> Replied <b className="tnum text-ink">{total((w) => w.replies)}</b>
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-ink" /> Meeting held <b className="tnum text-ink">{total((w) => w.meetings)}</b>
        </span>
      </div>
    </div>
  );
}

// ---------- Brands ----------

function furthest(b: TouchedBrand): string {
  if (b.confirmed_partnerships > 0) return "Signed";
  if (b.opportunities > 0) return "Opportunity";
  if (b.meeting_held) return "Meeting held";
  if (b.replied) return "Replied";
  return "No reply";
}

function Brands({ brands, clock }: { brands: TouchedBrand[]; clock: string }) {
  const href = useHref();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const term = q.trim().toLowerCase();
  const found = term ? brands.filter((b) => b.brand_name.toLowerCase().includes(term) || (b.industry ?? "").toLowerCase().includes(term)) : brands;
  const LIMIT = 12;
  const shown = all || term ? found : found.slice(0, LIMIT);
  return (
    <Section
      title="Brands touched"
      count={brands.length}
      hint="Any brand with an interaction recorded against this campaign. Status, furthest step and signed value are the brand as a whole on the selected date, whichever campaign produced them."
    >
      {brands.length === 0 ? (
        <Blank>No brand touched by {fmtDate(clock)}.</Blank>
      ) : (
        <>
          {brands.length > LIMIT && (
            <Input type="search" aria-label="Find a brand" className="mb-3" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a brand" />
          )}
          {found.length === 0 ? (
            <Blank>No brand matches that search.</Blank>
          ) : (
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <Th className="pl-0">Brand</Th>
                  <Th>Furthest step</Th>
                  <Th>Status</Th>
                  <Th right className="pr-0">Signed value</Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.brand_id}>
                    <Td className="pl-0">
                      <Link href={href(`/pipeline?tab=brands&brand=${b.brand_id}`)} className="font-medium underline-offset-2 hover:underline" title="Open this brand on the Pipeline page">
                        {b.brand_name}
                      </Link>
                      <div className="text-[12.5px] text-mute">{b.industry ?? "No industry"}</div>
                    </Td>
                    <Td className="whitespace-nowrap text-[13.5px] text-ink-soft" title={`${b.attempts} ${b.attempts === 1 ? "attempt" : "attempts"}`}>
                      {furthest(b)}
                    </Td>
                    <Td>
                      <Chip tone={QUAL_TONE[b.qualification_status ?? ""] ?? "neutral"}>{title(b.qualification_status ?? "no record")}</Chip>
                    </Td>
                    <Td right className="pr-0 font-semibold">
                      {b.confirmed_value_inr > 0 ? inr(b.confirmed_value_inr) : <span className="font-normal text-mute">none</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!term && found.length > LIMIT && (
            <Button size="sm" variant="ghost" className="mt-3" onClick={() => setAll((a) => !a)}>
              {all ? `Show the first ${LIMIT}` : `Show all ${found.length} brands`}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}

// ---------- Spend ----------

function Spend({ c, expenses, clock, onEditBudget }: { c: Campaign; expenses: Expense[]; clock: string; onEditBudget: () => void }) {
  const [adding, setAdding] = useState(false);
  const hasDemo = expenses.some((e) => e.origin === "demo");
  const over = c.budget_inr > 0 && c.spend_inr > c.budget_inr;
  return (
    <>
      <Section title="Budget and spend" hint={`Spend counts expenses dated on or before ${fmtDate(clock)}. Rows marked Demo were seeded so this view is not empty.`} right={<Prov kind={hasDemo ? "demo" : "app"} />}>
        <div className="grid grid-cols-3 gap-2.5">
          <Tile label="Budget" value={c.budget_inr > 0 ? inr(c.budget_inr) : "Not set"} />
          <Tile label="Spent" value={inr(c.spend_inr)} sub={c.budget_used == null ? undefined : `${pct(c.budget_used)} of budget`} tone={over ? "signal" : undefined} />
          <Tile label="Per signed deal" value={c.cost_per_signed == null ? "n/a" : inr(c.cost_per_signed)} />
        </div>
        {c.budget_inr > 0 && (
          <div className="mt-3">
            <Meter value={c.spend_inr} max={c.budget_inr} tone={over ? "signal" : "ink"} />
            <div className="mt-1.5 flex items-center justify-between text-[12.5px] text-mute">
              <span>{over ? `${inr(c.spend_inr - c.budget_inr)} over budget` : `${inr(c.budget_inr - c.spend_inr)} left`}</span>
              <button type="button" onClick={onEditBudget} className="font-medium text-ink underline-offset-2 hover:underline">
                Change the budget
              </button>
            </div>
          </div>
        )}
      </Section>

      <Section
        title="Expenses"
        count={expenses.length}
        right={
          !adding && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add expense
            </Button>
          )
        }
      >
        {adding && <ExpenseForm campaignId={c.sponsor_campaign_id} clock={clock} onDone={() => setAdding(false)} />}
        {expenses.length === 0 ? (
          !adding && <Blank>No expense logged.</Blank>
        ) : (
          <ul className={clsx("divide-y divide-line", adding && "mt-3")}>
            {expenses.map((e) => {
              const later = e.spent_on.slice(0, 10) > clock;
              return (
                <li key={e.id} className="flex items-center gap-3 py-2.5">
                  <div className="tnum w-[84px] shrink-0 text-[13px] text-ink-soft">{fmtDate(e.spent_on)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[14px] font-medium leading-snug">
                      {e.category || "Uncategorised"}
                      {e.origin === "demo" && <Prov kind="demo" />}
                      {later && <Chip title="Dated after the selected day, so it is not in the spend total above.">Not counted yet</Chip>}
                    </div>
                    {e.note && <div className="truncate text-[13px] text-mute">{e.note}</div>}
                  </div>
                  <div className={clsx("tnum shrink-0 text-right text-[14px] font-semibold", later && "text-mute")}>{inrFull(e.amount_inr)}</div>
                  <ConfirmDelete label={`Delete the ${inrFull(e.amount_inr)} expense`} onConfirm={() => act(() => api(`/api/expenses/${e.id}`, { method: "DELETE" }), "Expense deleted.")} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}

function ExpenseForm({ campaignId, clock, onDone }: { campaignId: string; clock: string; onDone: () => void }) {
  const { busy, run } = useSubmit();
  const [on, setOn] = useState(clock);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const amt = rupees(amount);
  const valid = amt != null && amt > 0 && /^\d{4}-\d{2}-\d{2}$/.test(on);
  const submit = async () => {
    if (!valid) return;
    const ok = await run(() => api("/api/expenses", { body: { sponsor_campaign_id: campaignId, spent_on: on, amount_inr: amt, category: category.trim() || null, note: note.trim() || null } }), "Expense logged.");
    if (ok) onDone();
  };
  return (
    <FormPanel title="Log an expense" onSubmit={submit}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Spent on" hint={on > clock ? "After the selected day: not counted until the clock passes it." : undefined}>
          <Input type="date" value={on} onChange={(e) => setOn(e.target.value)} required />
        </Field>
        <Field label="Amount in rupees" hint={amt ? inrFull(amt) : undefined}>
          <Input autoFocus inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="4500" />
        </Field>
        <Field label="Category">
          <Input list="expense-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Tools" maxLength={60} />
          <datalist id="expense-categories">
            {["Tools", "Travel", "Hospitality", "Design and print", "Data", "Other"].map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label="What it was for">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Email sequencing tool, month 3" maxLength={300} />
      </Field>
      <FormActions busy={busy} submit="Log expense" onCancel={onDone} disabled={!valid} />
    </FormPanel>
  );
}

// ---------- Decisions ----------

const DECISIONS = [
  { value: "scale", label: "Scale", says: "Put more volume here first.", status: "scaling" },
  { value: "change", label: "Change", says: "Keep it running, but change the approach.", status: "changing" },
  { value: "stop", label: "Stop", says: "End it and move the hours elsewhere.", status: "stopped" },
  { value: "hold", label: "Hold", says: "Keep it running at the current level.", status: "active" },
] as const;
type DecisionValue = (typeof DECISIONS)[number]["value"];
const RULE_TO_DECISION: Record<string, DecisionValue> = { SCALE: "scale", CHANGE: "change", STOP: "stop", HOLD: "hold", WATCH: "hold" };

function Decisions({ c, decisions, clock }: { c: Campaign; decisions: Decision[]; clock: string }) {
  const [asOf] = useAsOf();
  const { busy, run } = useSubmit();
  const ruleSays = RULE_TO_DECISION[c.verdict.code] ?? "hold";
  const [verdict, setVerdict] = useState<DecisionValue>(ruleSays);
  const [rationale, setRationale] = useState("");
  const picked = DECISIONS.find((d) => d.value === verdict)!;
  const valid = rationale.trim().length >= 3;
  const submit = async () => {
    if (!valid) return;
    const ok = await run(
      () =>
        api("/api/decisions", {
          body: {
            subject_type: "campaign",
            subject_id: c.sponsor_campaign_id,
            verdict,
            rationale: rationale.trim(),
            as_of: asOf ?? clock,
            evidence: {
              rule_verdict: c.verdict.code,
              rule_reason: c.verdict.reason,
              brands_touched: c.brands_touched,
              attempts: c.attempts,
              brands_met: c.brands_met,
              opportunities: c.opportunities,
              proposals: c.proposals,
              signed: c.confirmed,
              signed_value_inr: c.confirmed_value_inr,
              open_pipeline_value_inr: c.open_pipeline_value_inr,
              modelled_hours: c.hours,
              spend_inr: c.spend_inr,
            },
          },
        }),
      `Decision recorded: ${picked.label.toLowerCase()} ${c.campaign_name}.`,
    );
    if (ok) setRationale("");
  };
  return (
    <>
      <Section title="Record a decision" hint={`The rules say ${c.verdict.code} as of ${fmtDate(clock)}. The decision is yours, and it is logged with the numbers on screen.`}>
        <FormPanel onSubmit={submit}>
          <div role="group" aria-label="Decision" className="grid grid-cols-4 gap-2">
            {DECISIONS.map((d) => (
              <button
                key={d.value}
                type="button"
                aria-pressed={verdict === d.value}
                onClick={() => setVerdict(d.value)}
                className={clsx("h-10 rounded-xl text-[14px] font-medium transition-colors", verdict === d.value ? "bg-ink text-white" : "bg-paper text-ink-soft hover:text-ink")}
              >
                {d.label}
              </button>
            ))}
          </div>
          <p className="text-[13px] leading-snug text-deep">Sets the campaign status to {picked.status}.</p>
          <Field label="Rationale">
            <Textarea value={rationale} onChange={(e) => setRationale(e.target.value)} placeholder="What the numbers show, and what changes as a result" maxLength={2000} />
          </Field>
          <FormActions busy={busy} submit="Record decision" disabled={!valid} />
        </FormPanel>
      </Section>

      <Section title="Decision history" count={decisions.length}>
        {decisions.length === 0 ? (
          <Blank>No decision recorded yet.</Blank>
        ) : (
          <ul className="space-y-3">
            {decisions.map((d) => (
              <li key={d.id} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <VerdictChip code={d.verdict.toUpperCase()} />
                  <span className="text-[13px] text-ink-soft">
                    {d.decided_by ?? "Team"}, {fmtDateTime(d.decided_at)}
                  </span>
                  {d.as_of && <span className="text-[13px] text-mute">on data as of {fmtDate(d.as_of)}</span>}
                </div>
                {d.rationale && <p className="mt-2 text-[14px] leading-snug">{d.rationale}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

// ---------- Settings ----------

const STATUSES = ["active", "scaling", "changing", "paused", "stopped"];

function Settings({ c }: { c: Campaign }) {
  const { data, error } = useApi<{ rows: CampaignMeta[] }>("/api/data/sponsor_campaigns");
  if (!data && !error) return <Loading label="Loading settings" />;
  const meta = data?.rows.find((r) => r.sponsor_campaign_id === c.sponsor_campaign_id) ?? null;
  return <SettingsForm c={c} meta={meta} />;
}

function SettingsForm({ c, meta }: { c: Campaign; meta: CampaignMeta | null }) {
  const { data: team } = useTeam();
  const href = useHref();
  const { busy, run } = useSubmit();
  const [status, setStatus] = useState(c.status);
  const [owner, setOwner] = useState(c.owner_id ?? "");
  const [budget, setBudget] = useState(String(c.budget_inr ?? 0));
  const [hours, setHours] = useState(String(Number(c.weekly_hours ?? 0)));
  const [notes, setNotes] = useState(meta?.notes ?? "");

  const b = rupees(budget);
  const h = hours.trim() === "" ? NaN : Number(hours);
  const hoursOk = Number.isFinite(h) && h >= 0 && h <= 200;
  const change: Record<string, unknown> = {};
  if (status !== c.status) change.status = status;
  if (owner && owner !== (c.owner_id ?? "")) change.owner_id = owner;
  if (b != null && b !== c.budget_inr) change.budget_inr = b;
  if (hoursOk && h !== Number(c.weekly_hours ?? 0)) change.weekly_hours = h;
  if (notes.trim() !== (meta?.notes ?? "").trim()) change.notes = notes.trim() || null;
  const dirty = Object.keys(change).length > 0;
  const valid = b != null && hoursOk;

  const submit = () => {
    if (!dirty || !valid) return;
    run(() => api(`/api/campaigns/${c.sponsor_campaign_id}`, { method: "PATCH", body: change }), "Campaign settings saved.");
  };

  return (
    <>
      <Section title="Edit settings" hint="Status, owner, budget and hours are managed here. They are not part of the source workbook. Recording a decision also sets the status.">
        <FormPanel onSubmit={submit}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Status">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {title(s)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Owner">
              <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
                {!c.owner_id && <option value="">No owner</option>}
                {(team?.team ?? (c.owner_id ? [{ owner_id: c.owner_id, owner_name: c.owner_name ?? c.owner_id }] : [])).map((m) => (
                  <option key={m.owner_id} value={m.owner_id}>
                    {m.owner_name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Budget in rupees" hint={b == null ? "Enter a whole number of rupees." : inrFull(b)}>
              <Input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} />
            </Field>
            <Field label="Hours a week" hint={hoursOk ? undefined : "Enter a number from 0 to 200."}>
              <Input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What the team has agreed about this campaign" maxLength={2000} />
          </Field>
          <FormActions busy={busy} submit="Save settings" disabled={!dirty || !valid} />
        </FormPanel>
      </Section>

      <Disclosure label="Campaign brief" className="mt-7">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Fact label="Objective">{meta?.objective || "Not recorded"}</Fact>
          <Fact label="Audience">{meta?.audience || "Not recorded"}</Fact>
          <Fact label="Planned window">{meta?.planned_start_at ? `${fmtDate(meta.planned_start_at)} to ${fmtDate(meta.planned_end_at)}` : "Not recorded"}</Fact>
          <Fact label="Activity recorded">{c.first_activity_at ? `${fmtDate(c.first_activity_at)} to ${fmtDate(c.last_activity_at)}` : "None yet"}</Fact>
          <Fact label="Channel">{channelLabel(c.channel)}</Fact>
          <Fact label="Campaign ID">{c.sponsor_campaign_id}</Fact>
        </dl>
        <Link href={href("/data")} className="mt-4 inline-flex items-center gap-1 text-[13.5px] font-medium hover:underline">
          See the row on the Data page <ArrowRight size={14} />
        </Link>
      </Disclosure>
    </>
  );
}
