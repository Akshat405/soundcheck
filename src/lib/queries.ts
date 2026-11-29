/** Read queries for the management views (lists and detail drawers). */
import { getDb } from "./bootstrap";
import { asOfParam } from "./metrics";
import { HttpError } from "./http";

export async function listTasks() {
  const db = await getDb();
  return (
    await db.query(
      `select t.*, m.owner_name, c.campaign_name, b.brand_name, o.opportunity_name, x.name as bet_name
       from tasks t
       left join team m on m.owner_id = t.owner_id
       left join sponsor_campaigns c on c.sponsor_campaign_id = t.sponsor_campaign_id
       left join brands b on b.brand_id = t.brand_id
       left join opportunities o on o.opportunity_id = t.opportunity_id
       left join bets x on x.bet_id = t.bet_id
       order by (t.status = 'done'), t.due_date nulls last, t.id`,
    )
  ).rows;
}

export async function listBrands(asOf: string | null) {
  const db = await getDb();
  return (await db.query("select * from brand_funnel_asof($1::date) order by brand_name", [asOfParam(asOf)])).rows;
}

export async function brandDetail(id: string, asOf: string | null) {
  const db = await getDb();
  const p = asOfParam(asOf);
  const brand = (await db.query("select * from brand_funnel_asof($1::date) where brand_id = $2", [p, id])).rows[0];
  if (!brand) throw new HttpError(404, `Brand ${id} not found at this date.`);
  const [contacts, interactions, qualification, opportunities, tasks] = await Promise.all([
    db.query("select * from contacts where brand_id = $1 and created_at < ($2::date + 1) order by created_at", [id, p]),
    db.query("select * from interactions_asof($1::date) where brand_id = $2 order by occurred_at, interaction_id", [p, id]),
    db.query("select * from brand_qualification_history where brand_id = $1 and effective_at < ($2::date + 1) order by effective_at, history_id", [id, p]),
    db.query("select * from opportunities_asof($1::date) where brand_id = $2 order by created_at", [p, id]),
    db.query("select t.*, m.owner_name from tasks t left join team m on m.owner_id = t.owner_id where t.brand_id = $1 order by t.id", [id]),
  ]);
  return { brand, contacts: contacts.rows, interactions: interactions.rows, qualification: qualification.rows, opportunities: opportunities.rows, tasks: tasks.rows };
}

export async function opportunityDetail(id: string, asOf: string | null) {
  const db = await getDb();
  const p = asOfParam(asOf);
  const opp = (await db.query("select * from opportunities_asof($1::date) where opportunity_id = $2", [p, id])).rows[0];
  if (!opp) throw new HttpError(404, `Opportunity ${id} not found at this date.`);
  const [history, later, invoices, activation, tasks] = await Promise.all([
    db.query("select * from opportunity_history where opportunity_id = $1 and effective_at < ($2::date + 1) order by effective_at, history_id", [id, p]),
    db.query<{ n: number }>("select count(*)::int as n from opportunity_history where opportunity_id = $1 and effective_at >= ($2::date + 1)", [id, p]),
    db.query("select * from invoices where opportunity_id = $1 order by issued_on, id", [id]),
    db.query("select * from sponsor_activations where opportunity_id = $1", [id]),
    db.query("select t.*, m.owner_name from tasks t left join team m on m.owner_id = t.owner_id where t.opportunity_id = $1 order by t.id", [id]),
  ]);
  return { opportunity: opp, history: history.rows, later_versions: later.rows[0].n, invoices: invoices.rows, activation: activation.rows[0] ?? null, tasks: tasks.rows };
}

export async function campaignDetail(id: string, asOf: string | null) {
  const db = await getDb();
  const p = asOfParam(asOf);
  const [weekly, brands, expenses, tasks, decisions] = await Promise.all([
    db.query(
      `select date_trunc('week', a.started_at)::date::text as week, count(*)::int as attempts,
              count(*) filter (where a.replied_at is not null)::int as replies,
              count(*) filter (where a.meeting_held_at is not null)::int as meetings
       from attempts_asof($1::date) a where a.sponsor_campaign_id = $2 group by 1 order by 1`,
      [p, id],
    ),
    db.query(
      `select b.brand_id, b.brand_name, b.industry, b.qualification_status, b.attempts, b.replied, b.meeting_held, b.opportunities, b.confirmed_partnerships, b.confirmed_value_inr
       from brand_funnel_asof($1::date) b
       where exists (select 1 from interactions_asof($1::date) i where i.brand_id = b.brand_id and i.sponsor_campaign_id = $2)
       order by b.confirmed_value_inr desc, b.meeting_held desc, b.brand_name`,
      [p, id],
    ),
    db.query("select * from expenses where sponsor_campaign_id = $1 order by spent_on, id", [id]),
    db.query("select t.*, m.owner_name from tasks t left join team m on m.owner_id = t.owner_id where t.sponsor_campaign_id = $1 order by (t.status = 'done'), t.due_date nulls last", [id]),
    db.query("select * from decisions where subject_type = 'campaign' and subject_id = $1 order by decided_at desc", [id]),
  ]);
  return { weekly: weekly.rows, brands: brands.rows, expenses: expenses.rows, tasks: tasks.rows, decisions: decisions.rows };
}

export async function listInvoices() {
  const db = await getDb();
  return (
    await db.query(
      `select v.*, o.brand_name, o.opportunity_name, o.originating_campaign_name
       from invoices v left join opportunities o on o.opportunity_id = v.opportunity_id order by v.issued_on, v.id`,
    )
  ).rows;
}

export async function listExpenses() {
  const db = await getDb();
  return (await db.query("select e.*, c.campaign_name from expenses e left join sponsor_campaigns c on c.sponsor_campaign_id = e.sponsor_campaign_id order by e.spent_on desc, e.id desc")).rows;
}

