import { actorFrom, asOfFrom, body, handle } from "@/lib/http";
import { setQualification } from "@/lib/mutations";
import { brandDetail } from "@/lib/queries";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (req, ctx: Ctx) => brandDetail((await ctx.params).id, asOfFrom(req)));
/** Appends a new qualification version. */
export const POST = handle(async (req, ctx: Ctx) => setQualification((await ctx.params).id, await body(req), actorFrom(req)));
