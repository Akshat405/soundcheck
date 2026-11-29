import { actorFrom, handle } from "@/lib/http";
import { deleteExpense } from "@/lib/mutations";

type Ctx = { params: Promise<{ id: string }> };
export const DELETE = handle(async (req, ctx: Ctx) => deleteExpense(Number((await ctx.params).id), actorFrom(req)));
