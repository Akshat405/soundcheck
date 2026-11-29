"use client";

import clsx from "clsx";
import { useState } from "react";
import { AssumptionField } from "@/components/data/assumption-field";
import type { Assumption } from "@/components/data/types";
import { Card, Disclosure, ErrorNote, Loading } from "@/components/ui";
import { act, api } from "@/lib/client";
import { pct } from "@/lib/format";
import type { Cash } from "@/lib/metrics";
import { TERM_KEYS, inTime, type Terms } from "./model";

const PRESETS: { id: string; name: string; patch: Partial<Terms> }[] = [
  { id: "last-edition", name: "Last edition: full amount, net 30", patch: { cash_advance_pct: 0, cash_balance_days: 30, cash_hold_days: 0 } },
  { id: "cash-first", name: "Cash-first: 50% advance in 7 days, balance net 30", patch: { cash_advance_pct: 0.5, cash_advance_days: 7, cash_balance_days: 30, cash_hold_days: 0 } },
];

/**
 * Closed: the terms in force and the share of signed cash they bring in before
 * the festival. Open: the four assumptions and two one-click presets.
 */
export function PaymentTerms({ cash, eventDay, assumptions, error, className }: { cash: Cash; eventDay: string; assumptions: Assumption[] | undefined; error: unknown; className?: string }) {
  const [applying, setApplying] = useState<string | null>(null);
  const rows = TERM_KEYS.map((k) => assumptions?.find((a) => a.key === k)).filter((a): a is Assumption => a != null);
  const current = Object.fromEntries(rows.map((a) => [a.key, Number(a.value)])) as unknown as Terms;
  const ready = rows.length === TERM_KEYS.length;

  const apply = async (p: (typeof PRESETS)[number]) => {
    setApplying(p.id);
    await act(() => api("/api/assumptions", { method: "PATCH", body: p.patch }), `Terms set to "${p.name}".`);
    setApplying(null);
  };

  return (
    <Card tone="mist" className={clsx("px-6 py-4", className)}>
      <Disclosure
        label={
          <span>
            <span className="text-ink">Payment terms</span>
            <span className="font-normal text-deep">
              {" "}
              · {cash.terms}
              {cash.in_time_share != null && <> · {pct(cash.in_time_share)} of signed cash due before the festival</>}
            </span>
          </span>
        }
      >
        {error ? (
          <ErrorNote error={error} />
        ) : !ready ? (
          <Loading label="Loading the terms" />
        ) : (
          <div className="pb-2">
            <div className="grid grid-cols-1 gap-6 rounded-2xl bg-paper p-6 sm:grid-cols-2 xl:grid-cols-4">
              {rows.map((a) => (
                <AssumptionField key={a.key} a={a} layout="stack" />
              ))}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {PRESETS.map((p) => {
                const on = Object.entries(p.patch).every(([k, v]) => current[k as keyof Terms] === v);
                const preview = inTime(cash.deals, eventDay, { ...current, ...p.patch });
                return (
                  <button
                    key={p.id}
                    disabled={on || applying != null}
                    onClick={() => apply(p)}
                    title={on ? "These terms are in use" : "Apply these terms"}
                    className={clsx("flex items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left transition-colors disabled:cursor-default", on ? "bg-paper ring-2 ring-inset ring-ink" : "bg-paper/60 hover:bg-paper")}
                  >
                    <span className="text-[14px] font-medium leading-snug">{p.name}</span>
                    <span className="tnum shrink-0 text-[13px] text-ink-soft">{applying === p.id ? "Applying" : on ? "In use" : preview.share != null ? `${pct(preview.share)} in time` : "Apply"}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Disclosure>
    </Card>
  );
}
