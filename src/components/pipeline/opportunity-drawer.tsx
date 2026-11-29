"use client";

import Link from "next/link";
import { ArrowRight, Link2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button, Chip, Drawer, ErrorNote, Field, Input, Loading, Note, STAGE_TONE, Select } from "@/components/ui";
import { api, useApi, useAsOf, useHref } from "@/lib/client";
import { fmtDate, fmtDateTime, inr, inrFull } from "@/lib/format";
import { AppTag, Blank, Fact, Fold, FormActions, FormPanel, STAGES, Section, Timeline, TimelineItem, isOpenStage, rupees, stageLabel, useSubmit, useTeam, type InvoiceRow, type OppDetail, type OppState, type OppVersion } from "./shared";
import { LinkedTasks } from "./tasks";

export function OpportunityDrawer({ id, heading, clock, stallDays, onClose, onOpenBrand }: { id: string | null; heading: string; clock: string; stallDays: number; onClose: () => void; onOpenBrand: (brandId: string) => void }) {
  return (
    <Drawer open={!!id} onClose={onClose} width={620} kicker={id ? `Opportunity ${id}` : undefined} title={heading}>
      {id && <Body key={id} id={id} clock={clock} stallDays={stallDays} onOpenBrand={onOpenBrand} />}
    </Drawer>
  );
}

function Body({ id, clock, stallDays, onOpenBrand }: { id: string; clock: string; stallDays: number; onOpenBrand: (brandId: string) => void }) {
  const { data, error } = useApi<OppDetail>(`/api/opportunities/${id}`, { asOf: true });
  const [moving, setMoving] = useState(false);
  if (error) {
    return (
      <>
        <ErrorNote error={error} />
        <Note className="mt-2">A deal only appears from the day it was created. Move the clock forward to see it.</Note>
      </>
    );
  }
  if (!data) return <Loading label="Loading the deal" />;

  const o = data.opportunity;
  const signed = o.stage === "partner_confirmed";
  const stalled = o.stage != null && isOpenStage(o.stage) && (o.days_in_stage ?? 0) > stallDays;
  const versions = [...data.history].reverse();
  const invoiced = data.invoices.filter((v) => v.issued_on.slice(0, 10) <= clock).reduce((a, v) => a + v.amount_inr, 0);
  const received = data.invoices.filter((v) => v.received_on && v.received_on.slice(0, 10) <= clock).reduce((a, v) => a + (v.received_amount_inr ?? 0), 0);

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip tone={STAGE_TONE[o.stage ?? ""] ?? "neutral"}>{stageLabel(o.stage)}</Chip>
            {stalled && (
              <Chip tone="signal" title={`Open and in the same stage for more than ${stallDays} days.`}>
                Stalled
              </Chip>
            )}
          </div>
          <div className="mt-2 text-[13.5px] leading-snug text-mute">
            {o.stage == null ? "No stage version on this date" : signed ? `Signed ${fmtDate(o.stage_since)}` : isOpenStage(o.stage) ? `${o.days_in_stage ?? 0} days in this stage` : `Closed ${fmtDate(o.stage_since)}`}
            {" · "}
            {o.originating_campaign_name ?? "no campaign"}
            {" · "}
            {o.owner_name ?? "no owner"}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="tnum font-display text-[28px] font-extrabold leading-none">{inr(signed ? o.confirmed_value_inr : o.proposed_value_inr)}</div>
          <div className="mt-1 text-[12.5px] text-mute">
            {signed ? "confirmed" : "proposed"}
            {o.support_type === "in_kind" && ", in-kind"}
          </div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {!moving && (
          <Button size="sm" variant="ink" onClick={() => setMoving(true)}>
            Move stage
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => onOpenBrand(o.brand_id)}>
          Open brand <ArrowRight size={14} />
        </Button>
      </div>

      {data.later_versions > 0 && (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-amber-soft px-4 py-3 text-[13.5px] leading-snug text-amber" title={`You are looking at this deal as it stood at the end of ${fmtDate(clock)}. A change saved now is dated to that day, and later versions still apply from their own dates.`}>
          <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span className="font-semibold">
            {data.later_versions} later {data.later_versions === 1 ? "version exists" : "versions exist"} after the selected date.
          </span>
        </div>
      )}

      {moving && (
        <div className="mt-4">
          <MoveStage o={o} latest={data.history[data.history.length - 1] ?? null} clock={clock} onDone={() => setMoving(false)} />
        </div>
      )}

      <Section title="History" count={versions.length} hint="Every stage or value change is a new dated version. Nothing is overwritten, so earlier days keep the state they had.">
        {versions.length === 0 ? (
          <Blank>No version by {fmtDate(clock)}.</Blank>
        ) : (
          <Timeline>
            {versions.map((v, i) => (
              <Version key={v.history_id} v={v} prev={versions[i + 1] ?? null} current={i === 0} />
            ))}
          </Timeline>
        )}
      </Section>

      <div className="mt-8">
        <Fold title="Details" open={false}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            <Fact label="Primary contact">{o.primary_contact_name ?? "None recorded"}</Fact>
            <Fact label="Created">{fmtDate(o.created_at)}</Fact>
            <Fact label="Proposed">{inrFull(o.proposed_value_inr ?? 0)}</Fact>
            <Fact label="Confirmed">{signed ? inrFull(o.confirmed_value_inr ?? 0) : "Not signed"}</Fact>
            {data.activation && (
              <div className="col-span-2" title="This records an association between the sponsor and that campaign. It does not show that the sponsor brought in extra visitors.">
                <Fact label="Activation link">
                  <span className="inline-flex items-center gap-1.5">
                    <Link2 size={14} aria-hidden /> {data.activation.attendee_campaign_name}, linked {fmtDate(data.activation.linked_at)}
                  </span>
                </Fact>
              </div>
            )}
          </dl>
        </Fold>
        <Invoices invoices={data.invoices} clock={clock} invoiced={invoiced} received={received} signed={signed} />
        <LinkedTasks fold tasks={data.tasks} link={{ opportunity_id: o.opportunity_id }} clock={clock} about={`the ${o.brand_name} deal`} />
      </div>
    </>
  );
}

