"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ListPlus, Sparkles, X } from "lucide-react";
import { FunnelChart, ProjectionChart, TrendChart } from "@/components/charts";
import { Button, Card, CardHead, Disclosure, ErrorNote, Loading, Page, Prov, Stat, Tabs, VerdictChip } from "@/components/ui";
import { act, api, useAnalyst, useApi, useAsOf, useHref } from "@/lib/client";
import { addDays, fmtDate, inr, pct } from "@/lib/format";
import type { SeriesPoint } from "@/lib/metrics";
import type { Backtest, Insight, Snapshot } from "@/lib/snapshot";

/** One quiet line of orientation for a first visit. */
function StartHere({ eventDay }: { eventDay: string }) {
  const [show, setShow] = useState(false);
  const [, setAsOf] = useAsOf();
  const { ask } = useAnalyst();
  const href = useHref();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(localStorage.getItem("soundcheck.tour") !== "done");
  }, []);
  if (!show) return null;
  const link = "font-medium text-ink underline decoration-fog underline-offset-4 hover:decoration-ink";
  return (
    <div className="mb-6 flex items-center gap-x-5 gap-y-1 rounded-full bg-wash px-5 py-2.5 text-[13.5px] text-ink-soft">
      <span className="text-mute">Try:</span>
      <button className={link} onClick={() => setAsOf(addDays(eventDay, -42))}>stand six weeks before the festival</button>
      <button className={link} onClick={() => ask("Why did we fall short of the signed-partnerships goal, and what would have closed the gap?")}>ask why the goal was missed</button>
      <Link className={link} href={href("/pipeline")}>move a deal</Link>
      <button aria-label="Dismiss" className="ml-auto rounded-full p-1 text-mute hover:text-ink" onClick={() => { localStorage.setItem("soundcheck.tour", "done"); setShow(false); }}><X size={15} /></button>
    </div>
  );
}

