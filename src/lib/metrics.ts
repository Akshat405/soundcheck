/**
 * Everything the dashboard shows is assembled here from the as-of SQL
 * functions. The AI analyst calls the same functions, so a number on screen
 * and a number in chat always come from one definition.
 */
import { getDb } from "./bootstrap";
import { LATEST } from "./schema";
import { isDate, addDays, diffDays } from "./time";
import type { Baseline } from "./plan-model";

export type Num = number;
export type Assumptions = Record<string, number>;

export const asOfParam = (asOf: string | null | undefined) => (isDate(asOf) ? asOf : LATEST);

const WARM_CHANNELS = ["introduction", "web_inbound"];

// A tiny cache keyed by data version, so repeated dashboard reads are instant
// and every write (which bumps the version) invalidates everything at once.
const cache = new Map<string, unknown>();
let cachedVersion = "";
export async function dataVersion(): Promise<string> {
  const db = await getDb();
  const r = await db.query<{ value: string }>("select value from meta where key = 'data_version'");
  return r.rows[0]?.value ?? "0";
}
export async function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const v = await dataVersion();
  if (v !== cachedVersion) {
    cache.clear();
    cachedVersion = v;
  }
  if (cache.has(key)) return cache.get(key) as T;
  const out = await fn();
  cache.set(key, out);
  return out;
}

export async function getAssumptions(): Promise<Assumptions> {
  const db = await getDb();
  const r = await db.query<{ key: string; value: number }>("select key, value from assumptions");
  return Object.fromEntries(r.rows.map((x) => [x.key, Number(x.value)]));
}

// ---------- Types ----------

export interface Kpis {
  as_of_date: string;
  clock: string;
  event_starts_on: string;
  days_to_event: number;
  brands_researched: number;
  contacts_known: number;
  brands_touched: number;
  contacts_touched: number;
  attempts: number;
  outbound_sent: number;
  attempts_replied: number;
  positive_replies: number;
  brands_replied: number;
  brands_positive: number;
  brands_met: number;
  meetings_held: number;
  opt_outs: number;
  brands_qualified: number;
  brands_engaged: number;
  brands_dormant: number;
  brands_unqualified: number;
  brands_unreviewed: number;
  opportunities: number;
  open_opportunities: number;
  proposals: number;
  confirmed_partnerships: number;
  ever_confirmed: number;
  lost: number;
  withdrawn: number;
  brands_with_proposal: number;
  brands_confirmed: number;
  open_pipeline_value_inr: number;
  confirmed_value_inr: number;
  confirmed_cash_value_inr: number;
  confirmed_in_kind_value_inr: number;
  invoiced_inr: number;
  cash_received_inr: number;
  brands_paid: number;
  qualified_brands_goal: number | null;
  confirmed_partnerships_goal: number | null;
  target_version: string | null;
  signed_value_goal_inr: number | null;
  cash_collected_goal_inr: number | null;
  plan_target_version: string | null;
}

export interface FunnelStep {
  step: number;
  stage: string;
  label: string;
  unit: string;
  headline: boolean;
  n: number;
  value_inr: number | null;
  definition: string;
}

export interface CampaignRow {
  sponsor_campaign_id: string;
  campaign_name: string;
  channel: string;
  owner_id: string | null;
  owner_name: string | null;
  status: string;
  origin: string;
  first_activity_at: string | null;
  last_activity_at: string | null;
  brands_touched: number;
  contacts_touched: number;
  attempts: number;
  outbound_sent: number;
  delivered: number;
  attempts_replied: number;
  positive_replies: number;
  neutral_replies: number;
  negative_replies: number;
  brands_replied: number;
  brands_positive: number;
  meetings_booked: number;
  meetings_held: number;
  brands_met: number;
  opt_outs: number;
  brands_qualified: number;
  brands_engaged: number;
  brands_dormant: number;
  brands_unqualified: number;
  brands_unreviewed: number;
  opportunities: number;
  open_opportunities: number;
  proposals: number;
  negotiating: number;
  confirmed: number;
  lost: number;
  withdrawn: number;
  ever_confirmed: number;
  stalled_open: number;
  open_pipeline_value_inr: number;
  proposed_value_total_inr: number;
  confirmed_value_inr: number;
  confirmed_cash_value_inr: number;
  confirmed_in_kind_value_inr: number;
  cash_received_inr: number;
  budget_inr: number;
  spend_inr: number;
  weekly_hours: number;
}

