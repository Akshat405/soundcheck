"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { Button, Empty, Select, Tabs } from "@/components/ui";
import { fmtDate, inr } from "@/lib/format";
import type { Opportunity } from "@/lib/metrics";
import { isOpenStage, isWarmChannel, stageLabel } from "./shared";

type Warmth = "all" | "warm" | "cold";

const COLUMNS: { key: string; label: string; full: string; tone: string; has: (stage: string | null) => boolean }[] = [
  { key: "prospecting", label: "Prospecting", full: "Prospecting, proposed value", tone: "bg-wash", has: (s) => s == null || s === "prospecting" },
  { key: "contacted", label: "Contacted", full: "Contacted, proposed value", tone: "bg-wash", has: (s) => s === "contacted" },
  { key: "proposal_sent", label: "Proposal sent", full: "Proposal sent, proposed value", tone: "bg-wash", has: (s) => s === "proposal_sent" },
  { key: "negotiating", label: "Negotiating", full: "Negotiating, proposed value", tone: "bg-wash", has: (s) => s === "negotiating" },
  { key: "partner_confirmed", label: "Signed", full: "Signed (partner confirmed), confirmed value. A reported amount, not cash received.", tone: "bg-mist", has: (s) => s === "partner_confirmed" },
  { key: "closed", label: "Closed, no deal", full: "Closed without a deal (lost or withdrawn), value that had been proposed", tone: "bg-wash", has: (s) => s === "lost" || s === "withdrawn" },
];

