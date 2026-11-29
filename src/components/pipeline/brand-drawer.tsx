"use client";

import clsx from "clsx";
import { ArrowRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Chip, Disclosure, Drawer, ErrorNote, Field, Input, Loading, Note, QUAL_TONE, STAGE_TONE, Select, Textarea } from "@/components/ui";
import { api, useApi, useAsOf } from "@/lib/client";
import { fmtDate, fmtDateTime, inr, title } from "@/lib/format";
import {
  AppTag,
  Blank,
  Fold,
  FormActions,
  FormPanel,
  QUAL_STATUSES,
  Section,
  Timeline,
  TimelineItem,
  channelLabel,
  stageLabel,
  useSubmit,
  useTeam,
  type BrandDetail,
  type BrandRow,
  type ContactRow,
  type InteractionRow,
  type QualVersion,
  type TeamData,
} from "./shared";
import { LinkedTasks } from "./tasks";

const ROOT_EVENTS = ["outreach_sent", "introduction_received", "web_inbound"];
const FOLLOW_EVENTS = ["delivered", "replied", "meeting_booked", "meeting_held", "opt_out"];
const EVENT_LABEL: Record<string, string> = {
  outreach_sent: "Outreach sent",
  introduction_received: "Introduction received",
  web_inbound: "Inbound request",
  delivered: "Delivered",
  replied: "Replied",
  meeting_booked: "Meeting booked",
  meeting_held: "Meeting held",
  opt_out: "Opted out",
};
const OUTCOMES: Record<string, [string, string][]> = {
  outreach_sent: [["sent", "Sent"]],
  introduction_received: [["introduced", "Introduced"]],
  web_inbound: [["interest_submitted", "Interest submitted"]],
  delivered: [["delivered", "Delivered"]],
  replied: [
    ["positive", "Positive"],
    ["neutral", "Neutral"],
    ["not_interested", "Not interested"],
    ["wrong_contact", "Wrong contact"],
  ],
  meeting_booked: [["scheduled", "Scheduled"]],
  meeting_held: [["attended", "Attended"]],
  opt_out: [["do_not_contact", "Do not contact"]],
};
const ROOT_FOR_CHANNEL: Record<string, string> = { email: "outreach_sent", linkedin: "outreach_sent", introduction: "introduction_received", web_inbound: "web_inbound" };

export function BrandDrawer({ id, heading, clock, onClose, onOpenOpp, onCreateOpp }: { id: string | null; heading: string; clock: string; onClose: () => void; onOpenOpp: (id: string) => void; onCreateOpp: (brandId: string) => void }) {
  return (
    <Drawer open={!!id} onClose={onClose} width={620} kicker={id ? `Brand ${id}` : undefined} title={heading}>
      {id && <Body key={id} id={id} clock={clock} onOpenOpp={onOpenOpp} onCreateOpp={onCreateOpp} />}
    </Drawer>
  );
}

