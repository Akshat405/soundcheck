"use client";

import clsx from "clsx";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Check, ChevronDown, Database, History, ListPlus, Plus, Sparkles, Trash2, X } from "lucide-react";
import type { AssistantDisplay, DisplayStep, StreamEvent } from "@/lib/analyst/run";
import type { Proposal, ProposalItem } from "@/lib/analyst/tools";
import { api, notify, refreshAll, useActor, useAnalyst, useApi, useAsOf } from "@/lib/client";
import { fmtDate, inrFull, title as titleCase } from "@/lib/format";
import { Button, Chip } from "./ui";

interface UserMsg { role: "user"; text: string; as_of?: string | null }
interface BotMsg { role: "assistant"; id: number | null; display: AssistantDisplay; live?: { id: string; title: string }[]; streaming?: boolean }
type Msg = UserMsg | BotMsg;

const PAGE_NAMES: Record<string, string> = { "/": "Overview", "/campaigns": "Campaigns", "/pipeline": "Pipeline", "/playbook": "Playbook", "/plan": "Plan", "/tasks": "Tasks", "/collections": "Collections", "/data": "Data" };

const STARTERS = [
  "Why did we fall short of the signed-partnerships goal, and what would have closed the gap?",
  "Which campaign should we stop, which should we scale, and what does the data say for each?",
  "What can this data not tell us?",
];

function Cell({ v }: { v: unknown }) {
  if (v == null) return <span className="text-mute">null</span>;
  if (typeof v === "number") return <>{Number.isInteger(v) ? v.toLocaleString("en-IN") : Math.round(v * 10000) / 10000}</>;
  if (typeof v === "boolean") return <>{v ? "true" : "false"}</>;
  return <>{String(v)}</>;
}

function Step({ s }: { s: DisplayStep }) {
  const [open, setOpen] = useState(false);
  const has = !!(s.sql || s.rows?.length || s.error);
  return (
    <div className="rounded-xl border border-line bg-paper">
      <button onClick={() => has && setOpen((o) => !o)} className={clsx("flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]", has && "hover:bg-wash")}>
        <Database size={13} className={s.error ? "text-signal" : "text-deep"} />
        <span className="min-w-0 flex-1 truncate">{s.title}</span>
        {s.error ? <span className="shrink-0 text-[12px] text-signal">retried</span> : s.rowCount != null ? <span className="tnum shrink-0 text-[12px] text-mute">{s.rowCount} row{s.rowCount === 1 ? "" : "s"}</span> : s.note ? <span className="hidden shrink-0 text-[12px] text-mute sm:inline">live figures</span> : null}
        {has && <ChevronDown size={14} className={clsx("shrink-0 text-mute transition-transform", open && "rotate-180")} />}
      </button>
      {open && (
        <div className="border-t border-line px-3 py-2">
          {s.sql && <pre className="scroll-thin mb-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-wash p-2 font-mono text-[11.5px] leading-relaxed text-ink-soft">{s.sql}</pre>}
          {s.error && <div className="text-[12.5px] text-signal">{s.error}</div>}
          {s.columns && s.rows && s.rows.length > 0 && (
            <div className="scroll-thin max-h-56 overflow-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr>{s.columns.map((c) => <th key={c} className="whitespace-nowrap border-b border-ink/60 px-2 py-1 text-left font-semibold">{c}</th>)}</tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={i}>{r.map((v, j) => <td key={j} className="tnum whitespace-nowrap border-b border-line px-2 py-1"><Cell v={v} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
              {(s.rowCount ?? 0) > s.rows.length && <div className="py-1 text-[11.5px] text-mute">Showing {s.rows.length} of {s.rowCount} rows.</div>}
            </div>
          )}
          {s.note && !s.rows && <div className="text-[12.5px] text-ink-soft">{s.note}</div>}
        </div>
      )}
    </div>
  );
}

function changeLine(i: ProposalItem): { head: string; body: string } {
  switch (i.type) {
    case "campaign_decision": return { head: `${i.verdict.toUpperCase()}: ${i.campaign_name}`, body: "Records the decision and updates the campaign's status." };
    case "opportunity_stage": return { head: `${i.brand_name}: ${titleCase(i.from_stage ?? "new")} to ${titleCase(i.stage)}`, body: `Adds a new stage version to ${i.opportunity_id}${i.confirmed_value_inr ? ` at ${inrFull(i.confirmed_value_inr)}` : ""}. History is kept.` };
    case "qualification": return { head: `${i.brand_name}: ${titleCase(i.from_status ?? "none")} to ${titleCase(i.qualification_status)}`, body: "Adds a new qualification version. History is kept." };
    case "assumption": return { head: `${i.label}: ${i.from} to ${i.value}`, body: "Changes a model input. Projections update at once." };
    default: return { head: "", body: "" };
  }
}

