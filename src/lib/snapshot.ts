/**
 * Assembles the views the pages need: the overview snapshot, the diagnosis
 * (insights), the plan, the bets and the backtest.
 */
import { getDb } from "./bootstrap";
import {
  asOfParam,
  cashModel,
  dataVersion,
  getAssumptions,
  getBaseline,
  getCampaigns,
  getFunnel,
  getKpis,
  getOpportunities,
  judge,
  memo,
  project,
  type Assumptions,
  type Campaign,
  type CampaignRow,
  type Cash,
  type FunnelStep,
  type Kpis,
  type Opportunity,
  type Projection,
  type VerdictCode,
} from "./metrics";
import { computePlan, DEFAULT_SCENARIOS, type PlanResult, type PlanShared, type Scenario } from "./plan-model";
import { addDays, diffDays, fmtDate } from "./time";

const fixed = (x: number, d: number) => (Math.round(x * 10 ** d + 1e-7) / 10 ** d).toFixed(d);
const inr = (n: number) => {
  const a = Math.abs(n);
  if (a >= 100000) return `₹${fixed(n / 100000, a >= 1000000 ? 1 : 2)}L`;
  if (a >= 1000) return `₹${Math.round(n / 1000)}k`;
  return `₹${Math.round(n)}`;
};
const pct = (n: number | null) => (n == null ? "n/a" : `${Math.round(n * 100)}%`);

// ---------- Insights ----------

export interface Insight {
  id: string;
  tone: "risk" | "opportunity" | "info";
  title: string;
  detail: string;
  evidence: { label: string; value: string }[];
  /** What the numbers cannot tell us. */
  caveat?: string;
  action?: { title: string; description: string; priority: "low" | "medium" | "high"; owner_id?: string | null; sponsor_campaign_id?: string | null; bet_id?: string | null; due_in_days: number };
}

export interface TaskSummary {
  open: number;
  overdue: number;
  due_soon: number;
  blocked: number;
  done: number;
  by_owner: { owner_id: string | null; owner_name: string | null; open: number; overdue: number }[];
}

export interface OwnerLoad {
  owner_id: string;
  owner_name: string;
  brands: number;
  brands_signed: number;
  open_opportunities: number;
  signed: number;
  signed_value_inr: number;
  open_tasks: number;
}

interface Extras {
  multi: { n: number; signed: number; avg_value: number | null; other_n: number; other_avg: number | null }[];
  act: { linked_n: number; linked_avg: number | null; other_n: number; other_avg: number | null }[];
}