export async function listDecisions() {
  const db = await getDb();
  return (await db.query("select * from decisions order by decided_at desc, id desc limit 200")).rows;
}

export async function listAudit(limit = 200) {
  const db = await getDb();
  return (await db.query("select id, at, actor, action, entity, entity_id, summary from audit_log order by id desc limit $1", [limit])).rows;
}

export async function listTargets() {
  const db = await getDb();
  const [t, p] = await Promise.all([db.query("select * from targets order by effective_at"), db.query("select * from plan_targets order by effective_at")]);
  return { targets: t.rows, plan_targets: p.rows };
}

export async function listAssumptions() {
  const db = await getDb();
  return (await db.query("select * from assumptions order by grp, key")).rows;
}

export async function listTeam() {
  const db = await getDb();
  return (await db.query("select * from team order by owner_id")).rows;
}

export async function listCampaignOptions() {
  const db = await getDb();
  return (await db.query("select sponsor_campaign_id, campaign_name, channel, status, owner_id from sponsor_campaigns order by sponsor_campaign_id")).rows;
}

/** Tables a person (or the analyst) may browse, with what each one is. */
export const BROWSABLE: Record<string, { layer: "source" | "app"; note: string; order: string }> = {
  event: { layer: "source", note: "The festival and the period the workbook covers.", order: "1" },
  targets: { layer: "source", note: "Dated target versions. The latest version on or before a date is the one in force.", order: "effective_at" },
  brands: { layer: "source", note: "Sponsor brands on the research list.", order: "brand_id" },
  contacts: { layer: "source", note: "People at those brands.", order: "contact_id" },
  sponsor_campaigns: { layer: "source", note: "Acquisition campaigns. Status, budget and hours are managed in the app.", order: "sponsor_campaign_id" },
  sponsor_interactions: { layer: "source", note: "Outreach, replies and meetings, deduplicated by interaction_id.", order: "occurred_at, interaction_id" },
  sponsor_interactions_raw: { layer: "source", note: "The same rows exactly as supplied, including import-retry duplicates.", order: "row_id" },
  brand_qualification_history: { layer: "source", note: "Full-state qualification versions per brand, deduplicated.", order: "brand_id, effective_at" },
  opportunities: { layer: "source", note: "Potential partnerships.", order: "opportunity_id" },
  opportunity_history: { layer: "source", note: "Full-state stage and value versions per opportunity, deduplicated.", order: "opportunity_id, effective_at" },
  sponsor_activations: { layer: "source", note: "Signed partnerships linked to an attendee campaign. An association, not proof of uplift.", order: "activation_id" },
  field_guide: { layer: "source", note: "The workbook's own field definitions.", order: "1" },
  source_readme: { layer: "source", note: "The workbook's own guidance notes.", order: "1" },
  tasks: { layer: "app", note: "Action items with owners and deadlines.", order: "id" },
  bets: { layer: "app", note: "The five bets, their thresholds and status.", order: "rank" },
  decisions: { layer: "app", note: "Scale / change / stop decisions and the reasons recorded for them.", order: "id desc" },
  invoices: { layer: "app", note: "Collections ledger: invoices raised and receipts recorded.", order: "id" },
  expenses: { layer: "app", note: "Campaign spend logged by the team. Seeded rows are demo entries.", order: "id" },
  assumptions: { layer: "app", note: "Every model input that is not a sourced fact.", order: "grp, key" },
  plan_targets: { layer: "app", note: "Value and cash goals entered in the app (the workbook only has count goals).", order: "effective_at" },
  team: { layer: "source", note: "Team members found in the workbook, plus any added in the app.", order: "owner_id" },
  audit_log: { layer: "app", note: "Every change made through the product.", order: "id desc" },
};

export async function browse(table: string, limit = 500) {
  const spec = BROWSABLE[table];
  if (!spec) throw new HttpError(404, `Unknown table "${table}".`);
  const db = await getDb();
  const [rows, count] = await Promise.all([
    db.query(`select * from ${table} order by ${spec.order} limit ${Math.min(2000, Math.max(1, limit))}`),
    db.query<{ n: number }>(`select count(*)::int as n from ${table}`),
  ]);
  return { table, ...spec, columns: rows.fields, rows: rows.rows, total: count.rows[0].n };
}

export async function dataOverview() {
  const db = await getDb();
  const names = Object.keys(BROWSABLE);
  const counts = await db.query<{ t: string; n: number }>(names.map((t) => `select '${t}' as t, count(*)::int as n from ${t}`).join(" union all "));
  const meta = Object.fromEntries((await db.query<{ key: string; value: string }>("select key, value from meta")).rows.map((r) => [r.key, r.value]));
  const edits = await db.query<{ t: string; n: number }>(
    `select 'sponsor_interactions' as t, count(*)::int as n from sponsor_interactions where origin <> 'source'
     union all select 'brand_qualification_history', count(*)::int from brand_qualification_history where origin <> 'source'
     union all select 'opportunity_history', count(*)::int from opportunity_history where origin <> 'source'
     union all select 'opportunities', count(*)::int from opportunities where origin <> 'source'
     union all select 'brands', count(*)::int from brands where origin <> 'source'
     union all select 'targets', count(*)::int from targets where origin <> 'source'
     union all select 'sponsor_campaigns', count(*)::int from sponsor_campaigns where origin <> 'source'`,
  );
  return {
    source_label: meta.source_label,
    source_loaded_at: meta.source_loaded_at,
    tables: names.map((t) => ({ table: t, ...BROWSABLE[t], rows: counts.rows.find((c) => c.t === t)?.n ?? 0, app_rows: edits.rows.find((e) => e.t === t)?.n ?? 0 })),
  };
}
