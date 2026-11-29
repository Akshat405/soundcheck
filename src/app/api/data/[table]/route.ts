import { handle } from "@/lib/http";
import { browse } from "@/lib/queries";

type Ctx = { params: Promise<{ table: string }> };
export const GET = handle(async (_req, ctx: Ctx) => browse((await ctx.params).table));