function buildInsights(k: Kpis, camps: Campaign[], opps: Opportunity[], cash: Cash, proj: Projection, tasks: TaskSummary, owners: OwnerLoad[], x: Extras, A: Assumptions): Insight[] {
  const out: Insight[] = [];
  const warm = camps.filter((c) => c.warm);
  const cold = camps.filter((c) => !c.warm);
  const s = (xs: Campaign[], f: (c: Campaign) => number) => xs.reduce((a, c) => a + f(c), 0);
  const coldAttempts = s(cold, (c) => c.attempts);
  const coldSigned = s(cold, (c) => c.confirmed);
  const warmSigned = s(warm, (c) => c.confirmed);

  if (k.attempts >= 20 && coldAttempts > 0 && k.confirmed_partnerships > 0) {
    const share = coldAttempts / k.attempts;
    out.push({
      id: "channel-mix",
      tone: coldSigned === 0 ? "risk" : "info",
      title:
        coldSigned === 0
          ? `Cold outreach is ${pct(share)} of the effort and none of the signed deals`
          : `Cold outreach is ${pct(share)} of attempts and ${coldSigned} of ${k.confirmed_partnerships} signed deals`,
      detail: `Email and LinkedIn campaigns account for ${coldAttempts} of ${k.attempts} attempts. Introductions and inbound requests account for ${warmSigned} of ${k.confirmed_partnerships} signed deals.`,
      evidence: [
        { label: "Cold: attempts / meetings / signed", value: `${coldAttempts} / ${s(cold, (c) => c.brands_met)} / ${coldSigned}` },
        { label: "Warm + inbound: attempts / meetings / signed", value: `${s(warm, (c) => c.attempts)} / ${s(warm, (c) => c.brands_met)} / ${warmSigned}` },
        { label: "Cold pipeline still open", value: inr(s(cold, (c) => c.open_pipeline_value_inr)) },
      ],
      caveat: "Campaign attribution is the recorded source, not proof the channel caused the outcome.",
      action: { title: "Move cold-outreach hours to introductions", description: "Reassign the weekly hours spent on cold email to sourcing connectors for target brands.", priority: "high", bet_id: "B4", due_in_days: 3 },
    });
  }

  const stalled = opps.filter((o) => ["prospecting", "contacted", "proposal_sent", "negotiating"].includes(o.stage ?? "") && (o.days_in_stage ?? 0) > A.rule_stall_days);
  if (stalled.length) {
    const val = stalled.reduce((a, o) => a + (o.proposed_value_inr ?? 0), 0);
    const neg = stalled.filter((o) => o.stage === "negotiating");
    out.push({
      id: "stalled",
      tone: "risk",
      title: `${stalled.length} open deals worth ${inr(val)} have not moved in over ${A.rule_stall_days} days`,
      detail: `Signed deals took about ${proj.cycle_days} days from opportunity to signature. ${neg.length} of the stalled deals are in negotiation. Open pipeline value is not a forecast while these sit still.`,
      evidence: [
        { label: "Stalled, by stage", value: ["prospecting", "contacted", "proposal_sent", "negotiating"].map((st) => `${st.replace("_", " ")} ${stalled.filter((o) => o.stage === st).length}`).join(", ") },
        { label: "Longest wait", value: `${Math.max(...stalled.map((o) => o.days_in_stage ?? 0))} days` },
        { label: "Open pipeline, total", value: inr(k.open_pipeline_value_inr) },
      ],
      caveat: "The workbook records no reason for a stall or a loss.",
      action: { title: "Close or kill every stalled deal", description: `Review the ${stalled.length} open deals with no stage change in ${A.rule_stall_days}+ days. Give each a dated next step or mark it lost.`, priority: "high", due_in_days: 4 },
    });
  }

  if (k.confirmed_partnerships_goal != null) {
    const gap = k.confirmed_partnerships - k.confirmed_partnerships_goal;
    const projGap = proj.applicable ? proj.expected_confirmed - k.confirmed_partnerships_goal : gap;
    out.push({
      id: "target",
      tone: projGap < 0 ? "risk" : "opportunity",
      title:
        gap >= 0
          ? `Signed partnerships are at goal: ${k.confirmed_partnerships} of ${k.confirmed_partnerships_goal}`
          : proj.applicable
            ? `Signed partnerships: ${k.confirmed_partnerships} of ${k.confirmed_partnerships_goal}, heading for about ${proj.expected_confirmed.toFixed(1)}`
            : `Signed partnerships finished ${-gap} short: ${k.confirmed_partnerships} of ${k.confirmed_partnerships_goal}`,
      detail: `Qualified brands are at ${k.brands_qualified} of ${k.qualified_brands_goal}. Target version in force: ${k.target_version}.`,
      evidence: [
        { label: "Signed / goal", value: `${k.confirmed_partnerships} / ${k.confirmed_partnerships_goal}` },
        { label: "Qualified / goal", value: `${k.brands_qualified} / ${k.qualified_brands_goal}` },
        ...(proj.applicable ? [{ label: "Projected by festival day", value: `${proj.expected_confirmed.toFixed(1)} (range ${proj.low.toFixed(0)} to ${proj.high.toFixed(0)})` }] : []),
      ],
    });
  }

  if (cash.signed_cash_inr > 0) {
    if (cash.received_inr === 0) {
      out.push({
        id: "no-receipts",
        tone: "risk",
        title: `${inr(cash.signed_cash_inr)} is signed in cash deals and no receipt is recorded`,
        detail: "Signed value in the workbook is a reported amount, not proof of payment. Until invoices and receipts are logged here, cash collected cannot be measured.",
        evidence: [
          { label: "Signed, cash-type", value: inr(cash.signed_cash_inr) },
          { label: "Invoiced / received", value: `${inr(cash.invoiced_inr)} / ${inr(cash.received_inr)}` },
          { label: "Signed, in-kind (not cash)", value: inr(cash.signed_in_kind_inr) },
        ],
        action: { title: "Raise invoices for every signed cash partnership", description: "Create an invoice per signed cash deal in Collections, then record receipts as they arrive.", priority: "high", bet_id: "B2", due_in_days: 2 },
      });
    }
    if (cash.at_risk_inr > 0) {
      const late = cash.deals.filter((d) => d.at_risk_inr > 0);
      out.push({
        id: "late-cash",
        tone: "risk",
        title: `${inr(cash.at_risk_inr)} of signed cash is due after the festival on current terms`,
        detail: `Terms assumed: ${cash.terms}. ${late.length} deals were signed too close to the festival for those terms to deliver in time.`,
        evidence: [
          { label: "Due in time / signed cash", value: `${inr(cash.due_in_time_inr)} / ${inr(cash.signed_cash_inr)} (${pct(cash.in_time_share)})` },
          { label: "Latest signature", value: late.length ? `${late[late.length - 1].brand_name}, ${late[late.length - 1].days_before_event} days before` : "n/a" },
        ],
        caveat: "Payment terms are an assumption (Assumptions, cash group). The workbook does not record contract terms.",
        action: { title: "Pull payment dates forward on late-signed deals", description: `Ask the ${late.length} partners who signed inside the terms window for an advance or an earlier due date.`, priority: "high", bet_id: "B2", due_in_days: 2 },
      });
    }
  }

  const m = x.multi[0];
  if (m && m.n >= 3 && m.other_n >= 3 && m.avg_value != null && m.other_avg != null) {
    out.push({
      id: "multi-thread",
      tone: "opportunity",
      title: `Warm deals with a second channel signed ${m.signed} of ${m.n}, at ${(m.avg_value / m.other_avg).toFixed(1)}x the deal size`,
      detail: "Brands that came in warm and were then followed up through a second campaign signed more often and for more than warm brands touched by one campaign only.",
      evidence: [
        { label: "Warm + second channel", value: `${m.signed} of ${m.n} signed, average ${inr(m.avg_value)}` },
        { label: "Warm, single channel", value: `${m.other_n} signed deals, average ${inr(m.other_avg)}` },
      ],
      caveat: `An association across ${m.n} brands. It does not show the second touch caused the bigger deal.`,
      action: { title: "Add a second contact on LinkedIn for every warm deal in proposal", description: "Use LinkedIn to reach a second decision maker at each warm brand before the proposal goes out.", priority: "medium", bet_id: "B4", sponsor_campaign_id: "SC03", due_in_days: 5 },
    });
  }

  const a = x.act[0];
  if (a && a.linked_n > 0 && a.linked_avg != null && a.other_avg != null) {
    out.push({
      id: "activation",
      tone: "opportunity",
      title: `Deals tied to an attendee campaign average ${inr(a.linked_avg)}, against ${inr(a.other_avg)} for the rest`,
      detail: `${a.linked_n} signed partnerships are linked to a named attendee-acquisition campaign.`,
      evidence: [
        { label: "Activation-linked", value: `${a.linked_n} deals, average ${inr(a.linked_avg)}` },
        { label: "Not linked", value: `${a.other_n} deals, average ${inr(a.other_avg)}` },
      ],
      caveat: "The link records an association. It does not establish that the activation raised attendance or the deal value.",
    });
  }

  const top = [...owners].sort((p, q) => q.brands - p.brands)[0];
  if (top && k.brands_researched > 0 && top.brands / k.brands_researched > 0.5) {
    out.push({
      id: "owner-load",
      tone: "risk",
      title: `${top.owner_name} owns ${top.brands} of ${k.brands_researched} brands`,
      detail: `That is ${pct(top.brands / k.brands_researched)} of the list on one person. ${top.brands_signed} of those brands have signed.`,
      evidence: owners.map((o) => ({ label: o.owner_name, value: `owns ${o.brands} brands; closing ${o.open_opportunities} open deals; ${o.signed} deals signed` })),
      action: { title: "Rebalance brand ownership across the team", description: "Spread the brand list so follow-ups do not queue behind one inbox.", priority: "medium", due_in_days: 5 },
    });
  }

  if (tasks.overdue > 0) {
    out.push({
      id: "overdue",
      tone: "risk",
      title: `${tasks.overdue} tasks are overdue`,
      detail: `${tasks.open} tasks are open, ${tasks.blocked} are blocked.`,
      evidence: tasks.by_owner.filter((o) => o.overdue > 0).map((o) => ({ label: o.owner_name ?? "Unassigned", value: `${o.overdue} overdue of ${o.open} open` })),
    });
  }
  return out;
}

