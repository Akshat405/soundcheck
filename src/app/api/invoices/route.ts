import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { createInvoice, raiseInvoicesForSigned } from "@/lib/mutations";
import { listInvoices } from "@/lib/queries";

export const GET = handle(async () => listInvoices());
/** Body { bulk: true } raises invoices for every signed cash deal; otherwise creates one invoice. */
export const POST = handle(async (req) => {
  const b = await body(req);
  return b.bulk ? raiseInvoicesForSigned(asOfFrom(req), actorFrom(req)) : createInvoice(b, actorFrom(req));
});
