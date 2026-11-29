"use client";

import clsx from "clsx";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Card, CardHead, Chip, Empty, ErrorNote, Loading, Prov, Tabs, Td, Th } from "@/components/ui";
import { act, api } from "@/lib/client";
import { fmtDate, inrFull } from "@/lib/format";
import { DeleteInvoiceModal, MarkReceivedModal } from "./invoice-modals";
import { invoiceState, receivedOf, type Invoice, type InvoiceState } from "./model";

type Show = "all" | InvoiceState;

/** The app's record of money: invoices raised and receipts recorded against them. */
export function InvoiceLedger({ invoices, error, clock, className }: { invoices: Invoice[] | undefined; error: unknown; clock: string; className?: string }) {
  const [show, setShow] = useState<Show>("all");
  const [receiving, setReceiving] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const all = (invoices ?? []).map((v) => ({ v, st: invoiceState(v, clock) }));
  const of = (s: InvoiceState) => all.filter((x) => x.st.state === s);
  const rows = show === "all" ? all : of(show);

  const undo = async (v: Invoice) => {
    setBusy(v.id);
    await act(() => api(`/api/invoices/${v.id}`, { method: "PATCH", body: { received_on: null } }), "Receipt removed.");
    setBusy(null);
  };

  return (
    <Card className={clsx("p-6", className)}>
      <CardHead
        title="Invoices"
        hint={`The only place a payment is recorded. An invoice counts as cash once it is marked received. Overdue means due before ${fmtDate(clock)} with no receipt.`}
        right={<Prov kind="app" />}
      />
      {error ? (
        <ErrorNote error={error} />
      ) : !invoices ? (
        <Loading label="Loading the ledger" />
      ) : invoices.length === 0 ? (
        <Empty title="No invoice has been raised">The workbook has signatures, not payments. Raise invoices from the Deals tab.</Empty>
      ) : (
        <>
          <div className="mb-4">
            <Tabs
              value={show}
              onChange={setShow}
              options={[
                { value: "all", label: "All", count: all.length },
                { value: "outstanding", label: "Outstanding", count: of("outstanding").length },
                { value: "overdue", label: "Overdue", count: of("overdue").length },
                { value: "received", label: "Received", count: of("received").length },
              ]}
            />
          </div>
          {rows.length === 0 ? (
            <Empty title={`No invoice is ${show}`} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse">
                <thead>
                  <tr>
                    <Th>Brand</Th>
                    <Th>Label</Th>
                    <Th right>Amount</Th>
                    <Th>Issued</Th>
                    <Th>Due</Th>
                    <Th>Status</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ v, st }) => {
                    const got = receivedOf(v);
                    return (
                      <tr key={v.id}>
                        <Td className="font-medium" title={v.opportunity_id}>
                          {v.brand_name ?? v.opportunity_id}
                        </Td>
                        <Td className="text-ink-soft" title={v.reference ? `Ref ${v.reference}` : undefined}>
                          {v.label ?? ""}
                        </Td>
                        <Td right>{inrFull(v.amount_inr)}</Td>
                        <Td className="tnum whitespace-nowrap text-ink-soft">{fmtDate(v.issued_on, true)}</Td>
                        <Td className="tnum whitespace-nowrap text-ink-soft">{v.due_on ? fmtDate(v.due_on, true) : ""}</Td>
                        <Td>
                          <Chip tone={st.tone} title={st.state === "received" && got !== v.amount_inr ? `${inrFull(got)} of ${inrFull(v.amount_inr)} received` : undefined}>
                            {st.label}
                          </Chip>
                        </Td>
                        <Td right>
                          <div className="flex items-center justify-end gap-1">
                            {st.state === "received" ? (
                              <Button size="sm" variant="ghost" disabled={busy === v.id} onClick={() => undo(v)}>
                                Undo receipt
                              </Button>
                            ) : (
                              <Button size="sm" onClick={() => setReceiving(v)}>
                                Mark received
                              </Button>
                            )}
                            <button onClick={() => setDeleting(v)} aria-label={`Delete invoice ${v.id}`} title="Delete invoice" className="rounded-full p-2 text-mute transition-colors hover:bg-signal-soft hover:text-signal">
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {receiving && <MarkReceivedModal key={receiving.id} invoice={receiving} clock={clock} onClose={() => setReceiving(null)} />}
      {deleting && <DeleteInvoiceModal key={deleting.id} invoice={deleting} onClose={() => setDeleting(null)} />}
    </Card>
  );
}
