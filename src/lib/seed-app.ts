/**
 * Starting values for the APP layer (everything that is not in the source
 * workbook). Nothing here is a sourced fact: these are editable planning
 * inputs, and the UI labels them as such.
 */
import type { Queryable } from "./db";
import { nowIST } from "./time";

export interface AssumptionSeed {
  key: string;
  value: number;
  label: string;
  unit: string;
  grp: string;
  description: string;
}

export const ASSUMPTIONS: AssumptionSeed[] = [
  // Scale / change / stop rules applied to every campaign.
  { key: "rule_min_brands", value: 8, unit: "brands", grp: "rules", label: "Minimum sample before a verdict", description: "A campaign needs at least this many brands touched before it is judged. Below it the verdict is WATCH." },
  { key: "rule_min_days", value: 14, unit: "days", grp: "rules", label: "Minimum days live before a verdict", description: "Days since the campaign's first touch before any verdict other than WATCH." },
  { key: "rule_scale_sign_rate", value: 0.25, unit: "ratio", grp: "rules", label: "SCALE when signed deals per brand touched is at least", description: "Confirmed partnerships divided by brands touched." },
  { key: "rule_scale_min_signed", value: 3, unit: "deals", grp: "rules", label: "SCALE needs at least this many signed deals", description: "Guards against scaling on one lucky deal." },
  { key: "rule_stop_min_brands", value: 30, unit: "brands", grp: "rules", label: "STOP is considered after this many brands touched", description: "Enough volume to trust a zero." },
  { key: "rule_stop_min_days", value: 28, unit: "days", grp: "rules", label: "STOP is considered after this many days live", description: "Four weeks is about three sales cycles in this dataset." },
  { key: "rule_stop_meeting_rate", value: 0.15, unit: "ratio", grp: "rules", label: "STOP when meetings per brand touched is below", description: "Applies only with zero signed deals." },
  { key: "rule_change_min_opps", value: 5, unit: "opportunities", grp: "rules", label: "CHANGE is considered after this many opportunities", description: "The campaign creates pipeline, so the question becomes whether it closes." },
  { key: "rule_change_close_rate", value: 0.2, unit: "ratio", grp: "rules", label: "CHANGE when signed per opportunity is below", description: "Pipeline exists but does not close: fix the close, not the top of the funnel." },
  { key: "rule_stall_days", value: 14, unit: "days", grp: "rules", label: "An open opportunity is stalled after", description: "Days without a stage change. Signed deals in this dataset took about 10 days end to end." },

  // Team effort per touch, used to turn sourced activity counts into hours.
  { key: "effort_email_min", value: 6, unit: "minutes", grp: "effort", label: "One outreach email", description: "Research, personalise, send, log." },
  { key: "effort_linkedin_min", value: 10, unit: "minutes", grp: "effort", label: "One LinkedIn outreach", description: "Profile research, connection note, follow-up." },
  { key: "effort_intro_min", value: 25, unit: "minutes", grp: "effort", label: "One introduction handled", description: "Brief the connector, write the forwardable note, follow up." },
  { key: "effort_inbound_min", value: 10, unit: "minutes", grp: "effort", label: "One inbound request handled", description: "Read the form, qualify, reply." },
  { key: "effort_meeting_min", value: 75, unit: "minutes", grp: "effort", label: "One discovery meeting", description: "Prep, 30-minute call, notes." },
  { key: "effort_proposal_min", value: 120, unit: "minutes", grp: "effort", label: "One proposal", description: "Tailor the deck and the commercial offer." },
  { key: "effort_negotiation_min", value: 90, unit: "minutes", grp: "effort", label: "One negotiation", description: "Calls, revisions and paperwork until signed or lost." },

  // Payment terms used to project cash before the festival.
  { key: "cash_advance_pct", value: 0, unit: "ratio", grp: "cash", label: "Advance due at signing", description: "Share of the deal invoiced at signature. 0 = last edition's status quo (no advance). Set to 0.5 to see what cash-first terms would have delivered." },
  { key: "cash_advance_days", value: 7, unit: "days", grp: "cash", label: "Days from signature to advance receipt", description: "How long the advance takes to arrive." },
  { key: "cash_balance_days", value: 30, unit: "days", grp: "cash", label: "Days from signature to balance receipt", description: "Standard net-30 terms on the balance." },
  { key: "cash_hold_days", value: 0, unit: "days", grp: "cash", label: "Cut-off before the festival", description: "Cash must arrive at least this many days before the festival to count as collected in time." },

  // Target model for the next edition (assumptions; the baseline it multiplies is measured from the workbook).
  { key: "plan_inventory_slots", value: 55, unit: "slots", grp: "plan", label: "Sponsor inventory", description: "1 title + 6 category leaders + 12 associates + 24 stalls + 12 digital bundles. Beyond this, growth has to come from price." },
  { key: "plan_signing_weeks", value: 10, unit: "weeks", grp: "plan", label: "Signing weeks in a 12-week runway", description: "A deal took about 16 days from first touch to signature, so the first two weeks produce no signatures." },
  { key: "plan_renew_meeting_rate", value: 0.8, unit: "ratio", grp: "plan", label: "Past partners who take the renewal meeting", description: "Assumption. Tested in week 1." },
  { key: "plan_budget_inr", value: 75000, unit: "INR", grp: "plan", label: "Cash budget for sponsor acquisition", description: "Planning constraint for the five bets." },
  { key: "plan_team_hours", value: 432, unit: "hours", grp: "plan", label: "Team hours available", description: "4 people x 9 hours a week x 12 weeks." },
  { key: "plan_base_collect", value: 0.85, unit: "ratio", grp: "plan_base", label: "Signed cash collected before the festival", description: "Under cash-first terms. Last edition's status quo delivers the share signed 30+ days out." },
  { key: "plan_base_cash_share", value: 0, unit: "ratio", grp: "plan_base", label: "Cash share of signed value", description: "0 = keep last edition's measured share. Raise it by capping in-kind deals." },
  { key: "plan_base_renew_rate", value: 0.6, unit: "ratio", grp: "plan_base", label: "Renewal rate", description: "Share of last edition's partners who sign again. No history exists; tested in week 1." },
  { key: "plan_base_renew_uplift", value: 0.1, unit: "ratio", grp: "plan_base", label: "Renewal price uplift", description: "Price increase on renewals." },
  { key: "plan_base_intro_brands", value: 40, unit: "brands", grp: "plan_base", label: "Brands reached through introductions", description: "Last edition's count is measured; this is the target." },
  { key: "plan_base_inbound_brands", value: 26, unit: "brands", grp: "plan_base", label: "Brands arriving inbound", description: "Last edition's count is measured; this is the target." },
  { key: "plan_base_price_uplift", value: 0.15, unit: "ratio", grp: "plan_base", label: "Price lift from the rate card", description: "Applied to new-brand deals." },
  { key: "plan_base_activations", value: 5, unit: "deals", grp: "plan_base", label: "Sponsor-a-channel packages", description: "Activation packages sold on top of a standard deal." },
  { key: "plan_base_activation_premium", value: 50000, unit: "INR", grp: "plan_base", label: "Premium per activation package", description: "Extra value per package." },
  { key: "plan_base_title_value", value: 0, unit: "INR", grp: "plan_base", label: "Title sponsor value", description: "0 = no title sponsor in this scenario." },
  { key: "plan_base_closers", value: 4, unit: "people", grp: "plan_base", label: "People closing deals", description: "Capacity = closers x last edition's peak signatures per closer per week x signing weeks." },
  { key: "plan_stretch_collect", value: 0.95, unit: "ratio", grp: "plan_stretch", label: "Signed cash collected before the festival", description: "Under cash-first terms. Last edition's status quo delivers the share signed 30+ days out." },
  { key: "plan_stretch_cash_share", value: 0.92, unit: "ratio", grp: "plan_stretch", label: "Cash share of signed value", description: "0 = keep last edition's measured share. Raise it by capping in-kind deals." },
  { key: "plan_stretch_renew_rate", value: 0.75, unit: "ratio", grp: "plan_stretch", label: "Renewal rate", description: "Share of last edition's partners who sign again. No history exists; tested in week 1." },
  { key: "plan_stretch_renew_uplift", value: 0.15, unit: "ratio", grp: "plan_stretch", label: "Renewal price uplift", description: "Price increase on renewals." },
  { key: "plan_stretch_intro_brands", value: 55, unit: "brands", grp: "plan_stretch", label: "Brands reached through introductions", description: "Last edition's count is measured; this is the target." },
  { key: "plan_stretch_inbound_brands", value: 34, unit: "brands", grp: "plan_stretch", label: "Brands arriving inbound", description: "Last edition's count is measured; this is the target." },
  { key: "plan_stretch_price_uplift", value: 0.3, unit: "ratio", grp: "plan_stretch", label: "Price lift from the rate card", description: "Applied to new-brand deals." },
  { key: "plan_stretch_activations", value: 8, unit: "deals", grp: "plan_stretch", label: "Sponsor-a-channel packages", description: "Activation packages sold on top of a standard deal." },
  { key: "plan_stretch_activation_premium", value: 50000, unit: "INR", grp: "plan_stretch", label: "Premium per activation package", description: "Extra value per package." },
  { key: "plan_stretch_title_value", value: 800000, unit: "INR", grp: "plan_stretch", label: "Title sponsor value", description: "0 = no title sponsor in this scenario." },
  { key: "plan_stretch_closers", value: 6, unit: "people", grp: "plan_stretch", label: "People closing deals", description: "Capacity = closers x last edition's peak signatures per closer per week x signing weeks." },
];

