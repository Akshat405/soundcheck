import { runReadOnly } from "@/lib/sqlguard";

export const maxDuration = 30;

/** Read-only SQL console (also what the analyst's query tool runs). */
export async function POST(req: Request) {
  try {
    const { sql } = (await req.json()) as { sql?: string };
    if (typeof sql !== "string") return Response.json({ error: "Body must be { sql: string }." }, { status: 400 });
    return Response.json(await runReadOnly(sql));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
