/**
 * The analyst's tools. Read tools hit the same SQL functions as the dashboard.
 * Write tools never write: they produce a proposal the user must confirm.
 */
import { z } from "zod";
import { getDb } from "../bootstrap";
import { createTask, recordDecision, setOpportunityStage, setQualification, updateAssumptions, PRIORITY, QUAL, STAGES } from "../mutations";
import { getBets, getPlan, getSnapshot } from "../snapshot";
import { getAssumptions } from "../metrics";
import { runReadOnly } from "../sqlguard";
import { isDate } from "../time";

// ---------- Proposals ----------

export interface TaskItem {
  type: "task";
  title: string;
  description: string;
  owner_id: string | null;
  owner_name: string | null;
  due_date: string | null;
  priority: "low" | "medium" | "high";
  sponsor_campaign_id: string | null;
  campaign_name: string | null;
  brand_id: string | null;
  opportunity_id: string | null;
  bet_id: string | null;
  rationale: string;
}
export type ChangeItem =
  | { type: "campaign_decision"; sponsor_campaign_id: string; campaign_name: string; verdict: "scale" | "change" | "stop" | "hold"; rationale: string }
  | { type: "opportunity_stage"; opportunity_id: string; brand_name: string; from_stage: string | null; stage: string; confirmed_value_inr: number | null; rationale: string }
  | { type: "qualification"; brand_id: string; brand_name: string; from_status: string | null; qualification_status: string; rationale: string }
  | { type: "assumption"; key: string; label: string; from: number; value: number; rationale: string };
export type ProposalItem = (TaskItem | ChangeItem) & { status: "pending" | "confirmed" | "dismissed"; result?: string };
export interface Proposal {
  id: string;
  kind: "tasks" | "changes";
  items: ProposalItem[];
}

// ---------- Definitions sent to the model ----------

export const TOOL_DEFS = [
  {
    name: "get_snapshot",
    description:
      "The dashboard's own figures for one date, using exactly the definitions on screen: headline KPIs and targets, the funnel, every campaign's scorecard with its scale/change/stop verdict and bottleneck, the warm-vs-cold split, the projection to festival day, the cash model, team load and task counts. Start here for any question about overall performance, targets, campaigns or cash. Omit as_of to use the dashboard's selected date.",
    input_schema: {
      type: "object" as const,
      properties: { as_of: { type: "string", description: "Date as YYYY-MM-DD, or 'latest' for no cutoff. Omit to use the dashboard's selected date." } },
    },
  },
  {
    name: "run_sql",
    description:
      "Run one read-only Postgres SELECT (or WITH ... SELECT) against the product's database and get the rows back. Use it for anything get_snapshot does not cover: custom cuts, time between events, specific brands or deals, tasks, invoices, audit history, data-quality checks. Prefer the *_asof(date) functions so no later record leaks into an earlier date. Do the arithmetic in the query. Returns at most 200 rows, so aggregate or LIMIT.",
    input_schema: {
      type: "object" as const,
      properties: {
        sql: { type: "string", description: "A single SELECT statement." },
        purpose: { type: "string", description: "One short line saying what this query finds. Shown to the user above the result." },
      },
      required: ["sql", "purpose"],
    },
  },
  {
    name: "get_playbook",
    description:
      "The decision layer: the five bets (hypothesis, decision, thresholds, live KPI reading, expected contribution), the rule thresholds behind every scale/change/stop verdict, and the next-edition target model (sourced baseline, base and stretch scenarios, step-by-step arithmetic). Use it for questions about priorities, what to scale or stop and why, thresholds, or the plan numbers. Everything in the scenarios is an assumption; the baseline is measured.",
    input_schema: { type: "object" as const, properties: { as_of: { type: "string", description: "Date as YYYY-MM-DD or 'latest'. Omit to use the dashboard's selected date." } } },
  },
  {
    name: "propose_tasks",
    description:
      "Put one or more draft tasks in front of the user as confirmable cards. Nothing is saved until they press Confirm on a card, and they can edit or dismiss each one. Use when the user asks for actions, a plan or next steps, or when your analysis ends in a recommendation worth tracking. Each task should be specific, owned and dated, and its rationale should name the number that justifies it.",
    input_schema: {
      type: "object" as const,
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Imperative, specific, under 90 characters." },
              description: { type: "string", description: "What done looks like, in one or two sentences." },
              owner_id: { type: "string", description: "A team owner_id from the context block (e.g. T01)." },
              due_date: { type: "string", description: "YYYY-MM-DD. Count from the dashboard's clock date, not from today's real date." },
              priority: { type: "string", enum: ["low", "medium", "high"] },
              sponsor_campaign_id: { type: "string", description: "Link to a campaign if relevant (e.g. SC01)." },
              brand_id: { type: "string" },
              opportunity_id: { type: "string" },
              bet_id: { type: "string", description: "Link to a bet if relevant (B1 to B5)." },
              rationale: { type: "string", description: "The evidence for this task, with the number." },
            },
            required: ["title", "description", "owner_id", "due_date", "priority", "rationale"],
          },
        },
      },
      required: ["tasks"],
    },
  },
  {
    name: "propose_changes",
    description:
      "Put one or more changes to the system of record in front of the user as confirmable cards. Nothing changes until they press Confirm. Types: campaign_decision (record scale/change/stop/hold on a campaign and update its status), opportunity_stage (append a new stage version to an opportunity), qualification (append a new qualification version to a brand), assumption (change a model input by key). Use only when the user asks for the change or clearly agrees to it.",
    input_schema: {
      type: "object" as const,
      properties: {
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["campaign_decision", "opportunity_stage", "qualification", "assumption"] },
              sponsor_campaign_id: { type: "string" },
              verdict: { type: "string", enum: ["scale", "change", "stop", "hold"] },
              opportunity_id: { type: "string" },
              stage: { type: "string", enum: [...STAGES] },
              confirmed_value_inr: { type: "number", description: "Only for stage partner_confirmed; defaults to the proposed value." },
              brand_id: { type: "string" },
              qualification_status: { type: "string", enum: [...QUAL] },
              key: { type: "string", description: "Assumption key, for type assumption." },
              value: { type: "number", description: "New assumption value." },
              rationale: { type: "string", description: "Why, with the supporting number." },
            },
            required: ["type", "rationale"],
          },
        },
      },
      required: ["changes"],
    },
  },
];

