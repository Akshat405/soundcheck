/**
 * Every write the product can make. The API routes and the analyst's confirmed
 * actions both call these, so a change made from chat is the same change as one
 * made by hand: validated, appended as a new history version where the source
 * model is versioned, audited, and visible to the analytics on the next read.
 */
import { z } from "zod";
import { getDb } from "./bootstrap";
import { logAudit } from "./audit";
import type { Queryable } from "./db";
import { HttpError } from "./http";
import { isDate, nowIST } from "./time";

export const STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed", "lost", "withdrawn"] as const;
export const OPEN_STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating"];
export const QUAL = ["unreviewed", "engaged", "qualified", "unqualified", "dormant"] as const;
export const TASK_STATUS = ["todo", "doing", "blocked", "done"] as const;
export const PRIORITY = ["low", "medium", "high"] as const;
export const EVENT_TYPES = ["outreach_sent", "introduction_received", "web_inbound", "delivered", "replied", "meeting_booked", "meeting_held", "opt_out"] as const;
const ROOT_EVENTS = ["outreach_sent", "introduction_received", "web_inbound"];
const DEFAULT_OUTCOME: Record<string, string> = {
  outreach_sent: "sent", introduction_received: "introduced", web_inbound: "interest_submitted", delivered: "delivered",
  replied: "positive", meeting_booked: "scheduled", meeting_held: "attended", opt_out: "do_not_contact",
};

const bad = (m: string) => new HttpError(400, m);
const date = z.string().refine(isDate, "Expected a date as YYYY-MM-DD");
const optText = z.string().trim().max(2000).nullish();
const idText = z.string().trim().min(1).max(60).nullish();

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  return r.data;
}

/**
 * For partial updates: keep only the keys the caller actually sent. Schema defaults are for
 * creating a record and must never overwrite a stored value on an update.
 */
function sentFields<T extends Record<string, unknown>>(parsed: T, raw: unknown): [string, unknown][] {
  const sent = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.entries(parsed).filter(([k, v]) => v !== undefined && k in sent);
}

async function nextId(q: Queryable, key: string, prefix: string, width = 5): Promise<string> {
  const r = await q.query<{ value: string }>(
    "insert into meta (key, value) values ($1, '1') on conflict (key) do update set value = (meta.value::bigint + 1)::text returning value",
    [`seq_${key}`],
  );
  return `${prefix}${String(r.rows[0].value).padStart(width, "0")}`;
}

/**
 * Picks the timestamp for a new history version. Defaults to the day the dashboard is standing on,
 * at the current time of day, and is nudged forward if the entity already has a version at or after
 * that moment on the same day, so the new version is the latest one for that date.
 */
async function effectiveAt(q: Queryable, requested: string | null | undefined, asOf: string | null | undefined, latestSql: string, latestParams: unknown[]): Promise<string> {
  if (requested) {
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(requested)) throw bad("effective_at must be YYYY-MM-DD or YYYY-MM-DD HH:MM[:SS]");
    return requested.length === 10 ? `${requested} 12:00:00` : requested.length === 16 ? `${requested}:00` : requested;
  }
  const day = isDate(asOf) ? asOf : (await q.query<{ d: string }>("select data_through()::text as d")).rows[0].d;
  const candidate = `${day} ${nowIST().slice(11)}`;
  const r = await q.query<{ ts: string | null }>(
    `select to_char(greatest($1::timestamp, (${latestSql}) + interval '1 second'), 'YYYY-MM-DD HH24:MI:SS') as ts`,
    [candidate, ...latestParams],
  );
  return r.rows[0].ts ?? candidate;
}

// ---------- Tasks ----------

const TaskInput = z.object({
  title: z.string().trim().min(3).max(200),
  description: optText,
  status: z.enum(TASK_STATUS).default("todo"),
  priority: z.enum(PRIORITY).default("medium"),
  owner_id: idText,
  due_date: date.nullish(),
  sponsor_campaign_id: idText,
  brand_id: idText,
  opportunity_id: idText,
  bet_id: idText,
  source: z.enum(["manual", "analyst", "alert", "seed"]).default("manual"),
  source_note: optText,
});
export type TaskInput = z.input<typeof TaskInput>;

export async function createTask(input: unknown, actor: string) {
  const t = parse(TaskInput, input);
  const db = await getDb();
  const now = nowIST();
  const r = await db.query<{ id: number }>(
    `insert into tasks (title, description, status, priority, owner_id, due_date, sponsor_campaign_id, brand_id, opportunity_id, bet_id, source, source_note, created_by, created_at, updated_at, completed_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,$15) returning id`,
    [t.title, t.description ?? null, t.status, t.priority, t.owner_id ?? null, t.due_date ?? null, t.sponsor_campaign_id ?? null, t.brand_id ?? null,
     t.opportunity_id ?? null, t.bet_id ?? null, t.source, t.source_note ?? null, actor, now, t.status === "done" ? now : null],
  );
  await logAudit({ actor, action: "create", entity: "task", entityId: r.rows[0].id, summary: `Task created: ${t.title}`, detail: t });
  return { id: r.rows[0].id };
}