export type VerdictCode = "SCALE" | "CHANGE" | "STOP" | "HOLD" | "WATCH";
export interface Verdict {
  code: VerdictCode;
  reason: string;
  /** The rule checks that produced the verdict, so it can be audited. */
  checks: { label: string; value: string; pass: boolean }[];
}

export interface Campaign extends CampaignRow {
  warm: boolean;
  days_live: number | null;
  reply_rate: number | null; // attempts replied / attempts
  meeting_rate: number | null; // brands met / brands touched
  qualified_rate: number | null; // brands qualified / brands touched
  sign_rate: number | null; // signed / brands touched
  close_rate: number | null; // signed / opportunities
  hours: number; // modelled from activity counts x effort assumptions
  value_per_hour: number | null;
  cost_per_signed: number | null;
  budget_used: number | null;
  verdict: Verdict;
  bottleneck: { stage: string; rate: number | null; benchmark: number | null; text: string } | null;
}

// ---------- Rules ----------

const pct = (n: number | null) => (n == null ? "n/a" : `${Math.round(n * 1000) / 10}%`);
const div = (a: number, b: number) => (b > 0 ? a / b : null);

/** The scale / change / stop rule set. Pure, so the same code powers the live verdicts and the backtest. */
export function judge(c: CampaignRow, daysLive: number | null, A: Assumptions): Verdict {
  const signRate = div(c.confirmed, c.brands_touched);
  const meetingRate = div(c.brands_met, c.brands_touched);
  const closeRate = div(c.confirmed, c.opportunities);
  const checks: Verdict["checks"] = [];
  const enoughBrands = c.brands_touched >= A.rule_min_brands;
  const enoughDays = (daysLive ?? 0) >= A.rule_min_days;
  checks.push({ label: `Sample: at least ${A.rule_min_brands} brands touched`, value: String(c.brands_touched), pass: enoughBrands });
  checks.push({ label: `Maturity: at least ${A.rule_min_days} days live`, value: daysLive == null ? "not started" : `${daysLive} days`, pass: enoughDays });
  if (!enoughBrands || !enoughDays) {
    return { code: "WATCH", reason: "Too little data to judge yet. Keep running and re-check.", checks };
  }
  const scale = (signRate ?? 0) >= A.rule_scale_sign_rate && c.confirmed >= A.rule_scale_min_signed;
  checks.push({
    label: `SCALE if signed per brand touched >= ${pct(A.rule_scale_sign_rate)} with >= ${A.rule_scale_min_signed} signed`,
    value: `${pct(signRate)} (${c.confirmed} signed)`,
    pass: scale,
  });
  if (scale) {
    return { code: "SCALE", reason: `${c.confirmed} of ${c.brands_touched} brands touched have signed (${pct(signRate)}). Add volume here first.`, checks };
  }
  const stop =
    c.confirmed === 0 &&
    c.brands_touched >= A.rule_stop_min_brands &&
    (daysLive ?? 0) >= A.rule_stop_min_days &&
    (meetingRate ?? 0) < A.rule_stop_meeting_rate;
  checks.push({
    label: `STOP if 0 signed after ${A.rule_stop_min_brands}+ brands and ${A.rule_stop_min_days}+ days, with meetings per brand < ${pct(A.rule_stop_meeting_rate)}`,
    value: `${c.confirmed} signed, ${c.brands_touched} brands, ${daysLive} days, ${pct(meetingRate)} met`,
    pass: stop,
  });
  if (stop) {
    return {
      code: "STOP",
      reason: `${c.attempts} attempts to ${c.brands_touched} brands over ${daysLive} days produced ${c.brands_met} meetings (${pct(meetingRate)}) and no signed deal.`,
      checks,
    };
  }
  const change = c.opportunities >= A.rule_change_min_opps && (closeRate ?? 0) < A.rule_change_close_rate;
  checks.push({
    label: `CHANGE if ${A.rule_change_min_opps}+ opportunities but signed per opportunity < ${pct(A.rule_change_close_rate)}`,
    value: `${c.opportunities} opportunities, ${pct(closeRate)} signed`,
    pass: change,
  });
  if (change) {
    return {
      code: "CHANGE",
      reason: `It opens doors (${c.brands_met} meetings, ${c.opportunities} opportunities) but only ${c.confirmed} signed. The problem is the close, not the outreach.`,
      checks,
    };
  }
  return { code: "HOLD", reason: "Inside every threshold. Keep it running at the current level.", checks };
}

