import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { setOpportunityStage } from "@/lib/mutations";
import { opportunityDetail } from "@/lib/queries";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (req, ctx: Ctx) => opportunityDetail((await ctx.params).id, asOfFrom(req)));
/** Appends a new stage/value version. */
export const POST = handle(async (req, ctx: Ctx) => setOpportunityStage((await ctx.params).id, await body(req), actorFrom(req)));
