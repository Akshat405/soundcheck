"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { SortTh, channelLabel, nextSort, sortRows, type SortState } from "@/components/pipeline/shared";
import { Button, Card, CardHead, Meter, Prov, Td, VerdictChip } from "@/components/ui";
import { inr, num, pct } from "@/lib/format";
import type { Campaign, Kpis } from "@/lib/metrics";

type Key = "name" | "verdict" | "brands" | "attempts" | "reply" | "met" | "qualified" | "opps" | "proposals" | "signed" | "value" | "open" | "hours" | "vph" | "budget";

const VERDICT_RANK: Record<string, number> = { SCALE: 0, HOLD: 1, WATCH: 2, CHANGE: 3, STOP: 4 };

const GET: Record<Key, (c: Campaign) => number | string | null> = {
  name: (c) => c.campaign_name.toLowerCase(),
  verdict: (c) => VERDICT_RANK[c.verdict.code] ?? 9,
  brands: (c) => c.brands_touched,
  attempts: (c) => c.attempts,
  reply: (c) => c.reply_rate,
  met: (c) => c.brands_met,
  qualified: (c) => c.brands_qualified,
  opps: (c) => c.opportunities,
  proposals: (c) => c.proposals,
  signed: (c) => c.confirmed,
  value: (c) => c.confirmed_value_inr,
  open: (c) => c.open_pipeline_value_inr,
  hours: (c) => c.hours,
  vph: (c) => c.value_per_hour,
  budget: (c) => c.budget_used,
};

const HINT = {
  brands: "Distinct brands with at least one attempt recorded against this campaign.",
  met: "Brands with a meeting held.",
  signed: "Opportunities at partner confirmed on the selected date, by originating campaign.",
  value: "Confirmed value of signed deals. A reported amount, not cash received.",
  open: "Proposed value of deals still open.",
};

const stalledNote = (c: Campaign) => (c.open_opportunities === 0 ? "No open deal" : `${c.stalled_open} of ${c.open_opportunities} open deals stalled`);

function Name({ c }: { c: Campaign }) {
  return (
    <>
      <button type="button" className="text-left text-[14.5px] font-semibold leading-snug underline-offset-2 group-hover:underline">
        {c.campaign_name}
      </button>
      <div className="text-[12.5px] text-mute">{channelLabel(c.channel)}</div>
    </>
  );
}

