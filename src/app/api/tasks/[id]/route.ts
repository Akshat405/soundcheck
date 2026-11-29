import { actorFrom, body, handle } from "@/lib/http";
import { deleteTask, updateTask } from "@/lib/mutations";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req, ctx: Ctx) => updateTask(Number((await ctx.params).id), await body(req), actorFrom(req)));
export const DELETE = handle(async (req, ctx: Ctx) => deleteTask(Number((await ctx.params).id), actorFrom(req)));
