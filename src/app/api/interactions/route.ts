import { actorFrom, body, handle } from "@/lib/http";
import { addInteraction } from "@/lib/mutations";

export const POST = handle(async (req) => addInteraction(await body(req), actorFrom(req)));
