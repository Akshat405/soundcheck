"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, RotateCcw, Trash2, Upload } from "lucide-react";
import { Button, Card, CardHead, Chip, ErrorNote, Field, Input, Loading, Modal, Td, Th } from "@/components/ui";
import { act, api, useActor } from "@/lib/client";
import { num } from "@/lib/format";
import type { DataOverview, ParseReport } from "./types";

const rowsIn = (o: DataOverview | undefined, table: string) => o?.tables.find((t) => t.table === table)?.rows ?? 0;
/** Records the team entered in the app that live inside the source tables (stage changes, logged outreach, new brands...). */
const appRowsInSource = (o: DataOverview | undefined) => (o?.tables ?? []).reduce((a, t) => a + t.app_rows, 0);
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

/** What replacing the source tables removes and keeps. Shared by "import" and "restore the original". */
function ReplaceEffects({ overview }: { overview: DataOverview | undefined }) {
  const edits = appRowsInSource(overview);
  return (
    <div className="space-y-3 text-[14px] leading-snug">
      <div className="rounded-2xl bg-signal-soft px-4 py-3">
        <div className="font-semibold text-signal">Replaced</div>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-ink">
          <li>Every source table: brands, contacts, campaigns, outreach, qualification history, deals and their history, activations, the workbook's count goals and its notes.</li>
          <li>
            {edits > 0 ? (
              <>
                <b>{plural(edits, "record", "records")}</b> the team entered here that live in those tables: stage and qualification changes, logged outreach, and any brands, deals, campaigns or count goals added in the app.
              </>
            ) : (
              <>Pipeline changes entered in the app live in those tables too. There are none at the moment.</>
            )}
          </li>
          <li>Team members added in the app. The team list is rebuilt from the names in the workbook.</li>
        </ul>
      </div>
      <div className="rounded-2xl bg-wash px-4 py-3">
        <div className="font-semibold">Kept</div>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-soft">
          <li>
            {plural(rowsIn(overview, "tasks"), "task", "tasks")}, {plural(rowsIn(overview, "invoices"), "invoice", "invoices")}, {plural(rowsIn(overview, "expenses"), "expense", "expenses")} and {plural(rowsIn(overview, "decisions"), "decision", "decisions")}.
          </li>
          <li>Assumptions, value and cash goals, the bets, the analyst's conversations and the change log.</li>
          <li>Each campaign's status, budget, weekly hours and notes, where the campaign ID still exists.</li>
        </ul>
      </div>
      <p className="text-[13px] text-mute">Tasks and invoices point at brands and deals by ID. They stay correct only if the workbook being loaded uses the same IDs.</p>
    </div>
  );
}