export async function seedAssumptions(q: Queryable) {
  const now = nowIST();
  for (const a of ASSUMPTIONS) {
    await q.query(
      `insert into assumptions (key, value, label, unit, grp, description, default_value, updated_at)
       values ($1, $2, $3, $4, $5, $6, $2, $7)
       on conflict (key) do nothing`,
      [a.key, a.value, a.label, a.unit, a.grp, a.description, now],
    );
  }
}

export interface BetSeed {
  bet_id: string;
  rank: number;
  name: string;
  tagline: string;
  hypothesis: string;
  evidence: string;
  decision: "double_down" | "fund" | "test" | "park" | "reject";
  owner_id: string;
  budget_inr: number;
  hours: number;
  timeline: string;
  confidence: number;
  kpi_key: string;
  kpi_label: string;
  kpi_unit: "ratio" | "inr";
  scale_at: number;
  stop_at: number;
  test_plan: string;
  risk: string;
  scale_action: string;
  change_action: string;
  stop_action: string;
}

/** The five bets from the strategy deck. Expected contribution is computed live by the target model. */
export const BETS: BetSeed[] = [
  {
    bet_id: "B1",
    rank: 1,
    name: "Renew and refer",
    tagline: "Last edition's partners get first refusal, and each renewal is asked for two introductions.",
    hypothesis: "A brand that has already paid converts far better than a new one, and its referral is the warmest introduction available.",
    evidence: "Sourced: every signed deal last edition began with a warm or inbound first touch. Assumed: the renewal rate. No renewal history exists yet.",
    decision: "double_down",
    owner_id: "T01",
    budget_inr: 12000,
    hours: 55,
    timeline: "Weeks 1 to 3",
    confidence: 0.6,
    kpi_key: "renewal_rate",
    kpi_label: "Past partners who renew",
    kpi_unit: "ratio",
    scale_at: 0.6,
    stop_at: 0.4,
    test_plan: "Week 1: ask 8 of the past partners. Read meeting acceptance by day 5 and signatures by day 15.",
    risk: "Partners were never shown last edition's results, so the renewal ask lands cold.",
    scale_action: "Raise the renewal uplift to 15% and make two introductions part of every renewal.",
    change_action: "Hold last edition's price for anyone who commits inside the first-refusal window.",
    stop_action: "Move the hours to the intro engine and interview the partners who declined.",
  },
  {
    bet_id: "B2",
    rank: 2,
    name: "Cash-first terms",
    tagline: "50% advance at signature, balance due 14 days before the festival, inventory locked only on receipt.",
    hypothesis: "The goal is cash before the festival, and terms move cash faster than any new deal can.",
    evidence: "Sourced: part of last edition's cash value was signed inside 30 days of the festival, and the workbook holds no receipt records at all. Assumed: the share collected in time under the new terms.",
    decision: "double_down",
    owner_id: "T05",
    budget_inr: 5000,
    hours: 30,
    timeline: "Week 0, then weekly",
    confidence: 0.8,
    kpi_key: "cash_received_share",
    kpi_label: "Signed cash received",
    kpi_unit: "ratio",
    scale_at: 0.7,
    stop_at: 0.4,
    test_plan: "The first 5 contracts carry the advance clause. Compare days-to-sign and acceptance with last edition's 10-day cycle.",
    risk: "Brand procurement teams refuse advances and deals slow down.",
    scale_action: "Make the advance a condition of category exclusivity for every deal.",
    change_action: "Drop to a 30% advance with a purchase-order-backed balance due 14 days before the festival.",
    stop_action: "Return to net terms but move the signature deadline to 35 days before the festival.",
  },
  {
    bet_id: "B3",
    rank: 3,
    name: "Rate card with scarcity",
    tagline: "Tiered packages, one sponsor per category at the top tier, and a public board of what is still available.",
    hypothesis: "A visible price ladder with disappearing slots lifts the average deal and pulls in inbound interest.",
    evidence: "Sourced: similar rights sold for very different amounts with no rate card, and inbound requests signed without any outreach. Assumed: the size of the price lift.",
    decision: "fund",
    owner_id: "T03",
    budget_inr: 15000,
    hours: 55,
    timeline: "Weeks 1 to 2 to build, then live",
    confidence: 0.5,
    kpi_key: "avg_signed_value",
    kpi_label: "Average signed deal",
    kpi_unit: "inr",
    scale_at: 105000,
    stop_at: 90000,
    test_plan: "First 12 proposals: half at card price, half at last edition's ask. Compare acceptance and signed value.",
    risk: "Sticker shock lowers the close rate by more than the price gain.",
    scale_action: "Add a title tier and move the card up another step.",
    change_action: "Keep the tiers, trim prices 10% and sell add-ons instead.",
    stop_action: "Go back to custom pricing and keep only the category-exclusivity rule.",
  },
  {
    bet_id: "B4",
    rank: 4,
    name: "Intro engine",
    tagline: "No brand is approached without a named connector. LinkedIn is used to widen a warm deal, not to open a cold one.",
    hypothesis: "Cold outreach starts conversations but cannot close them. A connector supplies the trust that closes.",
    evidence: "Sourced: cold first touches took most of the attempts and signed nothing, while introduced brands signed at a high rate. Assumed: how many more introductions the team can source.",
    decision: "fund",
    owner_id: "T02",
    budget_inr: 20000,
    hours: 70,
    timeline: "Weeks 1 to 8",
    confidence: 0.7,
    kpi_key: "intro_sign_rate",
    kpi_label: "Signed per introduced brand",
    kpi_unit: "ratio",
    scale_at: 0.4,
    stop_at: 0.25,
    test_plan: "Take the open cold-sourced opportunities, route half through a connector and leave half as a control. Compare close rates after 3 weeks.",
    risk: "Connector supply dries up after the first few weeks.",
    scale_action: "Recruit more connectors and raise the introductions target.",
    change_action: "If meetings happen but deals do not sign, add a second contact on LinkedIn and fix the proposal.",
    stop_action: "Fall back to partner referrals and inbound only.",
  },
  {
    bet_id: "B5",
    rank: 5,
    name: "Sponsor a channel",
    tagline: "Sell a named attendee-acquisition channel with a reporting promise instead of a logo.",
    hypothesis: "Brands pay more for something they can measure.",
    evidence: "Sourced: the few deals linked to an attendee campaign were larger than the rest. That is an association from three deals, not proof of uplift.",
    decision: "test",
    owner_id: "T05",
    budget_inr: 8000,
    hours: 40,
    timeline: "Pilot in weeks 3 to 5",
    confidence: 0.4,
    kpi_key: "activation_premium",
    kpi_label: "Premium of activation deals over the rest",
    kpi_unit: "ratio",
    scale_at: 0.3,
    stop_at: 0,
    test_plan: "Pitch 3 packages. Success is 2 of 3 accepting a premium of at least 30%.",
    risk: "Promising outcomes the data cannot attribute, and stretching the attendee team.",
    scale_action: "Offer the package to every category leader.",
    change_action: "If there is interest but no premium, sell the reporting as a paid add-on.",
    stop_action: "Park it after week 5 and return the hours to renewals.",
  },
];

