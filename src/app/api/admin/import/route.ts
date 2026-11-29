import { importSource } from "@/lib/bootstrap";
import { logAudit } from "@/lib/audit";
import { actorFrom, bad, handle } from "@/lib/http";
import { parseSponsorWorkbook } from "@/lib/workbook";

export const maxDuration = 60;

/** Replace the source tables with an uploaded workbook (same sheets as the original). */
export const POST = handle(async (req) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw bad("Attach the workbook as form field \"file\".");
  if (file.size > 15 * 1024 * 1024) throw bad("Workbook is larger than 15 MB.");
  const { data, report } = await parseSponsorWorkbook(new Uint8Array(await file.arrayBuffer()));
  if (report.errors.length) return Response.json({ error: report.errors.join(" "), report }, { status: 400 });
  if (form.get("dry_run") === "1") return { ok: true, dry_run: true, report };
  await importSource(data, `Imported workbook: ${file.name}`);
  await logAudit({ actor: actorFrom(req), action: "import", entity: "source", summary: `Source tables replaced from ${file.name}`, detail: report });
  return { ok: true, report };
});
