"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banknote, Database, FlaskConical, Gauge, KanbanSquare, ListChecks, Megaphone, Pause, Play, Sparkles, Target } from "lucide-react";
import { ActorProvider, AnalystProvider, Toaster, useActor, useAnalyst, useApi, useAsOf, useHref } from "@/lib/client";
import { addDays, diffDays, fmtDate } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { Analyst } from "./analyst";

const NAV = [
  { href: "/", label: "Overview", icon: Gauge, hint: "Measure" },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone, hint: "Diagnose" },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare, hint: "Run" },
  { href: "/playbook", label: "Playbook", icon: FlaskConical, hint: "Decide" },
  { href: "/plan", label: "Plan", icon: Target, hint: "Aim" },
  { href: "/tasks", label: "Tasks", icon: ListChecks, hint: "Execute" },
  { href: "/collections", label: "Collections", icon: Banknote, hint: "Collect" },
  { href: "/data", label: "Data", icon: Database, hint: "Trust" },
];

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden>
      <rect x="1" y="9" width="4" height="12" rx="2" fill="#f40000" />
      <rect x="9" y="1" width="4" height="20" rx="2" fill="#f40000" />
      <rect x="17" y="5" width="4" height="16" rx="2" fill="#f40000" />
    </svg>
  );
}