function Version({ v, prev, current }: { v: OppVersion; prev: OppVersion | null; current: boolean }) {
  const closed = v.stage === "lost" || v.stage === "withdrawn";
  const notes: string[] = [];
  if (!prev || (prev.proposed_value_inr ?? 0) !== (v.proposed_value_inr ?? 0)) notes.push(`proposed ${inr(v.proposed_value_inr ?? 0)}`);
  if ((v.confirmed_value_inr ?? 0) > 0) notes.push(`confirmed ${inr(v.confirmed_value_inr)}`);
  if (!prev || (prev.owner_id ?? prev.owner_name) !== (v.owner_id ?? v.owner_name)) notes.push(v.owner_name ?? "no owner");
  return (
    <TimelineItem tone={v.stage === "partner_confirmed" ? "go" : closed ? "signal" : current ? "ink" : "fog"}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={current ? "text-[14px] font-semibold" : "text-[14px] text-ink-soft"}>{stageLabel(v.stage)}</span>
        <span className="tnum text-[13px] text-mute">{fmtDateTime(v.effective_at)}</span>
        <AppTag origin={v.origin} />
      </div>
      {notes.length > 0 && <div className="tnum mt-0.5 text-[13px] leading-snug text-mute">{notes.join(" · ").replace(/^./, (c) => c.toUpperCase())}</div>}
    </TimelineItem>
  );
}

function Invoices({ invoices, clock, invoiced, received, signed }: { invoices: InvoiceRow[]; clock: string; invoiced: number; received: number; signed: boolean }) {
  const href = useHref();
  return (
    <Fold title="Invoices" count={invoices.length}>
      {invoices.length === 0 ? (
        <p className="text-[13.5px] leading-snug text-mute">{signed ? "None raised. The confirmed value is a reported amount, not cash received." : "None. Invoices are raised once a deal is signed."}</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {invoices.map((v) => {
              const later = v.issued_on.slice(0, 10) > clock;
              const paid = !!v.received_on && v.received_on.slice(0, 10) <= clock;
              const overdue = !paid && !!v.due_on && v.due_on.slice(0, 10) < clock;
              return (
                <li key={v.id} className="flex items-center gap-3 py-2.5" title={`Issued ${fmtDate(v.issued_on)}${v.due_on ? `, due ${fmtDate(v.due_on)}` : ""}${v.reference ? `, ${v.reference}` : ""}`}>
                  <div className="min-w-0 flex-1 text-[14px] font-medium leading-snug">{v.label || "Invoice"}</div>
                  <span className={overdue ? "text-[13px] font-medium text-signal" : "text-[13px] text-mute"}>
                    {later ? "not issued yet" : paid ? `received ${fmtDate(v.received_on, true)}` : overdue ? "overdue" : v.due_on ? `due ${fmtDate(v.due_on, true)}` : "awaiting payment"}
                  </span>
                  <div className="tnum w-[92px] shrink-0 text-right text-[14px] font-semibold">{inrFull(v.amount_inr)}</div>
                </li>
              );
            })}
          </ul>
          <p className="tnum mt-2 text-[13px] text-mute">
            {inr(invoiced)} invoiced, {inr(received)} received
          </p>
        </>
      )}
      <Link href={href("/collections")} className="mt-3 inline-flex items-center gap-1 text-[13.5px] font-medium hover:underline">
        Collections <ArrowRight size={14} />
      </Link>
    </Fold>
  );
}