function Body({ id, clock, onOpenOpp, onCreateOpp }: { id: string; clock: string; onOpenOpp: (id: string) => void; onCreateOpp: (brandId: string) => void }) {
  const { data, error } = useApi<BrandDetail>(`/api/brands/${id}`, { asOf: true });
  const { data: team } = useTeam();
  const [form, setForm] = useState<null | "interaction" | "qualification">(null);
  if (error) {
    return (
      <>
        <ErrorNote error={error} />
        <Note className="mt-2">A brand appears from the day it was added. Move the clock forward to see it.</Note>
      </>
    );
  }
  if (!data) return <Loading label="Loading the brand" />;

  const b = data.brand;
  const latestQual = data.qualification[data.qualification.length - 1] ?? null;

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Chip tone={b.opted_out ? "signal" : (QUAL_TONE[b.qualification_status ?? ""] ?? "neutral")} title={latestQual?.reason ?? undefined}>
            {b.qualification_status ? title(b.qualification_status) : "No qualification record"}
            {b.opted_out && ", opted out"}
          </Chip>
          <div className="mt-2 text-[13.5px] leading-snug text-mute">
            {b.industry ?? "No industry"} · {b.owner_name ?? "no owner"} · {b.first_touch_campaign ? `first touch ${b.first_touch_campaign}` : "not contacted yet"}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="tnum font-display text-[28px] font-extrabold leading-none">{inr(b.confirmed_value_inr)}</div>
          <div className="mt-1 text-[12.5px] text-mute">signed</div>
        </div>
      </div>
      {b.opted_out && <p className="mt-3 text-[13.5px] leading-snug text-signal">A contact here asked not to be contacted.</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ink" aria-pressed={form === "interaction"} onClick={() => setForm(form === "interaction" ? null : "interaction")}>
          <Plus size={14} /> Log interaction
        </Button>
        <Button size="sm" variant="ghost" aria-pressed={form === "qualification"} onClick={() => setForm(form === "qualification" ? null : "qualification")}>
          Change qualification
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onCreateOpp(b.brand_id)}>
          Create opportunity
        </Button>
      </div>

      {form === "interaction" && (
        <div className="mt-4">
          <InteractionForm brand={b} contacts={data.contacts} interactions={data.interactions} team={team} clock={clock} onDone={() => setForm(null)} />
        </div>
      )}
      {form === "qualification" && (
        <div className="mt-4">
          <QualificationForm brand={b} latest={latestQual} team={team} clock={clock} onDone={() => setForm(null)} />
        </div>
      )}

      <Interactions rows={data.interactions} clock={clock} />

      <div className="mt-8">
        <Fold title="Opportunities" count={data.opportunities.length}>
          {data.opportunities.length === 0 ? (
            <p className="text-[13.5px] text-mute">None opened yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.opportunities.map((o) => {
                const signed = o.stage === "partner_confirmed";
                return (
                  <li key={o.opportunity_id}>
                    <button type="button" onClick={() => onOpenOpp(o.opportunity_id)} className="group flex w-full items-center gap-3 py-2.5 text-left">
                      <Chip tone={STAGE_TONE[o.stage ?? ""] ?? "neutral"}>{stageLabel(o.stage)}</Chip>
                      <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-soft group-hover:text-ink">{o.originating_campaign_name ?? "No campaign"}</span>
                      <span className="tnum shrink-0 text-[14px] font-semibold" title={signed ? "Confirmed value" : "Proposed value"}>
                        {inr(signed ? o.confirmed_value_inr : o.proposed_value_inr)}
                      </span>
                      <ArrowRight size={15} className="shrink-0 text-mute transition-colors group-hover:text-ink" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Fold>

        <Fold title="Qualification history" count={data.qualification.length} open={false}>
          {data.qualification.length === 0 ? (
            <p className="text-[13.5px] text-mute">No version by {fmtDate(clock)}.</p>
          ) : (
            <Timeline>
              {[...data.qualification].reverse().map((q, i) => (
                <QualItem key={q.history_id} q={q} current={i === 0} />
              ))}
            </Timeline>
          )}
        </Fold>

        <Fold title="Contacts" count={data.contacts.length}>
          {data.contacts.length === 0 ? (
            <p className="text-[13.5px] text-mute">None on file.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.contacts.map((c) => (
                <li key={c.contact_id} className="flex items-baseline justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-[14px] font-medium leading-snug">
                    {c.contact_name}
                    <AppTag origin={c.origin} />
                  </span>
                  <span className="shrink-0 text-[13px] text-mute">{c.job_title ?? ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Fold>

        <LinkedTasks fold tasks={data.tasks} link={{ brand_id: b.brand_id }} clock={clock} about={b.brand_name} />
      </div>
    </>
  );
}

// ---------- Interactions, grouped into attempts ----------

interface Attempt {
  id: string;
  root: InteractionRow;
  events: InteractionRow[];
}

function groupAttempts(rows: InteractionRow[]): Attempt[] {
  const m = new Map<string, InteractionRow[]>();
  for (const r of rows) {
    const k = r.attempt_id ?? r.interaction_id;
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return [...m.entries()]
    .map(([id, events]) => ({ id, events, root: events.find((e) => !e.origin_interaction_id) ?? events[0] }))
    .sort((a, b) => b.root.occurred_at.localeCompare(a.root.occurred_at));
}

function attemptResult(a: Attempt): { label: string; tone: "go" | "mist" | "signal" | "neutral" } {
  const has = (t: string) => a.events.some((e) => e.event_type === t);
  const reply = a.events.find((e) => e.event_type === "replied");
  if (has("opt_out")) return { label: "Opted out", tone: "signal" };
  if (has("meeting_held")) return { label: "Meeting held", tone: "go" };
  if (has("meeting_booked")) return { label: "Meeting booked", tone: "mist" };
  if (reply) {
    if (reply.outcome === "positive") return { label: "Positive reply", tone: "mist" };
    if (reply.outcome === "not_interested" || reply.outcome === "wrong_contact") return { label: title(reply.outcome), tone: "signal" };
    return { label: "Neutral reply", tone: "neutral" };
  }
  return { label: "No reply", tone: "neutral" };
}

const RESULT_TEXT = { go: "text-go", signal: "text-signal", mist: "text-ink", neutral: "text-mute" };

function Events({ a }: { a: Attempt }) {
  return (
    <Timeline>
      {a.events.map((e) => (
        <TimelineItem key={e.interaction_id} tone={e.event_type === "meeting_held" ? "go" : e.event_type === "opt_out" ? "signal" : e.event_type === "replied" || e.event_type === "meeting_booked" ? "ink" : "fog"}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13.5px] font-medium">
              {EVENT_LABEL[e.event_type] ?? title(e.event_type)}
              {e.event_type === "replied" && e.outcome ? `, ${title(e.outcome).toLowerCase()}` : ""}
            </span>
            <span className="tnum text-[12.5px] text-mute">{fmtDateTime(e.occurred_at)}</span>
            <AppTag origin={e.origin} />
          </div>
          {e.summary && <div className="mt-0.5 text-[13px] leading-snug text-mute">{e.summary}</div>}
        </TimelineItem>
      ))}
    </Timeline>
  );
}

function Interactions({ rows, clock }: { rows: InteractionRow[]; clock: string }) {
  const attempts = useMemo(() => groupAttempts(rows), [rows]);
  return (
    <Section title="Interactions" count={attempts.length} hint="Grouped by attempt, newest first. An attempt is one outreach, introduction or inbound request and everything that followed from it.">
      {attempts.length === 0 ? (
        <Blank>Nothing logged by {fmtDate(clock)}.</Blank>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {attempts.map((a, i) => {
            const result = attemptResult(a);
            return (
              <li key={a.id} className="py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-[14px] font-semibold leading-snug">{a.root.campaign_name ?? "No campaign recorded"}</span>
                  <span className={clsx("shrink-0 text-[13px] font-medium", RESULT_TEXT[result.tone])}>{result.label}</span>
                </div>
                <div className="mt-0.5 text-[12.5px] text-mute" title={`Attempt ${a.id}, ${channelLabel(a.root.channel)}`}>
                  {fmtDate(a.root.occurred_at)} · {a.root.contact_name ?? "no contact recorded"}
                </div>
                {i === 0 ? (
                  <div className="mt-3">
                    <Events a={a} />
                  </div>
                ) : (
                  <Disclosure label={`${a.events.length} ${a.events.length === 1 ? "event" : "events"}`} className="mt-2">
                    <Events a={a} />
                  </Disclosure>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function QualItem({ q, current }: { q: QualVersion; current: boolean }) {
  return (
    <TimelineItem tone={current ? "ink" : "fog"}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={current ? "text-[14px] font-semibold" : "text-[14px] text-ink-soft"}>{title(q.qualification_status)}</span>
        <span className="tnum text-[13px] text-mute">{fmtDateTime(q.effective_at)}</span>
        <AppTag origin={q.origin} />
      </div>
      {q.reason && (
        <div className="mt-0.5 text-[13px] leading-snug text-mute" title={q.source_campaign_name ? `Counted under ${q.source_campaign_name}` : undefined}>
          {q.reason}
        </div>
      )}
    </TimelineItem>
  );
}

// ---------- Actions ----------

function campaignOption(c: TeamData["campaigns"][number]) {
  return c.status === "active" ? c.campaign_name : `${c.campaign_name} (${c.status})`;
}

function InteractionForm({ brand, contacts, interactions, team, clock, onDone }: { brand: BrandRow; contacts: ContactRow[]; interactions: InteractionRow[]; team: TeamData | undefined; clock: string; onDone: () => void }) {
  const [asOf] = useAsOf();
  const { busy, run } = useSubmit();
  const campaigns = useMemo(() => team?.campaigns ?? [], [team]);
  const lastCampaign = interactions.length ? interactions[interactions.length - 1].sponsor_campaign_id : null;
  const [campaignPick, setCampaign] = useState<string | null>(lastCampaign ?? brand.first_touch_campaign_id);
  const campaign = campaignPick ?? campaigns[0]?.sponsor_campaign_id ?? "";
  const hasAttempt = (id: string) => interactions.some((i) => i.sponsor_campaign_id === id && !i.origin_interaction_id);
  const rootFor = (id: string) => ROOT_FOR_CHANNEL[campaigns.find((c) => c.sponsor_campaign_id === id)?.channel ?? ""] ?? "outreach_sent";
  const [eventPick, setEvent] = useState<string | null>(null);
  const event = eventPick ?? (hasAttempt(campaign) ? "replied" : rootFor(campaign));
  const [outcomePick, setOutcome] = useState<string | null>(null);
  const outcomes = OUTCOMES[event] ?? [];
  const outcome = outcomePick && outcomes.some(([v]) => v === outcomePick) ? outcomePick : (outcomes[0]?.[0] ?? "");
  const [contact, setContact] = useState("");
  const [summary, setSummary] = useState("");
  const [on, setOn] = useState("");

  const isRoot = ROOT_EVENTS.includes(event);
  const orphan = !isRoot && !!campaign && !hasAttempt(campaign);
  const valid = !!campaign && !!event;

  const submit = async () => {
    if (!valid) return;
    const ok = await run(
      () =>
        api("/api/interactions", {
          body: { brand_id: brand.brand_id, sponsor_campaign_id: campaign, event_type: event, outcome: outcome || null, contact_id: contact || null, summary: summary.trim() || null, occurred_at: on || null, as_of: asOf },
        }),
      `${EVENT_LABEL[event] ?? "Interaction"} logged for ${brand.brand_name}.`,
    );
    if (ok) onDone();
  };

  return (
    <FormPanel title="Log an interaction" onSubmit={submit}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign" className="col-span-2">
          <Select
            value={campaign}
            onChange={(e) => {
              setCampaign(e.target.value);
              // Keep the kind of event, but match a new attempt to the campaign's channel.
              if (eventPick && ROOT_EVENTS.includes(eventPick)) setEvent(rootFor(e.target.value));
            }}
          >
            {campaigns.length === 0 && <option value="">Loading campaigns</option>}
            {campaigns.map((c) => (
              <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                {campaignOption(c)} · {channelLabel(c.channel)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What happened">
          <Select value={event} onChange={(e) => setEvent(e.target.value)}>
            <optgroup label="Starts a new attempt">
              {ROOT_EVENTS.map((t) => (
                <option key={t} value={t}>
                  {EVENT_LABEL[t]}
                </option>
              ))}
            </optgroup>
            <optgroup label="Follows the latest attempt">
              {FOLLOW_EVENTS.map((t) => (
                <option key={t} value={t}>
                  {EVENT_LABEL[t]}
                </option>
              ))}
            </optgroup>
          </Select>
        </Field>
        <Field label="Outcome">
          <Select value={outcome} onChange={(e) => setOutcome(e.target.value)} disabled={outcomes.length < 2}>
            {outcomes.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-[13px] leading-snug text-deep">{isRoot ? "Starts a new attempt for this brand." : "A reply or meeting attaches to this brand's latest attempt in the chosen campaign."}</p>
      {orphan && (
        <p className="border-l-2 border-signal pl-2.5 text-[13px] leading-snug text-ink">
          No attempt in this campaign on {fmtDate(clock)}. Log the outreach, introduction or inbound request first.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Contact">
          <Select value={contact} onChange={(e) => setContact(e.target.value)}>
            <option value="">{contacts.length ? `First contact on file (${contacts[0].contact_name})` : "No contact on file"}</option>
            {contacts.map((c) => (
              <option key={c.contact_id} value={c.contact_id}>
                {c.contact_name}
                {c.job_title ? `, ${c.job_title}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Happened on (optional)" hint={on ? (on > clock ? "After the selected day: hidden until the clock passes it." : undefined) : `Empty means ${fmtDate(clock)}.`}>
          <Input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
        </Field>
      </div>
      <Field label="Summary">
        <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What was said, and what happens next" maxLength={2000} className="!min-h-[68px]" />
      </Field>
      <FormActions busy={busy} submit="Log interaction" onCancel={onDone} disabled={!valid} />
    </FormPanel>
  );
}

function QualificationForm({ brand, latest, team, clock, onDone }: { brand: BrandRow; latest: QualVersion | null; team: TeamData | undefined; clock: string; onDone: () => void }) {
  const [asOf] = useAsOf();
  const { busy, run } = useSubmit();
  const [status, setStatus] = useState(brand.qualification_status ?? "unreviewed");
  const [reason, setReason] = useState("");
  const [campaign, setCampaign] = useState("");
  const [on, setOn] = useState("");
  const valid = reason.trim().length >= 3;
  const latestDay = latest?.effective_at.slice(0, 10) ?? null;
  const submit = async () => {
    if (!valid) return;
    const ok = await run(
      () => api(`/api/brands/${brand.brand_id}`, { body: { qualification_status: status, reason: reason.trim(), sponsor_campaign_id: campaign || null, effective_at: on || null, as_of: asOf } }),
      `${brand.brand_name}: ${status} recorded as a new version.`,
    );
    if (ok) onDone();
  };
  return (
    <FormPanel title="Change qualification" onSubmit={submit}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            {QUAL_STATUSES.map((q) => (
              <option key={q} value={q}>
                {title(q)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Count it under" hint="Scorecards count a qualified brand under this campaign.">
          <Select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
            <option value="">{latest?.source_campaign_name ? `Keep ${latest.source_campaign_name}` : "No campaign"}</option>
            {(team?.campaigns ?? []).map((c) => (
              <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                {campaignOption(c)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Reason">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Budget confirmed for campus events this quarter" maxLength={500} className="!min-h-[68px]" />
      </Field>
      <Field
        label="Effective date (optional)"
        className="w-1/2 pr-1.5"
        hint={!on ? `Empty means ${fmtDate(clock)}.` : on > clock ? "After the selected day: hidden until the clock passes it." : latestDay && on < latestDay ? `Before the current version (${fmtDate(latestDay)}): the current status will not change.` : undefined}
      >
        <Input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
      </Field>
      <FormActions busy={busy} submit="Save as a new version" onCancel={onDone} disabled={!valid} />
    </FormPanel>
  );
}
