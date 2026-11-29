import { actorFrom, body, handle } from "@/lib/http";
import { updateBet } from "@/lib/mutations";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req, ctx: Ctx) => updateBet((await ctx.params).id, await body(req), actorFrom(req)));
