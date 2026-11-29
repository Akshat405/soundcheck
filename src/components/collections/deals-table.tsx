"use client";

import clsx from "clsx";
import { useState } from "react";
import { Button, Card, CardHead, Empty, Td, Th } from "@/components/ui";
import { fmtDate, inrFull } from "@/lib/format";
import type { Cash, CashDeal } from "@/lib/metrics";
import { BulkRaiseModal, RaiseInvoiceModal } from "./invoice-modals";
import type { Terms } from "./model";

/** Every signed cash deal: what has come in, and what the payment terms put at risk. */
export function DealsTable({ cash, invoicedByDeal, terms, clock, asOf, className }: { cash: Cash; invoicedByDeal: Map<string, number>; terms: Terms | null; clock: string; asOf: string | null; className?: string }) {
  const [riskOnly, setRiskOnly] = useState(false);
  const [raising, setRaising] = useState<CashDeal | null>(null);
  const [bulk, setBulk] = useState(false);
  const deals = cash.deals;
  const risky = deals.filter((d) => d.at_risk_inr > 0);
  const rows = riskOnly ? risky : deals;

  return (
    <Card className={clsx("p-6", className)}>
      <CardHead
        title="Signed cash deals"
        hint="Value and signing date come from the workbook. Received comes from the invoice ledger. At risk is the part of a deal the payment terms would bring in after the festival; those rows are shaded."
        right={
          <Button variant="primary" disabled={!terms || deals.length === 0} title="Raise invoices for all signed cash deals" onClick={() => setBulk(true)}>
            Raise all invoices
          </Button>
        }
      />
      {deals.length === 0 ? (
        <Empty title="No signed cash deal yet">Nothing is signed for cash as of {fmtDate(clock)}.</Empty>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr>
                  <Th>Brand</Th>
                  <Th right>Value</Th>
                  <Th>Signed</Th>
                  <Th right>Received</Th>
                  <Th right>At risk</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => {
                  const left = d.value_inr - (invoicedByDeal.get(d.opportunity_id) ?? 0);
                  const risk = d.at_risk_inr > 0;
                  return (
                    <tr key={d.opportunity_id} className={risk ? "bg-signal-soft/45" : undefined}>
                      <Td className="font-medium" title={`${d.opportunity_id}${d.campaign ? ` · ${d.campaign}` : ""}`}>
                        {d.brand_name}
                      </Td>
                      <Td right>{inrFull(d.value_inr)}</Td>
                      <Td className="tnum whitespace-nowrap">
                        {fmtDate(d.signed_on, true)}
                        <span className="ml-2 text-[13px] text-mute">{d.days_before_event >= 0 ? `${d.days_before_event} days before` : `${-d.days_before_event} days after`}</span>
                      </Td>
                      <Td right>{d.received_inr > 0 && inrFull(d.received_inr)}</Td>
                      <Td right className={clsx(risk && "font-semibold text-signal")}>
                        {risk && inrFull(d.at_risk_inr)}
                      </Td>
                      <Td right className="w-[140px]">
                        <Button size="sm" variant={left > 0 ? "soft" : "ghost"} disabled={!terms} onClick={() => setRaising(d)} title={left > 0 ? `${inrFull(left)} not invoiced yet` : "Invoiced in full"}>
                          {left > 0 ? "Raise invoice" : "Raise another"}
                        </Button>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {risky.length > 0 && (
            <button onClick={() => setRiskOnly((v) => !v)} aria-pressed={riskOnly} className="mt-4 text-[13.5px] font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline">
              {riskOnly ? `Show all ${deals.length} deals` : `Show only the ${risky.length} at risk`}
            </button>
          )}
        </>
      )}

      {raising && terms && <RaiseInvoiceModal key={raising.opportunity_id} deal={raising} invoiced={invoicedByDeal.get(raising.opportunity_id) ?? 0} clock={clock} terms={terms} onClose={() => setRaising(null)} />}
      {bulk && terms && <BulkRaiseModal deals={deals} invoicedByDeal={invoicedByDeal} terms={terms} asOf={asOf} clock={clock} onClose={() => setBulk(false)} />}
    </Card>
  );
}
