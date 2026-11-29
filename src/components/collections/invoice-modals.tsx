"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Field, Input, Modal, Note, Textarea } from "@/components/ui";
import { act, api, notify } from "@/lib/client";
import { addDays, fmtDate, inrFull, pct } from "@/lib/format";
import type { CashDeal } from "@/lib/metrics";
import { receivedOf, type Invoice, type Terms } from "./model";

const whole = (s: string): number | null => {
  const n = Number(s.trim());
  return s.trim() !== "" && Number.isInteger(n) && n >= 1 ? n : null;
};

/** Raise one invoice against a signed cash deal. */
export function RaiseInvoiceModal({ deal, invoiced, clock, terms, onClose }: { deal: CashDeal; invoiced: number; clock: string; terms: Terms; onClose: () => void }) {
  const remaining = Math.max(0, deal.value_inr - invoiced);
  const advance = Math.round(deal.value_inr * terms.cash_advance_pct);
  const [label, setLabel] = useState(invoiced === 0 ? "Full amount" : "Balance");
  const [amount, setAmount] = useState(remaining > 0 ? String(remaining) : "");
  const [issued, setIssued] = useState(clock);
  const [due, setDue] = useState<string | null>(null); // null: follow the terms
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [paid, setPaid] = useState(false);
  const [receivedOn, setReceivedOn] = useState(clock);
  const [saving, setSaving] = useState(false);

  const termDays = label.trim().toLowerCase() === "advance" ? terms.cash_advance_days : terms.cash_balance_days;
  const dueOn = due ?? (issued ? addDays(issued, termDays) : "");
  const value = whole(amount);
  const over = value != null ? invoiced + value - deal.value_inr : 0;
  const ok = value != null && issued !== "" && (!paid || receivedOn !== "");

  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    const done = await act(
      () =>
        api("/api/invoices", {
          body: { opportunity_id: deal.opportunity_id, label: label.trim() || null, amount_inr: value, issued_on: issued, due_on: dueOn || null, received_on: paid ? receivedOn : null, reference: reference.trim() || null, note: note.trim() || null },
        }),
      `Invoice raised for ${deal.brand_name}.`,
    );
    setSaving(false);
    if (done) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Raise an invoice: ${deal.brand_name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ink" type="submit" form="invoice-form" disabled={!ok || saving}>
            {saving ? "Saving" : "Raise invoice"}
          </Button>
        </>
      }
    >
      <form
        id="invoice-form"
        className="grid grid-cols-2 gap-x-4 gap-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="col-span-2 grid grid-cols-3 gap-2 rounded-2xl bg-wash p-3 text-center">
          {[
            ["Signed value", inrFull(deal.value_inr)],
            ["Invoiced so far", inrFull(invoiced)],
            ["Not yet invoiced", inrFull(remaining)],
          ].map(([l, v]) => (
            <div key={l}>
              <div className="tnum text-[15px] font-semibold">{v}</div>
              <div className="text-[12px] text-ink-soft">{l}</div>
            </div>
          ))}
        </div>
        <Field label="Label">
          <Input value={label} maxLength={80} placeholder="Advance, Balance, Full amount" onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="Amount (₹)" hint={amount !== "" && value == null ? "A whole number of rupees, 1 or more." : undefined}>
          <Input autoFocus type="number" inputMode="numeric" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="tnum" />
        </Field>
        {(remaining > 0 || advance > 0) && (
          <div className="col-span-2 -mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
            Fill in:
            {remaining > 0 && (
              <Button type="button" size="sm" onClick={() => setAmount(String(remaining))}>
                What is left, {inrFull(remaining)}
              </Button>
            )}
            {advance > 0 && advance <= remaining && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setAmount(String(advance));
                  setLabel("Advance");
                }}
              >
                {pct(terms.cash_advance_pct)} advance, {inrFull(advance)}
              </Button>
            )}
          </div>
        )}
        <Field label="Issued on">
          <Input type="date" value={issued} onChange={(e) => setIssued(e.target.value)} />
        </Field>
        <Field label="Due on" hint={due == null ? `${termDays} days after issue, from the payment terms.` : undefined}>
          <Input type="date" value={dueOn} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="Reference">
          <Input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <div>
          <label className="flex h-[21px] items-center gap-2 text-[12.5px] font-medium text-ink-soft">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="h-4 w-4 accent-ink" />
            Payment already received
          </label>
          <Input type="date" aria-label="Received on" value={receivedOn} disabled={!paid} onChange={(e) => setReceivedOn(e.target.value)} className="mt-1 disabled:bg-wash disabled:text-mute" />
        </div>
        <Field label="Note" className="col-span-2">
          <Textarea value={note} maxLength={2000} rows={2} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {over > 0 && <Note className="col-span-2 !text-amber">This takes the invoiced total {inrFull(over)} above the signed value of the deal.</Note>}
      </form>
    </Modal>
  );
}

