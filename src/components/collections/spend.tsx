"use client";

import clsx from "clsx";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Card, CardHead, Empty, ErrorNote, Field, Input, Loading, Meter, Modal, Prov, Select, Td, Th } from "@/components/ui";
import { act, api } from "@/lib/client";
import { fmtDate, inr, inrFull } from "@/lib/format";
import type { Campaign } from "@/lib/metrics";
import type { Expense } from "./model";

/** Budget against logged spend, one meter per campaign. */
export function BudgetCard({ campaigns, expenses, clock, className }: { campaigns: Campaign[]; expenses: Expense[] | undefined; clock: string; className?: string }) {
  const budget = campaigns.reduce((a, c) => a + c.budget_inr, 0);
  // Spend with no campaign attached is real money too; it just has no budget line to sit against.
  const loose = (expenses ?? []).filter((e) => e.sponsor_campaign_id == null && e.spent_on.slice(0, 10) <= clock).reduce((a, e) => a + e.amount_inr, 0);
  const total = campaigns.reduce((a, c) => a + c.spend_inr, 0) + loose;
  const rows = [...campaigns].sort((a, b) => (b.budget_used ?? -1) - (a.budget_used ?? -1));
  return (
    <Card className={clsx("p-6", className)}>
      <CardHead title="Budget" hint={`Spend is the expense ledger up to ${fmtDate(clock)}. Each budget is a campaign setting kept in the app. A bar turns red when spend passes the budget.`} right={<Prov kind="app" />} />
      {campaigns.length === 0 ? (
        <Empty title="No campaigns" />
      ) : (
        <>
          <p className="tnum mb-6 text-[14px] text-ink-soft">
            <b className="font-display text-[26px] font-extrabold leading-none text-ink">{inr(total)}</b> spent of {inr(budget)}
          </p>
          <div className="space-y-5">
            {rows.map((c) => {
              const used = c.budget_inr > 0 ? c.spend_inr / c.budget_inr : null;
              const over = used != null && used > 1;
              return (
                <div key={c.sponsor_campaign_id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="truncate">{c.campaign_name}</span>
                    <span className={clsx("tnum shrink-0 text-[13px]", over ? "font-semibold text-signal" : "text-ink-soft")}>
                      {inrFull(c.spend_inr)} of {c.budget_inr > 0 ? inrFull(c.budget_inr) : "no budget"}
                    </span>
                  </div>
                  <Meter value={c.spend_inr} max={Math.max(1, c.budget_inr)} tone={over ? "signal" : "ink"} />
                </div>
              );
            })}
            {loose !== 0 && (
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="text-ink-soft">No campaign</span>
                <span className="tnum text-[13px] text-ink-soft">{inrFull(loose)}</span>
              </div>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function AddExpenseModal({ campaigns, categories, clock, onClose }: { campaigns: Campaign[]; categories: string[]; clock: string; onClose: () => void }) {
  const [spentOn, setSpentOn] = useState(clock);
  const [campaign, setCampaign] = useState("");
  const [category, setCategory] = useState("");
  const [amountText, setAmountText] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const amount = Number(amountText);
  const amountOk = amountText.trim() !== "" && Number.isInteger(amount) && amount !== 0;
  const ok = amountOk && spentOn !== "";

  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    const done = await act(
      () => api("/api/expenses", { body: { spent_on: spentOn, sponsor_campaign_id: campaign || null, category: category.trim() || null, amount_inr: amount, note: note.trim() || null } }),
      `Expense logged: ${inrFull(amount)}.`,
    );
    setSaving(false);
    if (done) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Log an expense"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ink" type="submit" form="expense-form" disabled={!ok || saving}>
            {saving ? "Saving" : "Log expense"}
          </Button>
        </>
      }
    >
      <form
        id="expense-form"
        className="grid grid-cols-2 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Amount (₹)" hint={amountText !== "" && !amountOk ? "A whole number of rupees, not zero." : "A refund goes in as a negative amount."}>
          <Input autoFocus type="number" inputMode="numeric" step={1} value={amountText} onChange={(e) => setAmountText(e.target.value)} className="tnum" />
        </Field>
        <Field label="Spent on">
          <Input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
        </Field>
        <Field label="Campaign">
          <Select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
            <option value="">No campaign</option>
            {campaigns.map((c) => (
              <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                {c.campaign_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Category">
          <Input list="expense-categories" value={category} maxLength={60} placeholder="Tools, Travel" onChange={(e) => setCategory(e.target.value)} />
          <datalist id="expense-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="What it was for" className="col-span-2">
          <Input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/** Spend logged by the team. Seeded rows carry the Demo mark. */
export function ExpenseLedger({ expenses, error, campaigns, clock, className }: { expenses: Expense[] | undefined; error: unknown; campaigns: Campaign[]; clock: string; className?: string }) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [removing, setRemoving] = useState(false);
  const categories = [...new Set((expenses ?? []).map((e) => e.category).filter((c): c is string => !!c))].sort();

  const remove = async () => {
    if (!deleting) return;
    setRemoving(true);
    const done = await act(() => api(`/api/expenses/${deleting.id}`, { method: "DELETE" }), "Expense deleted.");
    setRemoving(false);
    if (done) setDeleting(null);
  };

  return (
    <Card className={clsx("p-6", className)}>
      <CardHead
        title="Expenses"
        hint="Every rupee spent on winning sponsors, entered by the team. The workbook carries no spend."
        right={
          <Button onClick={() => setAdding(true)}>
            <Plus size={16} /> Log expense
          </Button>
        }
      />
      {error ? (
        <ErrorNote error={error} />
      ) : !expenses ? (
        <Loading label="Loading expenses" />
      ) : expenses.length === 0 ? (
        <Empty title="No expense logged" />
      ) : (
        <div className="scroll-thin max-h-[480px] overflow-auto">
          <table className="w-full min-w-[460px] border-separate border-spacing-0">
            <thead className="sticky top-0 z-10 bg-paper">
              <tr>
                <Th>Date</Th>
                <Th>Expense</Th>
                <Th right>Amount</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <Td className="tnum whitespace-nowrap text-ink-soft">{fmtDate(e.spent_on, true)}</Td>
                  <Td title={[e.campaign_name, e.category].filter(Boolean).join(" · ") || undefined}>
                    <span className="mr-2">{e.note ?? e.category ?? "No description"}</span>
                    {e.origin === "demo" && <Prov kind="demo" />}
                    <div className="text-[12.5px] text-mute">{e.campaign_name ?? "No campaign"}</div>
                  </Td>
                  <Td right className="whitespace-nowrap">
                    {e.amount_inr < 0 ? `- ${inrFull(-e.amount_inr)}` : inrFull(e.amount_inr)}
                  </Td>
                  <Td right className="w-[44px] !px-0">
                    <button onClick={() => setDeleting(e)} aria-label={`Delete expense of ${inrFull(e.amount_inr)}`} title="Delete expense" className="rounded-full p-2 text-mute transition-colors hover:bg-signal-soft hover:text-signal">
                      <Trash2 size={15} />
                    </button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && <AddExpenseModal campaigns={campaigns} categories={categories} clock={clock} onClose={() => setAdding(false)} />}
      {deleting && (
        <Modal
          open
          onClose={() => setDeleting(null)}
          title="Delete this expense?"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                Keep it
              </Button>
              <Button variant="primary" disabled={removing} onClick={remove}>
                <Trash2 size={15} /> {removing ? "Deleting" : "Delete expense"}
              </Button>
            </>
          }
        >
          <p className="text-[15px] font-medium leading-snug">
            {inrFull(deleting.amount_inr)}
            {deleting.category ? `, ${deleting.category}` : ""}, {fmtDate(deleting.spent_on)}
          </p>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">
            The entry leaves the ledger{deleting.campaign_name ? ` and ${deleting.campaign_name}'s spend drops by ${inrFull(deleting.amount_inr)}` : ""}. This cannot be undone.
          </p>
        </Modal>
      )}
    </Card>
  );
}