function ProposalCard({ p, messageId, onChange }: { p: Proposal; messageId: number | null; onChange: (p: Proposal) => void }) {
  const [asOf] = useAsOf();
  const { data: team } = useApi<{ team: { owner_id: string; owner_name: string }[] }>("/api/team");
  const [edits, setEdits] = useState<Record<number, Record<string, string>>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const decide = async (index: number, action: "confirm" | "dismiss") => {
    if (messageId == null) return;
    setBusy(index);
    try {
      const r = await api<{ proposal: Proposal }>("/api/chat/confirm", { body: { message_id: messageId, proposal_id: p.id, index, action, edits: edits[index] ?? {}, as_of: asOf } });
      onChange(r.proposal);
      notify(action === "confirm" ? "Done. Saved and reflected across the product." : "Dismissed. Nothing was changed.");
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const pending = p.items.filter((i) => i.status === "pending").length;
  return (
    <div className="rounded-2xl bg-mist p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="eyebrow text-deep">{p.kind === "tasks" ? "Draft tasks" : "Draft changes"} · your call</div>
        {pending > 1 && messageId != null && (
          <button className="text-[12.5px] font-medium text-deep underline-offset-2 hover:underline" onClick={async () => { for (const [n, it] of p.items.entries()) if (it.status === "pending") await decide(n, "confirm"); }}>
            Confirm all {pending}
          </button>
        )}
      </div>
      <div className="space-y-2">
        {p.items.map((it, n) => {
          const e = edits[n] ?? {};
          const set = (k: string, v: string) => setEdits((x) => ({ ...x, [n]: { ...x[n], [k]: v } }));
          const done = it.status !== "pending";
          return (
            <div key={n} className={clsx("rounded-xl bg-paper p-3", done && "opacity-80")}>
              {it.type === "task" ? (
                <>
                  {done ? (
                    <div className="font-medium leading-snug">{it.title}</div>
                  ) : (
                    <input value={e.title ?? it.title} onChange={(ev) => set("title", ev.target.value)} className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[14.5px] font-medium leading-snug hover:border-line focus:border-ink focus:outline-none" />
                  )}
                  {it.description && <div className="mt-0.5 px-1 text-[13px] leading-snug text-ink-soft">{it.description}</div>}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-[12.5px]">
                    {done ? (
                      <>
                        <Chip tone="mist">{it.owner_name}</Chip>
                        <Chip>due {fmtDate(it.due_date)}</Chip>
                        <Chip tone={it.priority === "high" ? "signal" : "neutral"}>{it.priority}</Chip>
                      </>
                    ) : (
                      <>
                        <select value={e.owner_id ?? it.owner_id ?? ""} onChange={(ev) => set("owner_id", ev.target.value)} className="h-7 rounded-full border border-line bg-paper px-2 text-[12.5px]">
                          {(team?.team ?? []).map((t) => <option key={t.owner_id} value={t.owner_id}>{t.owner_name}</option>)}
                        </select>
                        <input type="date" value={e.due_date ?? it.due_date ?? ""} onChange={(ev) => set("due_date", ev.target.value)} className="h-7 rounded-full border border-line bg-paper px-2 text-[12.5px]" />
                        <select value={e.priority ?? it.priority} onChange={(ev) => set("priority", ev.target.value)} className="h-7 rounded-full border border-line bg-paper px-2 text-[12.5px]">
                          {["high", "medium", "low"].map((x) => <option key={x}>{x}</option>)}
                        </select>
                      </>
                    )}
                    {it.campaign_name && <Chip>{it.campaign_name}</Chip>}
                    {it.bet_id && <Chip>bet {it.bet_id}</Chip>}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-medium leading-snug">{changeLine(it).head}</div>
                  <div className="mt-0.5 text-[13px] text-ink-soft">{changeLine(it).body}</div>
                </>
              )}
              {it.rationale && <div className="mt-2 border-l-2 border-fog pl-2 text-[12.5px] leading-snug text-ink-soft">{it.rationale}</div>}
              <div className="mt-2.5 flex items-center gap-2">
                {it.status === "pending" ? (
                  <>
                    <Button size="sm" variant="ink" disabled={busy != null || messageId == null} onClick={() => decide(n, "confirm")}>
                      {it.type === "task" ? <ListPlus size={14} /> : <Check size={14} />} {busy === n ? "Saving" : it.type === "task" ? "Create task" : "Confirm change"}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy != null || messageId == null} onClick={() => decide(n, "dismiss")}>Dismiss</Button>
                    {messageId == null && <span className="text-[12px] text-mute">available when the answer finishes</span>}
                  </>
                ) : it.status === "confirmed" ? (
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-go"><Check size={15} /> {it.result ?? "Confirmed"}</span>
                ) : (
                  <span className="text-[13px] text-mute">Dismissed. Nothing was changed.</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bot({ m, onProposal }: { m: BotMsg; onProposal: (p: Proposal) => void }) {
  const d = m.display;
  const [showAll, setShowAll] = useState(false);
  const steps = showAll ? d.steps : d.steps.slice(-3);
  return (
    <div className="space-y-2.5">
      {(d.steps.length > 0 || (m.live?.length ?? 0) > 0) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="eyebrow text-mute">Evidence · {d.steps.length} {d.steps.length === 1 ? "lookup" : "lookups"}</span>
            {d.steps.length > 3 && <button className="text-[12px] text-mute hover:text-ink" onClick={() => setShowAll((s) => !s)}>{showAll ? "Show fewer" : `Show all ${d.steps.length}`}</button>}
          </div>
          {steps.map((s) => <Step key={s.id} s={s} />)}
          {m.live?.map((l) => (
            <div key={l.id} className="flex items-center gap-2 rounded-xl border border-dashed border-fog px-3 py-2 text-[13px] text-ink-soft">
              <span className="eq text-signal" aria-hidden><span /><span /><span /></span>
              <span className="truncate">{l.title}</span>
            </div>
          ))}
        </div>
      )}
      {d.text ? (
        <div className="prose-chat text-[14.5px] leading-relaxed">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.text}</ReactMarkdown>
        </div>
      ) : m.streaming && !m.live?.length ? (
        <div className="flex items-center gap-2 text-[13.5px] text-mute"><span className="eq text-signal" aria-hidden><span /><span /><span /></span>Thinking it through</div>
      ) : null}
      {d.proposals.map((p) => <ProposalCard key={p.id} p={p} messageId={m.id} onChange={onProposal} />)}
      {d.error && <div className="rounded-xl bg-signal-soft px-3 py-2 text-[13.5px] text-signal">{d.error}</div>}
    </div>
  );
}

export function Analyst() {
  const { open, setOpen, pending, clearPending } = useAnalyst();
  const [asOf] = useAsOf();
  const { actor } = useActor();
  const pathname = usePathname();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const { data: threads, mutate: reloadThreads } = useApi<{ id: string; title: string; updated_at: string; messages: number }[]>(open ? "/api/chat/threads" : null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const sending = useRef(false);

  const loadThread = useCallback(async (id: string) => {
    try {
      const r = await fetch(`/api/chat/threads/${id}`);
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { messages: { id: number; role: string; display: AssistantDisplay & { text: string; as_of?: string } }[] };
      setMsgs(j.messages.map((m) => (m.role === "user" ? { role: "user", text: m.display.text, as_of: m.display.as_of } : { role: "assistant", id: m.id, display: m.display })));
      setThreadId(id);
    } catch {
      setThreadId(null);
      setMsgs([]);
      localStorage.removeItem("soundcheck.thread");
    }
  }, []);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("soundcheck.thread") : null;
    if (saved) loadThread(saved);
  }, [loadThread]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || sending.current) return;
      sending.current = true;
      setBusy(true);
      setInput("");
      const blank: AssistantDisplay = { text: "", steps: [], proposals: [] };
      setMsgs((m) => [...m, { role: "user", text: q, as_of: asOf }, { role: "assistant", id: null, display: blank, live: [], streaming: true }]);
      const patch = (fn: (b: BotMsg) => BotMsg) => setMsgs((m) => m.map((x, i) => (i === m.length - 1 && x.role === "assistant" ? fn(x) : x)));
      let wrote = false;
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json", "x-actor": encodeURIComponent(actor.name) },
          body: JSON.stringify({ thread_id: threadId, message: q, as_of: asOf, page: PAGE_NAMES[pathname] ?? "Overview" }),
        });
        if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({})))?.error ?? `HTTP ${res.status}`);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line) continue;
            const e = JSON.parse(line) as StreamEvent;
            if (e.type === "thread") {
              setThreadId(e.id);
              localStorage.setItem("soundcheck.thread", e.id);
            } else if (e.type === "text") patch((b) => ({ ...b, display: { ...b.display, text: b.display.text + e.delta } }));
            else if (e.type === "step_start") patch((b) => ({ ...b, live: [...(b.live ?? []), { id: e.id, title: e.title }] }));
            else if (e.type === "step") patch((b) => ({ ...b, live: (b.live ?? []).filter((l) => l.id !== e.step.id), display: { ...b.display, steps: [...b.display.steps, e.step] } }));
            else if (e.type === "proposal") patch((b) => ({ ...b, display: { ...b.display, proposals: [...b.display.proposals, e.proposal] } }));
            else if (e.type === "done") {
              wrote = true;
              patch(() => ({ role: "assistant", id: e.message_id, display: e.display }));
            } else if (e.type === "error") patch((b) => ({ ...b, streaming: false, live: [], display: { ...b.display, error: e.message } }));
          }
        }
      } catch (e) {
        patch((b) => ({ ...b, streaming: false, live: [], display: { ...b.display, error: e instanceof Error ? e.message : String(e) } }));
      } finally {
        patch((b) => ({ ...b, streaming: false, live: [] }));
        sending.current = false;
        setBusy(false);
        if (wrote) reloadThreads();
      }
    },
    [asOf, actor.name, threadId, pathname, reloadThreads],
  );

  useEffect(() => {
    if (open && pending && !sending.current) {
      const q = pending;
      clearPending();
      send(q);
    }
  }, [open, pending, clearPending, send]);

  const fresh = () => {
    setThreadId(null);
    setMsgs([]);
    setShowHistory(false);
    localStorage.removeItem("soundcheck.thread");
  };

  if (!open) return null;
  return (
    <aside className="rise fixed inset-y-0 right-0 z-40 flex w-[500px] max-w-full flex-col border-l border-line bg-paper shadow-pop" aria-label="Analyst">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-signal text-white"><Sparkles size={17} /></div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[19px] font-extrabold leading-none">Analyst</div>
          <div className="mt-1 truncate text-[12.5px] text-mute">As of {asOf ? fmtDate(asOf) : "the latest data"}</div>
        </div>
        <button title="Conversations" onClick={() => setShowHistory((s) => !s)} className={clsx("rounded-full p-2 hover:bg-wash", showHistory ? "bg-wash text-ink" : "text-mute")}><History size={17} /></button>
        <button title="New conversation" onClick={fresh} className="rounded-full p-2 text-mute hover:bg-wash hover:text-ink"><Plus size={18} /></button>
        <button title="Close" onClick={() => setOpen(false)} className="rounded-full p-2 text-mute hover:bg-wash hover:text-ink"><X size={18} /></button>
      </div>

      {showHistory && (
        <div className="scroll-thin max-h-64 overflow-y-auto border-b border-line bg-wash px-3 py-2">
          {(threads ?? []).length === 0 && <div className="px-2 py-3 text-[13px] text-mute">No earlier conversations.</div>}
          {(threads ?? []).map((t) => (
            <div key={t.id} className={clsx("group flex items-center gap-2 rounded-lg px-2 py-1.5", t.id === threadId ? "bg-paper" : "hover:bg-paper")}>
              <button className="min-w-0 flex-1 text-left" onClick={() => { loadThread(t.id); localStorage.setItem("soundcheck.thread", t.id); setShowHistory(false); }}>
                <div className="truncate text-[13.5px]">{t.title}</div>
                <div className="text-[11.5px] text-mute">{t.messages} messages</div>
              </button>
              <button title="Delete" className="rounded p-1 text-mute opacity-0 hover:text-signal group-hover:opacity-100" onClick={async () => { await fetch(`/api/chat/threads/${t.id}`, { method: "DELETE" }); if (t.id === threadId) fresh(); reloadThreads(); }}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <div ref={scroller} className="scroll-thin flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {msgs.length === 0 && (
          <div>
            <h3 className="rule font-display text-[26px] font-extrabold leading-tight">Ask about the campaign.</h3>
            <p className="mt-4 text-[14.5px] leading-relaxed text-ink-soft">
              I query the live data and show my working. Nothing is saved until you confirm it.
            </p>
            <div className="mt-5 space-y-2">
              {STARTERS.map((s) => (
                <button key={s} onClick={() => send(s)} className="block w-full rounded-2xl bg-mist px-4 py-3 text-left text-[14px] leading-snug text-deep transition-colors hover:bg-fog">{s}</button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[88%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[14.5px] leading-snug text-white">
                {m.text}
                {m.as_of && <div className="mt-1 text-[11.5px] text-white/60">asked standing on {fmtDate(m.as_of)}</div>}
              </div>
            </div>
          ) : (
            <Bot key={i} m={m} onProposal={(p) => { setMsgs((all) => all.map((x, j) => (j === i && x.role === "assistant" ? { ...x, display: { ...x.display, proposals: x.display.proposals.map((o) => (o.id === p.id ? p : o)) } } : x))); refreshAll(); }} />
          ),
        )}
      </div>

      <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-paper p-2 focus-within:border-ink">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            rows={Math.min(5, Math.max(1, input.split("\n").length))}
            placeholder="Ask a question, or ask for next steps"
            className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[14.5px] leading-snug placeholder:text-mute focus:outline-none"
          />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-signal text-white transition-colors hover:bg-[#d40000] disabled:bg-fog">
            <ArrowUp size={17} />
          </button>
        </div>
      </form>
    </aside>
  );
}