// ---------- Execution ----------

export interface ToolOutcome {
  /** What goes back to the model. */
  content: string;
  isError?: boolean;
  /** What the UI shows for this step. */
  display: { title: string; sql?: string; columns?: string[]; rows?: unknown[][]; rowCount?: number; truncated?: boolean; ms?: number; note?: string; error?: string };
  proposal?: Proposal;
}

const resolveAsOf = (v: unknown, fallback: string | null): string | null => (typeof v === "string" && isDate(v) ? v : typeof v === "string" && /latest/i.test(v) ? null : fallback);
const clip = (s: string, n = 60000) => (s.length > n ? `${s.slice(0, n)}\n...[truncated]` : s);
const short = (n: number | null | undefined, d = 3) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

const TaskIn = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).default(""),
  owner_id: z.string().trim().min(1),
  due_date: z.string().refine(isDate, "due_date must be YYYY-MM-DD"),
  priority: z.enum(PRIORITY).default("medium"),
  sponsor_campaign_id: z.string().trim().nullish(),
  brand_id: z.string().trim().nullish(),
  opportunity_id: z.string().trim().nullish(),
  bet_id: z.string().trim().nullish(),
  rationale: z.string().trim().max(1000).default(""),
});

const ChangeIn = z.object({
  type: z.enum(["campaign_decision", "opportunity_stage", "qualification", "assumption"]),
  sponsor_campaign_id: z.string().trim().nullish(),
  verdict: z.enum(["scale", "change", "stop", "hold"]).nullish(),
  opportunity_id: z.string().trim().nullish(),
  stage: z.enum(STAGES).nullish(),
  confirmed_value_inr: z.number().nullish(),
  brand_id: z.string().trim().nullish(),
  qualification_status: z.enum(QUAL).nullish(),
  key: z.string().trim().nullish(),
  value: z.number().nullish(),
  rationale: z.string().trim().min(3).max(1000),
});

let proposalSeq = 0;
const newProposalId = () => `p${Date.now().toString(36)}${(proposalSeq++).toString(36)}`;

