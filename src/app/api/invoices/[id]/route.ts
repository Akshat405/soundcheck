import { actorFrom, body, handle } from "@/lib/http";
import { deleteInvoice, updateInvoice } from "@/lib/mutations";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req, ctx: Ctx) => updateInvoice(Number((await ctx.params).id), await body(req), actorFrom(req)));
export const DELETE = handle(async (req, ctx: Ctx) => deleteInvoice(Number((await ctx.params).id), actorFrom(req)));