function Sidebar({ snap }: { snap?: Snapshot }) {
  const pathname = usePathname();
  const href = useHref();
  const { actor, setActor } = useActor();
  const { data: team } = useApi<{ team: { owner_id: string; owner_name: string }[] }>("/api/team");
  return (
    <aside className="sticky top-0 flex h-screen w-[232px] shrink-0 flex-col border-r border-line bg-paper">
      <Link href={href("/")} className="flex items-center gap-2.5 px-6 pb-1 pt-7">
        <Logo />
        <span className="font-display text-[24px] font-extrabold tracking-[-0.01em]">Soundcheck</span>
      </Link>
      <div className="px-6 text-[12.5px] leading-snug text-mute">Sponsorship</div>
      <nav className="mt-7 flex-1 space-y-0.5 px-3">
        {NAV.map((n) => {
          const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
          const Icon = n.icon;
          const badge = n.href === "/tasks" && snap ? snap.tasks.open : null;
          return (
            <Link
              key={n.href}
              href={href(n.href)}
              className={clsx("group flex h-10 items-center gap-3 rounded-full px-3.5 text-[14.5px] transition-colors", active ? "bg-ink font-medium text-white" : "text-ink-soft hover:bg-wash hover:text-ink")}
            >
              <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
              <span className="flex-1">{n.label}</span>
              {badge != null && badge > 0 && <span className={clsx("tnum rounded-full px-1.5 text-[11.5px]", active ? "bg-white/20" : "bg-mist text-deep")}>{badge}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 border-t border-line px-5 py-4">
        <label className="block">
          <span className="eyebrow text-mute">Acting as</span>
          <select
            value={actor.id}
            onChange={(e) => {
              const m = team?.team.find((t) => t.owner_id === e.target.value);
              if (m) setActor({ id: m.owner_id, name: m.owner_name });
            }}
            className="mt-1 h-9 w-full appearance-none rounded-xl border border-line bg-paper px-2.5 text-[13.5px] focus:border-ink focus:outline-none"
          >
            {(team?.team ?? [{ owner_id: actor.id, owner_name: actor.name }]).map((t) => (
              <option key={t.owner_id} value={t.owner_id}>
                {t.owner_name}
              </option>
            ))}
          </select>
        </label>
        <div className="text-[12px] leading-snug text-mute">
          {snap?.meta.event.event_name ?? "CampusFest"}
          <br />
          {snap?.meta.source_label.replace("Original workbook: ", "Original: ").replace("Imported workbook: ", "Imported: ") ?? ""}
        </div>
      </div>
    </aside>
  );
}

/** The clock: every number on every page is "as of the end of this day". Drag it to replay the campaign. */
function Clock({ snap }: { snap?: Snapshot }) {
  const [asOf, setAsOf] = useAsOf();
  const { setOpen, open } = useAnalyst();
  const ev = snap?.meta.event;
  // The slider always spans the whole record, whatever date is selected.
  const { data: latest } = useApi<Snapshot>("/api/snapshot");
  const start = ev?.history_start ?? "2025-01-15";
  const historyEnd = ev?.history_end ?? "2025-04-20";
  const through = latest?.meta.data_through ?? historyEnd;
  const last = through > historyEnd ? through : historyEnd;
  const total = Math.max(1, diffDays(last, start));
  const eventDay = ev ? ev.event_starts_at.slice(0, 10) : "2025-04-12";
  const committed = asOf ? Math.max(0, Math.min(total, diffDays(asOf, start))) : total;
  const [drag, setDrag] = useState<number | null>(null);
  const value = drag ?? committed;
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commit = (v: number) => setAsOf(v >= total ? null : addDays(start, v));

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const cur = asOf ? diffDays(asOf, start) : total;
      const next = cur >= total ? 13 : Math.min(total, cur + 7);
      commit(next);
      if (next >= total) setPlaying(false);
    }, 1100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, asOf, start, total]);

  const shown = value >= total ? null : addDays(start, value);
  const toEvent = diffDays(eventDay, shown ?? last);
  const eventPos = Math.max(0, Math.min(100, (diffDays(eventDay, start) / total) * 100));

  return (
    <div className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1320px] items-center gap-5 px-8 py-3">
        <div className="w-[190px] shrink-0">
          <div className="eyebrow text-mute">Standing on</div>
          <div className="font-display text-[19px] font-extrabold leading-tight">{shown ? fmtDate(shown) : "Latest data"}</div>
          <div className="text-[12px] text-mute">
            {shown ? (toEvent > 0 ? `${toEvent} days to the festival` : toEvent === 0 ? "Festival day one" : `${-toEvent} days after day one`) : `through ${fmtDate(last)}`}
          </div>
        </div>
        <button
          onClick={() => setPlaying((p) => !p)}
          title="Replay the campaign week by week"
          className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors", playing ? "bg-signal text-white" : "bg-mist text-deep hover:bg-fog")}
          aria-label={playing ? "Pause replay" : "Replay the campaign"}
        >
          {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            aria-label="Selected date"
            className="clock"
            type="range"
            min={0}
            max={total}
            value={value}
            style={{ "--fill": `${(value / total) * 100}%` } as React.CSSProperties}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDrag(v);
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => {
                commit(v);
                setDrag(null);
              }, 220);
            }}
          />
          <div className="pointer-events-none absolute -bottom-0.5 left-0 right-0 flex justify-between text-[10.5px] uppercase tracking-[0.1em] text-mute">
            <span>{fmtDate(start, true)}</span>
            <span>{fmtDate(last, true)}</span>
          </div>
          <div className="pointer-events-none absolute -top-1" style={{ left: `calc(${eventPos}% - 1px)` }}>
            <div className="h-3 w-0.5 bg-signal" />
            <div className="absolute left-1.5 top-[-3px] whitespace-nowrap text-[10.5px] font-semibold uppercase tracking-[0.1em] text-signal">Festival</div>
          </div>
        </div>
        <button onClick={() => setAsOf(null)} disabled={!asOf} className={clsx("h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors", !asOf ? "text-mute" : "bg-wash text-ink hover:bg-mist")}>
          {asOf ? "Back to latest" : "Latest"}
        </button>
        <button onClick={() => setOpen(!open)} className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-signal px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#d40000]">
          <Sparkles size={16} />
          Ask the analyst
        </button>
      </div>
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { data: snap } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  return (
    <div className="flex min-h-screen">
      <Sidebar snap={snap} />
      <div className="min-w-0 flex-1">
        <Clock snap={snap} />
        <main>{children}</main>
      </div>
      <Analyst />
      <Toaster />
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <ActorProvider>
      <AnalystProvider>
        <Frame>{children}</Frame>
      </AnalystProvider>
    </ActorProvider>
  );
}