function Report({ report }: { report: ParseReport }) {
  return (
    <div className="mt-4">
      <div className="overflow-x-auto rounded-2xl border border-line px-1">
        <table className="w-full min-w-[560px] border-collapse">
          <thead>
            <tr>
              <Th>Table</Th>
              <Th>Sheet found</Th>
              <Th right>Rows</Th>
              <Th right>Repeated IDs</Th>
              <Th>Missing columns</Th>
            </tr>
          </thead>
          <tbody>
            {report.tables.map((t) => (
              <tr key={t.table}>
                <Td className="font-mono !text-[13px]">{t.table}</Td>
                <Td>{t.sheet ?? <span className="font-medium text-signal">Not found</span>}</Td>
                <Td right>{num(t.rows)}</Td>
                <Td right className={t.duplicateIds > 0 ? "font-semibold text-amber" : "text-mute"}>
                  {t.duplicateIds > 0 ? num(t.duplicateIds) : "None"}
                </Td>
                <Td className={t.missingColumns.length ? "font-medium text-signal" : "text-mute"}>{t.missingColumns.length ? t.missingColumns.join(", ") : "None"}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.errors.length > 0 && (
        <div className="mt-3 rounded-xl bg-signal-soft px-4 py-3 text-[14px] text-signal">
          <div className="font-semibold">This file cannot be loaded</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {report.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {report.warnings.length > 0 && (
        <div className="mt-3 rounded-xl bg-amber-soft px-4 py-3 text-[14px] text-amber">
          <div className="font-semibold">Worth knowing</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Choose an .xlsx, validate it without loading (dry run), read the parse report, then confirm. */
export function ImportCard({ overview }: { overview: DataOverview | undefined }) {
  const input = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<ParseReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);

  const clear = () => {
    setFile(null);
    setReport(null);
    setError(null);
    if (input.current) input.current.value = "";
  };

  // The dry run changes nothing, so it is a plain request: no need to refresh every view afterwards.
  const check = async (f: File) => {
    setFile(f);
    setReport(null);
    setError(null);
    setChecking(true);
    try {
      const form = new FormData();
      form.append("file", f);
      form.append("dry_run", "1");
      const r = await fetch("/api/admin/import", { method: "POST", body: form });
      const j = (await r.json().catch(() => null)) as { report?: ParseReport; error?: string } | null;
      if (j?.report) setReport(j.report);
      else setError(j?.error ?? `The check failed (HTTP ${r.status}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setChecking(false);
  };

  const load = async () => {
    if (!file) return;
    setLoading(true);
    const form = new FormData();
    form.append("file", file);
    const ok = await act(() => api("/api/admin/import", { form }), `Source tables replaced from ${file.name}.`);
    setLoading(false);
    if (ok) {
      setConfirming(false);
      clear();
    }
  };

  const loadable = report != null && report.errors.length === 0;
  const totalRows = report?.tables.reduce((a, t) => a + t.rows, 0) ?? 0;

  return (
    <Card className="col-span-12 p-6 xl:col-span-7">
      <CardHead title="Import a workbook" hint="The file is checked first as a dry run. Nothing changes until you confirm, and the confirmation lists exactly what is replaced." />
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        aria-label="Workbook file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) check(f);
        }}
      />
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-fog p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist text-deep">
          <FileSpreadsheet size={18} />
        </div>
        <div className="min-w-0 flex-1">
          {file ? (
            <>
              <div className="truncate text-[14.5px] font-medium">{file.name}</div>
              <div className="tnum text-[12.5px] text-mute">{(file.size / 1024).toFixed(0)} KB{report ? ` · ${num(totalRows)} rows read across ${report.tables.filter((t) => t.sheet).length} sheets` : ""}</div>
            </>
          ) : (
            <>
              <div className="text-[14.5px] font-medium">No file chosen</div>
              <div className="text-[12.5px] text-mute">.xlsx, same sheets as the original, up to 15 MB.</div>
            </>
          )}
        </div>
        <Button onClick={() => input.current?.click()} disabled={checking || loading}>
          <Upload size={15} /> {file ? "Choose another" : "Choose .xlsx"}
        </Button>
        {file && (
          <Button variant="ghost" onClick={clear} disabled={checking || loading}>
            Clear
          </Button>
        )}
      </div>

      {checking && <Loading label={`Checking ${file?.name ?? "the file"}. Nothing is being loaded.`} />}
      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}
      {report && <Report report={report} />}
      {report && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13.5px] text-ink-soft">
            <Chip tone={loadable ? "go" : "signal"}>{loadable ? "Check passed" : "Check failed"}</Chip>
            {loadable ? "Dry run only. Nothing has changed yet." : "Fix the workbook and choose it again."}
          </div>
          <Button variant="primary" disabled={!loadable} onClick={() => setConfirming(true)}>
            Load this workbook
          </Button>
        </div>
      )}

      {confirming && file && (
        <Modal
          open
          wide
          onClose={() => setConfirming(false)}
          title="Replace the source data?"
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={loading} onClick={load}>
                {loading ? "Loading the workbook" : "Replace the source data"}
              </Button>
            </>
          }
        >
          <p className="mb-3 text-[14.5px] leading-snug">
            <b>{file.name}</b> becomes the source: {num(totalRows)} rows across {report?.tables.filter((t) => t.sheet).length ?? 0} sheets. Every figure in the product is recalculated from it.
          </p>
          <ReplaceEffects overview={overview} />
        </Modal>
      )}
    </Card>
  );
}

/** Two ways back: restore the original workbook, or wipe everything. Each says exactly what it removes. */
export function ResetCard({ overview }: { overview: DataOverview | undefined }) {
  const { actor } = useActor();
  const [mode, setMode] = useState<"source" | "factory" | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => {
    setMode(null);
    setTyped("");
  };
  const run = async () => {
    if (!mode) return;
    setBusy(true);
    const ok = await act(() => api("/api/admin/reset", { body: { mode, actor: actor.name } }), mode === "factory" ? "Everything was reset to the original state." : "The original workbook was restored.");
    setBusy(false);
    if (ok) close();
  };
  const edits = appRowsInSource(overview);
  const original = overview?.source_label.startsWith("Original workbook") ?? false;

  return (
    <Card className="col-span-12 p-6 xl:col-span-5">
      <CardHead title="Restore or reset" hint="Neither can be undone. Each asks for confirmation and lists what it removes first." />
      <div className="divide-y divide-line">
        <div className="flex items-center justify-between gap-4 pb-4">
          <p className="text-[13.5px] leading-snug text-ink-soft">
            Put the original workbook back. Tasks and ledgers stay.{original && edits === 0 ? " It is already loaded and untouched." : ""}
          </p>
          <Button className="shrink-0" onClick={() => setMode("source")}>
            <RotateCcw size={15} /> Restore
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 pt-4">
          <p className="text-[13.5px] leading-snug text-ink-soft">Wipe everything, including what the team has entered.</p>
          <Button variant="danger" className="shrink-0 border border-signal/40" onClick={() => setMode("factory")}>
            <Trash2 size={15} /> Factory reset
          </Button>
        </div>
      </div>

      {mode === "source" && (
        <Modal
          open
          wide
          onClose={close}
          title="Restore the original workbook?"
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" disabled={busy} onClick={run}>
                {busy ? "Restoring" : "Restore the original"}
              </Button>
            </>
          }
        >
          <p className="mb-3 text-[14.5px] leading-snug">
            The source tables go back to <b>Sponsor Dataset.xlsx</b> as first supplied{overview && !original ? `, replacing "${overview.source_label.replace(/^Imported workbook: /, "")}"` : ""}.
          </p>
          <ReplaceEffects overview={overview} />
        </Modal>
      )}

      {mode === "factory" && (
        <Modal
          open
          wide
          onClose={close}
          title="Factory reset?"
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" disabled={busy || typed.trim().toUpperCase() !== "RESET"} onClick={run}>
                <Trash2 size={15} /> {busy ? "Resetting" : "Erase everything"}
              </Button>
            </>
          }
        >
          <div className="rounded-2xl bg-signal-soft px-4 py-3 text-[14px] leading-snug">
            <div className="font-semibold text-signal">Erased for everyone</div>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                <b>{plural(rowsIn(overview, "tasks"), "task", "tasks")}</b>, <b>{plural(rowsIn(overview, "invoices"), "invoice", "invoices")}</b> with every receipt recorded on them, <b>{plural(rowsIn(overview, "expenses"), "expense", "expenses")}</b> and <b>{plural(rowsIn(overview, "decisions"), "decision", "decisions")}</b>.
              </li>
              <li>
                Every pipeline change made in the app{edits > 0 ? ` (${plural(edits, "record", "records")})` : ""}: stage and qualification changes, logged outreach, added brands, deals and campaigns.
              </li>
              <li>Every edited assumption, every goal version added here, and changes to the bets and to campaign status, budget and hours. All return to their starting values.</li>
              <li>
                All of the analyst's conversations, and the change log itself ({plural(rowsIn(overview, "audit_log"), "entry", "entries")}). No record of this reset is kept.
              </li>
              <li>Any imported workbook. The original is loaded again.</li>
            </ul>
          </div>
          <p className="mt-3 text-[14px] leading-snug text-ink-soft">What comes back: the original workbook, the default assumptions and goals, and the demo tasks and demo expenses the product starts with.</p>
          <Field label='Type RESET to confirm' className="mt-4 max-w-[240px]">
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="RESET" autoComplete="off" />
          </Field>
        </Modal>
      )}
    </Card>
  );
}