function effortHours(c: CampaignRow, A: Assumptions): number {
  const perTouch =
    c.channel === "linkedin" ? A.effort_linkedin_min : c.channel === "introduction" ? A.effort_intro_min : c.channel === "web_inbound" ? A.effort_inbound_min : A.effort_email_min;
  const negotiations = c.ever_confirmed + c.negotiating + c.lost;
  const minutes = c.attempts * perTouch + c.meetings_held * A.effort_meeting_min + c.proposals * A.effort_proposal_min + negotiations * A.effort_negotiation_min;
  return Math.round((minutes / 60) * 10) / 10;
}

function decorate(rows: CampaignRow[], clock: string, A: Assumptions): Campaign[] {
  const base = rows.map((c) => {
    const daysLive = c.first_activity_at ? diffDays(clock, c.first_activity_at) : null;
    const hours = effortHours(c, A);
    return {
      ...c,
      warm: WARM_CHANNELS.includes(c.channel),
      days_live: daysLive,
      reply_rate: div(c.attempts_replied, c.attempts),
      meeting_rate: div(c.brands_met, c.brands_touched),
      qualified_rate: div(c.brands_qualified, c.brands_touched),
      sign_rate: div(c.confirmed, c.brands_touched),
      close_rate: div(c.confirmed, c.opportunities),
      hours,
      value_per_hour: hours > 0 ? c.confirmed_value_inr / hours : null,
      cost_per_signed: c.confirmed > 0 ? c.spend_inr / c.confirmed : null,
      budget_used: c.budget_inr > 0 ? c.spend_inr / c.budget_inr : null,
      verdict: judge(c, daysLive, A),
      bottleneck: null as Campaign["bottleneck"],
    };
  });
  // Bottleneck = the stage where this campaign falls furthest behind the best campaign with enough data.
  const stages: { stage: string; rate: (c: CampaignRow) => number | null; n: (c: CampaignRow) => number }[] = [
    { stage: "Touch to reply", rate: (c) => div(c.brands_replied, c.brands_touched), n: (c) => c.brands_touched },
    { stage: "Reply to meeting", rate: (c) => div(c.brands_met, c.brands_replied), n: (c) => c.brands_replied },
    { stage: "Meeting to proposal", rate: (c) => div(c.proposals, c.brands_met), n: (c) => c.brands_met },
    { stage: "Proposal to signed", rate: (c) => div(c.confirmed, c.proposals), n: (c) => c.proposals },
  ];
  for (const c of base) {
    let worst: Campaign["bottleneck"] = null;
    let worstGap = 0.15; // ignore gaps under 15 points
    for (const s of stages) {
      if (s.n(c) < 5) continue;
      const mine = s.rate(c);
      const best = Math.max(0, ...base.filter((o) => o !== c && s.n(o) >= 5).map((o) => Math.min(1, s.rate(o) ?? 0)));
      if (mine == null || best === 0) continue;
      const gap = best - Math.min(1, mine);
      if (gap > worstGap) {
        worstGap = gap;
        worst = { stage: s.stage, rate: mine, benchmark: best, text: `${s.stage}: ${pct(mine)} here vs ${pct(best)} for the best campaign` };
      }
    }
    c.bottleneck = worst;
  }
  return base;
}

// ---------- Queries ----------

export async function getKpis(asOf: string | null): Promise<Kpis> {
  const db = await getDb();
  const r = await db.query<Kpis>("select * from kpis_asof($1::date)", [asOfParam(asOf)]);
  return r.rows[0];
}

export async function getFunnel(asOf: string | null): Promise<FunnelStep[]> {
  const db = await getDb();
  const r = await db.query<FunnelStep>("select * from funnel_asof($1::date) order by step", [asOfParam(asOf)]);
  return r.rows;
}