/** Record that an invoice was paid. The date defaults to the selected date, not the browser's. */
export function MarkReceivedModal({ invoice, clock, onClose }: { invoice: Invoice; clock: string; onClose: () => void }) {
  const [on, setOn] = useState(clock);
  const [amount, setAmount] = useState(String(invoice.amount_inr));
  const [saving, setSaving] = useState(false);
  const value = whole(amount);
  const ok = value != null && on !== "";
  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    const done = await act(() => api(`/api/invoices/${invoice.id}`, { method: "PATCH", body: { received_on: on, received_amount_inr: value } }), `Receipt recorded: ${inrFull(value)} from ${invoice.brand_name ?? invoice.opportunity_id}.`);
    setSaving(false);
    if (done) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Mark as received"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ink" type="submit" form="receipt-form" disabled={!ok || saving}>
            {saving ? "Saving" : "Record receipt"}
          </Button>
        </>
      }
    >
      <form
        id="receipt-form"
        className="grid grid-cols-2 gap-x-4 gap-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="col-span-2 text-[14px] leading-snug text-ink-soft">
          <span className="font-medium text-ink">{invoice.brand_name ?? invoice.opportunity_id}</span>
          {invoice.label ? `, ${invoice.label.toLowerCase()}` : ""}: {inrFull(invoice.amount_inr)} invoiced on {fmtDate(invoice.issued_on)}
          {invoice.due_on ? `, due ${fmtDate(invoice.due_on)}` : ""}.
        </p>
        <Field label="Received on">
          <Input autoFocus type="date" value={on} onChange={(e) => setOn(e.target.value)} />
        </Field>
        <Field label="Amount received (₹)" hint={value != null && value < invoice.amount_inr ? `Part payment: ${inrFull(invoice.amount_inr - value)} short of the invoice.` : undefined}>
          <Input type="number" inputMode="numeric" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="tnum" />
        </Field>
        {on > clock && <Note className="col-span-2">That is after the selected date, so the totals above will not count this receipt until the date above reaches {fmtDate(on)}.</Note>}
      </form>
    </Modal>
  );
}

export function DeleteInvoiceModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const got = receivedOf(invoice);
  const remove = async () => {
    setBusy(true);
    const done = await act(() => api(`/api/invoices/${invoice.id}`, { method: "DELETE" }), "Invoice deleted.");
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete this invoice?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="primary" disabled={busy} onClick={remove}>
            <Trash2 size={15} /> {busy ? "Deleting" : "Delete invoice"}
          </Button>
        </>
      }
    >
      <p className="text-[15px] font-medium leading-snug">
        {invoice.brand_name ?? invoice.opportunity_id}
        {invoice.label ? `, ${invoice.label.toLowerCase()}` : ""}: {inrFull(invoice.amount_inr)}, issued {fmtDate(invoice.issued_on)}
      </p>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">
        The invoice leaves the ledger and the invoiced total drops by {inrFull(invoice.amount_inr)}.
        {got > 0 ? ` Its receipt of ${inrFull(got)} goes with it, so cash received drops by the same amount.` : " No receipt was recorded against it."} This cannot be undone.
      </p>
    </Modal>
  );
}

/** Confirm the bulk call: one or two invoices for every signed cash deal that is not fully invoiced. */
export function BulkRaiseModal({ deals, invoicedByDeal, terms, asOf, clock, onClose }: { deals: CashDeal[]; invoicedByDeal: Map<string, number>; terms: Terms; asOf: string | null; clock: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const open = deals.map((d) => ({ d, left: d.value_inr - (invoicedByDeal.get(d.opportunity_id) ?? 0) })).filter((x) => x.left > 0);
  const total = open.reduce((a, x) => a + x.left, 0);
  const adv = terms.cash_advance_pct;
  const split = adv > 0 && adv < 1;
  const run = async () => {
    setBusy(true);
    try {
      const r = await api<{ created: number }>(asOf ? `/api/invoices?asof=${asOf}` : "/api/invoices", { body: { bulk: true } });
      notify(r.created > 0 ? `${r.created} invoices raised. They are in the ledger below.` : "Every signed cash deal is already fully invoiced.");
      onClose();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), "error");
    }
    setBusy(false);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Raise invoices for all signed cash deals"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || open.length === 0} onClick={run}>
            {busy ? "Raising" : `Raise for ${open.length} ${open.length === 1 ? "deal" : "deals"}`}
          </Button>
        </>
      }
    >
      {open.length === 0 ? (
        <p className="text-[14.5px] leading-relaxed text-ink-soft">Every signed cash deal as of {fmtDate(clock)} is already invoiced in full. There is nothing to raise.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-wash p-3 text-center">
            {[
              ["Deals to invoice", String(open.length)],
              ["Invoices created", String(open.length * (split ? 2 : 1))],
              ["Total amount", inrFull(total)],
            ].map(([l, v]) => (
              <div key={l}>
                <div className="tnum font-display text-[22px] font-extrabold leading-tight">{v}</div>
                <div className="text-[12px] text-ink-soft">{l}</div>
              </div>
            ))}
          </div>
          <ul className="mt-4 list-disc space-y-1.5 pl-5 text-[14px] leading-snug text-ink-soft">
            <li>
              {split
                ? `Each deal gets two invoices: a ${pct(adv)} advance due ${terms.cash_advance_days} days after signing, and the balance due ${terms.cash_balance_days} days after signing.`
                : adv >= 1
                  ? `Each deal gets one invoice for the full amount as an advance, due ${terms.cash_advance_days} days after signing.`
                  : `Each deal gets one invoice for the full amount, due ${terms.cash_balance_days} days after signing.`}{" "}
              The split comes from the payment terms on this page.
            </li>
            <li>Every invoice is dated on the day its deal was signed, not on {fmtDate(clock)}.</li>
            <li>Deals that are already invoiced in full are skipped. Part-invoiced deals are invoiced for what is left.</li>
            <li>Nothing is marked as received. Record each payment in the ledger when the money arrives.</li>
          </ul>
        </>
      )}
    </Modal>
  );
}