function MoveStage({ o, latest, clock, onDone }: { o: OppState; latest: OppVersion | null; clock: string; onDone: () => void }) {
  const [asOf] = useAsOf();
  const { data: team } = useTeam();
  const { busy, run } = useSubmit();
  const [stage, setStage] = useState(o.stage ?? "prospecting");
  const [proposed, setProposed] = useState(String(o.proposed_value_inr ?? 0));
  // Until it is edited, the confirmed value follows the proposed value.
  const [confirmed, setConfirmed] = useState<string | null>(o.stage === "partner_confirmed" ? String(o.confirmed_value_inr ?? 0) : null);
  const [owner, setOwner] = useState(o.owner_id ?? "");
  const [on, setOn] = useState("");

  const signing = stage === "partner_confirmed";
  const p = rupees(proposed);
  const c = rupees(confirmed ?? proposed);
  const changed = stage !== (o.stage ?? "") || p !== (o.proposed_value_inr ?? 0) || (signing && c !== (o.confirmed_value_inr ?? 0)) || owner !== (o.owner_id ?? "");
  const valid = p != null && (!signing || c != null);
  const latestDay = latest?.effective_at.slice(0, 10) ?? null;
  const dateHint = !on
    ? `Empty means ${fmtDate(clock)}.`
    : on > clock
      ? "After the selected day: the board will not show this change until the clock passes it."
      : latestDay && on < latestDay
        ? `Before the current version (${fmtDate(latestDay)}): it will be added to the history and the current stage will not change.`
        : undefined;

  const submit = async () => {
    if (!valid || !changed) return;
    const ok = await run(
      () =>
        api(`/api/opportunities/${o.opportunity_id}`, {
          body: { stage, proposed_value_inr: p, ...(signing ? { confirmed_value_inr: c } : {}), owner_id: owner || null, effective_at: on || null, as_of: asOf },
        }),
      `${o.brand_name}: ${stageLabel(stage).toLowerCase()} recorded as a new version.`,
    );
    if (ok) onDone();
  };

  return (
    <FormPanel title="Move stage" onSubmit={submit}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Stage">
          <Select value={stage} onChange={(e) => setStage(e.target.value)}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {s === "partner_confirmed" ? "Signed (partner confirmed)" : stageLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owner">
          <Select value={owner} onChange={(e) => setOwner(e.target.value)}>
            {!o.owner_id && <option value="">No owner</option>}
            {(team?.team ?? (o.owner_id ? [{ owner_id: o.owner_id, owner_name: o.owner_name ?? o.owner_id }] : [])).map((m) => (
              <option key={m.owner_id} value={m.owner_id}>
                {m.owner_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Proposed value in rupees" hint={p == null ? "Enter a whole number of rupees." : inrFull(p)}>
          <Input inputMode="numeric" value={proposed} onChange={(e) => setProposed(e.target.value)} />
        </Field>
        {signing && (
          <Field label="Confirmed value in rupees" hint={c == null ? "Enter a whole number of rupees." : inrFull(c)}>
            <Input inputMode="numeric" value={confirmed ?? proposed} onChange={(e) => setConfirmed(e.target.value)} />
          </Field>
        )}
        <Field label="Effective date (optional)" hint={dateHint}>
          <Input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
        </Field>
      </div>
      <FormActions
        busy={busy}
        submit="Save as a new version"
        onCancel={onDone}
        disabled={!valid || !changed}
        note={o.stage === "partner_confirmed" && !signing ? "Leaving Signed sets the confirmed value to zero." : undefined}
      />
    </FormPanel>
  );
}