export async function getCampaigns(asOf: string | null): Promise<Campaign[]> {
  return memo(`campaigns:${asOfParam(asOf)}`, async () => {
    const db = await getDb();
    const [rows, clock, A] = await Promise.all([
      db.query<CampaignRow>("select * from campaign_metrics_asof($1::date) order by confirmed_value_inr desc, brands_touched desc", [asOfParam(asOf)]),
      db.query<{ d: string }>("select clock_date($1::date) as d", [asOfParam(asOf)]),
      getAssumptions(),
    ]);
    return decorate(rows.rows, clock.rows[0].d, A);
  });
}

export interface Opportunity {
  opportunity_id: string;
  opportunity_name: string;
  brand_id: string;
  brand_name: string;
  primary_contact_id: string | null;
  primary_contact_name: string | null;
  sponsor_campaign_id: string | null;
  originating_campaign_name: string | null;
  support_type: string;
  created_at: string;
  stage: string | null;
  proposed_value_inr: number | null;
  confirmed_value_inr: number | null;
  owner_id: string | null;
  owner_name: string | null;
  stage_since: string | null;
  days_in_stage: number | null;
  reached_proposal: boolean;
  first_proposal_at: string | null;
  ever_confirmed: boolean;
  first_confirmed_at: string | null;
  versions: number;
  industry: string | null;
  channel: string | null;
  received_inr: number;
  invoiced_inr: number;
  activation: string | null;
}

export async function getOpportunities(asOf: string | null): Promise<Opportunity[]> {
  const db = await getDb();
  const r = await db.query<Opportunity>(
    `select o.*, b.industry, c.channel,
            coalesce(p.received_inr, 0) as received_inr, coalesce(p.invoiced_inr, 0) as invoiced_inr,
            a.attendee_campaign_name as activation
     from opportunities_asof($1::date) o
     left join brands b on b.brand_id = o.brand_id
     left join sponsor_campaigns c on c.sponsor_campaign_id = o.sponsor_campaign_id
     left join cash_received_asof($1::date) p on p.opportunity_id = o.opportunity_id
     left join sponsor_activations a on a.opportunity_id = o.opportunity_id and a.linked_at < ($1::date + 1)
     order by o.created_at`,
    [asOfParam(asOf)],
  );
  return r.rows;
}

export interface SeriesPoint {
  day: string;
  brands_touched: number;
  attempts: number;
  brands_replied: number;
  brands_met: number;
  brands_qualified: number;
  opportunities: number;
  proposals: number;
  confirmed: number;
  confirmed_value_inr: number;
  cash_received_inr: number;
  open_pipeline_value_inr: number;
  qualified_brands_goal: number | null;
  confirmed_partnerships_goal: number | null;
}

/** Daily cumulative series over the whole covered period (the UI greys out days after the selected date). */
export async function getSeries(): Promise<SeriesPoint[]> {
  return memo("series", async () => {
    const db = await getDb();
    const r = await db.query<SeriesPoint>(
      "select * from daily_series((select min(history_start) from event), data_through()) order by day",
    );
    return r.rows;
  });
}

// ---------- Projection ----------

export interface Projection {
  applicable: boolean;
  note: string;
  cycle_days: number;
  confirmed_now: number;
  expected_from_open: number;
  expected_from_new: number;
  expected_confirmed: number;
  low: number;
  high: number;
  goal: number | null;
  gap_to_goal: number | null;
  expected_value_inr: number;
  by_campaign: { sponsor_campaign_id: string; campaign_name: string; win_rate: number; open_live: number; open_stalled: number; recent_weekly_new: number; expected: number }[];
  method: string;
}

/**
 * Where the signed-partnership count is heading by festival day.
 *
 * A deal that is going to sign does so quickly (the median opportunity-to-signature time is
 * measured from the data), so age is the strongest signal:
 *  - win rate per campaign = signed / opportunities old enough to have signed ("mature":
 *    created more than 1.5 cycles ago), shrunk toward the portfolio rate;
 *  - an open deal still inside 1.5 cycles is "live" and counts at the campaign win rate;
 *  - an older open deal is "overdue" and counts at a fifth of that;
 *  - new deals are projected from the last 14 days' creation rate, for at most 14 more days
 *    and only while a new deal still has time to complete a cycle before the festival.
 */