function InsightRow({ i, onTask, onAsk }: { i: Insight; onTask: () => void; onAsk: () => void }) {
  return (
    <div className="py-5">
      <div className="flex items-start gap-4">
        <span className={`mt-[9px] h-2 w-2 shrink-0 rounded-full ${i.tone === "risk" ? "bg-signal" : i.tone === "opportunity" ? "bg-go" : "bg-fog"}`} />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[18px] font-extrabold leading-snug">{i.title}</h3>
          <Disclosure label="Evidence" className="mt-1.5">
            <p className="text-[14px] leading-snug text-ink-soft">{i.detail}</p>
            <dl className="mt-2 space-y-1">
              {i.evidence.map((e) => (
                <div key={e.label} className="flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-mute">{e.label}</dt>
                  <dd className="tnum text-right font-medium">{e.value}</dd>
                </div>
              ))}
            </dl>
            {i.caveat && <p className="mt-2 text-[13px] leading-snug text-mute">Limit: {i.caveat}</p>}
          </Disclosure>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {i.action && (
            <Button size="sm" variant="soft" onClick={onTask} title={i.action.title}>
              <ListPlus size={14} /> Make it a task
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onAsk} aria-label="Ask the analyst about this" title="Ask the analyst about this">
            <Sparkles size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function Overview() {
  const { data: s, error } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const { data: series } = useApi<SeriesPoint[]>("/api/series");
  const { data: bt } = useApi<Backtest>("/api/backtest");
  const { ask } = useAnalyst();
  const href = useHref();
  const [allStages, setAllStages] = useState(false);
  const [allInsights, setAllInsights] = useState(false);
  const [chart, setChart] = useState<"pace" | "projection">("pace");
  if (error) return <Page title="Overview"><ErrorNote error={error} /></Page>;
  if (!s) return <Page title="Overview"><Loading label="Reading the workbook" /></Page>;

  const k = s.kpis;
  const eventDay = s.meta.event.event_starts_at.slice(0, 10);
  const p = s.projection;
  const insights = allInsights ? s.insights : s.insights.slice(0, 3);

  const createTask = (i: Insight) =>
    i.action &&
    act(
      () =>
        api("/api/tasks", {
          body: { title: i.action!.title, description: `${i.action!.description}\n\nFrom the diagnosis "${i.title}" as of ${fmtDate(s.meta.clock)}.`, priority: i.action!.priority, due_date: addDays(s.meta.clock, i.action!.due_in_days), sponsor_campaign_id: i.action!.sponsor_campaign_id ?? null, bet_id: i.action!.bet_id ?? null, source: "alert", source_note: i.id },
        }),
      "Task created. It is on the Tasks board.",
    );

  return (
    <Page kicker={s.meta.event.event_name} title={k.days_to_event > 0 ? `${k.days_to_event} days to the festival` : "The final scoreboard"}>
      <StartHere eventDay={eventDay} />

      <div className="grid grid-cols-12 gap-6">
        <Stat
          className="col-span-12 sm:col-span-6 xl:col-span-3"
          tone="signal"
          label="Cash collected"
          value={inr(s.cash.received_inr)}
          sub={s.cash.received_inr === 0 ? "No receipt recorded yet" : `of ${inr(s.cash.signed_cash_inr)} signed in cash`}
        />
        <Stat
          className="col-span-12 sm:col-span-6 xl:col-span-3"
          label="Signed"
          value={<>{k.confirmed_partnerships}<span className="text-[22px] text-mute"> / {k.confirmed_partnerships_goal ?? "?"}</span></>}
          goal={{ now: k.confirmed_partnerships, target: k.confirmed_partnerships_goal }}
          sub={`${inr(k.confirmed_value_inr)} signed`}
        />
        <Stat
          className="col-span-12 sm:col-span-6 xl:col-span-3"
          label="Qualified"
          value={<>{k.brands_qualified}<span className="text-[22px] text-mute"> / {k.qualified_brands_goal ?? "?"}</span></>}
          goal={{ now: k.brands_qualified, target: k.qualified_brands_goal }}
          sub="brands"
        />
        {p.applicable ? (
          <Stat className="col-span-12 sm:col-span-6 xl:col-span-3" tone="mist" label="Heading for" prov="model" value={p.expected_confirmed.toFixed(1)} sub={`signed by festival day, range ${p.low.toFixed(0)} to ${p.high.toFixed(0)}`} />
        ) : (
          <Stat className="col-span-12 sm:col-span-6 xl:col-span-3" tone="mist" label="Still open" value={inr(k.open_pipeline_value_inr)} sub={`${k.open_opportunities} deals not closed`} />
        )}

        <Card className="col-span-12 p-7 xl:col-span-8">
          <CardHead
            title="Prospects to cash"
            hint="Brands, attempts and opportunities are different populations, so each stage is counted in the unit shown. Hover a stage for its definition."
            right={<button className="text-[13px] text-mute hover:text-ink" onClick={() => setAllStages((v) => !v)}>{allStages ? "Main stages" : "All stages"}</button>}
          />
          <FunnelChart steps={allStages ? s.funnel : s.funnel.filter((f) => f.headline)} />
        </Card>

        <Card tone="mist" className="col-span-12 p-7 xl:col-span-4">
          <CardHead title="Where deals come from" hint="Brands grouped by the channel of their first touch. An association, not proof the channel caused the outcome." />
          <div className="space-y-6">
            {s.groups.map((g) => (
              <div key={g.key}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[14.5px] font-medium">{g.label}</span>
                  <span className="tnum font-display text-[30px] font-extrabold leading-none">{g.signed}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper">
                  <div className={`h-full rounded-full ${g.signed > 0 ? "bg-ink" : "bg-signal"}`} style={{ width: `${Math.max(g.signed > 0 ? 2 : 0, g.brands ? (g.signed / g.brands) * 100 : 0)}%` }} />
                </div>
                <div className="mt-1.5 text-[13px] text-deep/70">signed, of {g.brands} brands and {g.attempts} attempts</div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="col-span-12 p-7">
          <CardHead
            title={chart === "pace" ? "Pace against the goal" : p.applicable ? "Where this is heading" : "What the projection said each week"}
            hint={chart === "pace" ? "Goals are versioned: a later revision never rewrites an earlier day." : p.method}
            right={<><Prov kind={chart === "pace" ? "source" : "model"} /><Tabs value={chart} onChange={setChart} options={[{ value: "pace", label: "Pace" }, { value: "projection", label: "Projection" }]} /></>}
          />
          {chart === "pace" ? (series ? <TrendChart series={series} clock={s.meta.clock} eventDay={eventDay} height={260} /> : <Loading />) : bt ? <ProjectionChart bt={bt} clock={s.meta.clock} height={260} /> : <Loading label="Replaying the campaign" />}
        </Card>

        <div className="col-span-12 mt-6 xl:col-span-8">
          <div className="flex items-end justify-between">
            <h2 className="font-display text-[26px] font-extrabold leading-tight">What needs attention</h2>
            <Button variant="ink" size="sm" onClick={() => ask("Given everything as of the selected date, what are the three highest-impact things the team should do this week? Back each with numbers and propose them as tasks.")}>
              <Sparkles size={14} /> Plan my week
            </Button>
          </div>
          <div className="mt-2 divide-y divide-line border-y border-line">
            {insights.map((i) => (
              <InsightRow key={i.id} i={i} onTask={() => createTask(i)} onAsk={() => ask(`Dig into this finding as of the selected date and tell me what to do about it: "${i.title}"`)} />
            ))}
          </div>
          {s.insights.length > 3 && (
            <button className="mt-3 text-[13.5px] font-medium text-ink-soft hover:text-ink" onClick={() => setAllInsights((v) => !v)}>
              {allInsights ? "Show fewer" : `Show ${s.insights.length - 3} more`}
            </button>
          )}
        </div>

        <div className="col-span-12 mt-6 xl:col-span-4">
          <div className="flex items-end justify-between">
            <h2 className="font-display text-[26px] font-extrabold leading-tight">Verdicts</h2>
            <Link href={href("/campaigns")} className="flex items-center gap-1 text-[13.5px] font-medium text-ink-soft hover:text-ink">Campaigns <ArrowRight size={14} /></Link>
          </div>
          <div className="mt-2 divide-y divide-line border-y border-line">
            {s.campaigns.map((c) => (
              <div key={c.sponsor_campaign_id} title={c.verdict.reason} className="flex items-center justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <div className="truncate text-[14.5px] font-medium">{c.campaign_name}</div>
                  <div className="tnum text-[12.5px] text-mute">{c.confirmed} signed · {pct(c.sign_rate)} of {c.brands_touched} brands</div>
                </div>
                <VerdictChip code={c.verdict.code} className="w-[72px] shrink-0 justify-center" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Page>
  );
}
