import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { getCampaigns } from "@/lib/metrics";
import { createCampaign } from "@/lib/mutations";

export const GET = handle(async (req) => getCampaigns(asOfFrom(req)));
export const POST = handle(async (req) => createCampaign(await body(req), actorFrom(req)));