// ---------- Snapshot ----------

export interface Snapshot {
  meta: {
    as_of: string | null;
    clock: string;
    is_latest: boolean;
    data_through: string;
    data_version: string;
    source_label: string;
    event: { event_name: string; history_start: string; history_end: string; event_starts_at: string; event_ends_at: string };
    quality: { table: string; raw: number; unique: number }[];
  };
  kpis: Kpis;
  funnel: FunnelStep[];
  campaigns: Campaign[];
  groups: { key: "warm" | "cold"; label: string; brands: number; attempts: number; replied: number; met: number; qualified: number; opportunities: number; proposals: number; signed: number; value_inr: number; open_value_inr: number; hours: number }[];
  projection: Projection;
  cash: Cash;
  insights: Insight[];
  owners: OwnerLoad[];
  tasks: TaskSummary;
}

export async function getTaskSummary(clock: string): Promise<TaskSummary> {
  const db = await getDb();
  const r = await db.query<{ owner_id: string | null; owner_name: string | null; open: number; overdue: number; due_soon: number; blocked: number; done: number }>(
    `select t.owner_id, m.owner_name,
            count(*) filter (where t.status <> 'done')::int as open,
            count(*) filter (where t.status <> 'done' and t.due_date < $1::date)::int as overdue,
            count(*) filter (where t.status <> 'done' and t.due_date >= $1::date and t.due_date <= $1::date + 7)::int as due_soon,
            count(*) filter (where t.status = 'blocked')::int as blocked,
            count(*) filter (where t.status = 'done')::int as done
     from tasks t left join team m on m.owner_id = t.owner_id group by t.owner_id, m.owner_name order by 3 desc`,
    [clock],
  );
  const sum = (f: (x: (typeof r.rows)[number]) => number) => r.rows.reduce((a, x) => a + f(x), 0);
  return {
    open: sum((x) => x.open),
    overdue: sum((x) => x.overdue),
    due_soon: sum((x) => x.due_soon),
    blocked: sum((x) => x.blocked),
    done: sum((x) => x.done),
    by_owner: r.rows.map((x) => ({ owner_id: x.owner_id, owner_name: x.owner_name, open: x.open, overdue: x.overdue })),
  };
}

