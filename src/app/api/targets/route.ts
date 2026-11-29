import { actorFrom, body, handle } from "@/lib/http";
import { addTargetVersion } from "@/lib/mutations";
import { listTargets } from "@/lib/queries";

export const GET = handle(async () => listTargets());
export const POST = handle(async (req) => addTargetVersion(await body(req), actorFrom(req)));
