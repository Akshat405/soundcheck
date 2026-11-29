import { runTurn, type StreamEvent } from "@/lib/analyst/run";
import { actorFrom } from "@/lib/http";
import { isDate } from "@/lib/time";

export const maxDuration = 300;

/** Streams one analyst turn as newline-delimited JSON events. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { thread_id?: string | null; message?: string; as_of?: string | null; page?: string };
  const text = (b.message ?? "").trim();
  if (!text) return Response.json({ error: "Message is empty." }, { status: 400 });
  if (text.length > 6000) return Response.json({ error: "Message is too long (6,000 characters max)." }, { status: 400 });
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (e: StreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(e)}\n`));
        } catch {
          open = false;
        }
      };
      try {
        await runTurn({ threadId: b.thread_id ?? null, text, ctx: { asOf: isDate(b.as_of) ? b.as_of : null, page: b.page, actor: actorFrom(req) }, emit });
      } catch (e) {
        emit({ type: "error", message: e instanceof Error ? e.message : String(e) });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
