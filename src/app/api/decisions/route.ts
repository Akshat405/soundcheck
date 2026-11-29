import { actorFrom, body, handle } from "@/lib/http";
import { recordDecision } from "@/lib/mutations";
import { listDecisions } from "@/lib/queries";

export const GET = handle(async () => listDecisions());
export const POST = handle(async (req) => recordDecision(await body(req), actorFrom(req)));
