"use client";

import clsx from "clsx";
import { ChevronRight, Info, X } from "lucide-react";
import { useEffect } from "react";

// ---------- Layout ----------

export function Page({ title, kicker, lede, actions, children }: { title: string; kicker?: string; lede?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1240px] px-10 pb-28 pt-10">
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          {kicker && <div className="eyebrow mb-2 text-signal">{kicker}</div>}
          <h1 className="rule font-display text-[40px] font-extrabold leading-[1.05] tracking-[-0.01em]">{title}</h1>
          {lede && <p className="mt-4 text-[15px] leading-relaxed text-mute">{lede}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

type Tone = "plain" | "mist" | "fog" | "wash" | "signal" | "ink";
const TONES: Record<Tone, string> = {
  plain: "bg-paper border border-line shadow-card",
  mist: "bg-mist",
  fog: "bg-fog",
  wash: "bg-wash",
  signal: "bg-signal text-white",
  ink: "bg-ink text-white",
};

export function Card({ tone = "plain", className, children, ...rest }: { tone?: Tone } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("rounded-card", TONES[tone], className)} {...rest}>
      {children}
    </div>
  );
}

/**
 * A card's heading. Kept deliberately bare: the title, and an info mark that
 * reveals the explanatory hint on hover. (`eyebrow` is accepted but not shown.)
 */
