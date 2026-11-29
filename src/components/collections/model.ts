import { addDays, diffDays, fmtDate } from "@/lib/format";
import type { CashDeal } from "@/lib/metrics";

/** One row of GET /api/invoices. */
export interface Invoice {
  id: number;
  opportunity_id: string;
  label: string | null;
  amount_inr: number;
  issued_on: string;
  due_on: string | null;
  received_on: string | null;
  received_amount_inr: number | null;
  reference: string | null;
  note: string | null;
  origin: string;
  created_by: string | null;
  created_at: string;
  brand_name: string | null;
  opportunity_name: string | null;
  originating_campaign_name: string | null;
}

/** One row of GET /api/expenses. */
export interface Expense {
  id: number;
  sponsor_campaign_id: string | null;
  spent_on: string;
  amount_inr: number;
  category: string | null;
  note: string | null;
  origin: string;
  created_by: string | null;
  created_at: string;
  campaign_name: string | null;
}

/** The four payment-term assumptions (group "cash"). */
export interface Terms {
  cash_advance_pct: number;
  cash_advance_days: number;
  cash_balance_days: number;
  cash_hold_days: number;
}
export const TERM_KEYS = ["cash_advance_pct", "cash_advance_days", "cash_balance_days", "cash_hold_days"] as const;

/**
 * The same arithmetic the server's cash model uses, so a set of terms can be
 * previewed before it is applied: the advance counts if it lands by the
 * cut-off, and so does the balance.
 */
export function inTime(deals: CashDeal[], eventDay: string, t: Terms): { due_inr: number; total_inr: number; share: number | null } {
  const cutoff = addDays(eventDay, -t.cash_hold_days);
  let due = 0;
  let total = 0;
  for (const d of deals) {
    const advanceOk = addDays(d.signed_on, t.cash_advance_days) <= cutoff ? 1 : 0;
    const balanceOk = addDays(d.signed_on, t.cash_balance_days) <= cutoff ? 1 : 0;
    due += Math.round(d.value_inr * (t.cash_advance_pct * advanceOk + (1 - t.cash_advance_pct) * balanceOk));
    total += d.value_inr;
  }
  return { due_inr: due, total_inr: total, share: total > 0 ? due / total : null };
}

export type InvoiceState = "received" | "overdue" | "outstanding";

/** Overdue is measured against the selected date (the clock). */
export function invoiceState(v: Invoice, clock: string): { state: InvoiceState; label: string; tone: "go" | "signal" | "amber" } {
  if (v.received_on) return { state: "received", label: `Received ${fmtDate(v.received_on)}`, tone: "go" };
  if (v.due_on && v.due_on.slice(0, 10) < clock) {
    const late = diffDays(clock, v.due_on);
    return { state: "overdue", label: `Overdue by ${late} ${late === 1 ? "day" : "days"}`, tone: "signal" };
  }
  if (!v.due_on) return { state: "outstanding", label: "Outstanding", tone: "amber" };
  const left = diffDays(v.due_on, clock);
  return { state: "outstanding", label: left === 0 ? "Outstanding, due today" : `Outstanding, due in ${left} ${left === 1 ? "day" : "days"}`, tone: "amber" };
}

export const receivedOf = (v: Invoice) => (v.received_on ? (v.received_amount_inr ?? v.amount_inr) : 0);
