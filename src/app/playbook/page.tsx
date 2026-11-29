"use client";

import clsx from "clsx";
import { useState } from "react";
import { ChevronDown, ListPlus, Sparkles } from "lucide-react";
import { ThresholdTrack, VerdictTimeline } from "@/components/charts";
import { Button, Card, CardHead, Disclosure, ErrorNote, Loading, Page, Prov, Tabs, VerdictChip } from "@/components/ui";
import { act, api, useAnalyst, useApi } from "@/lib/client";
import { addDays, fmtDate, fmtDateTime, inr, pct } from "@/lib/format";
import type { Backtest, Bet, Snapshot } from "@/lib/snapshot";

const DECISION: Record<string, { label: string; cls: string }> = {
  double_down: { label: "Double down", cls: "bg-signal text-white" },
  fund: { label: "Fund", cls: "bg-ink text-white" },
  test: { label: "Test small", cls: "bg-fog text-deep" },
  park: { label: "Park", cls: "bg-wash text-ink-soft ring-1 ring-inset ring-line" },
  reject: { label: "Reject", cls: "bg-wash text-mute line-through ring-1 ring-inset ring-line" },
};

const NOT_FUNDING = [
  { name: "Cold email at volume", why: "Stopped by rule. It took most of the attempts and produced no signed deal." },
  { name: "In-kind deals beyond real costs", why: "The goal is cash. In-kind counts only where it replaces a cost we would otherwise pay." },
  { name: "A title sponsor chased cold", why: "A deal several times our largest needs a warm path. Stretch case only, through introductions." },
  { name: "A multi-festival sponsor bundle", why: "Coordination across festivals takes longer than the runway." },
];

interface Assumption { key: string; value: number; label: string; unit: string; grp: string; description: string; default_value: number }
interface Decision { id: number; decided_at: string; as_of: string | null; subject_type: string; subject_label: string; verdict: string; rationale: string; decided_by: string }

function NumberCell({ a }: { a: Assumption }) {
  const ratio = a.unit === "ratio";
  const shown = ratio ? Math.round(Number(a.value) * 1000) / 10 : Number(a.value);
  const [v, setV] = useState<string | null>(null);
  return (
    <span className="relative inline-block w-[104px]">
      <input
        aria-label={a.label}
        inputMode="decimal"
        value={v ?? String(shown)}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          if (v == null) return;
          const n = Number(v);
          setV(null);
          if (Number.isFinite(n) && n !== shown) act(() => api("/api/assumptions", { method: "PATCH", body: { [a.key]: ratio ? n / 100 : n } }), "Rule updated. Verdicts recalculated.");
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="tnum h-9 w-full rounded-xl border border-line bg-paper pl-2 pr-10 text-right text-[14.5px] font-semibold focus:border-ink focus:outline-none"
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11.5px] text-mute">{ratio ? "%" : a.unit.slice(0, 5)}</span>
    </span>
  );
}