export function CardHead({ title, hint, right }: { title: string; eyebrow?: string; hint?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="font-display text-[21px] font-extrabold leading-tight">{title}</h2>
        {hint && (
          <span className="group relative shrink-0">
            <Info size={15} className="cursor-help text-fog transition-colors group-hover:text-ink-soft" aria-hidden />
            <span role="tooltip" className="pointer-events-none absolute left-1/2 top-6 z-20 hidden w-72 -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-[12.5px] font-normal leading-snug text-white shadow-pop group-hover:block">
              {hint}
            </span>
          </span>
        )}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}

/** Secondary detail, closed by default. Use it instead of leaving explanations on the page. */
export function Disclosure({ label, children, defaultOpen, className }: { label: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; className?: string }) {
  return (
    <details open={defaultOpen} className={clsx("group", className)}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[13.5px] font-medium text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight size={15} className="transition-transform group-open:rotate-90" />
        {label}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

// ---------- Provenance: sourced fact, app entry or model output ----------

const PROV = {
  source: { label: "Source", cls: "border border-line text-ink-soft", tip: "Measured from the sponsor workbook (deduplicated, as of the selected date)." },
  app: { label: "Entered", cls: "border border-line text-ink-soft", tip: "Entered by the team in this product. Not part of the source workbook." },
  model: { label: "Estimate", cls: "border border-line text-ink-soft", tip: "Computed from sourced numbers and editable assumptions. A projection, not a fact." },
  demo: { label: "Demo", cls: "border border-dashed border-line text-mute", tip: "Seeded demo entry so the view is not empty. Replace with real records." },
} as const;

/**
 * Marks where a figure comes from. Figures measured from the workbook are the
 * default and carry no badge; only entries, estimates and demo rows are marked.
 * Pass `always` to show the Source badge too (for a legend).
 */
export function Prov({ kind, className, always }: { kind: keyof typeof PROV; className?: string; always?: boolean }) {
  if (kind === "source" && !always) return null;
  const p = PROV[kind];
  return (
    <span title={p.tip} className={clsx("inline-flex h-[18px] cursor-help items-center rounded-full px-2 text-[10.5px] font-medium tracking-[0.02em]", p.cls, className)}>
      {p.label}
    </span>
  );
}

// ---------- Numbers ----------

export function Stat({ label, value, sub, prov, tone = "plain", goal, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; prov?: keyof typeof PROV; tone?: Tone; goal?: { now: number; target: number | null }; className?: string }) {
  const dark = tone === "signal" || tone === "ink";
  const ratio = goal && goal.target ? Math.min(1.25, goal.now / goal.target) : null;
  return (
    <Card tone={tone} className={clsx("flex flex-col p-6", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className={clsx("eyebrow", dark ? "text-white/80" : "text-mute")}>{label}</span>
        {prov && <Prov kind={prov} className={dark ? "!bg-white/20 !text-white !border-white/40" : undefined} />}
      </div>
      <div className="tnum mt-2 font-display text-[40px] font-extrabold leading-none tracking-[-0.01em]">{value}</div>
      {ratio != null && (
        <div className={clsx("mt-3 h-1.5 w-full overflow-hidden rounded-full", dark ? "bg-white/25" : "bg-ink/10")}>
          <div className={clsx("h-full rounded-full", dark ? "bg-white" : ratio >= 1 ? "bg-go" : "bg-signal")} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </div>
      )}
      {sub && <div className={clsx("mt-2.5 text-[13px] leading-snug", dark ? "text-white/80" : "text-mute")}>{sub}</div>}
    </Card>
  );
}

export function Meter({ value, max, tone = "ink" }: { value: number; max: number; tone?: "ink" | "signal" | "go" | "amber" }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const color = { ink: "bg-ink", signal: "bg-signal", go: "bg-go", amber: "bg-amber" }[tone];
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
      <div className={clsx("h-full rounded-full", color)} style={{ width: `${w}%` }} />
    </div>
  );
}

// ---------- Chips ----------

const VERDICT: Record<string, string> = {
  SCALE: "bg-go text-white",
  CHANGE: "bg-amber-soft text-amber ring-1 ring-inset ring-amber/40",
  STOP: "bg-signal text-white",
  HOLD: "bg-fog text-deep",
  WATCH: "bg-wash text-mute ring-1 ring-inset ring-line",
  "NO DATA": "bg-wash text-mute ring-1 ring-inset ring-line",
};
export function VerdictChip({ code, className }: { code: string; className?: string }) {
  return <span className={clsx("inline-flex h-6 items-center rounded-full px-2.5 font-display text-[11.5px] font-extrabold tracking-[0.12em]", VERDICT[code] ?? VERDICT.WATCH, className)}>{code}</span>;
}

const CHIP: Record<string, string> = {
  neutral: "bg-wash text-ink-soft",
  mist: "bg-mist text-deep",
  go: "bg-go-soft text-go",
  amber: "bg-amber-soft text-amber",
  signal: "bg-signal-soft text-signal",
  ink: "bg-ink text-white",
};
export function Chip({ tone = "neutral", children, className, title }: { tone?: keyof typeof CHIP; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium", CHIP[tone], className)}>
      {children}
    </span>
  );
}

export const STAGE_TONE: Record<string, keyof typeof CHIP> = {
  prospecting: "neutral", contacted: "neutral", proposal_sent: "mist", negotiating: "amber", partner_confirmed: "go", lost: "signal", withdrawn: "signal",
};
export const QUAL_TONE: Record<string, keyof typeof CHIP> = { unreviewed: "neutral", engaged: "mist", qualified: "go", unqualified: "signal", dormant: "amber" };
export const STATUS_TONE: Record<string, keyof typeof CHIP> = { todo: "neutral", doing: "mist", blocked: "signal", done: "go", active: "mist", scaling: "go", changing: "amber", paused: "neutral", stopped: "signal", planned: "neutral", running: "mist", scaled: "go", changed: "amber" };

// ---------- Controls ----------

type BtnVariant = "primary" | "ink" | "soft" | "ghost" | "danger";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-signal text-white hover:bg-[#d40000]",
  ink: "bg-ink text-white hover:bg-black",
  soft: "bg-mist text-deep hover:bg-fog",
  ghost: "text-ink hover:bg-wash",
  danger: "text-signal hover:bg-signal-soft",
};
export function Button({ variant = "soft", size = "md", className, ...rest }: { variant?: BtnVariant; size?: "sm" | "md" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-[14px]",
        BTN[variant],
        className,
      )}
      {...rest}
    />
  );
}

const fieldCls = "h-10 w-full rounded-xl border border-line bg-paper px-3 text-[14px] text-ink placeholder:text-mute focus:border-ink focus:outline-none";
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-[12.5px] font-medium text-ink-soft">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-mute">{hint}</span>}
    </label>
  );
}
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(fieldCls, p.className)} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={clsx(fieldCls, "appearance-none pr-8", p.className)} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={clsx(fieldCls, "h-auto min-h-[84px] py-2 leading-snug", p.className)} />;

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="inline-flex rounded-full bg-wash p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={clsx("h-8 rounded-full px-3.5 text-[13.5px] font-medium transition-colors", value === o.value ? "bg-ink text-white" : "text-ink-soft hover:text-ink")}
        >
          {o.label}
          {o.count != null && <span className={clsx("ml-1.5 tnum", value === o.value ? "text-white/70" : "text-mute")}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Overlays ----------

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/35 p-6 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={clsx("rise w-full rounded-card bg-paper shadow-pop", wide ? "max-w-3xl" : "max-w-xl")}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="font-display text-[20px] font-extrabold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-mute hover:bg-wash hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, kicker, children, width = 560 }: { open: boolean; onClose: () => void; title: React.ReactNode; kicker?: string; children: React.ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 bg-ink/25" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" className="rise absolute inset-y-0 right-0 flex max-w-full flex-col bg-paper shadow-pop" style={{ width }}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="min-w-0">
            {kicker && <div className="eyebrow mb-1 text-signal">{kicker}</div>}
            <h3 className="font-display text-[24px] font-extrabold leading-tight">{title}</h3>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-mute hover:bg-wash hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  );
}

// ---------- Bits ----------

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-[14px] text-mute">
      <span className="eq text-signal" aria-hidden>
        <span />
        <span />
        <span />
      </span>
      {label}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-xl bg-signal-soft px-4 py-3 text-[14px] text-signal">{error instanceof Error ? error.message : String(error)}</div>;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-fog px-6 py-10 text-center">
      <div className="font-display text-[18px] font-extrabold">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-md text-[14px] text-ink-soft">{children}</div>}
    </div>
  );
}

export function Th({ children, right, className }: { children?: React.ReactNode; right?: boolean; className?: string }) {
  return <th className={clsx("whitespace-nowrap border-b-[1.5px] border-ink px-3 py-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-soft", right ? "text-right" : "text-left", className)}>{children}</th>;
}
export function Td({ children, right, className, ...rest }: { children?: React.ReactNode; right?: boolean } & React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={clsx("border-b border-line px-3 py-2.5 align-middle text-[14px]", right && "tnum text-right", className)} {...rest}>
      {children}
    </td>
  );
}

export function Note({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={clsx("text-[13px] leading-snug text-mute", className)}>{children}</p>;
}
