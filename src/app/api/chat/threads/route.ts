import { getDb } from "@/lib/bootstrap";
import { handle } from "@/lib/http";

export const GET = handle(async () => {
  const db = await getDb();
  return (await db.query("select t.id, t.title, t.updated_at, (select count(*) from chat_messages m where m.thread_id = t.id)::int as messages from chat_threads t order by t.updated_at desc limit 50")).rows;
});