export async function runTool(name: string, input: unknown, ctx: { asOf: string | null }): Promise<ToolOutcome> {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  try {
    if (name === "run_sql") {
      const sql = String(args.sql ?? "");
      const purpose = String(args.purpose ?? "Query");
      try {
        const r = await runReadOnly(sql, 200);
        const rows = r.rows.map((row) => r.columns.map((c) => row[c]));
        return {
          content: clip(JSON.stringify({ columns: r.columns, rows, row_count: r.rowCount, truncated: r.truncated })),
          display: { title: purpose, sql, columns: r.columns, rows: rows.slice(0, 40), rowCount: r.rowCount, truncated: r.truncated, ms: r.ms },
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: `SQL error: ${msg}`, isError: true, display: { title: purpose, sql, error: msg } };
      }
    }

    if (name === "get_snapshot") {
      const asOf = resolveAsOf(args.as_of, ctx.asOf);
      const s = await getSnapshot(asOf);
      const out = {
        date_basis: asOf ?? `latest (data through ${s.meta.data_through})`,
        clock: s.meta.clock,
        festival_starts: s.kpis.event_starts_on,
        days_to_festival: s.kpis.days_to_event,
        targets: { version: s.kpis.target_version, qualified_brands_goal: s.kpis.qualified_brands_goal, confirmed_partnerships_goal: s.kpis.confirmed_partnerships_goal, app_derived_signed_value_goal_inr: s.kpis.signed_value_goal_inr, app_derived_cash_goal_inr: s.kpis.cash_collected_goal_inr },
        kpis: s.kpis,
        funnel: s.funnel.map((f) => ({ stage: f.stage, unit: f.unit, n: f.n, value_inr: f.value_inr, definition: f.definition })),
        first_touch_split: s.groups,
        campaigns: s.campaigns.map((c) => ({
          id: c.sponsor_campaign_id, name: c.campaign_name, channel: c.channel, owner: c.owner_name, status: c.status,
          verdict: c.verdict.code, verdict_reason: c.verdict.reason, bottleneck: c.bottleneck?.text ?? null, days_live: c.days_live,
          brands_touched: c.brands_touched, attempts: c.attempts, attempts_replied: c.attempts_replied, positive_replies: c.positive_replies,
          brands_replied: c.brands_replied, brands_met: c.brands_met, brands_qualified: c.brands_qualified, opportunities: c.opportunities,
          open_opportunities: c.open_opportunities, stalled_open: c.stalled_open, proposals: c.proposals, confirmed: c.confirmed, lost: c.lost, withdrawn: c.withdrawn,
          open_pipeline_value_inr: c.open_pipeline_value_inr, confirmed_value_inr: c.confirmed_value_inr, confirmed_cash_value_inr: c.confirmed_cash_value_inr,
          reply_rate: short(c.reply_rate), meeting_rate: short(c.meeting_rate), sign_rate: short(c.sign_rate), close_rate: short(c.close_rate),
          modelled_hours: c.hours, app_budget_inr: c.budget_inr, app_spend_inr: c.spend_inr,
        })),
        projection_model: { ...s.projection, by_campaign: s.projection.by_campaign.map((b) => ({ ...b, win_rate: short(b.win_rate), expected: short(b.expected, 2) })) },
        cash_model: { ...s.cash, deals: s.cash.deals },
        team_load: s.owners,
        tasks: s.tasks,
        diagnosis: s.insights.map((i) => ({ title: i.title, detail: i.detail, evidence: i.evidence, caveat: i.caveat ?? null })),
        provenance: "kpis, funnel, campaigns and first_touch_split are measured from the workbook (plus any app edits). projection_model, cash_model terms, modelled_hours and app_* fields are model outputs or app entries, not sourced facts.",
      };
      return {
        content: clip(JSON.stringify(out)),
        display: { title: `Dashboard figures as of ${asOf ?? "latest"}`, note: `${s.kpis.confirmed_partnerships} signed of ${s.kpis.confirmed_partnerships_goal ?? "?"} goal, ${s.kpis.brands_qualified} qualified, ${s.campaigns.length} campaigns` },
      };
    }

    if (name === "get_playbook") {
      const asOf = resolveAsOf(args.as_of, ctx.asOf);
      const [bets, plan, A] = await Promise.all([getBets(asOf), getPlan(), getAssumptions()]);
      const out = {
        date_basis: asOf ?? "latest",
        bets: bets.map((b) => ({
          id: b.bet_id, rank: b.rank, name: b.name, tagline: b.tagline, decision: b.decision, status: b.status, owner: b.owner_name,
          hypothesis: b.hypothesis, evidence: b.evidence, risk: b.risk, test_plan: b.test_plan,
          kpi: b.kpi_label, kpi_reading_from_data: b.kpi_value, kpi_note: b.kpi_note, scale_at: b.scale_at, stop_at: b.stop_at,
          scale_action: b.scale_action, change_action: b.change_action, stop_action: b.stop_action,
          expected_cash_base_inr: b.base_inr, expected_cash_stretch_inr: b.stretch_inr, budget_inr: b.budget_inr, hours: b.hours, confidence: b.confidence,
          priority_score_inr_per_hour: Math.round(b.score), open_tasks: b.open_tasks,
        })),
        rule_thresholds: Object.fromEntries(Object.entries(A).filter(([k]) => k.startsWith("rule_"))),
        payment_term_assumptions: Object.fromEntries(Object.entries(A).filter(([k]) => k.startsWith("cash_"))),
        target_model: {
          note: "baseline is measured from the last edition's workbook; every scenario input is an assumption",
          baseline: plan.baseline,
          shared: plan.shared,
          base: { ...plan.base, scenario: plan.base.scenario },
          stretch: { ...plan.stretch, scenario: plan.stretch.scenario },
          budget: plan.budget,
        },
      };
      return { content: clip(JSON.stringify(out)), display: { title: "Playbook: bets, rules and target model", note: `Base ${Math.round(plan.base.collected / 1000) / 100}L, stretch ${Math.round(plan.stretch.collected / 1000) / 100}L collected before the festival` } };
    }

    if (name === "propose_tasks") {
      const parsed = z.object({ tasks: z.array(TaskIn).min(1).max(8) }).safeParse(args);
      if (!parsed.success) return { content: `Invalid tasks: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, isError: true, display: { title: "Draft tasks", error: "The draft was not valid; retrying." } };
      const db = await getDb();
      const [team, camps] = await Promise.all([
        db.query<{ owner_id: string; owner_name: string }>("select owner_id, owner_name from team"),
        db.query<{ sponsor_campaign_id: string; campaign_name: string }>("select sponsor_campaign_id, campaign_name from sponsor_campaigns"),
      ]);
      const problems: string[] = [];
      const items: ProposalItem[] = parsed.data.tasks.map((t, i) => {
        const owner = team.rows.find((m) => m.owner_id === t.owner_id);
        if (!owner) problems.push(`tasks[${i}].owner_id "${t.owner_id}" is not a team member (${team.rows.map((m) => m.owner_id).join(", ")})`);
        const camp = t.sponsor_campaign_id ? camps.rows.find((c) => c.sponsor_campaign_id === t.sponsor_campaign_id) : null;
        if (t.sponsor_campaign_id && !camp) problems.push(`tasks[${i}].sponsor_campaign_id "${t.sponsor_campaign_id}" does not exist`);
        return {
          type: "task", status: "pending", title: t.title, description: t.description, owner_id: t.owner_id, owner_name: owner?.owner_name ?? null, due_date: t.due_date, priority: t.priority,
          sponsor_campaign_id: t.sponsor_campaign_id ?? null, campaign_name: camp?.campaign_name ?? null, brand_id: t.brand_id ?? null, opportunity_id: t.opportunity_id ?? null, bet_id: t.bet_id ?? null, rationale: t.rationale,
        };
      });
      if (problems.length) return { content: `Could not draft the tasks: ${problems.join("; ")}. Fix and call propose_tasks again.`, isError: true, display: { title: "Draft tasks", error: problems.join("; ") } };
      const proposal: Proposal = { id: newProposalId(), kind: "tasks", items };
      return {
        content: `${items.length} draft task(s) are now shown to the user as cards (proposal ${proposal.id}). They are NOT saved yet. Tell the user to confirm, edit or dismiss each card.`,
        display: { title: `Drafted ${items.length} task${items.length > 1 ? "s" : ""} for confirmation` },
        proposal,
      };
    }

    if (name === "propose_changes") {
      const parsed = z.object({ changes: z.array(ChangeIn).min(1).max(8) }).safeParse(args);
      if (!parsed.success) return { content: `Invalid changes: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, isError: true, display: { title: "Draft changes", error: "The draft was not valid; retrying." } };
      const db = await getDb();
      const problems: string[] = [];
      const items: ProposalItem[] = [];
      for (const [i, c] of parsed.data.changes.entries()) {
        if (c.type === "campaign_decision") {
          const camp = c.sponsor_campaign_id ? (await db.query<{ campaign_name: string }>("select campaign_name from sponsor_campaigns where sponsor_campaign_id = $1", [c.sponsor_campaign_id])).rows[0] : null;
          if (!camp || !c.verdict) problems.push(`changes[${i}]: campaign_decision needs an existing sponsor_campaign_id and a verdict`);
          else items.push({ type: "campaign_decision", status: "pending", sponsor_campaign_id: c.sponsor_campaign_id!, campaign_name: camp.campaign_name, verdict: c.verdict, rationale: c.rationale });
        } else if (c.type === "opportunity_stage") {
          const opp = c.opportunity_id ? (await db.query<{ brand_name: string; stage: string | null }>("select brand_name, stage from opportunities_asof('9999-12-31') where opportunity_id = $1", [c.opportunity_id])).rows[0] : null;
          if (!opp || !c.stage) problems.push(`changes[${i}]: opportunity_stage needs an existing opportunity_id and a stage`);
          else items.push({ type: "opportunity_stage", status: "pending", opportunity_id: c.opportunity_id!, brand_name: opp.brand_name, from_stage: opp.stage, stage: c.stage, confirmed_value_inr: c.confirmed_value_inr ?? null, rationale: c.rationale });
        } else if (c.type === "qualification") {
          const b = c.brand_id ? (await db.query<{ brand_name: string; qualification_status: string | null }>("select brand_name, qualification_status from brand_funnel_asof('9999-12-31') where brand_id = $1", [c.brand_id])).rows[0] : null;
          if (!b || !c.qualification_status) problems.push(`changes[${i}]: qualification needs an existing brand_id and a qualification_status`);
          else items.push({ type: "qualification", status: "pending", brand_id: c.brand_id!, brand_name: b.brand_name, from_status: b.qualification_status, qualification_status: c.qualification_status, rationale: c.rationale });
        } else {
          const a = c.key ? (await db.query<{ label: string; value: number }>("select label, value from assumptions where key = $1", [c.key])).rows[0] : null;
          if (!a || c.value == null) problems.push(`changes[${i}]: assumption needs an existing key and a numeric value`);
          else items.push({ type: "assumption", status: "pending", key: c.key!, label: a.label, from: Number(a.value), value: c.value, rationale: c.rationale });
        }
      }
      if (problems.length) return { content: `Could not draft the changes: ${problems.join("; ")}. Fix and call propose_changes again.`, isError: true, display: { title: "Draft changes", error: problems.join("; ") } };
      const proposal: Proposal = { id: newProposalId(), kind: "changes", items };
      return {
        content: `${items.length} draft change(s) are now shown to the user as cards (proposal ${proposal.id}). Nothing has changed yet. Tell the user to confirm or dismiss each card.`,
        display: { title: `Drafted ${items.length} change${items.length > 1 ? "s" : ""} for confirmation` },
        proposal,
      };
    }

    return { content: `Unknown tool "${name}".`, isError: true, display: { title: name, error: "Unknown tool" } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { content: `Tool error: ${msg}`, isError: true, display: { title: name, error: msg } };
  }
}

/** Carries out one confirmed proposal item. Returns a line for the action log. */
export async function executeItem(item: ProposalItem, edits: Record<string, unknown>, actor: string, asOf: string | null): Promise<string> {
  if (item.type === "task") {
    const t = { ...item, ...edits };
    const r = await createTask(
      { title: t.title, description: `${t.description}${t.rationale ? `\n\nWhy: ${t.rationale}` : ""}`, owner_id: t.owner_id, due_date: t.due_date, priority: t.priority, sponsor_campaign_id: t.sponsor_campaign_id, brand_id: t.brand_id, opportunity_id: t.opportunity_id, bet_id: t.bet_id, source: "analyst", source_note: "Proposed by the analyst, confirmed by the user" },
      actor,
    );
    return `Task #${r.id} created: "${t.title}" (owner ${t.owner_id}, due ${t.due_date}, ${t.priority} priority)`;
  }
  if (item.type === "campaign_decision") {
    await recordDecision({ subject_type: "campaign", subject_id: item.sponsor_campaign_id, verdict: item.verdict, rationale: item.rationale, as_of: asOf }, actor);
    return `Decision recorded: ${item.verdict.toUpperCase()} ${item.campaign_name}; campaign status updated`;
  }
  if (item.type === "opportunity_stage") {
    const r = await setOpportunityStage(item.opportunity_id, { stage: item.stage, confirmed_value_inr: item.confirmed_value_inr ?? undefined, as_of: asOf }, actor);
    return `Opportunity ${item.opportunity_id} (${item.brand_name}) moved to ${item.stage}, effective ${r.effective_at}`;
  }
  if (item.type === "qualification") {
    const r = await setQualification(item.brand_id, { qualification_status: item.qualification_status, reason: item.rationale, as_of: asOf }, actor);
    return `Brand ${item.brand_id} (${item.brand_name}) qualification set to ${item.qualification_status}, effective ${r.effective_at}`;
  }
  await updateAssumptions({ [item.key]: item.value }, actor);
  return `Assumption "${item.label}" changed from ${item.from} to ${item.value}`;
}
