/**
 * Database schema.
 *
 * Three layers, kept visibly apart:
 *  1. SOURCE  - the sponsor workbook, loaded as supplied. Tables that can carry
 *               import-retry duplicates are stored raw (`*_raw`) and exposed
 *               through deduplicated views with the workbook's own table names.
 *  2. AS-OF   - SQL functions that answer "what was true at the end of day D
 *               (India time)" by picking the latest full-state version per
 *               entity. The dashboard and the AI analyst both go through these,
 *               so they can never disagree on a definition.
 *  3. APP     - what the team adds while running the campaign: tasks, bets,
 *               decisions, invoices, expenses, assumptions, chat, audit log.
 */

export const SCHEMA_VERSION = "8";

/** Far-future date used to mean "latest: no cutoff". */
export const LATEST = "9999-12-31";

export const DROP_ALL = `
drop function if exists daily_series(date, date) cascade;
drop function if exists kpis_asof(date) cascade;
drop function if exists funnel_asof(date) cascade;
drop function if exists campaign_metrics_asof(date) cascade;
drop function if exists brand_funnel_asof(date) cascade;
drop function if exists attempts_asof(date) cascade;
drop function if exists interactions_asof(date) cascade;
drop function if exists opportunities_asof(date) cascade;
drop function if exists qualification_asof(date) cascade;
drop function if exists targets_asof(date) cascade;
drop function if exists plan_targets_asof(date) cascade;
drop function if exists cash_received_asof(date) cascade;
drop function if exists clock_date(date) cascade;
drop function if exists data_through() cascade;
drop view if exists sponsor_interactions cascade;
drop view if exists brand_qualification_history cascade;
drop view if exists opportunity_history cascade;
drop table if exists sponsor_interactions_raw, brand_qualification_history_raw, opportunity_history_raw,
  event, targets, team, brands, contacts, sponsor_campaigns, opportunities, sponsor_activations,
  field_guide, source_readme, tasks, bets, decisions, invoices, expenses, assumptions, plan_targets,
  chat_threads, chat_messages, audit_log, meta cascade;
`;

export const SOURCE_TABLES_DDL = `
create table if not exists event (
  event_name text, history_start date, history_end date,
  event_starts_at timestamp, event_ends_at timestamp,
  timezone text, currency text, fictional boolean
);
create table if not exists targets (
  effective_at timestamp not null,
  qualified_brands_goal int, confirmed_partnerships_goal int,
  target_version text, origin text not null default 'source'
);
create table if not exists team (owner_id text primary key, owner_name text not null, origin text not null default 'source');
create table if not exists brands (
  brand_name text, industry text, owner_name text, created_at timestamp,
  brand_id text primary key, owner_id text, origin text not null default 'source'
);
create table if not exists contacts (
  contact_name text, job_title text, brand_name text, created_at timestamp,
  contact_id text primary key, brand_id text, origin text not null default 'source'
);
create table if not exists sponsor_campaigns (
  campaign_name text, channel text, objective text, audience text, owner_name text,
  planned_start_at timestamp, planned_end_at timestamp, created_at timestamp,
  sponsor_campaign_id text primary key, owner_id text, origin text not null default 'source',
  -- managed in the app (not part of the source workbook):
  status text not null default 'active',
  budget_inr int not null default 0,
  weekly_hours numeric not null default 0,
  notes text
);
create table if not exists sponsor_interactions_raw (
  row_id serial primary key,
  brand_name text, contact_name text, campaign_name text, channel text,
  event_type text, outcome text, summary text, occurred_at timestamp,
  interaction_id text not null, attempt_id text, origin_interaction_id text,
  brand_id text, contact_id text, sponsor_campaign_id text, owner_id text,
  origin text not null default 'source'
);
create index if not exists sir_id on sponsor_interactions_raw (interaction_id);
create index if not exists sir_attempt on sponsor_interactions_raw (attempt_id);
create table if not exists brand_qualification_history_raw (
  row_id serial primary key,
  brand_name text, qualification_status text, reason text, source_campaign_name text,
  effective_at timestamp, history_id text not null, brand_id text, sponsor_campaign_id text,
  origin text not null default 'source'
);
create index if not exists bqr_brand on brand_qualification_history_raw (brand_id);
create table if not exists opportunities (
  opportunity_name text, brand_name text, primary_contact_name text, originating_campaign_name text,
  support_type text, created_at timestamp, opportunity_id text primary key, brand_id text,
  primary_contact_id text, sponsor_campaign_id text, origin text not null default 'source'
);
create table if not exists opportunity_history_raw (
  row_id serial primary key,
  opportunity_name text, brand_name text, stage text,
  proposed_value_inr int, confirmed_value_inr int, owner_name text,
  effective_at timestamp, history_id text not null, opportunity_id text, brand_id text, owner_id text,
  origin text not null default 'source'
);
create index if not exists ohr_opp on opportunity_history_raw (opportunity_id);
create table if not exists sponsor_activations (
  brand_name text, opportunity_name text, attendee_campaign_name text, activation_note text,
  linked_at timestamp, activation_id text primary key, brand_id text, opportunity_id text,
  attendee_campaign_id text, origin text not null default 'source'
);
create table if not exists field_guide (source_table text, field text, data_type text, meaning text);
create table if not exists source_readme (topic text, description text);
`;

