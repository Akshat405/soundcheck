import { factoryReset, resetSourceToOriginal } from "@/lib/bootstrap";
import { logAudit } from "@/lib/audit";

export const maxDuration = 60;

/** Restore the original workbook. mode "source" keeps tasks, ledger and chat; "factory" wipes everything. */
export async function POST(req: Request) {
  const { mode, actor } = (await req.json().catch(() => ({}))) as { mode?: string; actor?: string };
  try {
    if (mode === "factory") {
      await factoryReset();
    } else {
      await resetSourceToOriginal();
      await logAudit({ actor, action: "reset", entity: "source", summary: "Source tables restored from the original workbook" });
    }
    return Response.json({ ok: true, mode: mode === "factory" ? "factory" : "source" });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
