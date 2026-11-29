"use client";

import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Input } from "@/components/ui";
import { act, api } from "@/lib/client";
import { inrFull } from "@/lib/format";
import type { Assumption } from "./types";

const trim = (n: number, digits = 4) => String(Number(n.toFixed(digits)));

/** How a stored value reads in a sentence: 0.5 ratio -> "50%", 30 days -> "30 days", 75000 INR -> "₹75,000". */
export function formatAssumption(a: Pick<Assumption, "unit">, v: number): string {
  if (a.unit === "ratio") return `${trim(v * 100)}%`;
  if (a.unit === "INR") return inrFull(v);
  return a.unit ? `${trim(v)} ${a.unit}` : trim(v);
}

export const isChanged = (a: Assumption) => Number(a.value) !== Number(a.default_value);

/**
 * One editable model input. Ratios are stored as 0 to 1 and edited as
 * percentages. A change is saved when typing pauses, on Enter and on leaving
 * the field; every view that depends on it then recalculates.
 */
export function AssumptionField({ a, layout = "row" }: { a: Assumption; layout?: "row" | "stack" }) {
  const id = useId();
  const ratio = a.unit === "ratio";
  const value = Number(a.value);
  const def = Number(a.default_value);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const toInput = (v: number) => (ratio ? trim(v * 100) : trim(v));
  /** Returns the value to store, or null when the text is not acceptable. */
  const parse = (raw: string): number | null => {
    const t = raw.trim();
    if (t === "") return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return null;
    if (ratio) return n > 100 ? null : Number((n / 100).toFixed(6));
    return Number.isInteger(n) ? n : null;
  };

  const save = async (next: number, raw: string | null) => {
    setSaving(true);
    await act(() => api("/api/assumptions", { method: "PATCH", body: { [a.key]: next } }), `${a.label}: ${formatAssumption(a, next)}.`);
    setSaving(false);
    // Keep anything typed while the save was in flight.
    setDraft((d) => (d === raw ? null : d));
  };
  const commit = (raw: string) => {
    if (timer.current) clearTimeout(timer.current);
    const next = parse(raw);
    if (next == null) return;
    if (next === value) setDraft(null);
    else void save(next, raw);
  };
  const onChange = (raw: string) => {
    setDraft(raw);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(raw), 900);
  };
  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    setDraft(null);
    void save(def, null);
  };
  const onBlur = () => {
    if (draft == null) return;
    if (parse(draft) == null) {
      if (timer.current) clearTimeout(timer.current);
      setDraft(null);
    } else commit(draft);
  };

  const invalid = draft != null && draft.trim() !== "" && parse(draft) == null;
  const changed = value !== def;
  const unit = ratio ? "%" : (a.unit ?? "");

  const text = (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[14px] font-medium leading-snug">
        {a.label}
      </label>
      {a.description && <p className="mt-0.5 text-[13px] leading-snug text-mute">{a.description}</p>}
    </div>
  );
  const control = (
    <div className={clsx("shrink-0", layout === "row" ? "w-[200px]" : "mt-2.5")}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          max={ratio ? 100 : undefined}
          step={ratio ? "any" : 1}
          value={draft ?? toInput(value)}
          aria-invalid={invalid}
          title={a.unit === "INR" ? inrFull(value) : undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(e.currentTarget.value);
          }}
          className={clsx("tnum !w-[104px] text-right", invalid && "!border-signal", saving && "opacity-60")}
        />
        <span className="text-[13px] text-mute">{unit}</span>
      </div>
      {invalid ? (
        <div className="mt-1.5 text-[12.5px] text-signal">{ratio ? "0 to 100." : "A whole number, 0 or more."}</div>
      ) : (
        changed && (
          <button type="button" disabled={saving} onClick={reset} title="Changed from the default. Click to put it back." className="mt-1.5 inline-flex h-[22px] items-center gap-1 rounded-full bg-amber-soft px-2.5 text-[12px] font-medium text-amber transition-opacity hover:opacity-80 disabled:opacity-50">
            <RotateCcw size={11} /> Default {formatAssumption(a, def)}
          </button>
        )
      )}
    </div>
  );

  return layout === "row" ? (
    <div className="flex items-start justify-between gap-6">
      {text}
      {control}
    </div>
  ) : (
    // Stacked fields sit side by side, so the inputs are pinned to one baseline whatever the description length.
    <div className="flex h-full flex-col justify-between">
      {text}
      {control}
    </div>
  );
}