export function project(camps: Campaign[], opps: Opportunity[], kpis: Kpis, A: Assumptions): Projection {
  void A;
  const cycles = opps.filter((o) => o.first_confirmed_at).map((o) => diffDays(o.first_confirmed_at!, o.created_at));
  cycles.sort((a, b) => a - b);
  const cycle = cycles.length ? cycles[Math.floor(cycles.length / 2)] : 10;
  const matureAfter = Math.round(cycle * 1.5);
  const daysLeft = kpis.days_to_event;
  const age = (o: Opportunity) => diffDays(kpis.clock, o.created_at);
  const isOpen = (o: Opportunity) => ["prospecting", "contacted", "proposal_sent", "negotiating"].includes(o.stage ?? "");
  const isMature = (o: Opportunity) => age(o) > matureAfter || o.stage === "lost" || o.stage === "withdrawn";
  const isWon = (o: Opportunity) => o.stage === "partner_confirmed";
  const DEFAULT_PRIOR = 0.4;
  const allMature = opps.filter((o) => isMature(o) || isWon(o));
  const prior = (allMature.filter(isWon).length + DEFAULT_PRIOR * 4) / (allMature.length + 4);
  const M = 3; // weight of the portfolio prior, in deals
  const avgValue = kpis.confirmed_partnerships > 0 ? kpis.confirmed_value_inr / kpis.confirmed_partnerships : 0;
  const since = addDays(kpis.clock, -14);
  const creationDays = Math.min(14, Math.max(0, daysLeft - cycle));

  let fromOpen = 0;
  let fromNew = 0;
  let variance = 0;
  let value = kpis.confirmed_value_inr;
  const by = camps.map((c) => {
    const mine = opps.filter((o) => o.sponsor_campaign_id === c.sponsor_campaign_id);
    const mature = mine.filter((o) => isMature(o) || isWon(o));
    const rate = (mature.filter(isWon).length + M * prior) / (mature.length + M);
    const live = mine.filter((o) => isOpen(o) && age(o) <= matureAfter);
    const overdue = mine.filter((o) => isOpen(o) && age(o) > matureAfter);
    const weekly = mine.filter((o) => o.created_at.slice(0, 10) > since).length / 2;
    const going = daysLeft > 0;
    const eOpen = going ? live.length * rate + overdue.length * rate * 0.2 : 0;
    const eNew = going ? (weekly / 7) * creationDays * rate : 0;
    fromOpen += eOpen;
    fromNew += eNew;
    variance += going ? (live.length + (weekly / 7) * creationDays) * rate * (1 - rate) + overdue.length * rate * 0.2 * (1 - rate * 0.2) : 0;
    value += going ? live.reduce((a, o) => a + (o.proposed_value_inr ?? 0), 0) * rate + overdue.reduce((a, o) => a + (o.proposed_value_inr ?? 0), 0) * rate * 0.2 + eNew * avgValue : 0;
    return { sponsor_campaign_id: c.sponsor_campaign_id, campaign_name: c.campaign_name, win_rate: rate, open_live: live.length, open_stalled: overdue.length, recent_weekly_new: weekly, expected: eOpen + eNew };
  });
  const expected = kpis.confirmed_partnerships + fromOpen + fromNew;
  const sd = Math.sqrt(variance);
  const goal = kpis.confirmed_partnerships_goal;
  return {
    applicable: daysLeft > 0,
    note:
      daysLeft > 0
        ? `${daysLeft} days to the festival. A deal takes about ${cycle} days from opportunity to signature.`
        : "The festival has started, so the projection equals the actual count.",
    cycle_days: cycle,
    confirmed_now: kpis.confirmed_partnerships,
    expected_from_open: fromOpen,
    expected_from_new: fromNew,
    expected_confirmed: expected,
    low: Math.max(kpis.confirmed_partnerships, expected - 1.28 * sd),
    high: expected + 1.28 * sd,
    goal,
    gap_to_goal: goal == null ? null : expected - goal,
    expected_value_inr: Math.round(value),
    by_campaign: by,
    method: `Expected signed = signed now + open deals x win rate + expected new deals x win rate. Win rate per campaign = signed / opportunities older than ${matureAfter} days (1.5 sales cycles), blended with the portfolio rate. Open deals older than ${matureAfter} days count at one fifth. New deals follow the last 14 days' creation rate for at most 14 more days. Range is an 80% interval. This is a model, not a sourced fact.`,
  };
}

