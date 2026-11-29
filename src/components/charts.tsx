"use client";

import clsx from "clsx";
import { useWidth } from "@/lib/client";
import { diffDays, fmtDate, inr, pct } from "@/lib/format";
import type { FunnelStep, SeriesPoint } from "@/lib/metrics";
import type { PlanResult } from "@/lib/plan-model";
import type { Backtest } from "@/lib/snapshot";

const INK = "#1b1b1b";
const RED = "#f40000";
const FOG = "#bdd5da";
const MUTE = "#7d8689";
const LINE = "#e2e8e9";

// ---------- Funnel ----------

export function FunnelChart({ steps, onPick }: { steps: FunnelStep[]; onPick?: (s: FunnelStep) => void }) {
  const max = Math.max(1, ...steps.map((s) => s.n));
  // For each step, the headline stage before it (conversion is shown headline to headline).
  const previousHeadline = steps.map((_, i) => steps.slice(0, i).filter((x) => x.headline).pop() ?? null);
  return (
    <div className="space-y-1">
      {steps.map((s, i) => {
        const from = previousHeadline[i];
        const conv = s.headline && from && from.n > 0 && s.stage !== "cash" ? s.n / from.n : null;
        const isCash = s.stage === "cash";
        const w = Math.max(1.5, (s.n / max) * 100);
        return (
          <button
            key={s.stage}
            onClick={() => onPick?.(s)}
            title={s.definition}
            className={clsx("grid w-full grid-cols-[148px_1fr_150px_92px] items-center gap-3 rounded-xl px-2 py-1 text-left transition-colors hover:bg-wash", !s.headline && "opacity-85")}
          >
            <div className="leading-tight">
              <div className={clsx("font-display", s.headline ? "text-[16.5px] font-extrabold" : "text-[14px] font-semibold text-ink-soft")}>{s.label}</div>
              <div className="text-[11.5px] text-mute">{s.unit}</div>
            </div>
            {isCash ? (
              <div className="col-span-2 flex h-9 items-center rounded-lg border border-dashed border-signal/60 px-3">
                <span className="tnum font-display text-[18px] font-extrabold text-signal">{inr(s.value_inr ?? 0)}</span>
                <span className="ml-2 truncate text-[12.5px] text-ink-soft">{s.n > 0 ? `received from ${s.n} brands` : "no receipt recorded in the ledger"}</span>
              </div>
            ) : (
              <>
                <div className={clsx("w-full overflow-hidden rounded-lg", s.headline ? "h-9" : "h-5")}>
                  <div className={clsx("h-full rounded-lg transition-all duration-500", s.headline ? "bg-ink" : "bg-fog")} style={{ width: `${w}%` }} />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className={clsx("tnum font-display font-extrabold leading-none", s.headline ? "text-[24px]" : "text-[16px] text-ink-soft")}>{s.n}</span>
                  {s.value_inr != null && s.value_inr > 0 && <span className="tnum text-[13px] text-ink-soft">{inr(s.value_inr)}</span>}
                </div>
              </>
            )}
            <div className="text-right">
              {conv != null && (
                <>
                  <div className="tnum font-display text-[16px] font-extrabold leading-none">{pct(conv)}</div>
                  <div className="mt-0.5 text-[11px] leading-none text-mute">of {from!.label.toLowerCase()}</div>
                </>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Shared SVG helpers ----------

function ticks(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(1);
  while (d.toISOString().slice(0, 10) <= to) {
    const s = d.toISOString().slice(0, 10);
    if (s >= from) out.push(s);
    d.setUTCDate(15);
    const m = d.toISOString().slice(0, 10);
    if (m >= from && m <= to) out.push(m);
    d.setUTCMonth(d.getUTCMonth() + 1, 1);
  }
  return out;
}

// ---------- Trend: cumulative qualified and signed against the goals in force each day ----------

export function TrendChart({ series, clock, eventDay, height = 250 }: { series: SeriesPoint[]; clock: string; eventDay: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const pad = { l: 34, r: 16, t: 14, b: 26 };
  const W = Math.max(320, width);
  const H = height;
  if (!series.length) return <div ref={ref} style={{ height }} />;
  const first = series[0].day;
  const last = series[series.length - 1].day;
  const span = Math.max(1, diffDays(last, first));
  const yMax = Math.max(10, ...series.map((p) => Math.max(p.brands_qualified, p.qualified_brands_goal ?? 0))) * 1.08;
  const x = (d: string) => pad.l + (diffDays(d, first) / span) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / yMax) * (H - pad.t - pad.b);
  const path = (key: keyof SeriesPoint, until?: string) =>
    series
      .filter((p) => !until || p.day <= until)
      .map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(Number(p[key] ?? 0)).toFixed(1)}`)
      .join("");
  const step = (key: keyof SeriesPoint) => {
    let d = "";
    let prev: number | null = null;
    for (const p of series) {
      const v = p[key] as number | null;
      if (v == null) continue;
      if (prev == null) d += `M${x(p.day).toFixed(1)},${y(v).toFixed(1)}`;
      else d += `L${x(p.day).toFixed(1)},${y(prev).toFixed(1)}L${x(p.day).toFixed(1)},${y(v).toFixed(1)}`;
      prev = v;
    }
    if (prev != null) d += `L${x(last).toFixed(1)},${y(prev).toFixed(1)}`;
    return d;
  };
  const at = series.filter((p) => p.day <= clock).pop() ?? series[0];
  const yTicks = [0, Math.round(yMax / 3 / 5) * 5, Math.round(((yMax / 3) * 2) / 5) * 5].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div ref={ref}>
      <svg width={W} height={H} role="img" aria-label="Qualified brands and signed partnerships over time against their goals">
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={LINE} />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11.5" fill={MUTE}>
              {v}
            </text>
          </g>
        ))}
        {ticks(first, last).map((d) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor="middle" fontSize="11.5" fill={MUTE}>
            {fmtDate(d, true)}
          </text>
        ))}
        {clock < last && <rect x={x(clock)} y={pad.t} width={W - pad.r - x(clock)} height={H - pad.t - pad.b} fill="#f4f5f5" opacity="0.85" />}
        <line x1={x(eventDay)} x2={x(eventDay)} y1={pad.t} y2={H - pad.b} stroke={RED} strokeDasharray="3 4" />
        <text x={x(eventDay) - 6} y={pad.t + 10} textAnchor="end" fontSize="11" fontWeight="600" fill={RED}>
          FESTIVAL
        </text>
        <path d={step("qualified_brands_goal")} fill="none" stroke={INK} strokeWidth="1.2" strokeDasharray="5 4" opacity="0.55" />
        <path d={step("confirmed_partnerships_goal")} fill="none" stroke={RED} strokeWidth="1.2" strokeDasharray="5 4" opacity="0.7" />
        <path d={path("brands_qualified")} fill="none" stroke={FOG} strokeWidth="2" />
        <path d={path("confirmed")} fill="none" stroke="#f8b4ae" strokeWidth="2" />
        <path d={path("brands_qualified", clock)} fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <path d={path("confirmed", clock)} fill="none" stroke={RED} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(at.day)} cy={y(at.brands_qualified)} r="5" fill={INK} stroke="#fff" strokeWidth="2" />
        <circle cx={x(at.day)} cy={y(at.confirmed)} r="5" fill={RED} stroke="#fff" strokeWidth="2" />
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-ink-soft">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-[3px] w-5 rounded bg-ink" /> Qualified brands <b className="tnum text-ink">{at.brands_qualified}</b>
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-[3px] w-5 rounded bg-signal" /> Signed partnerships <b className="tnum text-ink">{at.confirmed}</b>
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-0 w-5 border-t-[1.5px] border-dashed border-ink/60" /> Goal in force that day
        </span>
      </div>
    </div>
  );
}

// ---------- Projection backtest ----------

export function ProjectionChart({ bt, clock, height = 230 }: { bt: Backtest; clock: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const pad = { l: 34, r: 16, t: 14, b: 26 };
  const W = Math.max(320, width);
  const H = height;
  const pts = bt.projection;
  if (!pts.length) return <div ref={ref} style={{ height }} />;
  const first = pts[0].day;
  const last = bt.event_starts_on;
  const span = Math.max(1, diffDays(last, first));
  const yMax = Math.max(10, ...pts.map((p) => Math.max(p.high, p.goal ?? 0))) * 1.08;
  const x = (d: string) => pad.l + (diffDays(d, first) / span) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / yMax) * (H - pad.t - pad.b);
  return (
    <div ref={ref}>
      <svg width={W} height={H} role="img" aria-label="What the projection said each week against the final signed count">
        {[0, 10, 20, 30].filter((v) => v < yMax).map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={LINE} />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11.5" fill={MUTE}>
              {v}
            </text>
          </g>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={y(bt.final_signed)} y2={y(bt.final_signed)} stroke={INK} strokeWidth="1.2" strokeDasharray="5 4" />
        <text x={pad.l + 4} y={y(bt.final_signed) - 6} textAnchor="start" fontSize="11.5" fontWeight="600" fill={INK}>
          Final: {bt.final_signed} signed
        </text>
        {pts.map((p, i) => (
          <g key={p.day} opacity={p.day > clock ? 0.3 : 1}>
            <line x1={x(p.day)} x2={x(p.day)} y1={y(p.low)} y2={y(p.high)} stroke={FOG} strokeWidth="7" strokeLinecap="round" />
            <circle cx={x(p.day)} cy={y(p.expected)} r="5" fill={RED} stroke="#fff" strokeWidth="2" />
            <rect x={x(p.day) - 4} y={y(p.signed) - 1.5} width="8" height="3" fill={INK} />
            {(i % 2 === 0 || W > 640) && (
              <text x={x(p.day)} y={H - 6} textAnchor="middle" fontSize="11" fill={MUTE}>
                {fmtDate(p.day, true)}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-ink-soft">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full bg-signal" /> Projected for festival day, as seen that week
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-1.5 rounded bg-fog" /> 80% range
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-[3px] w-2.5 bg-ink" /> Signed by then
        </span>
      </div>
    </div>
  );
}

// ---------- Verdict timeline: when each rule fired ----------

const V_COLOR: Record<string, string> = { SCALE: "#0b7a5c", CHANGE: "#e6a23c", STOP: RED, HOLD: FOG, WATCH: "#e9eded" };

export function VerdictTimeline({ bt, clock }: { bt: Backtest; clock: string }) {
  const starts = bt.rules.flatMap((r) => r.timeline.map((t) => t.from));
  if (!starts.length) return null;
  const first = starts.sort()[0];
  const last = bt.event_starts_on;
  const span = Math.max(1, diffDays(last, first));
  const pos = (d: string) => Math.max(0, Math.min(100, (diffDays(d, first) / span) * 100));
  return (
    <div>
      <div className="space-y-2.5">
        {bt.rules.map((r) => (
          <div key={r.sponsor_campaign_id} className="grid grid-cols-[210px_1fr] items-center gap-3">
            <div className="truncate text-[14px] font-medium">{r.campaign_name}</div>
            <div className="relative h-7 overflow-hidden rounded-lg bg-wash">
              {r.timeline.map((t, i) => {
                const end = r.timeline[i + 1]?.from ?? last;
                return (
                  <div
                    key={t.from}
                    title={`${t.code} from ${fmtDate(t.from)}`}
                    className="absolute inset-y-0 flex items-center overflow-hidden pl-2 text-[10.5px] font-bold tracking-[0.1em]"
                    style={{ left: `${pos(t.from)}%`, width: `${Math.max(0, pos(end) - pos(t.from))}%`, background: V_COLOR[t.code], color: t.code === "STOP" || t.code === "SCALE" ? "#fff" : INK }}
                  >
                    {pos(end) - pos(t.from) > 9 ? t.code : ""}
                  </div>
                );
              })}
              {clock < last && clock >= first && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${pos(clock)}%` }} />}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-[210px_1fr] gap-3 text-[11px] uppercase tracking-[0.1em] text-mute">
        <span />
        <div className="flex justify-between">
          <span>{fmtDate(first, true)}</span>
          <span>Festival {fmtDate(last, true)}</span>
        </div>
      </div>
    </div>
  );
}

// ---------- Plan waterfall ----------

export function Waterfall({ plan, height = 300 }: { plan: PlanResult; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const W = Math.max(360, width);
  const H = height;
  const pad = { l: 8, r: 8, t: 34, b: 58 };
  const bars = [...plan.steps.map((s) => ({ label: s.label, value: s.collected, total: false })), { label: `${plan.scenario.label} target`, value: plan.collected, total: true }];
  const yMax = plan.collected * 1.05;
  const bw = (W - pad.l - pad.r) / bars.length;
  const y = (v: number) => H - pad.b - (v / yMax) * (H - pad.t - pad.b);
  let run = 0;
  return (
    <div ref={ref}>
      <svg width={W} height={H} role="img" aria-label={`How the ${plan.scenario.label} target builds up, bet by bet`}>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke={INK} strokeWidth="1.5" />
        {bars.map((b, i) => {
          const from = b.total ? 0 : run;
          const to = b.total ? b.value : run + b.value;
          if (!b.total) run = to;
          const x = pad.l + i * bw + bw * 0.14;
          const w = bw * 0.72;
          const fill = b.total ? RED : i === 0 ? FOG : INK;
          const words = b.label.split(" ");
          const mid = Math.ceil(words.length / 2);
          const lines = words.length > 2 ? [words.slice(0, mid).join(" "), words.slice(mid).join(" ")] : [b.label];
          return (
            <g key={b.label}>
              <rect x={x} y={y(to)} width={w} height={Math.max(2, y(from) - y(to))} rx="7" fill={fill} />
              {!b.total && i < bars.length - 2 && <line x1={x + w} x2={x + bw} y1={y(to)} y2={y(to)} stroke={MUTE} strokeDasharray="2 3" />}
              <text x={x + w / 2} y={y(to) - 8} textAnchor="middle" fontSize="15" fontWeight="800" fontFamily="var(--font-display)" fill={b.total ? RED : INK}>
                {b.total || i === 0 ? inr(b.value, 1) : `+${inr(b.value, 1).replace("₹", "₹")}`}
              </text>
              {lines.map((ln, k) => (
                <text key={k} x={x + w / 2} y={H - pad.b + 18 + k * 15} textAnchor="middle" fontSize="12" fill={INK}>
                  {ln}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---------- Threshold track for a bet ----------

export function ThresholdTrack({ value, stopAt, scaleAt, format }: { value: number | null; stopAt: number; scaleAt: number; format: (n: number) => string }) {
  const lo = Math.min(stopAt, value ?? stopAt, 0) - (scaleAt - Math.min(stopAt, 0)) * 0.12;
  const hi = Math.max(scaleAt, value ?? scaleAt) + (scaleAt - Math.min(stopAt, 0)) * 0.22;
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  return (
    <div className="pt-5">
      <div className="relative h-2.5 rounded-full" style={{ background: `linear-gradient(to right, ${RED} 0, ${RED} ${pos(stopAt)}, #e6a23c ${pos(stopAt)}, #e6a23c ${pos(scaleAt)}, #0b7a5c ${pos(scaleAt)}, #0b7a5c 100%)`, opacity: 0.9 }}>
        {value != null && (
          <div className="absolute -top-[19px] -translate-x-1/2" style={{ left: pos(value) }}>
            <div className="tnum whitespace-nowrap rounded-md bg-ink px-1.5 py-0.5 text-[11.5px] font-semibold text-white">{format(value)}</div>
            <div className="mx-auto h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-ink" />
          </div>
        )}
      </div>
      <div className="relative mt-1.5 h-4 text-[11.5px] text-ink-soft">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pos(stopAt) }}>
          stop below {format(stopAt)}
        </span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pos(scaleAt) }}>
          scale at {format(scaleAt)}
        </span>
      </div>
    </div>
  );
}

// ---------- Tiny bar list ----------

export function BarList({ rows, format = (n: number) => String(n), tone = "ink" }: { rows: { label: string; value: number; note?: string }[]; format?: (n: number) => string; tone?: "ink" | "signal" | "fog" }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const color = { ink: "bg-ink", signal: "bg-signal", fog: "bg-fog" }[tone];
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-0.5 flex items-baseline justify-between gap-3 text-[13.5px]">
            <span className="truncate">{r.label}</span>
            <span className="tnum shrink-0 font-semibold">
              {format(r.value)}
              {r.note && <span className="ml-1.5 font-normal text-mute">{r.note}</span>}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-ink/8">
            <div className={clsx("h-full rounded-full", color)} style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