function BetCard({ b, clock }: { b: Bet; clock: string }) {
  const [open, setOpen] = useState(false);
  const { ask } = useAnalyst();
  const fmt = (n: number) => (b.kpi_unit === "inr" ? inr(n) : pct(n));
  const d = DECISION[b.decision] ?? DECISION.fund;
  const patch = (body: Record<string, unknown>, msg: string) => act(() => api(`/api/bets/${b.bet_id}`, { method: "PATCH", body }), msg);
  return (
    <div>
      <button className="grid w-full grid-cols-[44px_1fr_auto] items-center gap-5 py-5 text-left" onClick={() => setOpen((o) => !o)}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-signal font-display text-[20px] font-extrabold text-signal">{b.rank}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-[21px] font-extrabold leading-tight">{b.name}</h3>
            <span className={clsx("inline-flex h-[22px] items-center rounded-full px-2.5 font-display text-[11px] font-extrabold uppercase tracking-[0.1em]", d.cls)}>{d.label}</span>
          </div>
          <p className="mt-0.5 truncate text-[14px] text-mute">{b.tagline}</p>
        </div>
        <div className="flex items-center gap-5">
          <div className="hidden text-right sm:block">
            <div className="tnum font-display text-[21px] font-extrabold leading-none">+{inr(b.base_inr, 1)}</div>
            <div className="tnum mt-1 text-[12.5px] text-mute">{inr(b.score, 1)} per hour</div>
          </div>
          <ChevronDown size={18} className={clsx("text-mute transition-transform", open && "rotate-180")} />
        </div>
      </button>
      {open && (
        <div className="grid grid-cols-12 gap-8 pb-7 pl-[64px]">
          <div className="col-span-12 space-y-4 lg:col-span-7">
            {[["Why", b.hypothesis], ["Evidence", b.evidence], ["Test", b.test_plan], ["Risk", b.risk]].map(([l, t]) => (
              <div key={l} className="grid grid-cols-[84px_1fr] gap-3 text-[14.5px] leading-snug">
                <div className="text-mute">{l}</div>
                <div>{t}</div>
              </div>
            ))}
            {[["Scale", b.scale_action, "text-go"], ["Change", b.change_action, "text-amber"], ["Stop", b.stop_action, "text-signal"]].map(([l, t, cls]) => (
              <div key={l} className="grid grid-cols-[84px_1fr] gap-3 text-[14.5px] leading-snug">
                <div className={clsx("font-semibold", cls)}>{l}</div>
                <div className="text-ink-soft">{t}</div>
              </div>
            ))}
          </div>
          <div className="col-span-12 space-y-4 lg:col-span-5">
            <div className="rounded-2xl bg-mist p-5">
              <div className="flex items-center justify-between text-[13.5px] font-medium text-deep">
                {b.kpi_label}
                <Prov kind={b.kpi_key === "cash_received_share" ? "app" : "source"} />
              </div>
              <ThresholdTrack value={b.kpi_value} stopAt={b.stop_at} scaleAt={b.scale_at} format={fmt} />
              <p className="mt-3 text-[13px] leading-snug text-deep/75" title={b.kpi_note}>
                {b.kpi_value == null ? "No reading yet: this starts with next edition's data." : b.status === "planned" ? `Last edition's baseline, read on ${fmtDate(clock)}.` : b.kpi_note}
              </p>
              {b.status !== "planned" && <div className="mt-2"><VerdictChip code={b.reading} /></div>}
            </div>
            <div className="text-[13.5px] text-mute">
              {b.owner_name ?? "Unassigned"} · {b.timeline} · {inr(b.budget_inr)} · {b.hours} hours · {pct(b.confidence)} confidence
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Decision" value={b.decision} onChange={(e) => patch({ decision: e.target.value }, "Decision updated.")} className="h-9 rounded-full border border-line bg-paper px-3 text-[13.5px]">
                {Object.entries(DECISION).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <select aria-label="Status" value={b.status} onChange={(e) => patch({ status: e.target.value }, "Status updated.")} className="h-9 rounded-full border border-line bg-paper px-3 text-[13.5px]">
                {["planned", "running", "scaled", "changed", "stopped"].map((s) => <option key={s}>{s}</option>)}
              </select>
              <Button size="sm" variant="soft" onClick={() => act(() => api("/api/tasks", { body: { title: `Run the first test for: ${b.name}`, description: b.test_plan, owner_id: b.owner_id, due_date: addDays(clock, 7), priority: b.rank <= 2 ? "high" : "medium", bet_id: b.bet_id } }), "Task created for this bet.")}><ListPlus size={14} /> Add test task</Button>
              <Button size="sm" variant="ghost" title="Ask the analyst to challenge this bet" onClick={() => ask(`Look at bet ${b.rank}, "${b.name}". What does the data as of the selected date say for and against it, and what is the cheapest test that would settle it?`)}><Sparkles size={14} /></Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Playbook() {
  const { data: bets, error } = useApi<Bet[]>("/api/bets", { asOf: true });
  const { data: snap } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const { data: bt } = useApi<Backtest>("/api/backtest");
  const { data: assumptions } = useApi<Assumption[]>("/api/assumptions");
  const { data: decisions } = useApi<Decision[]>("/api/decisions");
  const { ask } = useAnalyst();
  const [tab, setTab] = useState<"replay" | "rules" | "log">("replay");
  if (error) return <Page title="Playbook"><ErrorNote error={error} /></Page>;
  if (!bets || !snap) return <Page title="Playbook"><Loading label="Reading the bets" /></Page>;
  const clock = snap.meta.clock;
  const rules = (assumptions ?? []).filter((a) => a.grp === "rules");
  const stop = bt?.rules.find((r) => r.first_decisive?.code === "STOP");

  return (
    <Page
      title="Five bets, ranked"
      lede="By expected cash before the festival, per team hour, weighted by evidence."
      actions={<Button variant="ink" size="sm" onClick={() => ask("Open the playbook. If we could only fund two of the five bets, which two, and what would we lose by dropping the other three? Use the data and the model.")}><Sparkles size={14} /> Which two would you fund?</Button>}
    >
      <div className="divide-y divide-line border-y border-line">
        {bets.map((b) => <BetCard key={b.bet_id} b={b} clock={clock} />)}
      </div>

      <Disclosure label={`Not doing (${NOT_FUNDING.length})`} className="mt-5">
        <div className="grid grid-cols-1 gap-x-10 gap-y-3 md:grid-cols-2">
          {NOT_FUNDING.map((n) => (
            <div key={n.name} className="text-[14px] leading-snug">
              <span className="font-medium">{n.name}.</span> <span className="text-ink-soft">{n.why}</span>
            </div>
          ))}
        </div>
      </Disclosure>

      <Card className="mt-12 p-7">
        <CardHead
          title={tab === "replay" ? "When each verdict would have fired" : tab === "rules" ? "The rule set" : "Decision log"}
          hint={tab === "replay" ? "The same rules, run on every day of last edition using only what was known that day." : tab === "rules" ? "Applied to every campaign, in this order. Edit a number and the verdicts change everywhere." : "Decisions recorded from a campaign, a bet or the analyst."}
          right={<Tabs value={tab} onChange={setTab} options={[{ value: "replay", label: "Replay" }, { value: "rules", label: "Rules" }, { value: "log", label: "Decisions", count: decisions?.length }]} />}
        />
        {tab === "replay" && (
          <>
            {bt ? <VerdictTimeline bt={bt} clock={clock} /> : <Loading label="Replaying the campaign day by day" />}
            {stop?.first_decisive && (
              <p className="mt-6 max-w-3xl font-display text-[19px] font-extrabold leading-snug">
                {stop.campaign_name} would have been stopped on <span className="text-signal">{fmtDate(stop.first_decisive.on)}</span>, after {stop.first_decisive.attempts_then} attempts. The team sent {stop.first_decisive.attempts_final - stop.first_decisive.attempts_then} more and it never signed a deal.
              </p>
            )}
          </>
        )}
        {tab === "rules" && (!assumptions ? <Loading /> : (
          <div className="divide-y divide-line">
            {rules.map((a) => (
              <div key={a.key} className="flex items-center justify-between gap-4 py-3" title={a.description}>
                <div className="text-[14.5px]">{a.label}</div>
                <NumberCell a={a} />
              </div>
            ))}
          </div>
        ))}
        {tab === "log" && (!decisions ? <Loading /> : decisions.length === 0 ? (
          <p className="py-6 text-[14.5px] text-mute">No decision recorded yet. Record one from a campaign, or ask the analyst to propose it.</p>
        ) : (
          <div className="divide-y divide-line">
            {decisions.slice(0, 12).map((d) => (
              <div key={d.id} className="flex items-start gap-4 py-3.5">
                <VerdictChip code={d.verdict.toUpperCase()} className="mt-0.5 w-[72px] shrink-0 justify-center" />
                <div className="min-w-0">
                  <div className="text-[14.5px] font-medium">{d.subject_label}</div>
                  <p className="text-[13.5px] leading-snug text-ink-soft">{d.rationale}</p>
                  <div className="mt-0.5 text-[12.5px] text-mute">{d.decided_by} · {fmtDateTime(d.decided_at)}</div>
                </div>
              </div>
            ))}
          </div>
        ))}
      </Card>
    </Page>
  );
}
