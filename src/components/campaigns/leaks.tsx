"use client";

import clsx from "clsx";
import type { Campaign } from "@/lib/metrics";

/** Which funnel step each bottleneck stage lands on (the step the brands fail to reach). */
const LEAK_STEP: Record<string, number> = { "Touch to reply": 1, "Reply to meeting": 2, "Meeting to proposal": 3, "Proposal to signed": 4 };

function steps(c: Campaign) {
  return [
    { label: "Touched", n: c.brands_touched },
    { label: "Replied", n: c.brands_replied },
    { label: "Met", n: c.brands_met },
    { label: "Proposals", n: c.proposals },
    { label: "Signed", n: c.confirmed },
  ];
}

/** One campaign's path from first touch to signature, scaled to its own first step. */
export function LeakFunnel({ c, onOpen }: { c: Campaign; onOpen: (id: string) => void }) {
  const s = steps(c);
  const max = Math.max(1, ...s.map((x) => x.n));
  const leak = c.bottleneck ? (LEAK_STEP[c.bottleneck.stage] ?? -1) : -1;
  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => onOpen(c.sponsor_campaign_id)} className="self-start text-left font-display text-[16.5px] font-extrabold leading-tight underline-offset-2 hover:underline">
        {c.campaign_name}
      </button>

      {c.brands_touched === 0 ? (
        <p className="mt-3 text-[13.5px] leading-snug text-mute">No attempt recorded yet.</p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {s.map((x, i) => {
            const prev = i > 0 ? s[i - 1].n : null;
            const lost = prev != null ? Math.max(0, prev - x.n) : 0;
            const isLeak = i === leak;
            return (
              <li key={x.label} className="grid grid-cols-[78px_1fr_28px] items-center gap-2.5 text-[13px]">
                <span className={clsx("truncate", isLeak ? "font-semibold text-signal" : "text-ink-soft")}>{x.label}</span>
                <span aria-hidden className="relative block h-4 overflow-hidden rounded-[4px] bg-wash">
                  {isLeak && lost > 0 && <span className="absolute inset-y-0 rounded-r-[4px] bg-signal-soft" style={{ left: `${(x.n / max) * 100}%`, width: `${(lost / max) * 100}%` }} />}
                  {x.n > 0 && <span className="absolute inset-y-0 left-0 rounded-[4px] bg-ink" style={{ width: `${Math.max(2, (x.n / max) * 100)}%` }} />}
                </span>
                <span className={clsx("tnum text-right text-[13.5px] font-semibold", isLeak && "text-signal")}>{x.n}</span>
              </li>
            );
          })}
        </ol>
      )}

      <p className={clsx("mt-3 text-[13px] leading-snug", c.bottleneck ? "text-ink" : "text-mute")}>{c.bottleneck ? `${c.bottleneck.text}.` : "No step far behind the best campaign."}</p>
    </div>
  );
}