export const APP_TABLES_DDL = `
create table if not exists tasks (
  id serial primary key,
  title text not null, description text,
  status text not null default 'todo',        -- todo | doing | blocked | done
  priority text not null default 'medium',     -- low | medium | high
  owner_id text, due_date date,
  sponsor_campaign_id text, brand_id text, opportunity_id text, bet_id text,
  source text not null default 'manual',       -- manual | analyst | alert | seed
  source_note text,
  created_by text, created_at timestamp not null, updated_at timestamp not null, completed_at timestamp
);
create table if not exists bets (
  bet_id text primary key, rank int not null, name text not null, tagline text,
  hypothesis text, evidence text, decision text not null default 'fund', -- double_down | fund | test | park | reject
  owner_id text, budget_inr int not null default 0, hours int not null default 0, timeline text,
  base_inr int not null default 0, stretch_inr int not null default 0, confidence numeric not null default 0.5,
  kpi_key text, kpi_label text, kpi_unit text,
  scale_at numeric, stop_at numeric, higher_is_better boolean not null default true,
  test_plan text, risk text, scale_action text, change_action text, stop_action text,
  status text not null default 'planned'       -- planned | running | scaled | changed | stopped
);
create table if not exists decisions (
  id serial primary key, decided_at timestamp not null, as_of date,
  subject_type text not null, subject_id text not null, subject_label text,
  verdict text not null, rationale text, evidence jsonb, decided_by text
);
create table if not exists invoices (
  id serial primary key, opportunity_id text not null, label text,
  amount_inr int not null, issued_on date not null, due_on date,
  received_on date, received_amount_inr int, reference text, note text,
  origin text not null default 'app', created_by text, created_at timestamp not null
);
create table if not exists expenses (
  id serial primary key, sponsor_campaign_id text, spent_on date not null,
  amount_inr int not null, category text, note text,
  origin text not null default 'app', created_by text, created_at timestamp not null
);
create table if not exists assumptions (
  key text primary key, value numeric not null, label text not null, unit text,
  grp text not null, description text, default_value numeric not null, updated_at timestamp
);
create table if not exists plan_targets (
  effective_at timestamp not null, signed_value_goal_inr int, cash_collected_goal_inr int,
  target_version text, origin text not null default 'app'
);
create table if not exists chat_threads (
  id text primary key, title text, created_at timestamp not null, updated_at timestamp not null,
  -- Things the user did since the last turn (confirmed or dismissed proposals), told to the model next turn.
  notes jsonb not null default '[]'::jsonb
);
create table if not exists chat_messages (
  id serial primary key, thread_id text not null, role text not null,
  display jsonb not null, api jsonb, created_at timestamp not null
);
create table if not exists audit_log (
  id serial primary key, at timestamp not null, actor text, action text not null,
  entity text not null, entity_id text, summary text, detail jsonb
);
create table if not exists meta (key text primary key, value text);
`;

