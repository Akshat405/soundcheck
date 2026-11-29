"use client";

import { useState } from "react";
import { DealsTable } from "@/components/collections/deals-table";
import { InvoiceLedger } from "@/components/collections/invoice-ledger";
import { TERM_KEYS, type Expense, type Invoice, type Terms } from "@/components/collections/model";
import { BudgetCard, ExpenseLedger } from "@/components/collections/spend";
import { PaymentTerms } from "@/components/collections/terms-card";
import type { Assumption } from "@/components/data/types";
import { ErrorNote, Loading, Page, Stat, Tabs } from "@/components/ui";
import { useApi, useAsOf } from "@/lib/client";
import { inr, pct } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";

type Tab = "deals" | "invoices" | "spend";

export default function Collections() {
  const { data: s, error } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const { data: invoices, error: invoiceError } = useApi<Invoice[]>("/api/invoices");
  const { data: assumptions, error: assumptionError } = useApi<Assumption[]>("/api/assumptions");
  const { data: expenses, error: expenseError } = useApi<Expense[]>("/api/expenses");
  const [asOf] = useAsOf();
  const [tab, setTab] = useState<Tab>("deals");
  if (error) return <Page title="Collections"><ErrorNote error={error} /></Page>;
  if (!s) return <Page title="Collections"><Loading label="Reading the ledger" /></Page>;

  const cash = s.cash;
  const clock = s.meta.clock;
  const eventDay = s.kpis.event_starts_on;
  const deals = cash.deals.length;

  // The four payment terms, once the assumptions have loaded.
  const found = TERM_KEYS.map((k) => assumptions?.find((a) => a.key === k));
  const terms = found.every((a) => a != null) ? (Object.fromEntries(found.map((a) => [a!.key, Number(a!.value)])) as unknown as Terms) : null;

  // "Not yet invoiced" is judged against the whole ledger, the same way the bulk action does it.
  const invoicedByDeal = new Map<string, number>();
  for (const v of invoices ?? []) invoicedByDeal.set(v.opportunity_id, (invoicedByDeal.get(v.opportunity_id) ?? 0) + v.amount_inr);

  return (
    <Page title="Collections" lede="Cash counts only when an invoice here is marked received.">
      <div className="grid grid-cols-12 gap-6">
        <Stat
          className="col-span-12 md:col-span-4"
          tone="signal"
          label="Cash received"
          prov="app"
          value={inr(cash.received_inr)}
          sub={cash.received_inr === 0 ? "No receipt recorded. The workbook has signatures, not payments." : `${pct(cash.signed_cash_inr ? cash.received_inr / cash.signed_cash_inr : null)} of signed cash.`}
        />
        <Stat
          className="col-span-12 md:col-span-4"
          label="Signed in cash deals"
          prov="source"
          value={inr(cash.signed_cash_inr)}
          sub={`${deals} ${deals === 1 ? "deal" : "deals"}. ${cash.invoiced_inr > 0 ? `${inr(cash.invoiced_inr)} invoiced.` : "None invoiced yet."}`}
        />
        <Stat
          className="col-span-12 md:col-span-4"
          label="At risk of arriving after the festival"
          prov="model"
          value={<span className={cash.at_risk_inr > 0 ? "text-signal" : undefined}>{inr(cash.at_risk_inr)}</span>}
          sub={cash.in_time_share == null ? "Nothing signed for cash yet." : `${inr(cash.due_in_time_inr)} is due before it on the current terms.`}
        />

        <PaymentTerms className="col-span-12" cash={cash} eventDay={eventDay} assumptions={assumptions} error={assumptionError} />

        <div className="col-span-12 mt-2">
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { value: "deals", label: "Deals" },
              { value: "invoices", label: "Invoices" },
              { value: "spend", label: "Budget and spend" },
            ]}
          />
        </div>

        {tab === "deals" && <DealsTable className="col-span-12" cash={cash} invoicedByDeal={invoicedByDeal} terms={terms} clock={clock} asOf={asOf} />}
        {tab === "invoices" && <InvoiceLedger className="col-span-12" invoices={invoices} error={invoiceError} clock={clock} />}
        {tab === "spend" && (
          <>
            <BudgetCard className="col-span-12 xl:col-span-5" campaigns={s.campaigns} expenses={expenses} clock={clock} />
            <ExpenseLedger className="col-span-12 xl:col-span-7" expenses={expenses} error={expenseError} campaigns={s.campaigns} clock={clock} />
          </>
        )}
      </div>
    </Page>
  );
}
