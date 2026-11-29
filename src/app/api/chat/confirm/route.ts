import { getDb } from "@/lib/bootstrap";
import type { AssistantDisplay } from "@/lib/analyst/run";
import { executeItem } from "@/lib/analyst/tools";
import { actorFrom, bad, body, handle, HttpError } from "@/lib/http";
import { isDate, nowIST } from "@/lib/time";

/**
 * The user's decision on one proposed item. "confirm" carries the change out
 * through the same write path as the rest of the product; "dismiss" just
 * records that it was declined. Either way the analyst is told on its next turn.
 */
export const POST = handle(async (req) => {
  const b = await body(req);
  const messageId = Number(b.message_id);
  const index = Number(b.index);
  const action = b.action === "dismiss" ? "dismiss" : "confirm";
  const db = await getDb();
  const row = (await db.query<{ thread_id: string; display: AssistantDisplay | string }>("select thread_id, display from chat_messages where id = $1 and role = 'assistant'", [messageId])).rows[0];
  if (!row) throw new HttpError(404, "That proposal no longer exists.");
  const display: AssistantDisplay = typeof row.display === "string" ? JSON.parse(row.display) : row.display;
  const proposal = display.proposals.find((p) => p.id === b.proposal_id);
  const item = proposal?.items[index];
  if (!proposal || !item) throw bad("Proposal item not found.");
  if (item.status !== "pending") throw bad(`This item was already ${item.status}.`);

  let note: string;
  if (action === "confirm") {
    const edits = (b.edits && typeof b.edits === "object" ? b.edits : {}) as Record<string, unknown>;
    note = await executeItem(item, edits, actorFrom(req), isDate(b.as_of) ? b.as_of : null);
    Object.assign(item, edits, { status: "confirmed", result: note });
    note = `CONFIRMED by ${actorFrom(req)}: ${note}`;
  } else {
    item.status = "dismissed";
    const what = item.type === "task" ? `task "${item.title}"` : `${item.type.replace(/_/g, " ")} change`;
    note = `DISMISSED by ${actorFrom(req)}: proposed ${what} was not carried out`;
  }
  await db.query("update chat_messages set display = $2::text::jsonb where id = $1", [messageId, JSON.stringify(display)]);
  await db.query("update chat_threads set notes = notes || $2::text::jsonb, updated_at = $3 where id = $1", [row.thread_id, JSON.stringify([note]), nowIST()]);
  return { ok: true, item, proposal };
});