const dealValue = (o: Opportunity) => (o.stage === "partner_confirmed" ? (o.confirmed_value_inr ?? 0) : (o.proposed_value_inr ?? 0));
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function Board({ opps, stallDays, clock, onOpen }: { opps: Opportunity[]; stallDays: number; clock: string; onOpen: (id: string) => void }) {
  const [campaign, setCampaign] = useState("");
  const [owner, setOwner] = useState("");
  const [warmth, setWarmth] = useState<Warmth>("all");
  const [stalledOnly, setStalledOnly] = useState(false);

  const isStalled = (o: Opportunity) => o.stage != null && isOpenStage(o.stage) && (o.days_in_stage ?? 0) > stallDays;

  const campaigns = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of opps) if (o.sponsor_campaign_id) m.set(o.sponsor_campaign_id, o.originating_campaign_name ?? o.sponsor_campaign_id);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [opps]);
  const owners = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of opps) if (o.owner_id) m.set(o.owner_id, o.owner_name ?? o.owner_id);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [opps]);

  const shown = opps.filter(
    (o) =>
      (!campaign || o.sponsor_campaign_id === campaign) &&
      (!owner || o.owner_id === owner) &&
      (warmth === "all" || (warmth === "warm") === isWarmChannel(o.channel)) &&
      (!stalledOnly || isStalled(o)),
  );
  const filtered = !!campaign || !!owner || warmth !== "all" || stalledOnly;
  const clear = () => {
    setCampaign("");
    setOwner("");
    setWarmth("all");
    setStalledOnly(false);
  };
  const sum = (xs: Opportunity[]) => xs.reduce((a, o) => a + dealValue(o), 0);

  if (opps.length === 0) {
    return <Empty title="No opportunity on this date">Nothing had been created by {fmtDate(clock)}.</Empty>;
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Select aria-label="Originating campaign" className="!w-[230px]" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
          <option value="">All campaigns</option>
          {campaigns.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <Select aria-label="Owner" className="!w-[170px]" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">All owners</option>
          {owners.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <div title="Warm: the originating campaign is an introduction or an inbound request. Cold: email or LinkedIn outreach.">
          <Tabs<Warmth>
            value={warmth}
            onChange={setWarmth}
            options={[
              { value: "all", label: "All" },
              { value: "warm", label: "Warm" },
              { value: "cold", label: "Cold" },
            ]}
          />
        </div>
        <button
          type="button"
          aria-pressed={stalledOnly}
          onClick={() => setStalledOnly((v) => !v)}
          title={`Open deals in one stage for more than ${stallDays} days. The threshold is a rule on the Playbook page.`}
          className={clsx("h-10 rounded-full px-4 text-[14px] font-medium transition-colors", stalledOnly ? "bg-signal text-white" : "text-ink-soft hover:bg-wash hover:text-ink")}
        >
          Stalled only
        </button>
        {filtered && (
          <Button variant="ghost" onClick={clear}>
            Clear
          </Button>
        )}
      </div>

      {shown.length === 0 ? (
        <Empty title="No deal matches these filters">
          <Button className="mt-2" onClick={clear}>
            Clear filters
          </Button>
        </Empty>
      ) : (
        <div className="scroll-thin overflow-x-auto pb-2">
          <div className="grid grid-flow-col auto-cols-[minmax(178px,1fr)] gap-3">
            {COLUMNS.map((col) => {
              const cards = shown
                .filter((o) => col.has(o.stage))
                .sort((a, b) => (col.key === "partner_confirmed" || col.key === "closed" ? (b.stage_since ?? "").localeCompare(a.stage_since ?? "") : (b.days_in_stage ?? 0) - (a.days_in_stage ?? 0)));
              return (
                <section key={col.key} aria-label={`${col.label}: ${cards.length} deals`} className={clsx("flex min-w-0 flex-col rounded-card", col.tone)}>
                  <header className="px-4 pb-3 pt-4" title={col.full}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-display text-[16px] font-extrabold leading-tight">{col.label}</h3>
                      <span className="tnum text-[14px] font-semibold text-mute">{cards.length}</span>
                    </div>
                    <div className="tnum mt-0.5 text-[13px] text-ink-soft">{inr(sum(cards))}</div>
                  </header>
                  <div className="scroll-thin max-h-[max(420px,calc(100vh_-_300px))] flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                    {cards.map((o) => (
                      <DealCard key={o.opportunity_id} o={o} stalled={isStalled(o)} stallDays={stallDays} onOpen={onOpen} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Two lines: who and how much, then where it came from and how long it has waited. */
function DealCard({ o, stalled, stallDays, onOpen }: { o: Opportunity; stalled: boolean; stallDays: number; onOpen: (id: string) => void }) {
  const closed = o.stage === "lost" || o.stage === "withdrawn";
  const signed = o.stage === "partner_confirmed";
  const since = o.stage_since ? fmtDate(o.stage_since, true) : "";
  const inStage = o.days_in_stage ?? 0;
  return (
    <button type="button" onClick={() => onOpen(o.opportunity_id)} className="block w-full rounded-2xl border border-line bg-paper px-3 py-2.5 text-left transition-colors hover:border-ink">
      <div className="flex items-baseline justify-between gap-2">
        <span className={clsx("min-w-0 text-[14px] font-semibold leading-snug", closed && "text-ink-soft")}>{o.brand_name}</span>
        <span className={clsx("tnum shrink-0 text-[14px] font-semibold", closed && "text-mute")}>{inr(dealValue(o))}</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2 text-[12.5px] leading-snug text-mute">
        <span className="min-w-0 truncate" title={o.originating_campaign_name ?? undefined}>
          {o.support_type === "in_kind" && "In-kind · "}
          {o.originating_campaign_name ?? "No campaign"}
        </span>
        {o.stage == null ? null : signed ? (
          <span className="tnum shrink-0" title={`Signed on ${fmtDate(o.stage_since)}`}>
            {since}
          </span>
        ) : closed ? (
          <span className="tnum shrink-0" title={`${stageLabel(o.stage)} on ${fmtDate(o.stage_since)}`}>
            {stageLabel(o.stage).toLowerCase()}
          </span>
        ) : (
          <span className={clsx("tnum shrink-0", stalled && "font-semibold text-signal")} title={stalled ? `${days(inStage)} in this stage. Stalled: more than ${stallDays}.` : `${days(inStage)} in this stage`}>
            {days(inStage)}
          </span>
        )}
      </div>
    </button>
  );
}