export function getSnapshot(asOf: string | null): Promise<Snapshot> {
  return memo(`snapshot:${asOfParam(asOf)}`, () => buildSnapshot(asOf));
}

async function buildSnapshot(asOf: string | null): Promise<Snapshot> {
  const db = await getDb();
  const p = asOfParam(asOf);
  const [kpis, funnel, campaigns, opps, A, version] = await Promise.all([getKpis(asOf), getFunnel(asOf), getCampaigns(asOf), getOpportunities(asOf), getAssumptions(), dataVersion()]);
  const [ownersQ, groupsQ, multiQ, actQ, eventQ, metaQ, qualityQ, tasks] = await Promise.all([
    db.query<OwnerLoad>(
      `select m.owner_id, m.owner_name,
              (select count(*) from brand_funnel_asof($1::date) b where b.owner_id = m.owner_id)::int as brands,
              (select count(*) from brand_funnel_asof($1::date) b where b.owner_id = m.owner_id and b.confirmed_partnerships > 0)::int as brands_signed,
              (select count(*) from opportunities_asof($1::date) o where o.owner_id = m.owner_id and o.stage in ('prospecting','contacted','proposal_sent','negotiating'))::int as open_opportunities,
              (select count(*) from opportunities_asof($1::date) o where o.owner_id = m.owner_id and o.stage = 'partner_confirmed')::int as signed,
              (select coalesce(sum(o.confirmed_value_inr), 0) from opportunities_asof($1::date) o where o.owner_id = m.owner_id and o.stage = 'partner_confirmed')::bigint as signed_value_inr,
              (select count(*) from tasks t where t.owner_id = m.owner_id and t.status <> 'done')::int as open_tasks
       from team m order by m.owner_id`,
      [p],
    ),
    db.query<{ key: "warm" | "cold"; brands: number; attempts: number; replied: number; met: number; qualified: number; opportunities: number; proposals: number; signed: number; value_inr: number; open_value_inr: number }>(
      `select case when first_touch_channel in ('introduction','web_inbound') then 'warm' else 'cold' end as key,
              count(*)::int as brands, coalesce(sum(attempts), 0)::int as attempts,
              count(*) filter (where replied)::int as replied, count(*) filter (where meeting_held)::int as met,
              count(*) filter (where qualification_status = 'qualified')::int as qualified,
              coalesce(sum(opportunities), 0)::int as opportunities, count(*) filter (where reached_proposal)::int as proposals,
              coalesce(sum(confirmed_partnerships), 0)::int as signed, coalesce(sum(confirmed_value_inr), 0)::bigint as value_inr,
              coalesce(sum(open_pipeline_value_inr), 0)::bigint as open_value_inr
       from brand_funnel_asof($1::date) where first_touch_channel is not null group by 1`,
      [p],
    ),
    db.query<Extras["multi"][number]>(
      `with b as (
         select f.*, (select count(distinct i.sponsor_campaign_id) from interactions_asof($1::date) i where i.brand_id = f.brand_id) as n_campaigns
         from brand_funnel_asof($1::date) f where f.first_touch_channel in ('introduction','web_inbound')
       )
       select count(*) filter (where n_campaigns > 1)::int as n,
              count(*) filter (where n_campaigns > 1 and confirmed_partnerships > 0)::int as signed,
              (avg(confirmed_value_inr) filter (where n_campaigns > 1 and confirmed_partnerships > 0))::float as avg_value,
              count(*) filter (where n_campaigns = 1 and confirmed_partnerships > 0)::int as other_n,
              (avg(confirmed_value_inr) filter (where n_campaigns = 1 and confirmed_partnerships > 0))::float as other_avg
       from b`,
      [p],
    ),
    db.query<Extras["act"][number]>(
      `select count(*) filter (where a.activation_id is not null)::int as linked_n,
              (avg(o.confirmed_value_inr) filter (where a.activation_id is not null))::float as linked_avg,
              count(*) filter (where a.activation_id is null)::int as other_n,
              (avg(o.confirmed_value_inr) filter (where a.activation_id is null))::float as other_avg
       from opportunities_asof($1::date) o
       left join sponsor_activations a on a.opportunity_id = o.opportunity_id and a.linked_at < ($1::date + 1)
       where o.stage = 'partner_confirmed'`,
      [p],
    ),
    db.query<Snapshot["meta"]["event"]>("select event_name, history_start, history_end, event_starts_at, event_ends_at from event limit 1"),
    db.query<{ key: string; value: string }>("select key, value from meta"),
    db.query<{ table: string; raw: number; unique: number }>(
      `select 'sponsor_interactions' as "table", (select count(*) from sponsor_interactions_raw)::int as raw, (select count(*) from sponsor_interactions)::int as "unique"
       union all select 'brand_qualification_history', (select count(*) from brand_qualification_history_raw)::int, (select count(*) from brand_qualification_history)::int
       union all select 'opportunity_history', (select count(*) from opportunity_history_raw)::int, (select count(*) from opportunity_history)::int`,
    ),
    getTaskSummary(kpis.clock),
  ]);
  const projection = project(campaigns, opps, kpis, A);
  const cash = cashModel(opps, kpis, A);
  const meta = Object.fromEntries(metaQ.rows.map((r) => [r.key, r.value]));
  const hoursOf = (warm: boolean) => Math.round(campaigns.filter((c) => c.warm === warm).reduce((a, c) => a + c.hours, 0));
  return {
    meta: {
      as_of: asOf && p !== "9999-12-31" ? p : null,
      clock: kpis.clock,
      is_latest: p === "9999-12-31",
      data_through: kpis.clock,
      data_version: version,
      source_label: meta.source_label ?? "",
      event: eventQ.rows[0],
      quality: qualityQ.rows,
    },
    kpis,
    funnel,
    campaigns,
    groups: (["warm", "cold"] as const).map((key) => {
      const g = groupsQ.rows.find((r) => r.key === key);
      return {
        key,
        label: key === "warm" ? "Introductions + inbound" : "Cold email + LinkedIn",
        brands: g?.brands ?? 0, attempts: g?.attempts ?? 0, replied: g?.replied ?? 0, met: g?.met ?? 0, qualified: g?.qualified ?? 0,
        opportunities: g?.opportunities ?? 0, proposals: g?.proposals ?? 0, signed: g?.signed ?? 0,
        value_inr: g?.value_inr ?? 0, open_value_inr: g?.open_value_inr ?? 0, hours: hoursOf(key === "warm"),
      };
    }),
    projection,
    cash,
    insights: buildInsights(kpis, campaigns, opps, cash, projection, tasks, ownersQ.rows, { multi: multiQ.rows, act: actQ.rows }, A),
    owners: ownersQ.rows,
    tasks,
  };
}

