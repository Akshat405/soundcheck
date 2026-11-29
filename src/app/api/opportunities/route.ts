import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { getOpportunities } from "@/lib/metrics";
import { createOpportunity } from "@/lib/mutations";

export const GET = handle(async (req) => getOpportunities(asOfFrom(req)));
export const POST = handle(async (req) => createOpportunity(await body(req), actorFrom(req)));
