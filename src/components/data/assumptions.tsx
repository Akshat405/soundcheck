"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button, Card, CardHead, Empty, ErrorNote, Loading, Modal, Tabs } from "@/components/ui";
import { act, api, useApi } from "@/lib/client";
import { title } from "@/lib/format";
import { AssumptionField, formatAssumption, isChanged } from "./assumption-field";
import type { Assumption } from "./types";

/** Display order, names and where each group is used. Unknown groups are listed after these. */
const GROUPS: { key: string; tab: string; title: string; hint: string }[] = [
  { key: "rules", tab: "Rules", title: "Scale, change or stop rules", hint: "The thresholds behind each campaign verdict and the stalled-deal flag." },
  { key: "effort", tab: "Effort", title: "Effort per activity", hint: "Minutes per touch. The workbook records no time, so team hours are activity counts multiplied by these." },
  { key: "cash", tab: "Payment terms", title: "Payment terms", hint: "When signed cash is assumed to arrive. Also editable on the Collections page." },
  { key: "plan", tab: "Plan", title: "Next-edition plan: shared inputs", hint: "Budget, hours, inventory and timing that both plan scenarios work within." },
  { key: "plan_base", tab: "Base", title: "Plan: base scenario", hint: "Inputs for the Base case on the Plan page." },
  { key: "plan_stretch", tab: "Stretch", title: "Plan: stretch scenario", hint: "Inputs for the Stretch case on the Plan page." },
];

type Reset = { group: string | null; title: string; rows: Assumption[] };

/** Every model input that is not a sourced fact, one group at a time. Percentages are stored as ratios and edited as percentages. */
export function AssumptionsTab() {
  const { data, error } = useApi<Assumption[]>("/api/assumptions");
  const [picked, setPicked] = useState<string | null>(null);
  const [reset, setReset] = useState<Reset | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading label="Loading assumptions" />;
  if (data.length === 0) return <Empty title="No assumptions" />;

  const known = new Set(GROUPS.map((g) => g.key));
  const extra = [...new Set(data.map((a) => a.grp))].filter((g) => !known.has(g)).map((g) => ({ key: g, tab: title(g), title: title(g), hint: "" }));
  const groups = [...GROUPS, ...extra].map((g) => ({ ...g, rows: data.filter((a) => a.grp === g.key) })).filter((g) => g.rows.length > 0);
  const group = groups.find((g) => g.key === picked) ?? groups[0];
  const changedHere = group.rows.filter(isChanged);
  const changedAll = data.filter(isChanged);

  const run = async () => {
    if (!reset) return;
    setBusy(true);
    const ok = await act(() => api("/api/assumptions", { body: reset.group ? { group: reset.group } : {} }), reset.group ? `${reset.title}: back to defaults.` : "Every assumption is back to its default.");
    setBusy(false);
    if (ok) setReset(null);
  };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {/* The count beside a group is how many of its values differ from the default. */}
        <Tabs value={group.key} onChange={setPicked} options={groups.map((g) => ({ value: g.key, label: g.tab, count: g.rows.filter(isChanged).length || undefined }))} />
        <Button size="sm" variant="ghost" disabled={changedAll.length === 0} title={changedAll.length === 0 ? "Every assumption is at its default" : `${changedAll.length} changed from default`} onClick={() => setReset({ group: null, title: "All assumptions", rows: changedAll })}>
          <RotateCcw size={14} /> Reset all
        </Button>
      </div>

      <Card className="p-6">
        <CardHead
          title={group.title}
          hint={group.hint || undefined}
          right={
            <Button size="sm" variant="ghost" disabled={changedHere.length === 0} title={changedHere.length === 0 ? "Every value in this group is at its default" : undefined} onClick={() => setReset({ group: group.key, title: group.title, rows: changedHere })}>
              <RotateCcw size={14} /> Reset group
            </Button>
          }
        />
        <div className="grid grid-cols-1 gap-x-16 xl:grid-cols-2">
          {group.rows.map((a) => (
            <div key={a.key} className="border-t border-line py-5">
              <AssumptionField a={a} />
            </div>
          ))}
        </div>
      </Card>

      {reset && (
        <Modal
          open
          onClose={() => setReset(null)}
          title={reset.group ? `Reset "${reset.title}"?` : "Reset every assumption?"}
          footer={
            <>
              <Button variant="ghost" onClick={() => setReset(null)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={busy} onClick={run}>
                {busy ? "Resetting" : `Reset ${reset.rows.length} ${reset.rows.length === 1 ? "value" : "values"}`}
              </Button>
            </>
          }
        >
          <p className="text-[14.5px] leading-snug text-ink-soft">
            {reset.rows.length === 1 ? "This value goes" : `These ${reset.rows.length} values go`} back to the default, and every figure that uses them is recalculated. The current settings are kept only in the change log.
          </p>
          <ul className="scroll-thin mt-3 max-h-[320px] divide-y divide-line overflow-y-auto rounded-2xl bg-wash px-4">
            {reset.rows.map((a) => (
              <li key={a.key} className="flex items-baseline justify-between gap-4 py-2 text-[13.5px]">
                <span className="min-w-0">{a.label}</span>
                <span className="tnum shrink-0 whitespace-nowrap">
                  <span className="font-semibold">{formatAssumption(a, Number(a.value))}</span>
                  <span className="text-mute"> back to </span>
                  {formatAssumption(a, Number(a.default_value))}
                </span>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