// ---------- Plan and bets ----------

export interface Bet {
  bet_id: string; rank: number; name: string; tagline: string; hypothesis: string; evidence: string; decision: string;
  owner_id: string | null; owner_name: string | null; budget_inr: number; hours: number; timeline: string;
  base_inr: number; stretch_inr: number; confidence: number;
  kpi_key: string; kpi_label: string; kpi_unit: string; scale_at: number; stop_at: number; higher_is_better: boolean;
  test_plan: string; risk: string; scale_action: string; change_action: string; stop_action: string; status: string;
  /** Live reading of the KPI from the data at the selected date (null = the data cannot measure it yet). */
  kpi_value: number | null;
  kpi_note: string;
  reading: "SCALE" | "CHANGE" | "STOP" | "NO DATA";
  /** Expected rupees collected before the festival, per team hour, weighted by confidence. */
  score: number;
  open_tasks: number;
}

export interface Plan {
  baseline: Awaited<ReturnType<typeof getBaseline>>;
  shared: PlanShared;
  base: PlanResult;
  stretch: PlanResult;
  budget: { available_inr: number; committed_inr: number; hours_available: number; hours_committed: number };
}

function scenarioFrom(A: Assumptions, key: "base" | "stretch"): Scenario {
  const d = DEFAULT_SCENARIOS[key];
  const g = (k: string, fallback: number) => (Number.isFinite(A[`plan_${key}_${k}`]) ? A[`plan_${key}_${k}`] : fallback);
  const share = g("cash_share", 0);
  return {
    key,
    label: d.label,
    collect: g("collect", d.collect),
    cashShare: share > 0 ? share : null,
    renewRate: g("renew_rate", d.renewRate),
    renewUplift: g("renew_uplift", d.renewUplift),
    introBrands: g("intro_brands", d.introBrands),
    inboundBrands: g("inbound_brands", d.inboundBrands),
    priceUplift: g("price_uplift", d.priceUplift),
    activations: g("activations", d.activations),
    activationPremium: g("activation_premium", d.activationPremium),
    titleValue: g("title_value", d.titleValue),
    closers: g("closers", d.closers),
  };
}

