/**
 * One analyst turn: load the thread, call Claude with tools, run the tools the
 * model asks for against the live database, stream progress to the browser and
 * save the turn so follow-up questions have the full context.
 */
import Anthropic from "@anthropic-ai/sdk";
import { getDb } from "../bootstrap";
import { nowIST } from "../time";
import { dynamicContext, STATIC_PROMPT, type TurnContext } from "./prompt";
import { runTool, TOOL_DEFS, type Proposal } from "./tools";

type Msg = Anthropic.Beta.Messages.BetaMessageParam;

export interface DisplayStep {
  id: string;
  name: string;
  title: string;
  sql?: string;
  columns?: string[];
  rows?: unknown[][];
  rowCount?: number;
  truncated?: boolean;
  ms?: number;
  note?: string;
  error?: string;
}
export interface AssistantDisplay {
  text: string;
  steps: DisplayStep[];
  proposals: Proposal[];
  error?: string;
  model?: string;
  usage?: { input: number; output: number; cached: number };
}
export type StreamEvent =
  | { type: "thread"; id: string; title: string }
  | { type: "text"; delta: string }
  | { type: "step_start"; id: string; name: string; title: string }
  | { type: "step"; step: DisplayStep }
  | { type: "proposal"; proposal: Proposal }
  | { type: "done"; message_id: number; display: AssistantDisplay }
  | { type: "error"; message: string };

const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const EFFORT = () => (process.env.ANALYST_EFFORT || "medium") as "low" | "medium" | "high" | "xhigh" | "max";
const MAX_STEPS = 14;

