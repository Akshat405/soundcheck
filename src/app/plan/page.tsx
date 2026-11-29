"use client";

import clsx from "clsx";
import { useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { Waterfall } from "@/components/charts";
import { Button, Card, CardHead, Disclosure, ErrorNote, Loading, Meter, Page, Prov, Tabs } from "@/components/ui";
import { act, api, useAnalyst, useApi } from "@/lib/client";
import { inr, inrFull, pct } from "@/lib/format";
import type { Plan } from "@/lib/snapshot";

interface Assumption { key: string; value: number; label: string; unit: string; grp: string; description: string; default_value: number }

function AssumptionInput({ a }: { a: Assumption }) {
  const ratio = a.unit === "ratio";
  const shown = ratio ? Math.round(Number(a.value) * 1000) / 10 : Number(a.value);
  const [v, setV] = useState<string | null>(null);
  const changed = Number(a.value) !== Number(a.default_value);
  const save = () => {
    if (v == null) return;
    const n = Number(v);
    setV(null);
    if (!Number.isFinite(n) || n === shown) return;
    act(() => api("/api/assumptions", { method: "PATCH", body: { [a.key]: ratio ? n / 100 : n } }), `${a.label} updated. The model has been recalculated.`);
  };
  return (
    <label className="grid grid-cols-[1fr_128px] items-center gap-3 py-2.5" title={a.description}>
      <span className="text-[14.5px] leading-snug">{a.label}{changed && <span className="ml-2 text-[12px] text-amber">edited</span>}</span>
      <span className="relative">
        <input
          inputMode="decimal"
          value={v ?? String(shown)}
          onChange={(e) => setV(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="tnum h-10 w-full rounded-xl border border-line bg-paper pl-3 pr-12 text-right text-[15px] font-semibold focus:border-ink focus:outline-none"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-mute">{ratio ? "%" : a.unit === "INR" ? "₹" : a.unit}</span>
      </span>
    </label>
  );
}

export default function PlanPage() {
  const { data: plan, error } = useApi<Plan>("/api/plan");
  const { data: assumptions } = useApi<Assumption[]>("/api/assumptions");
  const [which, setWhich] = useState<"base" | "stretch">("base");
  const [tab, setTab] = useState<"funnel" | "limits" | "baseline" | "inputs">("funnel");
  const { ask } = useAnalyst();
  if (error) return <Page title="Plan"><ErrorNote error={error} /></Page>;
  if (!plan) return <Page title="Plan"><Loading label="Building the target model" /></Page>;

  const b = plan.baseline;
  const p = plan[which];
  const statusQuo = p.steps[0].collected;
  const mine = (assumptions ?? []).filter((a) => a.grp === `plan_${which}`);
  const shared = (assumptions ?? []).filter((a) => a.grp === "plan");
  const capUse = p.deals / p.capacityDeals;
  const tiles: { label: string; value: string; sub: string; cls: string; subCls: string }[] = [
    { label: "Status quo", value: inr(statusQuo, 2), sub: `last edition's deals on net-${b.termsDays} terms`, cls: "bg-wash", subCls: "text-mute" },
    { label: "Floor", value: inr(plan.base.floor, 1), sub: "only bets 1 and 2 work", cls: "bg-mist", subCls: "text-deep/70" },
    { label: "Base", value: inr(plan.base.collected, 1), sub: `${plan.base.deals.toFixed(0)} deals, ${plan.base.multiple.toFixed(1)}x the status quo`, cls: "bg-signal text-white", subCls: "text-white/85" },
    { label: "Stretch", value: inr(plan.stretch.collected, 1), sub: `capped at ${plan.stretch.cap.toFixed(0)} deals`, cls: "bg-ink text-white", subCls: "text-white/75" },
  ];

  return (
    <Page
      title="How high can we aim?"
      lede="Cash in the bank before the gates open, next edition."
      actions={<Button variant="ink" size="sm" onClick={() => ask("Open the playbook and stress-test the base target for the next edition. Which two assumptions is it most sensitive to, and what does the data from last edition say about each?")}><Sparkles size={14} /> Stress-test this</Button>}
    >
      <div className="grid grid-cols-2 gap-6 xl:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={clsx("rounded-card p-6", t.cls)}>
            <div className="text-[13.5px] font-medium opacity-80">{t.label}</div>
            <div className="tnum mt-2 font-display text-[40px] font-extrabold leading-none">{t.value}</div>
            <div className={clsx("mt-2.5 text-[13px] leading-snug", t.subCls)}>{t.sub}</div>
          </div>
        ))}
      </div>

      <Card className="mt-6 p-7">
        <CardHead
          title={`How ${p.scenario.label.toLowerCase()} builds up`}
          hint="Each bar is one bet's incremental cash, in rank order. Later bets are computed on top of earlier ones."
          right={<><Prov kind="model" /><Tabs value={which} onChange={setWhich} options={[{ value: "base", label: "Base" }, { value: "stretch", label: "Stretch" }]} /></>}
        />
        <Waterfall plan={p} height={280} />
        <Disclosure label="Show the arithmetic" className="mt-4">
          <div className="divide-y divide-line">
            {p.steps.map((s, i) => (
              <div key={s.key} className="grid grid-cols-[190px_96px_1fr] items-baseline gap-4 py-3">
                <div className="text-[14.5px] font-medium">{s.label}</div>
                <div className="tnum text-right text-[14.5px] font-semibold">{i === 0 ? inr(s.collected, 2) : `+${inr(s.collected, 2)}`}</div>
                <div className="text-[13.5px] leading-snug text-ink-soft">{s.how}</div>
              </div>
            ))}
            <div className="grid grid-cols-[190px_96px_1fr] items-baseline gap-4 py-3">
              <div className="font-display text-[16px] font-extrabold">Total</div>
              <div className="tnum text-right font-display text-[16px] font-extrabold text-signal">{inr(p.collected, 2)}</div>
              <div className="text-[13.5px] text-ink-soft">{inrFull(p.collected)} collected, from {p.deals.toFixed(1)} deals and {inr(p.signed, 2)} signed.</div>
            </div>
          </div>
        </Disclosure>
      </Card>

      <Card className="mt-6 p-7">
        <CardHead
          title={{ funnel: "The same plan as a funnel", limits: "What caps the number", baseline: "Measured from last edition", inputs: `${p.scenario.label} assumptions` }[tab]}
          hint={{ funnel: "Stage rates are last edition's, unchanged. Only volume, price and terms move.", limits: "Capacity uses last edition's peak signing pace per person.", baseline: "Read from the workbook on the latest data. Edit the data and these move.", inputs: "Change any input and every number here, on the playbook and in the analyst's answers updates." }[tab]}
          right={<Tabs value={tab} onChange={setTab} options={[{ value: "funnel", label: "Funnel" }, { value: "limits", label: "Limits" }, { value: "baseline", label: "Baseline" }, { value: "inputs", label: "Assumptions" }]} />}
        />

        {tab === "funnel" && (
          <div className="space-y-4">
            {p.funnel.map((f, i) => {
              const cash = i === p.funnel.length - 1;
              const max = p.funnel[0].n;
              return (
                <div key={f.stage} className="grid grid-cols-[150px_1fr_96px] items-center gap-4" title={f.note}>
                  <div className="text-[14.5px] font-medium">{f.stage}</div>
                  <div className="h-7 overflow-hidden rounded-lg bg-wash">
                    <div className={clsx("h-full rounded-lg", cash ? "bg-signal" : "bg-ink")} style={{ width: cash ? "100%" : `${Math.max(6, (f.n / max) * 100)}%` }} />
                  </div>
                  <div className={clsx("tnum text-right font-display text-[22px] font-extrabold", cash && "text-signal")}>{cash ? inr(f.n, 1) : f.n.toFixed(0)}</div>
                </div>
              );
            })}
          </div>
        )}

        {tab === "limits" && (
          <div className="grid grid-cols-1 gap-x-12 gap-y-6 md:grid-cols-2">
            {[
              { label: "Closing capacity", now: p.deals, max: p.capacityDeals, text: `${p.deals.toFixed(0)} of ${p.capacityDeals.toFixed(0)} deals`, tip: `${p.scenario.closers} closers x ${b.perCloserWeek.toFixed(2)} signatures a week each x ${plan.shared.signingWeeks} signing weeks`, hot: capUse > 0.95 },
              { label: "Sponsor inventory", now: p.deals, max: p.inventorySlots, text: `${p.deals.toFixed(0)} of ${p.inventorySlots} slots`, tip: p.bound === "inventory" ? `Binding: new-brand deals scaled to ${pct(p.scaledBy)}` : "Not binding in this scenario", hot: p.bound === "inventory" },
              { label: "Cash budget", now: plan.budget.committed_inr, max: plan.budget.available_inr, text: `${inr(plan.budget.committed_inr)} of ${inr(plan.budget.available_inr)}`, tip: "Committed to the funded bets", hot: false },
              { label: "Team hours", now: plan.budget.hours_committed, max: plan.budget.hours_available, text: `${plan.budget.hours_committed} of ${plan.budget.hours_available}`, tip: "Committed to the funded bets", hot: false },
            ].map((c) => (
              <div key={c.label} title={c.tip}>
                <div className="flex items-baseline justify-between text-[14.5px]"><span className="font-medium">{c.label}</span><span className="tnum text-ink-soft">{c.text}</span></div>
                <div className="mt-2"><Meter value={c.now} max={c.max} tone={c.hot ? "signal" : "ink"} /></div>
                <div className="mt-1.5 text-[12.5px] text-mute">{c.tip}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "baseline" && (
          <dl className="grid grid-cols-2 gap-x-10 gap-y-6 md:grid-cols-4">
            {[
              ["Signed deals", `${b.deals}`, `average ${inr(b.avgDeal)}`],
              ["Cash share", pct(b.cashShare, 1), `${inr(b.cashValue, 1)} of ${inr(b.value, 1)}`],
              [`Signed ${b.termsDays}+ days out`, pct(b.earlyCashShare, 1), "of cash value"],
              ["Introduced brands signed", `${b.introSigned} of ${b.introBrands}`, `weaker campaign ${pct(b.weakIntroRate, 1)}`],
              ["Inbound brands signed", `${b.inboundSigned} of ${b.inboundBrands}`, pct(b.inboundRate, 1)],
              ["Warm proposals signed", pct(b.proposalToSigned), "introductions and inbound"],
              ["Peak signing pace", `${b.peakWeeklySignatures} a week`, `${b.closers} people closing`],
              ["Touch to signature", `${b.touchToSignDays} days`, "signed deals, average"],
            ].map(([l, v, sub]) => (
              <div key={l}>
                <dt className="text-[13px] text-mute">{l}</dt>
                <dd className="tnum mt-1 font-display text-[22px] font-extrabold leading-tight">{v}</dd>
                <dd className="text-[12.5px] text-mute">{sub}</dd>
              </div>
            ))}
          </dl>
        )}

        {tab === "inputs" && (!assumptions ? <Loading /> : (
          <>
            <div className="grid grid-cols-1 gap-x-12 md:grid-cols-2">
              <div className="divide-y divide-line">{mine.slice(0, Math.ceil(mine.length / 2)).map((a) => <AssumptionInput key={a.key} a={a} />)}</div>
              <div className="divide-y divide-line">{[...mine.slice(Math.ceil(mine.length / 2)), ...shared].map((a) => <AssumptionInput key={a.key} a={a} />)}</div>
            </div>
            <button className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-soft hover:text-ink" onClick={() => act(async () => { await api("/api/assumptions", { body: { group: `plan_${which}` } }); await api("/api/assumptions", { body: { group: "plan" } }); }, "Assumptions reset to the deck's values.")}>
              <RotateCcw size={14} /> Reset to the deck's values
            </button>
          </>
        ))}
      </Card>
    </Page>
  );
}