export async function updateTask(id: number, input: unknown, actor: string) {
  const parsed = parse(TaskInput.partial(), input);
  const fields = sentFields(parsed, input);
  const t = Object.fromEntries(fields) as Partial<typeof parsed>;
  const db = await getDb();
  const before = (await db.query("select * from tasks where id = $1", [id])).rows[0];
  if (!before) throw new HttpError(404, `Task ${id} not found.`);
  if (!fields.length) return { id };
  const now = nowIST();
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`);
  const params: unknown[] = [id, ...fields.map(([, v]) => v ?? null)];
  sets.push(`updated_at = $${params.length + 1}`);
  params.push(now);
  if (t.status) {
    sets.push(`completed_at = $${params.length + 1}`);
    params.push(t.status === "done" ? ((before.completed_at as string | null) ?? now) : null);
  }
  await db.query(`update tasks set ${sets.join(", ")} where id = $1`, params);
  await logAudit({ actor, action: "update", entity: "task", entityId: id, summary: `Task updated: ${before.title}${t.status ? ` (status: ${t.status})` : ""}`, detail: t });
  return { id };
}

export async function deleteTask(id: number, actor: string) {
  const db = await getDb();
  const r = await db.query<{ title: string }>("delete from tasks where id = $1 returning title", [id]);
  if (!r.rows[0]) throw new HttpError(404, `Task ${id} not found.`);
  await logAudit({ actor, action: "delete", entity: "task", entityId: id, summary: `Task deleted: ${r.rows[0].title}` });
  return { ok: true };
}

// ---------- Opportunities (versioned) ----------

const StageInput = z.object({
  stage: z.enum(STAGES),
  proposed_value_inr: z.coerce.number().int().min(0).max(100000000).optional(),
  confirmed_value_inr: z.coerce.number().int().min(0).max(100000000).optional(),
  owner_id: idText,
  effective_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

/** Appends a new full-state version to an opportunity's history. Nothing is overwritten. */
export async function setOpportunityStage(opportunityId: string, input: unknown, actor: string) {
  const v = parse(StageInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const opp = (await q.query<{ opportunity_name: string; brand_name: string; brand_id: string }>("select opportunity_name, brand_name, brand_id from opportunities where opportunity_id = $1", [opportunityId])).rows[0];
    if (!opp) throw new HttpError(404, `Opportunity ${opportunityId} not found.`);
    const ts = await effectiveAt(q, v.effective_at, v.as_of, "select max(effective_at) from opportunity_history where opportunity_id = $2 and effective_at::date <= $1::date", [opportunityId]);
    const prev = (await q.query<{ stage: string; proposed_value_inr: number; confirmed_value_inr: number; owner_id: string | null; owner_name: string | null }>(
      "select stage, proposed_value_inr, confirmed_value_inr, owner_id, owner_name from opportunity_history where opportunity_id = $1 and effective_at <= $2::timestamp order by effective_at desc, history_id desc limit 1",
      [opportunityId, ts],
    )).rows[0];
    const proposed = v.proposed_value_inr ?? prev?.proposed_value_inr ?? 0;
    const confirmed = v.stage === "partner_confirmed" ? (v.confirmed_value_inr ?? proposed) : 0;
    const ownerId = v.owner_id ?? prev?.owner_id ?? null;
    const ownerName = ownerId ? ((await q.query<{ owner_name: string }>("select owner_name from team where owner_id = $1", [ownerId])).rows[0]?.owner_name ?? prev?.owner_name ?? null) : null;
    const historyId = await nextId(q, "opp_history", "OHA");
    await q.query(
      `insert into opportunity_history_raw (opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name, effective_at, history_id, opportunity_id, brand_id, owner_id, origin)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'app')`,
      [opp.opportunity_name, opp.brand_name, v.stage, proposed, confirmed, ownerName, ts, historyId, opportunityId, opp.brand_id, ownerId],
    );
    await logAudit(
      { actor, action: "stage", entity: "opportunity", entityId: opportunityId, summary: `${opp.brand_name}: ${prev?.stage ?? "new"} -> ${v.stage} (effective ${ts})`, detail: { history_id: historyId, from: prev ?? null, to: { stage: v.stage, proposed_value_inr: proposed, confirmed_value_inr: confirmed, owner_id: ownerId } } },
      q,
    );
    return { opportunity_id: opportunityId, history_id: historyId, effective_at: ts, stage: v.stage, proposed_value_inr: proposed, confirmed_value_inr: confirmed };
  });
}

const OppInput = z.object({
  brand_id: z.string().trim().min(1),
  sponsor_campaign_id: z.string().trim().min(1),
  support_type: z.enum(["cash", "in_kind"]).default("cash"),
  proposed_value_inr: z.coerce.number().int().min(0).max(100000000),
  stage: z.enum(STAGES).default("prospecting"),
  owner_id: idText,
  primary_contact_id: idText,
  effective_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

export async function createOpportunity(input: unknown, actor: string) {
  const v = parse(OppInput, input);
  const db = await getDb();
  const id = await db.tx(async (q) => {
    const brand = (await q.query<{ brand_name: string }>("select brand_name from brands where brand_id = $1", [v.brand_id])).rows[0];
    if (!brand) throw bad(`Brand ${v.brand_id} not found.`);
    const camp = (await q.query<{ campaign_name: string }>("select campaign_name from sponsor_campaigns where sponsor_campaign_id = $1", [v.sponsor_campaign_id])).rows[0];
    if (!camp) throw bad(`Campaign ${v.sponsor_campaign_id} not found.`);
    const contact = v.primary_contact_id ? (await q.query<{ contact_name: string }>("select contact_name from contacts where contact_id = $1", [v.primary_contact_id])).rows[0] : undefined;
    const ts = await effectiveAt(q, v.effective_at, v.as_of, "select null::timestamp", []);
    const oppId = await nextId(q, "opportunity", "OA", 3);
    await q.query(
      `insert into opportunities (opportunity_name, brand_name, primary_contact_name, originating_campaign_name, support_type, created_at, opportunity_id, brand_id, primary_contact_id, sponsor_campaign_id, origin)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'app')`,
      [`${brand.brand_name} festival partnership`, brand.brand_name, contact?.contact_name ?? null, camp.campaign_name, v.support_type, ts, oppId, v.brand_id, v.primary_contact_id ?? null, v.sponsor_campaign_id],
    );
    await logAudit({ actor, action: "create", entity: "opportunity", entityId: oppId, summary: `Opportunity created for ${brand.brand_name} (${camp.campaign_name})`, detail: v }, q);
    return { oppId, ts };
  });
  await setOpportunityStage(id.oppId, { stage: v.stage, proposed_value_inr: v.proposed_value_inr, owner_id: v.owner_id, effective_at: id.ts }, actor);
  return { opportunity_id: id.oppId };
}

// ---------- Brands, qualification (versioned), interactions ----------

const BrandInput = z.object({
  brand_name: z.string().trim().min(2).max(120),
  industry: z.string().trim().min(2).max(60),
  owner_id: z.string().trim().min(1),
  contact_name: z.string().trim().max(120).nullish(),
  job_title: z.string().trim().max(120).nullish(),
  sponsor_campaign_id: idText,
  effective_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

export async function createBrand(input: unknown, actor: string) {
  const v = parse(BrandInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const owner = (await q.query<{ owner_name: string }>("select owner_name from team where owner_id = $1", [v.owner_id])).rows[0];
    if (!owner) throw bad(`Owner ${v.owner_id} not found.`);
    const ts = await effectiveAt(q, v.effective_at, v.as_of, "select null::timestamp", []);
    const brandId = await nextId(q, "brand", "AA", 3);
    await q.query("insert into brands (brand_name, industry, owner_name, created_at, brand_id, owner_id, origin) values ($1,$2,$3,$4,$5,$6,'app')", [v.brand_name, v.industry, owner.owner_name, ts, brandId, v.owner_id]);
    let contactId: string | null = null;
    if (v.contact_name) {
      contactId = await nextId(q, "contact", "SCONA", 3);
      await q.query("insert into contacts (contact_name, job_title, brand_name, created_at, contact_id, brand_id, origin) values ($1,$2,$3,$4,$5,$6,'app')", [v.contact_name, v.job_title ?? null, v.brand_name, ts, contactId, brandId]);
    }
    const camp = v.sponsor_campaign_id ? (await q.query<{ campaign_name: string }>("select campaign_name from sponsor_campaigns where sponsor_campaign_id = $1", [v.sponsor_campaign_id])).rows[0] : undefined;
    await q.query(
      `insert into brand_qualification_history_raw (brand_name, qualification_status, reason, source_campaign_name, effective_at, history_id, brand_id, sponsor_campaign_id, origin)
       values ($1,'unreviewed','Brand added to sponsorship research; fit has not been assessed.',$2,$3,$4,$5,$6,'app')`,
      [v.brand_name, camp?.campaign_name ?? null, ts, await nextId(q, "qual_history", "BQA"), brandId, v.sponsor_campaign_id ?? null],
    );
    await logAudit({ actor, action: "create", entity: "brand", entityId: brandId, summary: `Brand added: ${v.brand_name} (${v.industry})`, detail: v }, q);
    return { brand_id: brandId, contact_id: contactId };
  });
}

const QualInput = z.object({
  qualification_status: z.enum(QUAL),
  reason: z.string().trim().min(3).max(500),
  sponsor_campaign_id: idText,
  effective_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

export async function setQualification(brandId: string, input: unknown, actor: string) {
  const v = parse(QualInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const brand = (await q.query<{ brand_name: string }>("select brand_name from brands where brand_id = $1", [brandId])).rows[0];
    if (!brand) throw new HttpError(404, `Brand ${brandId} not found.`);
    const ts = await effectiveAt(q, v.effective_at, v.as_of, "select max(effective_at) from brand_qualification_history where brand_id = $2 and effective_at::date <= $1::date", [brandId]);
    const prev = (await q.query<{ qualification_status: string; sponsor_campaign_id: string | null; source_campaign_name: string | null }>(
      "select qualification_status, sponsor_campaign_id, source_campaign_name from brand_qualification_history where brand_id = $1 and effective_at <= $2::timestamp order by effective_at desc, history_id desc limit 1",
      [brandId, ts],
    )).rows[0];
    const campId = v.sponsor_campaign_id ?? prev?.sponsor_campaign_id ?? null;
    const campName = campId ? ((await q.query<{ campaign_name: string }>("select campaign_name from sponsor_campaigns where sponsor_campaign_id = $1", [campId])).rows[0]?.campaign_name ?? null) : null;
    const historyId = await nextId(q, "qual_history", "BQA");
    await q.query(
      `insert into brand_qualification_history_raw (brand_name, qualification_status, reason, source_campaign_name, effective_at, history_id, brand_id, sponsor_campaign_id, origin)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'app')`,
      [brand.brand_name, v.qualification_status, v.reason, campName, ts, historyId, brandId, campId],
    );
    await logAudit({ actor, action: "qualify", entity: "brand", entityId: brandId, summary: `${brand.brand_name}: ${prev?.qualification_status ?? "none"} -> ${v.qualification_status} (effective ${ts})`, detail: { history_id: historyId, reason: v.reason } }, q);
    return { brand_id: brandId, history_id: historyId, effective_at: ts };
  });
}

const InteractionInput = z.object({
  brand_id: z.string().trim().min(1),
  contact_id: idText,
  sponsor_campaign_id: z.string().trim().min(1),
  event_type: z.enum(EVENT_TYPES),
  outcome: z.string().trim().max(40).nullish(),
  summary: optText,
  /** For a follow-on event (delivered, replied, meeting...), the attempt it belongs to. Omit to start a new attempt. */
  attempt_id: idText,
  occurred_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

export async function addInteraction(input: unknown, actor: string) {
  const v = parse(InteractionInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const brand = (await q.query<{ brand_name: string; owner_id: string | null }>("select brand_name, owner_id from brands where brand_id = $1", [v.brand_id])).rows[0];
    if (!brand) throw bad(`Brand ${v.brand_id} not found.`);
    const camp = (await q.query<{ campaign_name: string; channel: string; owner_id: string | null }>("select campaign_name, channel, owner_id from sponsor_campaigns where sponsor_campaign_id = $1", [v.sponsor_campaign_id])).rows[0];
    if (!camp) throw bad(`Campaign ${v.sponsor_campaign_id} not found.`);
    let contactId = v.contact_id ?? null;
    if (!contactId) contactId = (await q.query<{ contact_id: string }>("select contact_id from contacts where brand_id = $1 order by created_at limit 1", [v.brand_id])).rows[0]?.contact_id ?? null;
    const contact = contactId ? (await q.query<{ contact_name: string }>("select contact_name from contacts where contact_id = $1", [contactId])).rows[0] : undefined;
    const isRoot = ROOT_EVENTS.includes(v.event_type);
    let attemptId = v.attempt_id ?? null;
    let originId: string | null = null;
    if (isRoot) {
      attemptId = await nextId(q, "attempt", "SAA", 4);
    } else {
      if (!attemptId) {
        // Attach to the brand's most recent attempt in this campaign.
        attemptId = (await q.query<{ attempt_id: string }>(
          "select attempt_id from sponsor_interactions where brand_id = $1 and sponsor_campaign_id = $2 and origin_interaction_id is null order by occurred_at desc limit 1",
          [v.brand_id, v.sponsor_campaign_id],
        )).rows[0]?.attempt_id ?? null;
      }
      if (!attemptId) throw bad(`A "${v.event_type}" event needs an existing attempt for this brand and campaign. Log the outreach, introduction or inbound request first.`);
      originId = (await q.query<{ interaction_id: string }>("select interaction_id from sponsor_interactions where attempt_id = $1 and origin_interaction_id is null limit 1", [attemptId])).rows[0]?.interaction_id ?? null;
      if (!originId) throw bad(`Attempt ${attemptId} not found.`);
    }
    const ts = await effectiveAt(q, v.occurred_at, v.as_of, "select null::timestamp", []);
    const id = await nextId(q, "interaction", "SIA");
    await q.query(
      `insert into sponsor_interactions_raw (brand_name, contact_name, campaign_name, channel, event_type, outcome, summary, occurred_at, interaction_id, attempt_id, origin_interaction_id, brand_id, contact_id, sponsor_campaign_id, owner_id, origin)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'app')`,
      [brand.brand_name, contact?.contact_name ?? null, camp.campaign_name, camp.channel, v.event_type, v.outcome || DEFAULT_OUTCOME[v.event_type], v.summary ?? "Logged in Soundcheck.", ts, id, attemptId, originId, v.brand_id, contactId, v.sponsor_campaign_id, camp.owner_id ?? brand.owner_id],
    );
    await logAudit({ actor, action: "log", entity: "interaction", entityId: id, summary: `${brand.brand_name}: ${v.event_type.replace(/_/g, " ")} via ${camp.campaign_name}`, detail: { ...v, attempt_id: attemptId } }, q);
    return { interaction_id: id, attempt_id: attemptId, occurred_at: ts };
  });
}

// ---------- Campaigns ----------

const CampaignInput = z.object({
  campaign_name: z.string().trim().min(3).max(120),
  channel: z.enum(["email", "linkedin", "introduction", "web_inbound"]),
  objective: optText,
  audience: optText,
  owner_id: z.string().trim().min(1),
  status: z.enum(["active", "scaling", "changing", "paused", "stopped"]).default("active"),
  budget_inr: z.coerce.number().int().min(0).max(100000000).default(0),
  weekly_hours: z.coerce.number().min(0).max(200).default(0),
  notes: optText,
});

export async function createCampaign(input: unknown, actor: string) {
  const v = parse(CampaignInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const owner = (await q.query<{ owner_name: string }>("select owner_name from team where owner_id = $1", [v.owner_id])).rows[0];
    if (!owner) throw bad(`Owner ${v.owner_id} not found.`);
    const n = (await q.query<{ n: number }>("select coalesce(max(nullif(regexp_replace(sponsor_campaign_id, '\\D', '', 'g'), '')::int), 0) + 1 as n from sponsor_campaigns")).rows[0].n;
    const id = `SC${String(n).padStart(2, "0")}`;
    const now = nowIST();
    await q.query(
      `insert into sponsor_campaigns (campaign_name, channel, objective, audience, owner_name, planned_start_at, planned_end_at, created_at, sponsor_campaign_id, owner_id, origin, status, budget_inr, weekly_hours, notes)
       values ($1,$2,$3,$4,$5,null,null,$6,$7,$8,'app',$9,$10,$11,$12)`,
      [v.campaign_name, v.channel, v.objective ?? null, v.audience ?? null, owner.owner_name, now, id, v.owner_id, v.status, v.budget_inr, v.weekly_hours, v.notes ?? null],
    );
    await logAudit({ actor, action: "create", entity: "campaign", entityId: id, summary: `Campaign created: ${v.campaign_name} (${v.channel})`, detail: v }, q);
    return { sponsor_campaign_id: id };
  });
}

export async function updateCampaign(id: string, input: unknown, actor: string) {
  const parsed = parse(CampaignInput.partial(), input);
  const fields = sentFields(parsed, input);
  const v = Object.fromEntries(fields) as Partial<typeof parsed>;
  const db = await getDb();
  const before = (await db.query<{ campaign_name: string }>("select * from sponsor_campaigns where sponsor_campaign_id = $1", [id])).rows[0];
  if (!before) throw new HttpError(404, `Campaign ${id} not found.`);
  if (!fields.length) return { sponsor_campaign_id: id };
  const sets = fields.map(([k], i) => `${k} = $${i + 2}`);
  const params: unknown[] = [id, ...fields.map(([, x]) => x ?? null)];
  if (v.owner_id) {
    const owner = (await db.query<{ owner_name: string }>("select owner_name from team where owner_id = $1", [v.owner_id])).rows[0];
    if (!owner) throw bad(`Owner ${v.owner_id} not found.`);
    sets.push(`owner_name = $${params.length + 1}`);
    params.push(owner.owner_name);
  }
  await db.query(`update sponsor_campaigns set ${sets.join(", ")} where sponsor_campaign_id = $1`, params);
  await logAudit({ actor, action: "update", entity: "campaign", entityId: id, summary: `Campaign updated: ${before.campaign_name} (${fields.map(([k, x]) => `${k}=${x}`).join(", ")})`, detail: { before, change: v } });
  return { sponsor_campaign_id: id };
}

// ---------- Targets, assumptions, bets ----------

const TargetInput = z.object({
  qualified_brands_goal: z.coerce.number().int().min(0).max(100000),
  confirmed_partnerships_goal: z.coerce.number().int().min(0).max(100000),
  target_version: z.string().trim().min(2).max(120),
  signed_value_goal_inr: z.coerce.number().int().min(0).optional(),
  cash_collected_goal_inr: z.coerce.number().int().min(0).optional(),
  effective_at: z.string().nullish(),
  as_of: z.string().nullish(),
});

/** Targets are versioned too: a change adds a dated version, and earlier dates keep their old goal. */
export async function addTargetVersion(input: unknown, actor: string) {
  const v = parse(TargetInput, input);
  const db = await getDb();
  return db.tx(async (q) => {
    const ts = await effectiveAt(q, v.effective_at, v.as_of, "select max(effective_at) from targets where effective_at::date <= $1::date", []);
    await q.query("insert into targets (effective_at, qualified_brands_goal, confirmed_partnerships_goal, target_version, origin) values ($1,$2,$3,$4,'app')", [ts, v.qualified_brands_goal, v.confirmed_partnerships_goal, v.target_version]);
    if (v.signed_value_goal_inr != null || v.cash_collected_goal_inr != null) {
      await q.query("insert into plan_targets (effective_at, signed_value_goal_inr, cash_collected_goal_inr, target_version, origin) values ($1,$2,$3,$4,'app')", [ts, v.signed_value_goal_inr ?? null, v.cash_collected_goal_inr ?? null, v.target_version]);
    }
    await logAudit({ actor, action: "target", entity: "targets", summary: `Targets set from ${ts}: ${v.qualified_brands_goal} qualified, ${v.confirmed_partnerships_goal} signed (${v.target_version})`, detail: v }, q);
    return { effective_at: ts };
  });
}

export async function updateAssumptions(input: unknown, actor: string) {
  const v = parse(z.record(z.string(), z.coerce.number().finite()), input);
  const db = await getDb();
  const changed: string[] = [];
  for (const [key, value] of Object.entries(v)) {
    const r = await db.query<{ label: string; old: number }>(
      "update assumptions a set value = $2, updated_at = $3 from (select key, value as old, label from assumptions where key = $1) o where a.key = o.key and a.value <> $2 returning o.label, o.old",
      [key, value, nowIST()],
    );
    if (r.rows[0]) changed.push(`${r.rows[0].label}: ${r.rows[0].old} -> ${value}`);
  }
  if (changed.length) await logAudit({ actor, action: "assume", entity: "assumptions", summary: `Assumptions changed: ${changed.join("; ")}`, detail: v });
  return { changed: changed.length };
}

export async function resetAssumptions(group: string | null, actor: string) {
  const db = await getDb();
  await db.query("update assumptions set value = default_value, updated_at = $2 where ($1::text is null or grp = $1)", [group, nowIST()]);
  await logAudit({ actor, action: "assume", entity: "assumptions", summary: `Assumptions reset to defaults${group ? ` (${group})` : ""}` });
  return { ok: true };
}

const BetInput = z.object({
  decision: z.enum(["double_down", "fund", "test", "park", "reject"]),
  status: z.enum(["planned", "running", "scaled", "changed", "stopped"]),
  owner_id: z.string().trim().min(1),
  budget_inr: z.coerce.number().int().min(0),
  hours: z.coerce.number().int().min(0),
  confidence: z.coerce.number().min(0).max(1),
  scale_at: z.coerce.number(),
  stop_at: z.coerce.number(),
}).partial();

export async function updateBet(id: string, input: unknown, actor: string) {
  const v = parse(BetInput, input);
  const db = await getDb();
  const before = (await db.query<{ name: string }>("select * from bets where bet_id = $1", [id])).rows[0];
  if (!before) throw new HttpError(404, `Bet ${id} not found.`);
  const fields = sentFields(v, input);
  if (!fields.length) return { bet_id: id };
  await db.query(`update bets set ${fields.map(([k], i) => `${k} = $${i + 2}`).join(", ")} where bet_id = $1`, [id, ...fields.map(([, x]) => x)]);
  await logAudit({ actor, action: "update", entity: "bet", entityId: id, summary: `Bet updated: ${before.name} (${fields.map(([k, x]) => `${k}=${x}`).join(", ")})`, detail: { before, change: v } });
  return { bet_id: id };
}

// ---------- Decisions ----------

const DecisionInput = z.object({
  subject_type: z.enum(["campaign", "bet", "opportunity"]),
  subject_id: z.string().trim().min(1),
  verdict: z.enum(["scale", "change", "stop", "hold"]),
  rationale: z.string().trim().min(3).max(2000),
  evidence: z.unknown().optional(),
  as_of: z.string().nullish(),
});

/** Records a scale / change / stop decision and applies it to the campaign or bet status. */
export async function recordDecision(input: unknown, actor: string) {
  const v = parse(DecisionInput, input);
  const db = await getDb();
  let label = v.subject_id;
  if (v.subject_type === "campaign") {
    const c = (await db.query<{ campaign_name: string }>("select campaign_name from sponsor_campaigns where sponsor_campaign_id = $1", [v.subject_id])).rows[0];
    if (!c) throw bad(`Campaign ${v.subject_id} not found.`);
    label = c.campaign_name;
    const status = { scale: "scaling", change: "changing", stop: "stopped", hold: "active" }[v.verdict];
    await db.query("update sponsor_campaigns set status = $2 where sponsor_campaign_id = $1", [v.subject_id, status]);
  } else if (v.subject_type === "bet") {
    const b = (await db.query<{ name: string }>("select name from bets where bet_id = $1", [v.subject_id])).rows[0];
    if (!b) throw bad(`Bet ${v.subject_id} not found.`);
    label = b.name;
    const status = { scale: "scaled", change: "changed", stop: "stopped", hold: "running" }[v.verdict];
    await db.query("update bets set status = $2 where bet_id = $1", [v.subject_id, status]);
  }
  const r = await db.query<{ id: number }>(
    "insert into decisions (decided_at, as_of, subject_type, subject_id, subject_label, verdict, rationale, evidence, decided_by) values ($1,$2,$3,$4,$5,$6,$7,$8::text::jsonb,$9) returning id",
    [nowIST(), isDate(v.as_of) ? v.as_of : null, v.subject_type, v.subject_id, label, v.verdict, v.rationale, JSON.stringify(v.evidence ?? null), actor],
  );
  await logAudit({ actor, action: "decide", entity: v.subject_type, entityId: v.subject_id, summary: `Decision: ${v.verdict.toUpperCase()} ${label}. ${v.rationale}`, detail: v });
  return { id: r.rows[0].id, subject_label: label };
}

// ---------- Collections and expenses ----------

const InvoiceInput = z.object({
  opportunity_id: z.string().trim().min(1),
  label: z.string().trim().max(80).nullish(),
  amount_inr: z.coerce.number().int().min(1).max(100000000),
  issued_on: date,
  due_on: date.nullish(),
  received_on: date.nullish(),
  received_amount_inr: z.coerce.number().int().min(0).max(100000000).nullish(),
  reference: z.string().trim().max(80).nullish(),
  note: optText,
});

export async function createInvoice(input: unknown, actor: string) {
  const v = parse(InvoiceInput, input);
  const db = await getDb();
  const opp = (await db.query<{ brand_name: string }>("select brand_name from opportunities where opportunity_id = $1", [v.opportunity_id])).rows[0];
  if (!opp) throw bad(`Opportunity ${v.opportunity_id} not found.`);
  const received = v.received_on ? (v.received_amount_inr ?? v.amount_inr) : null;
  const r = await db.query<{ id: number }>(
    "insert into invoices (opportunity_id, label, amount_inr, issued_on, due_on, received_on, received_amount_inr, reference, note, origin, created_by, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'app',$10,$11) returning id",
    [v.opportunity_id, v.label ?? null, v.amount_inr, v.issued_on, v.due_on ?? null, v.received_on ?? null, received, v.reference ?? null, v.note ?? null, actor, nowIST()],
  );
  await logAudit({ actor, action: "invoice", entity: "invoice", entityId: r.rows[0].id, summary: `Invoice raised: ${opp.brand_name}, ₹${v.amount_inr.toLocaleString("en-IN")}${v.received_on ? ` (received ${v.received_on})` : ""}`, detail: v });
  return { id: r.rows[0].id };
}

/** Raises invoices for every signed cash deal that is not fully invoiced yet, split by the advance assumption. */
export async function raiseInvoicesForSigned(asOf: string | null, actor: string) {
  const db = await getDb();
  const A = Object.fromEntries((await db.query<{ key: string; value: number }>("select key, value from assumptions where grp = 'cash'")).rows.map((r) => [r.key, Number(r.value)]));
  const rows = (await db.query<{ opportunity_id: string; brand_name: string; value: number; signed: string; invoiced: number; event: string }>(
    `select o.opportunity_id, o.brand_name, o.confirmed_value_inr as value, coalesce(o.stage_since, o.created_at)::date::text as signed,
            coalesce((select sum(v.amount_inr) from invoices v where v.opportunity_id = o.opportunity_id), 0)::int as invoiced,
            (select min(event_starts_at)::date::text from event) as event
     from opportunities_asof($1::date) o where o.stage = 'partner_confirmed' and o.support_type = 'cash'`,
    [isDate(asOf) ? asOf : "9999-12-31"],
  )).rows;
  let created = 0;
  const now = nowIST();
  for (const r of rows) {
    const remaining = r.value - r.invoiced;
    if (remaining <= 0) continue;
    const adv = Math.round(remaining * (A.cash_advance_pct ?? 0));
    const parts: [string, number, number][] = adv > 0 ? [["Advance", adv, A.cash_advance_days ?? 7], ["Balance", remaining - adv, A.cash_balance_days ?? 30]] : [["Full amount", remaining, A.cash_balance_days ?? 30]];
    for (const [label, amount, days] of parts) {
      if (amount <= 0) continue;
      await db.query(
        "insert into invoices (opportunity_id, label, amount_inr, issued_on, due_on, origin, created_by, created_at) values ($1,$2,$3,$4::date,$4::date + $5::int,'app',$6,$7)",
        [r.opportunity_id, label, amount, r.signed, days, actor, now],
      );
      created++;
    }
  }
  if (created) await logAudit({ actor, action: "invoice", entity: "invoice", summary: `${created} invoices raised for signed cash deals (issued on each deal's signing date)` });
  return { created };
}