function friendly(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The analyst's API key was rejected. Check ANTHROPIC_API_KEY.";
  if (e instanceof Anthropic.RateLimitError) return "The analyst is being rate limited right now. Try again in a moment.";
  if (e instanceof Anthropic.APIConnectionError) return "Could not reach the model. Check the network and try again.";
  if (e instanceof Anthropic.APIError) return `The model returned an error (${e.status ?? "unknown"}): ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}

async function underDailyLimit(): Promise<boolean> {
  const limit = Number(process.env.ANALYST_DAILY_LIMIT || 600);
  const db = await getDb();
  const key = `chat_count_${nowIST().slice(0, 10)}`;
  const r = await db.query<{ value: string }>(
    "insert into meta (key, value) values ($1, '1') on conflict (key) do update set value = (meta.value::bigint + 1)::text returning value",
    [key],
  );
  return Number(r.rows[0].value) <= limit;
}

export async function runTurn(args: { threadId: string | null; text: string; ctx: TurnContext; emit: (e: StreamEvent) => void }): Promise<void> {
  const { text, ctx, emit } = args;
  const db = await getDb();
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    emit({ type: "error", message: "The analyst is not configured. Set ANTHROPIC_API_KEY in .env.local (or in the host's environment) and restart." });
    return;
  }
  if (!(await underDailyLimit())) {
    emit({ type: "error", message: "The daily message limit for this deployment has been reached. It resets at midnight IST." });
    return;
  }

  // Thread and history.
  const now = nowIST();
  let threadId = args.threadId;
  let notes: string[] = [];
  const title = text.replace(/\s+/g, " ").slice(0, 70);
  if (threadId) {
    const t = (await db.query<{ notes: string[] | string }>("select notes from chat_threads where id = $1", [threadId])).rows[0];
    if (!t) threadId = null;
    else notes = typeof t.notes === "string" ? JSON.parse(t.notes) : (t.notes ?? []);
  }
  if (!threadId) {
    threadId = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await db.query("insert into chat_threads (id, title, created_at, updated_at) values ($1, $2, $3, $3)", [threadId, title, now]);
  }
  emit({ type: "thread", id: threadId, title });

  const prior = await db.query<{ api: Msg[] | string | null }>("select api from chat_messages where thread_id = $1 order by id", [threadId]);
  const history: Msg[] = prior.rows.flatMap((r) => (r.api == null ? [] : typeof r.api === "string" ? (JSON.parse(r.api) as Msg[]) : r.api));

  const userContent = notes.length ? `<action_log>\n${notes.map((n) => `- ${n}`).join("\n")}\n</action_log>\n\n${text}` : text;
  const userMsg: Msg = { role: "user", content: userContent };
  await db.query("insert into chat_messages (thread_id, role, display, api, created_at) values ($1, 'user', $2::text::jsonb, $3::text::jsonb, $4)", [threadId, JSON.stringify({ text, as_of: ctx.asOf }), JSON.stringify([userMsg]), now]);
  await db.query("update chat_threads set notes = '[]'::jsonb, updated_at = $2 where id = $1", [threadId, now]);

  const client = new Anthropic();
  const system = [
    { type: "text" as const, text: STATIC_PROMPT, cache_control: { type: "ephemeral" as const } },
    { type: "text" as const, text: await dynamicContext(ctx) },
  ];
  const messages: Msg[] = [...history, userMsg];
  const generated: Msg[] = [];
  const display: AssistantDisplay = { text: "", steps: [], proposals: [], model: MODEL(), usage: { input: 0, output: 0, cached: 0 } };

  const save = async () => {
    const r = await db.query<{ id: number }>(
      "insert into chat_messages (thread_id, role, display, api, created_at) values ($1, 'assistant', $2::text::jsonb, $3::text::jsonb, $4) returning id",
      [threadId, JSON.stringify(display), JSON.stringify(generated), nowIST()],
    );
    return r.rows[0].id;
  };

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const stream = client.beta.messages.stream({
        model: MODEL(),
        max_tokens: 16000,
        // If a safety classifier declines a request, the API retries it on a fallback model inside the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: EFFORT() },
        system,
        tools: TOOL_DEFS as unknown as Anthropic.Beta.Messages.BetaToolUnion[],
        messages,
      } as Parameters<typeof client.beta.messages.stream>[0]);

      let wroteThisRound = false;
      stream.on("text", (delta) => {
        if (!wroteThisRound && display.text) {
          display.text += "\n\n";
          emit({ type: "text", delta: "\n\n" });
        }
        wroteThisRound = true;
        display.text += delta;
        emit({ type: "text", delta });
      });
      stream.on("contentBlock", (block) => {
        if (block.type === "tool_use") {
          const input = (block.input ?? {}) as Record<string, unknown>;
          const label = block.name === "run_sql" ? String(input.purpose ?? "Running a query") : block.name === "get_snapshot" ? "Reading the dashboard figures" : block.name === "get_playbook" ? "Reading the playbook" : block.name === "propose_tasks" ? "Drafting tasks" : "Drafting changes";
          emit({ type: "step_start", id: block.id, name: block.name, title: label });
        }
      });

      const message = await stream.finalMessage();
      display.usage!.input += message.usage.input_tokens ?? 0;
      display.usage!.output += message.usage.output_tokens ?? 0;
      display.usage!.cached += message.usage.cache_read_input_tokens ?? 0;
      display.model = message.model;

      if (message.stop_reason === "refusal") {
        display.text += (display.text ? "\n\n" : "") + "I can't help with that request.";
        emit({ type: "text", delta: "I can't help with that request." });
        break;
      }
      const assistantMsg = { role: "assistant", content: message.content } as unknown as Msg;
      messages.push(assistantMsg);
      generated.push(assistantMsg);

      if (message.stop_reason === "pause_turn") continue;
      const toolUses = message.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
      if (message.stop_reason === "max_tokens") {
        if (toolUses.length) {
          // A cut-off tool call cannot be trusted. Drop the partial turn and stop cleanly.
          messages.pop();
          generated.pop();
        }
        const note = "\n\n(The answer was cut off at the length limit. Ask me to continue.)";
        display.text += note;
        emit({ type: "text", delta: note });
        break;
      }
      if (!toolUses.length) break;

      const results = await Promise.all(
        toolUses.map(async (tu) => {
          const out = await runTool(tu.name, tu.input, { asOf: ctx.asOf });
          const s: DisplayStep = { id: tu.id, name: tu.name, ...out.display };
          display.steps.push(s);
          emit({ type: "step", step: s });
          if (out.proposal) {
            display.proposals.push(out.proposal);
            emit({ type: "proposal", proposal: out.proposal });
          }
          return { type: "tool_result" as const, tool_use_id: tu.id, content: out.content, ...(out.isError ? { is_error: true } : {}) };
        }),
      );
      // All results go back in one user message so the model keeps making parallel calls.
      const resultMsg: Msg = { role: "user", content: results };
      messages.push(resultMsg);
      generated.push(resultMsg);

      if (step === MAX_STEPS - 1) {
        const note = "\n\n(I stopped after many tool calls. Tell me which part to continue.)";
        display.text += note;
        emit({ type: "text", delta: note });
      }
    }
    // History must end on an assistant turn so the next user message follows correctly.
    if (generated.length && generated[generated.length - 1].role === "user") {
      generated.push({ role: "assistant", content: display.text || "(stopped)" });
    }
    const id = await save();
    emit({ type: "done", message_id: id, display });
  } catch (e) {
    display.error = friendly(e);
    // Keep only complete exchanges in the saved history: no tool call without its result.
    const hasToolUse = (m: Msg) => Array.isArray(m.content) && m.content.some((b) => (b as { type: string }).type === "tool_use");
    for (;;) {
      const last = generated[generated.length - 1];
      if (last && (last.role === "user" || hasToolUse(last))) generated.pop();
      else break;
    }
    if (!generated.length) generated.push({ role: "assistant", content: display.text || "(the reply failed before it was written)" });
    await save().catch(() => {});
    emit({ type: "error", message: display.error });
  }
}