// ---------- Cash ----------

export interface CashDeal {
  opportunity_id: string;
  brand_name: string;
  campaign: string | null;
  value_inr: number;
  signed_on: string;
  days_before_event: number;
  invoiced_inr: number;
  received_inr: number;
  due_in_time_inr: number; // by the model's terms
  at_risk_inr: number;
}
export interface Cash {
  signed_cash_inr: number;
  signed_in_kind_inr: number;
  invoiced_inr: number;
  received_inr: number;
  outstanding_inr: number;
  due_in_time_inr: number;
  at_risk_inr: number;
  in_time_share: number | null;
  terms: string;
  deals: CashDeal[];
}

/** For each signed cash deal: how much of it the payment terms can deliver before the festival. */
export function cashModel(opps: Opportunity[], kpis: Kpis, A: Assumptions): Cash {
  const cutoff = addDays(kpis.event_starts_on, -A.cash_hold_days);
  const deals: CashDeal[] = opps
    .filter((o) => o.stage === "partner_confirmed" && o.support_type === "cash")
    .map((o) => {
      const signed = (o.stage_since ?? o.first_confirmed_at ?? o.created_at).slice(0, 10);
      const value = o.confirmed_value_inr ?? 0;
      const advanceOk = addDays(signed, A.cash_advance_days) <= cutoff;
      const balanceOk = addDays(signed, A.cash_balance_days) <= cutoff;
      const inTime = value * (A.cash_advance_pct * (advanceOk ? 1 : 0) + (1 - A.cash_advance_pct) * (balanceOk ? 1 : 0));
      return {
        opportunity_id: o.opportunity_id,
        brand_name: o.brand_name,
        campaign: o.originating_campaign_name,
        value_inr: value,
        signed_on: signed,
        days_before_event: diffDays(kpis.event_starts_on, signed),
        invoiced_inr: o.invoiced_inr,
        received_inr: o.received_inr,
        due_in_time_inr: Math.round(inTime),
        at_risk_inr: Math.round(value - inTime),
      };
    })
    .sort((a, b) => a.signed_on.localeCompare(b.signed_on));
  const sum = (f: (d: CashDeal) => number) => deals.reduce((a, d) => a + f(d), 0);
  const signedCash = sum((d) => d.value_inr);
  const adv = Math.round(A.cash_advance_pct * 100);
  return {
    signed_cash_inr: signedCash,
    signed_in_kind_inr: kpis.confirmed_in_kind_value_inr,
    invoiced_inr: kpis.invoiced_inr,
    received_inr: kpis.cash_received_inr,
    outstanding_inr: signedCash - kpis.cash_received_inr,
    due_in_time_inr: sum((d) => d.due_in_time_inr),
    at_risk_inr: sum((d) => d.at_risk_inr),
    in_time_share: signedCash > 0 ? sum((d) => d.due_in_time_inr) / signedCash : null,
    terms:
      (adv > 0 ? `${adv}% advance within ${A.cash_advance_days} days of signing, balance` : "Full amount") +
      ` ${A.cash_balance_days} days after signing` +
      (A.cash_hold_days > 0 ? `; must arrive ${A.cash_hold_days}+ days before the festival` : ""),
    deals,
  };
}

// ---------- Plan baseline ----------

