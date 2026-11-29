"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import useSWR, { mutate as globalMutate, type SWRConfiguration } from "swr";

// ---------- The clock (selected as-of date) lives in the URL so views are shareable ----------

export function useAsOf(): [string | null, (d: string | null) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get("asof");
  const asOf = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  const set = useCallback(
    (d: string | null) => {
      const next = new URLSearchParams(Array.from(params.entries()));
      if (d) next.set("asof", d);
      else next.delete("asof");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, router, pathname],
  );
  return [asOf, set];
}

/** Keeps the selected date when moving between pages. */
export function useHref() {
  const [asOf] = useAsOf();
  return useCallback((path: string) => (asOf ? `${path}${path.includes("?") ? "&" : "?"}asof=${asOf}` : path), [asOf]);
}

// ---------- Who is acting ----------

interface Actor {
  id: string;
  name: string;
}
const ActorCtx = createContext<{ actor: Actor; setActor: (a: Actor) => void }>({ actor: { id: "T01", name: "Riya Kapoor" }, setActor: () => {} });
export const useActor = () => useContext(ActorCtx);
let currentActor = "Riya Kapoor";

export function ActorProvider({ children }: { children: React.ReactNode }) {
  const [actor, setActorState] = useState<Actor>({ id: "T01", name: "Riya Kapoor" });
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("soundcheck.actor") ?? "null");
      if (saved?.id && saved?.name) {
        currentActor = saved.name;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setActorState(saved);
      }
    } catch {}
  }, []);
  const setActor = useCallback((a: Actor) => {
    currentActor = a.name;
    setActorState(a);
    try {
      localStorage.setItem("soundcheck.actor", JSON.stringify(a));
    } catch {}
  }, []);
  const value = useMemo(() => ({ actor, setActor }), [actor, setActor]);
  return <ActorCtx.Provider value={value}>{children}</ActorCtx.Provider>;
}

// ---------- Data ----------

export class ApiError extends Error {}

async function fetcher(url: string) {
  const r = await fetch(url, { cache: "no-store" });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new ApiError(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** GET with caching. Pass asOf: true for endpoints that depend on the clock. */
export function useApi<T>(path: string | null, opts: { asOf?: boolean } & SWRConfiguration = {}) {
  const [asOf] = useAsOf();
  const { asOf: dated, ...swr } = opts;
  const key = path == null ? null : dated && asOf ? `${path}${path.includes("?") ? "&" : "?"}asof=${asOf}` : path;
  return useSWR<T, ApiError>(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true, ...swr });
}

/** Write, then refresh every view so analytics reflect the change immediately. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-actor": encodeURIComponent(currentActor) };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(path, {
    method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
    headers,
    body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new ApiError(j.error ?? `HTTP ${r.status}`);
  if ((init.method ?? "POST") !== "GET") await refreshAll();
  return j as T;
}

export function refreshAll() {
  return globalMutate(() => true, undefined, { revalidate: true });
}

// ---------- Small hooks ----------

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => setW(Math.round(entries[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// ---------- Analyst panel open state + "ask about this" ----------

const AnalystCtx = createContext<{ open: boolean; setOpen: (o: boolean) => void; ask: (q: string) => void; pending: string | null; clearPending: () => void }>({
  open: false,
  setOpen: () => {},
  ask: () => {},
  pending: null,
  clearPending: () => {},
});
export const useAnalyst = () => useContext(AnalystCtx);

export function AnalystProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const ask = useCallback((q: string) => {
    setPending(q);
    setOpen(true);
  }, []);
  const clearPending = useCallback(() => setPending(null), []);
  const value = useMemo(() => ({ open, setOpen, ask, pending, clearPending }), [open, ask, pending, clearPending]);
  return <AnalystCtx.Provider value={value}>{children}</AnalystCtx.Provider>;
}

// ---------- Toasts ----------

export function notify(message: string, tone: "ok" | "error" = "ok") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("soundcheck:toast", { detail: { message, tone } }));
}

export function Toaster() {
  const [items, setItems] = useState<{ id: number; message: string; tone: string }[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { message: string; tone: string };
      const id = Date.now() + Math.random();
      setItems((xs) => [...xs, { id, ...d }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4200);
    };
    window.addEventListener("soundcheck:toast", on);
    return () => window.removeEventListener("soundcheck:toast", on);
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      {items.map((t) => (
        <div key={t.id} className={`rise pointer-events-auto rounded-full px-4 py-2.5 text-[14px] font-medium text-white shadow-pop ${t.tone === "error" ? "bg-signal" : "bg-ink"}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

/** Runs a write and reports the outcome. Returns true on success. */
export async function act(fn: () => Promise<unknown>, done: string): Promise<boolean> {
  try {
    await fn();
    notify(done);
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), "error");
    return false;
  }
}