export function Scoreboard({ campaigns, kpis, onOpen }: { campaigns: Campaign[]; kpis: Kpis; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<SortState<Key>>({ key: "value", dir: "desc" });
  const [all, setAll] = useState(false);
  const rows = useMemo(() => sortRows(campaigns, sort, GET), [campaigns, sort]);
  const by = (k: Key) => setSort((s) => nextSort(s, k, k === "name" ? "asc" : "desc"));
  const h = { sort, onSort: by };

  return (
    <Card className="col-span-12 overflow-hidden">
      <div className="px-7 pt-7">
        <CardHead
          title="Scoreboard"
          hint="Outreach counts use the campaign recorded on each interaction, qualified uses the brand's latest qualification record, and opportunities and signed use the originating campaign. These are recorded associations, not proof of cause."
          right={
            <Button size="sm" variant={all ? "ink" : "ghost"} aria-pressed={all} onClick={() => setAll((a) => !a)}>
              All columns
            </Button>
          }
        />
      </div>
      {all ? (
        <Wide rows={rows} campaigns={campaigns} kpis={kpis} onOpen={onOpen} h={h} />
      ) : (
        <div className="scroll-thin overflow-x-auto pb-3">
        <table className="w-full min-w-[720px] border-separate border-spacing-0">
          <thead>
            <tr>
              <SortTh k="name" {...h} className="pl-7">Campaign</SortTh>
              <SortTh k="verdict" {...h} hint="From the rule set on the Playbook page, evaluated on the selected date.">Verdict</SortTh>
              <SortTh k="brands" {...h} right hint={HINT.brands}>Brands</SortTh>
              <SortTh k="met" {...h} right hint={HINT.met}>Meetings</SortTh>
              <SortTh k="signed" {...h} right hint={HINT.signed}>Signed</SortTh>
              <SortTh k="value" {...h} right hint={HINT.value}>Signed value</SortTh>
              <SortTh k="open" {...h} right className="pr-7" hint={HINT.open}>Open pipeline</SortTh>
            </tr>
          </thead>
          <tbody className="[&_tr:last-child_td]:border-b-0">
            {rows.map((c) => (
              <tr key={c.sponsor_campaign_id} onClick={() => onOpen(c.sponsor_campaign_id)} className="group cursor-pointer transition-colors hover:bg-wash">
                <Td className="py-3.5 pl-7">
                  <Name c={c} />
                </Td>
                <Td>
                  <VerdictChip code={c.verdict.code} className="w-[74px] justify-center" />
                </Td>
                <Td right>{c.brands_touched}</Td>
                <Td right title={`${pct(c.meeting_rate)} of brands touched`}>
                  {c.brands_met}
                </Td>
                <Td right className={clsx("font-semibold", c.confirmed === 0 && c.proposals > 0 && "text-signal")}>
                  {c.confirmed}
                </Td>
                <Td right className="font-semibold">
                  {inr(c.confirmed_value_inr)}
                </Td>
                <Td right className="pr-7" title={stalledNote(c)}>
                  {inr(c.open_pipeline_value_inr)}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </Card>
  );
}

// ---------- Every column: the wide table, scrolled sideways ----------

function Fig({ v, sub, tone }: { v: React.ReactNode; sub?: React.ReactNode; tone?: "signal" }) {
  return (
    <>
      <div className={clsx("whitespace-nowrap font-semibold", tone === "signal" && "text-signal")}>{v}</div>
      {sub && <div className="whitespace-nowrap text-[12.5px] text-mute">{sub}</div>}
    </>
  );
}

function Budget({ spend, budget }: { spend: number; budget: number }) {
  if (budget <= 0) return <Fig v={inr(spend)} sub="no budget set" />;
  const used = spend / budget;
  return (
    <div className="ml-auto w-[120px]">
      <div className="whitespace-nowrap font-semibold">
        {inr(spend)} <span className="font-normal text-mute">of {inr(budget)}</span>
      </div>
      <div className="mt-1.5" title={`${pct(used)} of budget`}>
        <Meter value={spend} max={budget} tone={used > 1 ? "signal" : "ink"} />
      </div>
    </div>
  );
}

const STICKY = "sticky left-0 z-10 border-r border-r-line bg-paper pl-7";

function Wide({ rows, campaigns, kpis, onOpen, h }: { rows: Campaign[]; campaigns: Campaign[]; kpis: Kpis; onOpen: (id: string) => void; h: { sort: SortState<Key>; onSort: (k: Key) => void } }) {
  const sum = (f: (c: Campaign) => number) => campaigns.reduce((a, c) => a + f(c), 0);
  const hours = sum((c) => c.hours);
  const stalled = sum((c) => c.stalled_open);
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[1500px] border-separate border-spacing-0">
        <thead>
          <tr>
            <SortTh k="name" {...h} className={clsx(STICKY, "min-w-[232px] align-bottom")}>Campaign</SortTh>
            <SortTh k="verdict" {...h} className="align-bottom" hint="From the rule set on the Playbook page, evaluated on the selected date.">Verdict</SortTh>
            <SortTh k="brands" {...h} right className="align-bottom" hint={HINT.brands}>Brands<br />touched</SortTh>
            <SortTh k="attempts" {...h} right className="align-bottom" hint="Outreach sends, introductions and inbound requests. Repeat outreach to a brand is a new attempt, not a new brand.">Attempts</SortTh>
            <SortTh k="reply" {...h} right className="align-bottom" hint="Attempts that got a reply, divided by attempts.">Reply<br />rate</SortTh>
            <SortTh k="met" {...h} right className="align-bottom" hint="Brands with a meeting held, and that count as a share of brands touched.">Meetings</SortTh>
            <SortTh k="qualified" {...h} right className="align-bottom" hint="Brands whose latest qualification record is qualified and names this campaign.">Qualified</SortTh>
            <SortTh k="opps" {...h} right className="align-bottom" hint="Opportunities whose originating campaign is this one.">Opportunities</SortTh>
            <SortTh k="proposals" {...h} right className="align-bottom" hint="Opportunities that have reached proposal sent or a later stage.">Proposals</SortTh>
            <SortTh k="signed" {...h} right className="align-bottom" hint={HINT.signed}>Signed</SortTh>
            <SortTh k="value" {...h} right className="align-bottom" hint={HINT.value}>Signed<br />value</SortTh>
            <SortTh k="open" {...h} right className="align-bottom" hint="Proposed value of deals still open, and how many have sat in one stage past the stall rule.">Open<br />pipeline</SortTh>
            <SortTh k="hours" {...h} right className="align-bottom" hint="Modelled, not logged: activity counts multiplied by the effort assumptions on the Playbook page.">
              <Prov kind="model" /><br />Hours
            </SortTh>
            <SortTh k="vph" {...h} right className="align-bottom" hint="Signed value divided by modelled hours.">Value<br />per hour</SortTh>
            <SortTh k="budget" {...h} right className="pr-7 align-bottom" hint="Logged spend up to the selected date against the budget set for the campaign. Seeded spend rows are demo entries.">
              <Prov kind="demo" /><br />Budget used
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.sponsor_campaign_id} onClick={() => onOpen(c.sponsor_campaign_id)} className="group cursor-pointer transition-colors hover:bg-wash">
              <Td className={clsx(STICKY, "py-3.5 transition-colors group-hover:bg-wash")}>
                <Name c={c} />
              </Td>
              <Td>
                <VerdictChip code={c.verdict.code} className="w-[74px] justify-center" />
              </Td>
              <Td right>
                <Fig v={c.brands_touched} />
              </Td>
              <Td right>
                <Fig v={c.attempts} />
              </Td>
              <Td right>
                <Fig v={pct(c.reply_rate)} />
              </Td>
              <Td right>
                <Fig v={c.brands_met} sub={`${pct(c.meeting_rate)} of brands`} />
              </Td>
              <Td right>
                <Fig v={c.brands_qualified} />
              </Td>
              <Td right>
                <Fig v={c.opportunities} />
              </Td>
              <Td right>
                <Fig v={c.proposals} />
              </Td>
              <Td right>
                <Fig v={c.confirmed} tone={c.confirmed === 0 && c.proposals > 0 ? "signal" : undefined} />
              </Td>
              <Td right>
                <Fig v={inr(c.confirmed_value_inr)} sub={c.confirmed_in_kind_value_inr > 0 ? `${inr(c.confirmed_in_kind_value_inr)} in-kind` : undefined} />
              </Td>
              <Td right>
                <Fig v={inr(c.open_pipeline_value_inr)} sub={c.stalled_open > 0 ? <span className="font-medium text-signal">{c.stalled_open} stalled</span> : undefined} />
              </Td>
              <Td right>
                <Fig v={`${num(c.hours)} h`} />
              </Td>
              <Td right>
                <Fig v={c.value_per_hour == null ? "n/a" : inr(c.value_per_hour)} />
              </Td>
              <Td right className="pr-7">
                <Budget spend={c.spend_inr} budget={c.budget_inr} />
              </Td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-wash">
            <td className={clsx(STICKY, "!bg-wash py-3.5 pr-3")} title="Each brand is counted once, so this row is not the sum of the rows above.">
              <div className="font-display text-[15px] font-extrabold">All campaigns</div>
            </td>
            <td />
            <Foot v={kpis.brands_touched} />
            <Foot v={kpis.attempts} />
            <Foot v={pct(kpis.attempts ? kpis.attempts_replied / kpis.attempts : null)} />
            <Foot v={kpis.brands_met} />
            <Foot v={kpis.brands_qualified} />
            <Foot v={kpis.opportunities} />
            <Foot v={kpis.proposals} />
            <Foot v={kpis.confirmed_partnerships} />
            <Foot v={inr(kpis.confirmed_value_inr)} />
            <Foot v={inr(kpis.open_pipeline_value_inr)} title={kpis.open_opportunities ? `${stalled} of ${kpis.open_opportunities} open deals stalled` : "No open deal"} />
            <Foot v={`${num(hours)} h`} />
            <Foot v={hours > 0 ? inr(kpis.confirmed_value_inr / hours) : "n/a"} />
            <Foot className="pr-7" v={`${inr(sum((c) => c.spend_inr))} of ${inr(sum((c) => c.budget_inr))}`} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Foot({ v, className, title }: { v: React.ReactNode; className?: string; title?: string }) {
  return (
    <td title={title} className={clsx("tnum whitespace-nowrap px-3 py-3.5 text-right align-middle text-[14px] font-semibold", className)}>
      {v}
    </td>
  );
}