export async function getBaseline(): Promise<Baseline> {
  return memo("baseline", async () => {
    const db = await getDb();
    const A = await getAssumptions();
    const [k, camps, opps, misc] = await Promise.all([
      getKpis(null),
      getCampaigns(null),
      getOpportunities(null),
      db.query<{ peak: number; closers: number; touch_to_sign: number; cold_brands: number; cold_attempts: number; cold_signed: number; cold_open: number; warm_props: number; warm_signed: number }>(
        `with o as (select * from opportunities_asof('${LATEST}')),
              bf as (select * from brand_funnel_asof('${LATEST}'))
         select
           coalesce((select max(n) from (select count(*) n from o where ever_confirmed group by date_trunc('week', first_confirmed_at)) w), 0)::int as peak,
           (select count(distinct owner_id) from o where stage = 'partner_confirmed')::int as closers,
           coalesce((select avg(o.first_confirmed_at::date - bf.first_touch_at::date) from o join bf using (brand_id) where o.stage = 'partner_confirmed'), 0)::float as touch_to_sign,
           (select count(*) from bf where first_touch_channel in ('email','linkedin'))::int as cold_brands,
           (select coalesce(sum(attempts), 0) from bf where first_touch_channel in ('email','linkedin'))::int as cold_attempts,
           (select coalesce(sum(confirmed_partnerships), 0) from bf where first_touch_channel in ('email','linkedin'))::int as cold_signed,
           (select coalesce(sum(open_pipeline_value_inr), 0) from bf where first_touch_channel in ('email','linkedin'))::bigint as cold_open,
           (select count(*) from o join sponsor_campaigns c using (sponsor_campaign_id) where c.channel in ('introduction','web_inbound') and o.reached_proposal)::int as warm_props,
           (select count(*) from o join sponsor_campaigns c using (sponsor_campaign_id) where c.channel in ('introduction','web_inbound') and o.stage = 'partner_confirmed')::int as warm_signed`,
      ),
    ]);
    const m = misc.rows[0];
    const cash = opps.filter((o) => o.stage === "partner_confirmed" && o.support_type === "cash");
    const terms = A.cash_balance_days;
    const early = cash
      .filter((o) => diffDays(k.event_starts_on, (o.first_confirmed_at ?? o.created_at).slice(0, 10)) >= terms)
      .reduce((a, o) => a + (o.confirmed_value_inr ?? 0), 0);
    const intro = camps.filter((c) => c.channel === "introduction");
    const inbound = camps.filter((c) => c.channel === "web_inbound");
    const sum = (xs: Campaign[], f: (c: Campaign) => number) => xs.reduce((a, c) => a + f(c), 0);
    const weak = intro.filter((c) => c.brands_touched >= 5).sort((a, b) => (a.sign_rate ?? 0) - (b.sign_rate ?? 0))[0];
    const closers = Math.max(1, m.closers);
    return {
      deals: k.confirmed_partnerships,
      value: k.confirmed_value_inr,
      cashValue: k.confirmed_cash_value_inr,
      avgDeal: k.confirmed_partnerships ? k.confirmed_value_inr / k.confirmed_partnerships : 0,
      cashShare: k.confirmed_value_inr ? k.confirmed_cash_value_inr / k.confirmed_value_inr : 0,
      earlyCashValue: early,
      earlyCashShare: k.confirmed_cash_value_inr ? early / k.confirmed_cash_value_inr : 0,
      termsDays: terms,
      partners: k.brands_confirmed,
      introBrands: sum(intro, (c) => c.brands_touched),
      introSigned: sum(intro, (c) => c.confirmed),
      introMet: sum(intro, (c) => c.brands_met),
      weakIntroRate: weak?.sign_rate ?? 0,
      weakIntroLabel: weak ? `${weak.campaign_name}, ${weak.confirmed} of ${weak.brands_touched}` : "n/a",
      inboundBrands: sum(inbound, (c) => c.brands_touched),
      inboundSigned: sum(inbound, (c) => c.confirmed),
      inboundMet: sum(inbound, (c) => c.brands_met),
      inboundRate: div(sum(inbound, (c) => c.confirmed), sum(inbound, (c) => c.brands_touched)) ?? 0,
      proposalToSigned: m.warm_props ? m.warm_signed / m.warm_props : 1,
      peakWeeklySignatures: m.peak,
      closers,
      perCloserWeek: m.peak / closers,
      touchToSignDays: Math.round(m.touch_to_sign * 10) / 10,
      coldBrands: m.cold_brands,
      coldAttempts: m.cold_attempts,
      totalAttempts: k.attempts,
      coldSigned: m.cold_signed,
      coldOpenValue: m.cold_open,
    };
  });
}