async function seedBets(q: Queryable) {
  for (const b of BETS) {
    await q.query(
      `insert into bets (bet_id, rank, name, tagline, hypothesis, evidence, decision, owner_id, budget_inr, hours, timeline, confidence,
                         kpi_key, kpi_label, kpi_unit, scale_at, stop_at, test_plan, risk, scale_action, change_action, stop_action)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) on conflict (bet_id) do nothing`,
      [b.bet_id, b.rank, b.name, b.tagline, b.hypothesis, b.evidence, b.decision, b.owner_id, b.budget_inr, b.hours, b.timeline, b.confidence,
       b.kpi_key, b.kpi_label, b.kpi_unit, b.scale_at, b.stop_at, b.test_plan, b.risk, b.scale_action, b.change_action, b.stop_action],
    );
  }
}

/** Demo operating data so the management views are not empty on first load. Marked origin = 'demo' / source = 'seed'. */
async function seedOperations(q: Queryable) {
  const budgets: Record<string, [number, number]> = {
    SC01: [12000, 6], SC02: [8000, 3], SC03: [15000, 4], SC04: [5000, 2], SC05: [20000, 5], SC06: [3000, 2],
  };
  for (const [id, [budget, hours]] of Object.entries(budgets)) {
    await q.query("update sponsor_campaigns set budget_inr = $2, weekly_hours = $3 where sponsor_campaign_id = $1 and budget_inr = 0", [id, budget, hours]);
  }
  const expenses: [string, string, number, string, string][] = [
    ["SC01", "2025-01-20", 4500, "Tools", "Email sequencing tool, month 1"],
    ["SC01", "2025-02-20", 4500, "Tools", "Email sequencing tool, month 2"],
    ["SC01", "2025-03-20", 3000, "Data", "Contact data top-up"],
    ["SC03", "2025-01-20", 5000, "Tools", "LinkedIn Sales Navigator, month 1"],
    ["SC03", "2025-02-20", 5000, "Tools", "LinkedIn Sales Navigator, month 2"],
    ["SC03", "2025-03-20", 5000, "Tools", "LinkedIn Sales Navigator, month 3"],
    ["SC02", "2025-02-10", 2400, "Meetings", "Partner coffee meetings and travel"],
    ["SC02", "2025-03-05", 2100, "Meetings", "Partner coffee meetings and travel"],
    ["SC05", "2025-02-01", 6000, "Referral rewards", "Festival passes and merchandise for creators"],
    ["SC05", "2025-03-01", 7500, "Referral rewards", "Festival passes and merchandise for creators"],
    ["SC04", "2025-01-22", 3200, "Tools", "Partner form and landing page"],
    ["SC06", "2025-01-21", 1000, "Data", "Old conversation list clean-up"],
  ];
  const now = nowIST();
  for (const [c, d, amt, cat, note] of expenses) {
    await q.query(
      "insert into expenses (sponsor_campaign_id, spent_on, amount_inr, category, note, origin, created_by, created_at) values ($1,$2,$3,$4,$5,'demo','Seed',$6)",
      [c, d, amt, cat, note, now],
    );
  }
  await q.query(
    `insert into plan_targets (effective_at, signed_value_goal_inr, cash_collected_goal_inr, target_version)
     select t.effective_at, t.confirmed_partnerships_goal * 90000, (t.confirmed_partnerships_goal * 90000 * 0.8)::int,
            'Derived in app: partnerships goal x ₹90,000 average deal; cash goal = 80% of that'
     from targets t`,
  );

  type T = [string, string, string, string, string, string, string | null, string | null, string | null];
  // title, description, status, priority, owner, due, campaign, opportunity, bet
  const tasks: T[] = [
    ["Raise invoices for every signed cash partnership", "The workbook holds no receipt records. Raise an invoice per signed cash deal so collections can be tracked.", "todo", "high", "T05", "2025-04-22", null, null, "B2"],
    ["Call the partners who signed inside 14 days of the festival about payment dates", "Late signatures are the cash most at risk under net-30 terms.", "todo", "high", "T01", "2025-04-21", null, "O004", "B2"],
    ["Close or kill every stalled negotiation", "Open negotiations with no stage change in over 14 days. Decide each one: a dated next step or mark lost.", "todo", "high", "T03", "2025-04-24", null, null, null],
    ["Stop Brand Discovery Email and reassign the hours", "The STOP rule has fired. Move the weekly hours to introductions.", "doing", "high", "T02", "2025-04-22", "SC01", null, "B4"],
    ["Get finance sign-off on the 50% advance clause", "Needed before the new contract template can be used.", "blocked", "high", "T03", "2025-04-23", null, null, "B2"],
    ["Build a results one-pager for each past partner", "Verified visitors, reach and what their package delivered. This is the renewal pitch.", "todo", "medium", "T05", "2025-04-28", null, null, "B1"],
    ["Send first-refusal renewal offers to last edition's partners", "10-day window, last edition's price plus 10%, with a request for two introductions.", "todo", "medium", "T01", "2025-05-02", null, null, "B1"],
    ["Draft the tiered rate card and category-exclusive slots", "Title, category leader, associate, stall and digital tiers with a public availability board.", "todo", "medium", "T03", "2025-04-30", "SC04", null, "B3"],
    ["Name a connector for each open cold-sourced opportunity", "First cohort for the intro engine test: half routed through a connector, half left as control.", "todo", "medium", "T02", "2025-04-29", "SC03", null, "B4"],
    ["Rebalance brand ownership across the team", "One person owns most of the brand list. Spread it so follow-ups do not queue behind one inbox.", "todo", "medium", "T01", "2025-04-25", null, null, null],
    ["Design three sponsor-a-channel pilot packages with the attendee team", "Creator Partners, College Partnerships and Community Groups, each with a reporting promise.", "todo", "low", "T05", "2025-05-06", "SC05", null, "B5"],
    ["Confirm the Mosaic Mobility activation with College Partnerships", "Activation linked on 3 April.", "done", "medium", "T05", "2025-04-03", "SC04", "O004", "B5"],
    ["Review sponsor targets after week 8", "Targets revised on 15 March.", "done", "medium", "T01", "2025-03-15", null, null, null],
  ];
  for (const [title, description, status, priority, owner, due, camp, opp, bet] of tasks) {
    await q.query(
      `insert into tasks (title, description, status, priority, owner_id, due_date, sponsor_campaign_id, opportunity_id, bet_id, source, created_by, created_at, updated_at, completed_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'seed','Seed',$10,$10,$11)`,
      [title, description, status, priority, owner, due, camp, opp, bet, now, status === "done" ? `${due} 17:00:00` : null],
    );
  }
}

export async function seedAppData(q: Queryable) {
  await seedAssumptions(q);
  await seedBets(q);
  await seedOperations(q);
  await q.query("insert into meta (key, value) values ('data_version', '1') on conflict (key) do nothing");
}