export async function getPlan(): Promise<Plan> {
  const db = await getDb();
  const [baseline, A, bets] = await Promise.all([getBaseline(), getAssumptions(), db.query<{ budget_inr: number; hours: number; decision: string }>("select budget_inr, hours, decision from bets")]);
  const shared: PlanShared = { inventorySlots: A.plan_inventory_slots ?? 55, signingWeeks: A.plan_signing_weeks ?? 10, renewMeetingRate: A.plan_renew_meeting_rate ?? 0.8 };
  const funded = bets.rows.filter((b) => b.decision !== "reject" && b.decision !== "park");
  return {
    baseline,
    shared,
    base: computePlan(baseline, scenarioFrom(A, "base"), shared),
    stretch: computePlan(baseline, scenarioFrom(A, "stretch"), shared),
    budget: {
      available_inr: A.plan_budget_inr ?? 0,
      committed_inr: funded.reduce((a, b) => a + b.budget_inr, 0),
      hours_available: A.plan_team_hours ?? 0,
      hours_committed: funded.reduce((a, b) => a + b.hours, 0),
    },
  };
}

export async function getBets(asOf: string | null): Promise<Bet[]> {
  const db = await getDb();
  const [rows, plan, snap] = await Promise.all([
    db.query<Bet>(
      `select b.*, m.owner_name, (select count(*) from tasks t where t.bet_id = b.bet_id and t.status <> 'done')::int as open_tasks
       from bets b left join team m on m.owner_id = b.owner_id order by b.rank`,
    ),
    getPlan(),
    getSnapshot(asOf),
  ]);
  const intro = snap.campaigns.filter((c) => c.channel === "introduction");
  const introBrands = intro.reduce((a, c) => a + c.brands_touched, 0);
  const act = snap.insights.find((i) => i.id === "activation");
  const k = snap.kpis;
  const live: Record<string, { value: number | null; note: string }> = {
    renewal_rate: { value: null, note: "No renewal records exist yet. This reading starts with next edition's data." },
    cash_received_share: {
      value: snap.cash.signed_cash_inr > 0 ? snap.cash.received_inr / snap.cash.signed_cash_inr : null,
      note: `${inr(snap.cash.received_inr)} received of ${inr(snap.cash.signed_cash_inr)} signed in cash deals (collections ledger).`,
    },
    avg_signed_value: {
      value: k.confirmed_partnerships > 0 ? k.confirmed_value_inr / k.confirmed_partnerships : null,
      note: `${inr(k.confirmed_value_inr)} across ${k.confirmed_partnerships} signed deals.`,
    },
    intro_sign_rate: {
      value: introBrands > 0 ? intro.reduce((a, c) => a + c.confirmed, 0) / introBrands : null,
      note: `${intro.reduce((a, c) => a + c.confirmed, 0)} signed of ${introBrands} introduced brands.`,
    },
    activation_premium: (() => {
      const m = act?.evidence ?? [];
      const o = snap.campaigns.length ? null : null;
      void o;
      return { value: null as number | null, note: m.map((e) => `${e.label}: ${e.value}`).join("; ") || "No activation-linked signed deals yet." };
    })(),
  };
  // Activation premium needs the raw averages, not the formatted evidence.
  const actQ = await db.query<{ linked: number | null; other: number | null; n: number }>(
    `select (avg(o.confirmed_value_inr) filter (where a.activation_id is not null))::float as linked,
            (avg(o.confirmed_value_inr) filter (where a.activation_id is null))::float as other,
            count(*) filter (where a.activation_id is not null)::int as n
     from opportunities_asof($1::date) o left join sponsor_activations a on a.opportunity_id = o.opportunity_id and a.linked_at < ($1::date + 1)
     where o.stage = 'partner_confirmed'`,
    [asOfParam(asOf)],
  );
  const ar = actQ.rows[0];
  if (ar?.linked != null && ar.other != null && ar.other > 0) {
    live.activation_premium = { value: ar.linked / ar.other - 1, note: `${ar.n} activation-linked deals average ${inr(ar.linked)} against ${inr(ar.other)} for the rest. Association only.` };
  }
  const stepOf = (p: PlanResult, id: string) => p.steps.find((s) => s.betId === id)?.collected ?? 0;
  return rows.rows.map((b) => {
    const l = live[b.kpi_key] ?? { value: null, note: "" };
    const base = stepOf(plan.base, b.bet_id);
    const reading: Bet["reading"] = l.value == null ? "NO DATA" : l.value >= Number(b.scale_at) ? "SCALE" : l.value < Number(b.stop_at) ? "STOP" : "CHANGE";
    return {
      ...b,
      scale_at: Number(b.scale_at),
      stop_at: Number(b.stop_at),
      confidence: Number(b.confidence),
      base_inr: base,
      stretch_inr: stepOf(plan.stretch, b.bet_id),
      kpi_value: l.value,
      kpi_note: l.note,
      reading,
      score: b.hours > 0 ? (base * Number(b.confidence)) / b.hours : 0,
    };
  });
}

