"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, Card, CardHead, Chip, Empty, ErrorNote, Field, Input, Loading, Note, Prov, Td, Th } from "@/components/ui";
import { act, api, useApi } from "@/lib/client";
import { fmtDate, fmtDateTime, inrFull, num } from "@/lib/format";
import type { PlanTargetVersion, TargetVersion } from "./types";

/** The version in force on a day is the latest one that took effect on or before it. */
function inForce<T extends { effective_at: string }>(rows: T[], clock: string): T | null {
  return rows.filter((r) => r.effective_at.slice(0, 10) <= clock).sort((a, b) => a.effective_at.localeCompare(b.effective_at)).pop() ?? null;
}

const optionalInt = (s: string): number | null | "bad" => {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : "bad";
};

function AddVersion({ clock, current }: { clock: string; current: TargetVersion | null }) {
  const [qualified, setQualified] = useState(current?.qualified_brands_goal != null ? String(current.qualified_brands_goal) : "");
  const [signed, setSigned] = useState(current?.confirmed_partnerships_goal != null ? String(current.confirmed_partnerships_goal) : "");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [cash, setCash] = useState("");
  const [from, setFrom] = useState(clock);
  const [saving, setSaving] = useState(false);

  const q = optionalInt(qualified);
  const sg = optionalInt(signed);
  const v = optionalInt(value);
  const c = optionalInt(cash);
  const ok = typeof q === "number" && typeof sg === "number" && v !== "bad" && c !== "bad" && name.trim().length >= 2 && from !== "";

  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    // Sent as a day, not a timestamp: the server then places the version after anything already recorded for that day.
    const body: Record<string, unknown> = { qualified_brands_goal: q, confirmed_partnerships_goal: sg, target_version: name.trim(), as_of: from };
    if (v != null) body.signed_value_goal_inr = v;
    if (c != null) body.cash_collected_goal_inr = c;
    const done = await act(() => api("/api/targets", { body }), `Goals set from ${fmtDate(from)}.`);
    setSaving(false);
    if (done) {
      setName("");
      setValue("");
      setCash("");
    }
  };

  return (
    <Card tone="mist" className="col-span-12 p-6 xl:col-span-5">
      <CardHead title="Add a goal version" hint="A new version takes over from its effective date. Earlier dates keep the goal they had. Leave both rupee goals blank to keep the ones in force; if you fill one, fill both." />
      <form
        className="grid grid-cols-2 gap-x-4 gap-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name" className="col-span-2">
          <Input value={name} maxLength={120} placeholder="Post-midterm revision" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Qualified brands" hint={q === "bad" ? "A whole number, 0 or more." : undefined}>
          <Input type="number" inputMode="numeric" min={0} step={1} value={qualified} onChange={(e) => setQualified(e.target.value)} className="tnum" />
        </Field>
        <Field label="Signed partnerships" hint={sg === "bad" ? "A whole number, 0 or more." : undefined}>
          <Input type="number" inputMode="numeric" min={0} step={1} value={signed} onChange={(e) => setSigned(e.target.value)} className="tnum" />
        </Field>
        <Field label="Signed value (₹), optional" hint={v === "bad" ? "A whole number of rupees." : typeof v === "number" ? inrFull(v) : undefined}>
          <Input type="number" inputMode="numeric" min={0} step={1000} value={value} onChange={(e) => setValue(e.target.value)} className="tnum" />
        </Field>
        <Field label="Cash collected (₹), optional" hint={c === "bad" ? "A whole number of rupees." : typeof c === "number" ? inrFull(c) : undefined}>
          <Input type="number" inputMode="numeric" min={0} step={1000} value={cash} onChange={(e) => setCash(e.target.value)} className="tnum" />
        </Field>
        <Field label="Effective from" hint="Earlier dates keep their earlier goal.">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <div className="flex items-end">
          <Button type="submit" variant="ink" className="w-full" disabled={!ok || saving}>
            <Plus size={16} /> {saving ? "Saving" : "Add version"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Dated goal versions: count goals from the workbook (and any added here), value and cash goals from the app. */
export function TargetsTab({ clock }: { clock: string }) {
  const { data, error } = useApi<{ targets: TargetVersion[]; plan_targets: PlanTargetVersion[] }>("/api/targets");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading label="Loading goals" />;
  const current = inForce(data.targets, clock);
  const currentPlan = inForce(data.plan_targets, clock);

  return (
    <div className="grid grid-cols-12 items-start gap-6">
      <div className="col-span-12 space-y-6 xl:col-span-7">
        <Card className="p-6">
          <CardHead title="Count goals" hint="Qualified brands and signed partnerships, as dated versions. The workbook supplies the first ones; versions added here are marked Entered." />
          {data.targets.length === 0 ? (
            <Empty title="No goal version" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] border-collapse">
                <thead>
                  <tr>
                    <Th>Effective from</Th>
                    <Th>Version</Th>
                    <Th right>Qualified</Th>
                    <Th right>Signed</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.targets.map((t, i) => (
                    <tr key={`${t.effective_at}-${i}`} className={t === current ? "bg-mist/50" : undefined}>
                      <Td className="tnum whitespace-nowrap">{fmtDateTime(t.effective_at)}</Td>
                      <Td>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{t.target_version ?? "Unnamed"}</span>
                          <Prov kind={t.origin === "source" ? "source" : "app"} />
                          {t === current && <Chip tone="ink">In force</Chip>}
                        </div>
                      </Td>
                      <Td right className="font-semibold">
                        {t.qualified_brands_goal != null ? num(t.qualified_brands_goal) : "n/a"}
                      </Td>
                      <Td right className="font-semibold">
                        {t.confirmed_partnerships_goal != null ? num(t.confirmed_partnerships_goal) : "n/a"}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!current && data.targets.length > 0 && <Note className="mt-3">No version had taken effect by {fmtDate(clock)}.</Note>}
        </Card>

        <Card className="p-6">
          <CardHead title="Value and cash goals" hint="The workbook only has count goals. These rupee goals exist in the app alone; hover a row for how it was derived. Versions are never edited or deleted: to correct one, add a new version for the same day." right={<Prov kind="app" />} />
          {data.plan_targets.length === 0 ? (
            <Empty title="No value or cash goal" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] border-collapse">
                <thead>
                  <tr>
                    <Th>Effective from</Th>
                    <Th right>Signed value</Th>
                    <Th right>Cash collected</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.plan_targets.map((t, i) => (
                    <tr key={`${t.effective_at}-${i}`} title={t.target_version ?? undefined} className={t === currentPlan ? "bg-mist/50" : undefined}>
                      <Td className="tnum whitespace-nowrap">
                        <span className="mr-2">{fmtDateTime(t.effective_at)}</span>
                        {t === currentPlan && <Chip tone="ink">In force</Chip>}
                      </Td>
                      <Td right>{t.signed_value_goal_inr != null ? inrFull(t.signed_value_goal_inr) : <span className="text-mute">Not set</span>}</Td>
                      <Td right>{t.cash_collected_goal_inr != null ? inrFull(t.cash_collected_goal_inr) : <span className="text-mute">Not set</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <AddVersion key={current?.effective_at ?? "none"} clock={clock} current={current} />
    </div>
  );
}