export const VIEWS_AND_FUNCTIONS = `
-- Deduplicated relations. A repeated stable ID is an import retry and counts once.
create or replace view sponsor_interactions as
  select distinct on (interaction_id)
    brand_name, contact_name, campaign_name, channel, event_type, outcome, summary, occurred_at,
    interaction_id, attempt_id, origin_interaction_id, brand_id, contact_id, sponsor_campaign_id, owner_id, origin
  from sponsor_interactions_raw order by interaction_id, row_id;

create or replace view brand_qualification_history as
  select distinct on (history_id)
    brand_name, qualification_status, reason, source_campaign_name, effective_at,
    history_id, brand_id, sponsor_campaign_id, origin
  from brand_qualification_history_raw order by history_id, row_id;

create or replace view opportunity_history as
  select distinct on (history_id)
    opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name,
    effective_at, history_id, opportunity_id, brand_id, owner_id, origin
  from opportunity_history_raw order by history_id, row_id;

-- Last calendar day covered by any record (source history end, or later edits).
create or replace function data_through() returns date language sql stable as $$
  select greatest(
    (select max(history_end) from event),
    (select max(occurred_at)::date from sponsor_interactions_raw),
    (select max(effective_at)::date from brand_qualification_history_raw),
    (select max(effective_at)::date from opportunity_history_raw),
    (select max(received_on) from invoices)
  )
$$;

-- The day the dashboard is "standing on": the selected date, capped at the data.
create or replace function clock_date(as_of date) returns date language sql stable as $$
  select least(as_of, data_through())
$$;

create or replace function interactions_asof(as_of date)
returns setof sponsor_interactions language sql stable as $$
  select * from sponsor_interactions where occurred_at < (as_of + 1)
$$;

create or replace function targets_asof(as_of date)
returns setof targets language sql stable as $$
  select * from targets where effective_at < (as_of + 1) order by effective_at desc limit 1
$$;

create or replace function plan_targets_asof(as_of date)
returns setof plan_targets language sql stable as $$
  select * from plan_targets where effective_at < (as_of + 1) order by effective_at desc limit 1
$$;

-- Latest qualification version per brand at end of day as_of. Never sum history rows.
create or replace function qualification_asof(as_of date)
returns table (brand_id text, brand_name text, qualification_status text, reason text,
               sponsor_campaign_id text, source_campaign_name text, effective_at timestamp, history_id text)
language sql stable as $$
  select distinct on (h.brand_id)
    h.brand_id, h.brand_name, h.qualification_status, h.reason,
    h.sponsor_campaign_id, h.source_campaign_name, h.effective_at, h.history_id
  from brand_qualification_history h
  where h.effective_at < (as_of + 1)
  order by h.brand_id, h.effective_at desc, h.history_id desc
$$;

-- Latest opportunity state per opportunity at end of day as_of.
create or replace function opportunities_asof(as_of date)
returns table (opportunity_id text, opportunity_name text, brand_id text, brand_name text,
               primary_contact_id text, primary_contact_name text,
               sponsor_campaign_id text, originating_campaign_name text, support_type text, created_at timestamp,
               stage text, proposed_value_inr int, confirmed_value_inr int, owner_id text, owner_name text,
               stage_since timestamp, days_in_stage int,
               reached_proposal boolean, first_proposal_at timestamp,
               ever_confirmed boolean, first_confirmed_at timestamp, versions int)
language sql stable as $$
  select o.opportunity_id, o.opportunity_name, o.brand_id, o.brand_name,
         o.primary_contact_id, o.primary_contact_name,
         o.sponsor_campaign_id, o.originating_campaign_name, o.support_type, o.created_at,
         l.stage, l.proposed_value_inr, l.confirmed_value_inr, l.owner_id, l.owner_name,
         s.stage_since, ((select clock_date(as_of)) - s.stage_since::date)::int,
         coalesce(a.reached_proposal, false), a.first_proposal_at,
         coalesce(a.ever_confirmed, false), a.first_confirmed_at, coalesce(a.versions, 0)
  from opportunities o
  left join lateral (
    select h.* from opportunity_history h
    where h.opportunity_id = o.opportunity_id and h.effective_at < (as_of + 1)
    order by h.effective_at desc, h.history_id desc limit 1
  ) l on true
  left join lateral (
    select min(h2.effective_at) as stage_since from opportunity_history h2
    where h2.opportunity_id = o.opportunity_id and h2.effective_at < (as_of + 1) and h2.stage = l.stage
      and h2.effective_at > coalesce((
        select max(h3.effective_at) from opportunity_history h3
        where h3.opportunity_id = o.opportunity_id and h3.effective_at < (as_of + 1) and h3.stage <> l.stage
      ), '-infinity'::timestamp)
  ) s on true
  left join lateral (
    select bool_or(h.stage in ('proposal_sent','negotiating','partner_confirmed')) as reached_proposal,
           min(h.effective_at) filter (where h.stage in ('proposal_sent','negotiating','partner_confirmed')) as first_proposal_at,
           bool_or(h.stage = 'partner_confirmed') as ever_confirmed,
           min(h.effective_at) filter (where h.stage = 'partner_confirmed') as first_confirmed_at,
           count(*)::int as versions
    from opportunity_history h
    where h.opportunity_id = o.opportunity_id and h.effective_at < (as_of + 1)
  ) a on true
  where o.created_at < (as_of + 1)
$$;

-- One row per outreach attempt / introduction / inbound request (the root touch),
-- with what happened to it by end of day as_of. Repeat outreach = a new attempt, not a new brand.
create or replace function attempts_asof(as_of date)
returns table (attempt_id text, root_interaction_id text, root_event_type text, channel text,
               sponsor_campaign_id text, campaign_name text, brand_id text, brand_name text,
               contact_id text, contact_name text, owner_id text, started_at timestamp,
               delivered_at timestamp, replied_at timestamp, reply_outcome text,
               meeting_booked_at timestamp, meeting_held_at timestamp, opted_out_at timestamp)
language sql stable as $$
  with i as (select * from sponsor_interactions where occurred_at < (as_of + 1)),
  f as (
    select x.attempt_id,
           min(x.occurred_at) filter (where x.event_type = 'delivered') as delivered_at,
           min(x.occurred_at) filter (where x.event_type = 'replied') as replied_at,
           (array_agg(x.outcome order by x.occurred_at, x.interaction_id) filter (where x.event_type = 'replied'))[1] as reply_outcome,
           min(x.occurred_at) filter (where x.event_type = 'meeting_booked') as meeting_booked_at,
           min(x.occurred_at) filter (where x.event_type = 'meeting_held') as meeting_held_at,
           min(x.occurred_at) filter (where x.event_type = 'opt_out') as opted_out_at
    from i x group by x.attempt_id
  )
  select r.attempt_id, r.interaction_id, r.event_type, r.channel,
         r.sponsor_campaign_id, r.campaign_name, r.brand_id, r.brand_name,
         r.contact_id, r.contact_name, r.owner_id, r.occurred_at,
         f.delivered_at, f.replied_at, f.reply_outcome, f.meeting_booked_at, f.meeting_held_at, f.opted_out_at
  from i r join f on f.attempt_id = r.attempt_id
  where r.origin_interaction_id is null
$$;

create or replace function cash_received_asof(as_of date)
returns table (opportunity_id text, received_inr bigint, invoiced_inr bigint, last_received_on date)
language sql stable as $$
  select v.opportunity_id,
         coalesce(sum(v.received_amount_inr) filter (where v.received_on is not null and v.received_on <= as_of), 0)::bigint,
         coalesce(sum(v.amount_inr) filter (where v.issued_on <= as_of), 0)::bigint,
         max(v.received_on) filter (where v.received_on <= as_of)
  from invoices v group by v.opportunity_id
$$;

-- One row per brand: how far it has travelled by end of day as_of.
create or replace function brand_funnel_asof(as_of date)
returns table (brand_id text, brand_name text, industry text, owner_id text, owner_name text, created_at timestamp,
               first_touch_at timestamp, first_touch_campaign_id text, first_touch_campaign text, first_touch_channel text,
               attempts int, outbound_attempts int, contacts_touched int,
               replied boolean, positive_reply boolean, first_reply_at timestamp,
               meeting_booked boolean, meeting_held boolean, first_meeting_held_at timestamp, opted_out boolean,
               qualification_status text, qualification_campaign_id text, qualification_since timestamp,
               opportunities int, open_opportunities int, reached_proposal boolean,
               confirmed_partnerships int, confirmed_value_inr bigint, confirmed_cash_value_inr bigint,
               open_pipeline_value_inr bigint, cash_received_inr bigint)
language sql stable as $$
  with a as (select * from attempts_asof(as_of)),
  ag as (
    select x.brand_id,
           min(x.started_at) as first_touch_at,
           count(*)::int as attempts,
           count(*) filter (where x.root_event_type = 'outreach_sent')::int as outbound_attempts,
           count(distinct x.contact_id)::int as contacts_touched,
           bool_or(x.replied_at is not null) as replied,
           bool_or(x.reply_outcome = 'positive') as positive_reply,
           min(x.replied_at) as first_reply_at,
           bool_or(x.meeting_booked_at is not null) as meeting_booked,
           bool_or(x.meeting_held_at is not null) as meeting_held,
           min(x.meeting_held_at) as first_meeting_held_at,
           bool_or(x.opted_out_at is not null) as opted_out
    from a x group by x.brand_id
  ),
  ft as (
    select distinct on (x.brand_id) x.brand_id, x.sponsor_campaign_id, x.campaign_name, x.channel
    from a x order by x.brand_id, x.started_at, x.attempt_id
  ),
  op as (
    select o.brand_id,
           count(*)::int as opportunities,
           count(*) filter (where o.stage in ('prospecting','contacted','proposal_sent','negotiating'))::int as open_opportunities,
           bool_or(o.reached_proposal) as reached_proposal,
           count(*) filter (where o.stage = 'partner_confirmed')::int as confirmed_partnerships,
           coalesce(sum(o.confirmed_value_inr) filter (where o.stage = 'partner_confirmed'), 0)::bigint as confirmed_value_inr,
           coalesce(sum(o.confirmed_value_inr) filter (where o.stage = 'partner_confirmed' and o.support_type = 'cash'), 0)::bigint as confirmed_cash_value_inr,
           coalesce(sum(o.proposed_value_inr) filter (where o.stage in ('prospecting','contacted','proposal_sent','negotiating')), 0)::bigint as open_pipeline_value_inr,
           coalesce(sum(c.received_inr), 0)::bigint as cash_received_inr
    from opportunities_asof(as_of) o
    left join cash_received_asof(as_of) c on c.opportunity_id = o.opportunity_id
    group by o.brand_id
  )
  select b.brand_id, b.brand_name, b.industry, b.owner_id, b.owner_name, b.created_at,
         ag.first_touch_at, ft.sponsor_campaign_id, ft.campaign_name, ft.channel,
         coalesce(ag.attempts, 0), coalesce(ag.outbound_attempts, 0), coalesce(ag.contacts_touched, 0),
         coalesce(ag.replied, false), coalesce(ag.positive_reply, false), ag.first_reply_at,
         coalesce(ag.meeting_booked, false), coalesce(ag.meeting_held, false), ag.first_meeting_held_at, coalesce(ag.opted_out, false),
         q.qualification_status, q.sponsor_campaign_id,
         q.effective_at,
         coalesce(op.opportunities, 0), coalesce(op.open_opportunities, 0), coalesce(op.reached_proposal, false),
         coalesce(op.confirmed_partnerships, 0), coalesce(op.confirmed_value_inr, 0), coalesce(op.confirmed_cash_value_inr, 0),
         coalesce(op.open_pipeline_value_inr, 0), coalesce(op.cash_received_inr, 0)
  from brands b
  left join ag on ag.brand_id = b.brand_id
  left join ft on ft.brand_id = b.brand_id
  left join qualification_asof(as_of) q on q.brand_id = b.brand_id
  left join op on op.brand_id = b.brand_id
  where b.created_at < (as_of + 1)
$$;

-- Campaign scorecard at end of day as_of.
-- Interaction metrics use the campaign recorded on the interaction; qualification uses the
-- campaign on the brand's latest qualification record; opportunities use the originating campaign.
-- These are recorded associations, not proof that the campaign caused the outcome.
create or replace function campaign_metrics_asof(as_of date)
returns table (sponsor_campaign_id text, campaign_name text, channel text, owner_id text, owner_name text,
               status text, origin text,
               first_activity_at timestamp, last_activity_at timestamp,
               brands_touched int, contacts_touched int, attempts int, outbound_sent int, delivered int,
               attempts_replied int, positive_replies int, neutral_replies int, negative_replies int,
               brands_replied int, brands_positive int,
               meetings_booked int, meetings_held int, brands_met int, opt_outs int,
               brands_qualified int, brands_engaged int, brands_dormant int, brands_unqualified int, brands_unreviewed int,
               opportunities int, open_opportunities int, proposals int, negotiating int,
               confirmed int, lost int, withdrawn int, ever_confirmed int, stalled_open int,
               open_pipeline_value_inr bigint, proposed_value_total_inr bigint,
               confirmed_value_inr bigint, confirmed_cash_value_inr bigint, confirmed_in_kind_value_inr bigint,
               cash_received_inr bigint, budget_inr int, spend_inr bigint, weekly_hours numeric)
language sql stable as $$
  with a as (select * from attempts_asof(as_of)),
  ia as (
    select x.sponsor_campaign_id,
           min(x.started_at) as first_activity_at,
           greatest(max(x.started_at), max(x.replied_at), max(x.meeting_held_at)) as last_activity_at,
           count(distinct x.brand_id)::int as brands_touched,
           count(distinct x.contact_id)::int as contacts_touched,
           count(*)::int as attempts,
           count(*) filter (where x.root_event_type = 'outreach_sent')::int as outbound_sent,
           count(*) filter (where x.delivered_at is not null)::int as delivered,
           count(*) filter (where x.replied_at is not null)::int as attempts_replied,
           count(*) filter (where x.reply_outcome = 'positive')::int as positive_replies,
           count(*) filter (where x.reply_outcome = 'neutral')::int as neutral_replies,
           count(*) filter (where x.reply_outcome in ('not_interested','wrong_contact'))::int as negative_replies,
           count(distinct x.brand_id) filter (where x.replied_at is not null)::int as brands_replied,
           count(distinct x.brand_id) filter (where x.reply_outcome = 'positive')::int as brands_positive,
           count(*) filter (where x.meeting_booked_at is not null)::int as meetings_booked,
           count(*) filter (where x.meeting_held_at is not null)::int as meetings_held,
           count(distinct x.brand_id) filter (where x.meeting_held_at is not null)::int as brands_met,
           count(*) filter (where x.opted_out_at is not null)::int as opt_outs
    from a x group by x.sponsor_campaign_id
  ),
  qa as (
    select q.sponsor_campaign_id,
           count(*) filter (where q.qualification_status = 'qualified')::int as brands_qualified,
           count(*) filter (where q.qualification_status = 'engaged')::int as brands_engaged,
           count(*) filter (where q.qualification_status = 'dormant')::int as brands_dormant,
           count(*) filter (where q.qualification_status = 'unqualified')::int as brands_unqualified,
           count(*) filter (where q.qualification_status = 'unreviewed')::int as brands_unreviewed
    from qualification_asof(as_of) q group by q.sponsor_campaign_id
  ),
  oa as (
    select o.sponsor_campaign_id,
           count(*)::int as opportunities,
           count(*) filter (where o.stage in ('prospecting','contacted','proposal_sent','negotiating'))::int as open_opportunities,
           count(*) filter (where o.reached_proposal)::int as proposals,
           count(*) filter (where o.stage = 'negotiating')::int as negotiating,
           count(*) filter (where o.stage = 'partner_confirmed')::int as confirmed,
           count(*) filter (where o.stage = 'lost')::int as lost,
           count(*) filter (where o.stage = 'withdrawn')::int as withdrawn,
           count(*) filter (where o.ever_confirmed)::int as ever_confirmed,
           count(*) filter (where o.stage in ('prospecting','contacted','proposal_sent','negotiating')
                            and o.days_in_stage > (select value from assumptions where key = 'rule_stall_days'))::int as stalled_open,
           coalesce(sum(o.proposed_value_inr) filter (where o.stage in ('prospecting','contacted','proposal_sent','negotiating')), 0)::bigint as open_pipeline_value_inr,
           coalesce(sum(o.proposed_value_inr), 0)::bigint as proposed_value_total_inr,
           coalesce(sum(o.confirmed_value_inr) filter (where o.stage = 'partner_confirmed'), 0)::bigint as confirmed_value_inr,
           coalesce(sum(o.confirmed_value_inr) filter (where o.stage = 'partner_confirmed' and o.support_type = 'cash'), 0)::bigint as confirmed_cash_value_inr,
           coalesce(sum(o.confirmed_value_inr) filter (where o.stage = 'partner_confirmed' and o.support_type <> 'cash'), 0)::bigint as confirmed_in_kind_value_inr,
           coalesce(sum(c.received_inr), 0)::bigint as cash_received_inr
    from opportunities_asof(as_of) o
    left join cash_received_asof(as_of) c on c.opportunity_id = o.opportunity_id
    group by o.sponsor_campaign_id
  ),
  ea as (
    select e.sponsor_campaign_id, coalesce(sum(e.amount_inr), 0)::bigint as spend_inr
    from expenses e where e.spent_on <= as_of group by e.sponsor_campaign_id
  )
  select c.sponsor_campaign_id, c.campaign_name, c.channel, c.owner_id, c.owner_name, c.status, c.origin,
         ia.first_activity_at, ia.last_activity_at,
         coalesce(ia.brands_touched, 0), coalesce(ia.contacts_touched, 0), coalesce(ia.attempts, 0),
         coalesce(ia.outbound_sent, 0), coalesce(ia.delivered, 0),
         coalesce(ia.attempts_replied, 0), coalesce(ia.positive_replies, 0), coalesce(ia.neutral_replies, 0), coalesce(ia.negative_replies, 0),
         coalesce(ia.brands_replied, 0), coalesce(ia.brands_positive, 0),
         coalesce(ia.meetings_booked, 0), coalesce(ia.meetings_held, 0), coalesce(ia.brands_met, 0), coalesce(ia.opt_outs, 0),
         coalesce(qa.brands_qualified, 0), coalesce(qa.brands_engaged, 0), coalesce(qa.brands_dormant, 0),
         coalesce(qa.brands_unqualified, 0), coalesce(qa.brands_unreviewed, 0),
         coalesce(oa.opportunities, 0), coalesce(oa.open_opportunities, 0), coalesce(oa.proposals, 0), coalesce(oa.negotiating, 0),
         coalesce(oa.confirmed, 0), coalesce(oa.lost, 0), coalesce(oa.withdrawn, 0), coalesce(oa.ever_confirmed, 0), coalesce(oa.stalled_open, 0),
         coalesce(oa.open_pipeline_value_inr, 0), coalesce(oa.proposed_value_total_inr, 0),
         coalesce(oa.confirmed_value_inr, 0), coalesce(oa.confirmed_cash_value_inr, 0), coalesce(oa.confirmed_in_kind_value_inr, 0),
         coalesce(oa.cash_received_inr, 0), c.budget_inr, coalesce(ea.spend_inr, 0), c.weekly_hours
  from sponsor_campaigns c
  left join ia on ia.sponsor_campaign_id = c.sponsor_campaign_id
  left join qa on qa.sponsor_campaign_id = c.sponsor_campaign_id
  left join oa on oa.sponsor_campaign_id = c.sponsor_campaign_id
  left join ea on ea.sponsor_campaign_id = c.sponsor_campaign_id
$$;

-- Headline numbers at end of day as_of (one row).
create or replace function kpis_asof(as_of date)
returns table (as_of_date date, clock date, event_starts_on date, days_to_event int,
               brands_researched int, contacts_known int, brands_touched int, contacts_touched int,
               attempts int, outbound_sent int, attempts_replied int, positive_replies int,
               brands_replied int, brands_positive int, brands_met int, meetings_held int, opt_outs int,
               brands_qualified int, brands_engaged int, brands_dormant int, brands_unqualified int, brands_unreviewed int,
               opportunities int, open_opportunities int, proposals int, confirmed_partnerships int, ever_confirmed int,
               lost int, withdrawn int, brands_with_proposal int, brands_confirmed int,
               open_pipeline_value_inr bigint, confirmed_value_inr bigint, confirmed_cash_value_inr bigint,
               confirmed_in_kind_value_inr bigint, invoiced_inr bigint, cash_received_inr bigint, brands_paid int,
               qualified_brands_goal int, confirmed_partnerships_goal int, target_version text,
               signed_value_goal_inr int, cash_collected_goal_inr int, plan_target_version text)
language sql stable as $$
  with bf as (select * from brand_funnel_asof(as_of)),
  a as (select * from attempts_asof(as_of)),
  o as (select * from opportunities_asof(as_of)),
  c as (select coalesce(sum(received_inr), 0)::bigint as received, coalesce(sum(invoiced_inr), 0)::bigint as invoiced from cash_received_asof(as_of)),
  t as (select * from targets_asof(as_of)),
  pt as (select * from plan_targets_asof(as_of)),
  ev as (select min(event_starts_at)::date as starts, clock_date(as_of) as clock from event)
  select as_of, ev.clock, ev.starts, (ev.starts - ev.clock)::int,
    (select count(*)::int from bf),
    (select count(*)::int from contacts k where k.created_at < (as_of + 1)),
    (select count(*)::int from bf where attempts > 0),
    (select count(distinct contact_id)::int from interactions_asof(as_of)),
    (select count(*)::int from a),
    (select count(*) filter (where root_event_type = 'outreach_sent')::int from a),
    (select count(*) filter (where replied_at is not null)::int from a),
    (select count(*) filter (where reply_outcome = 'positive')::int from a),
    (select count(*) filter (where replied)::int from bf),
    (select count(*) filter (where positive_reply)::int from bf),
    (select count(*) filter (where meeting_held)::int from bf),
    (select count(*) filter (where meeting_held_at is not null)::int from a),
    (select count(*) filter (where opted_out_at is not null)::int from a),
    (select count(*) filter (where qualification_status = 'qualified')::int from bf),
    (select count(*) filter (where qualification_status = 'engaged')::int from bf),
    (select count(*) filter (where qualification_status = 'dormant')::int from bf),
    (select count(*) filter (where qualification_status = 'unqualified')::int from bf),
    (select count(*) filter (where qualification_status = 'unreviewed')::int from bf),
    (select count(*)::int from o),
    (select count(*) filter (where stage in ('prospecting','contacted','proposal_sent','negotiating'))::int from o),
    (select count(*) filter (where reached_proposal)::int from o),
    (select count(*) filter (where stage = 'partner_confirmed')::int from o),
    (select count(*) filter (where ever_confirmed)::int from o),
    (select count(*) filter (where stage = 'lost')::int from o),
    (select count(*) filter (where stage = 'withdrawn')::int from o),
    (select count(*) filter (where reached_proposal)::int from bf),
    (select count(*) filter (where confirmed_partnerships > 0)::int from bf),
    (select coalesce(sum(proposed_value_inr) filter (where stage in ('prospecting','contacted','proposal_sent','negotiating')), 0)::bigint from o),
    (select coalesce(sum(confirmed_value_inr) filter (where stage = 'partner_confirmed'), 0)::bigint from o),
    (select coalesce(sum(confirmed_value_inr) filter (where stage = 'partner_confirmed' and support_type = 'cash'), 0)::bigint from o),
    (select coalesce(sum(confirmed_value_inr) filter (where stage = 'partner_confirmed' and support_type <> 'cash'), 0)::bigint from o),
    (select invoiced from c), (select received from c),
    (select count(*) filter (where cash_received_inr > 0)::int from bf),
    (select qualified_brands_goal from t), (select confirmed_partnerships_goal from t), (select target_version from t),
    (select signed_value_goal_inr from pt), (select cash_collected_goal_inr from pt), (select target_version from pt)
  from ev
$$;

-- The growth funnel at end of day as_of: prospects -> conversations -> proposals -> signed -> cash.
create or replace function funnel_asof(as_of date)
returns table (step int, stage text, label text, unit text, headline boolean, n int, value_inr bigint, definition text)
language sql stable as $$
  with k as (select * from kpis_asof(as_of))
  select * from (values
    (1, 'prospects', 'Prospects', 'brands', true, (select brands_researched from k), null::bigint,
       'Brands on the research list (brands.created_at on or before the date).'),
    (2, 'contacted', 'Contacted', 'brands', false, (select brands_touched from k), null::bigint,
       'Brands with at least one outreach attempt, introduction or inbound request.'),
    (3, 'responded', 'Responded', 'brands', false, (select brands_replied from k), null::bigint,
       'Brands where a contact replied (any classification). A reply is not qualification.'),
    (4, 'conversations', 'Conversations', 'brands', true, (select brands_met from k), null::bigint,
       'Brands with a discovery meeting actually held.'),
    (5, 'qualified', 'Qualified', 'brands', false, (select brands_qualified from k), null::bigint,
       'Brands whose latest qualification status is qualified.'),
    (6, 'proposals', 'Proposals', 'opportunities', true, (select proposals from k), null::bigint,
       'Opportunities that reached proposal_sent or a later stage.'),
    (7, 'signed', 'Signed deals', 'opportunities', true, (select confirmed_partnerships from k), (select confirmed_value_inr from k),
       'Opportunities whose latest stage is partner_confirmed. Value is the reported confirmed amount (cash + in-kind), not a bank receipt.'),
    (8, 'cash', 'Cash collected', 'brands', true, (select brands_paid from k), (select cash_received_inr from k),
       'Receipts recorded in the collections ledger. The source workbook contains no receipt evidence.')
  ) as f(step, stage, label, unit, headline, n, value_inr, definition)
$$;

-- Cumulative daily series between two dates (inclusive).
create or replace function daily_series(from_date date, to_date date)
returns table (day date, brands_touched int, attempts int, brands_replied int, brands_met int,
               brands_qualified int, opportunities int, proposals int, confirmed int,
               confirmed_value_inr bigint, cash_received_inr bigint, open_pipeline_value_inr bigint,
               qualified_brands_goal int, confirmed_partnerships_goal int)
language sql stable as $$
  select d::date,
    (select count(distinct a.brand_id)::int from sponsor_interactions a where a.origin_interaction_id is null and a.occurred_at < (d::date + 1)),
    (select count(*)::int from sponsor_interactions a where a.origin_interaction_id is null and a.occurred_at < (d::date + 1)),
    (select count(distinct a.brand_id)::int from sponsor_interactions a where a.event_type = 'replied' and a.occurred_at < (d::date + 1)),
    (select count(distinct a.brand_id)::int from sponsor_interactions a where a.event_type = 'meeting_held' and a.occurred_at < (d::date + 1)),
    (select count(*)::int from qualification_asof(d::date) q where q.qualification_status = 'qualified'),
    o.opportunities, o.proposals, o.confirmed, o.confirmed_value_inr,
    (select coalesce(sum(v.received_amount_inr), 0)::bigint from invoices v where v.received_on <= d::date),
    o.open_value,
    (select t.qualified_brands_goal from targets_asof(d::date) t),
    (select t.confirmed_partnerships_goal from targets_asof(d::date) t)
  from generate_series(from_date::timestamp, to_date::timestamp, interval '1 day') d
  cross join lateral (
    select count(*)::int as opportunities,
           count(*) filter (where x.reached_proposal)::int as proposals,
           count(*) filter (where x.stage = 'partner_confirmed')::int as confirmed,
           coalesce(sum(x.confirmed_value_inr) filter (where x.stage = 'partner_confirmed'), 0)::bigint as confirmed_value_inr,
           coalesce(sum(x.proposed_value_inr) filter (where x.stage in ('prospecting','contacted','proposal_sent','negotiating')), 0)::bigint as open_value
    from opportunities_asof(d::date) x
  ) o
$$;
`;