// ---------- Backtest: what the rules and the projection would have said, day by day ----------

export interface Backtest {
  rules: {
    sponsor_campaign_id: string;
    campaign_name: string;
    final: VerdictCode;
    timeline: { from: string; code: VerdictCode }[];
    first_decisive: { code: VerdictCode; on: string; attempts_then: number; attempts_final: number; brands_then: number; signed_then: number } | null;
  }[];
  projection: { day: string; signed: number; expected: number; low: number; high: number; goal: number | null }[];
  final_signed: number;
  event_starts_on: string;
}

export async function getBacktest(): Promise<Backtest> {
  const db = await getDb();
  const v = await dataVersion();
  const key = `backtest:${v}`;
  const g = globalThis as unknown as { __soundcheckBacktest?: { key: string; value: Backtest } };
  if (g.__soundcheckBacktest?.key === key) return g.__soundcheckBacktest.value;

  const A = await getAssumptions();
  const ev = (await db.query<{ start: string; ends: string; through: string; event: string }>(
    "select min(history_start)::text as start, max(history_end)::text as ends, data_through()::text as through, min(event_starts_at)::date::text as event from event",
  )).rows[0];
  const daily = await db.query<CampaignRow & { day: string }>(
    `select d::date::text as day, m.* from generate_series($1::timestamp, $2::timestamp, interval '1 day') d
     cross join lateral campaign_metrics_asof(d::date) m order by 1`,
    [ev.start, ev.through],
  );
  const byCampaign = new Map<string, (CampaignRow & { day: string })[]>();
  for (const r of daily.rows) {
    if (!byCampaign.has(r.sponsor_campaign_id)) byCampaign.set(r.sponsor_campaign_id, []);
    byCampaign.get(r.sponsor_campaign_id)!.push(r);
  }
  const rules: Backtest["rules"] = [];
  for (const [id, rows] of byCampaign) {
    const timeline: { from: string; code: VerdictCode }[] = [];
    let first: Backtest["rules"][number]["first_decisive"] = null;
    const last = rows[rows.length - 1];
    for (const r of rows) {
      const daysLive = r.first_activity_at ? diffDays(r.day, r.first_activity_at) : null;
      const code = judge(r, daysLive, A).code;
      if (!timeline.length || timeline[timeline.length - 1].code !== code) timeline.push({ from: r.day, code });
      if (!first && (code === "STOP" || code === "SCALE" || code === "CHANGE")) {
        first = { code, on: r.day, attempts_then: r.attempts, attempts_final: last.attempts, brands_then: r.brands_touched, signed_then: r.confirmed };
      }
    }
    rules.push({ sponsor_campaign_id: id, campaign_name: last.campaign_name, final: timeline[timeline.length - 1].code, timeline, first_decisive: first });
  }

  const projection: Backtest["projection"] = [];
  for (let day = addDays(ev.start, 13); day <= ev.event; day = addDays(day, 7)) {
    const [k, camps, opps] = await Promise.all([getKpis(day), getCampaigns(day), getOpportunities(day)]);
    const p = project(camps, opps, k, A);
    projection.push({ day, signed: k.confirmed_partnerships, expected: p.expected_confirmed, low: p.low, high: p.high, goal: k.confirmed_partnerships_goal });
  }
  const finalK = await getKpis(ev.event);
  const value: Backtest = { rules, projection, final_signed: finalK.confirmed_partnerships, event_starts_on: ev.event };
  g.__soundcheckBacktest = { key, value };
  return value;
}

export { inr as fmtInr, fmtDate };
