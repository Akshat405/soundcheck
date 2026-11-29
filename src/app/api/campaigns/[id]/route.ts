import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { updateCampaign } from "@/lib/mutations";
import { campaignDetail } from "@/lib/queries";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (req, ctx: Ctx) => campaignDetail((await ctx.params).id, asOfFrom(req)));
export const PATCH = handle(async (req, ctx: Ctx) => updateCampaign((await ctx.params).id, await body(req), actorFrom(req)));
