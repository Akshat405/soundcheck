import { getDb } from "@/lib/bootstrap";
import { handle, HttpError } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  const db = await getDb();
  const t = (await db.query("select id, title, updated_at from chat_threads where id = $1", [id])).rows[0];
  if (!t) throw new HttpError(404, "Conversation not found.");
  const m = await db.query<{ id: number; role: string; display: unknown; created_at: string }>("select id, role, display, created_at from chat_messages where thread_id = $1 order by id", [id]);
  return { thread: t, messages: m.rows.map((r) => ({ ...r, display: typeof r.display === "string" ? JSON.parse(r.display) : r.display })) };
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  const db = await getDb();
  await db.query("delete from chat_messages where thread_id = $1", [id]);
  await db.query("delete from chat_threads where id = $1", [id]);
  return { ok: true };
});