export async function updateInvoice(id: number, input: unknown, actor: string) {
  const v = parse(InvoiceInput.partial(), input);
  const db = await getDb();
  const before = (await db.query<{ amount_inr: number; opportunity_id: string; received_on: string | null }>("select * from invoices where id = $1", [id])).rows[0];
  if (!before) throw new HttpError(404, `Invoice ${id} not found.`);
  const fields = sentFields(v, input);
  if ("received_on" in v) {
    const amt = v.received_on ? (v.received_amount_inr ?? before.amount_inr) : null;
    const i = fields.findIndex(([k]) => k === "received_amount_inr");
    if (i >= 0) fields[i][1] = amt;
    else fields.push(["received_amount_inr", amt]);
  }
  if (!fields.length) return { id };
  await db.query(`update invoices set ${fields.map(([k], i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [id, ...fields.map(([, x]) => x ?? null)]);
  const what = "received_on" in v ? (v.received_on ? `payment received ${v.received_on}` : "receipt removed") : "edited";
  await logAudit({ actor, action: "invoice", entity: "invoice", entityId: id, summary: `Invoice ${id} (${before.opportunity_id}): ${what}`, detail: v });
  return { id };
}

export async function deleteInvoice(id: number, actor: string) {
  const db = await getDb();
  const r = await db.query("delete from invoices where id = $1 returning id", [id]);
  if (!r.rows[0]) throw new HttpError(404, `Invoice ${id} not found.`);
  await logAudit({ actor, action: "invoice", entity: "invoice", entityId: id, summary: `Invoice ${id} deleted` });
  return { ok: true };
}

const ExpenseInput = z.object({
  sponsor_campaign_id: idText,
  spent_on: date,
  amount_inr: z.coerce.number().int().min(-100000000).max(100000000),
  category: z.string().trim().max(60).nullish(),
  note: optText,
});

export async function createExpense(input: unknown, actor: string) {
  const v = parse(ExpenseInput, input);
  const db = await getDb();
  const r = await db.query<{ id: number }>(
    "insert into expenses (sponsor_campaign_id, spent_on, amount_inr, category, note, origin, created_by, created_at) values ($1,$2,$3,$4,$5,'app',$6,$7) returning id",
    [v.sponsor_campaign_id ?? null, v.spent_on, v.amount_inr, v.category ?? null, v.note ?? null, actor, nowIST()],
  );
  await logAudit({ actor, action: "expense", entity: "expense", entityId: r.rows[0].id, summary: `Expense logged: ₹${v.amount_inr.toLocaleString("en-IN")} ${v.category ?? ""} (${v.sponsor_campaign_id ?? "no campaign"})`, detail: v });
  return { id: r.rows[0].id };
}

export async function deleteExpense(id: number, actor: string) {
  const db = await getDb();
  const r = await db.query("delete from expenses where id = $1 returning id", [id]);
  if (!r.rows[0]) throw new HttpError(404, `Expense ${id} not found.`);
  await logAudit({ actor, action: "expense", entity: "expense", entityId: id, summary: `Expense ${id} deleted` });
  return { ok: true };
}

export async function addTeamMember(input: unknown, actor: string) {
  const v = parse(z.object({ owner_name: z.string().trim().min(2).max(80) }), input);
  const db = await getDb();
  const n = (await db.query<{ n: number }>("select coalesce(max(nullif(regexp_replace(owner_id, '\\D', '', 'g'), '')::int), 0) + 1 as n from team")).rows[0].n;
  const id = `T${String(n).padStart(2, "0")}`;
  await db.query("insert into team (owner_id, owner_name, origin) values ($1, $2, 'app')", [id, v.owner_name]);
  await logAudit({ actor, action: "create", entity: "team", entityId: id, summary: `Team member added: ${v.owner_name}` });
  return { owner_id: id };
}
