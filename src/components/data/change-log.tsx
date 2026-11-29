"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Card, CardHead, Chip, Empty, ErrorNote, Input, Loading, Select, Td, Th } from "@/components/ui";
import { useApi } from "@/lib/client";
import { fmtDateTime, title } from "@/lib/format";
import type { AuditEntry } from "./types";

const ACTION: Record<string, { label: string; tone: "neutral" | "signal" }> = {
  create: { label: "Created", tone: "neutral" },
  update: { label: "Updated", tone: "neutral" },
  delete: { label: "Deleted", tone: "signal" },
  stage: { label: "Stage change", tone: "neutral" },
  qualify: { label: "Qualification", tone: "neutral" },
  log: { label: "Outreach logged", tone: "neutral" },
  target: { label: "Goal version", tone: "neutral" },
  assume: { label: "Assumption", tone: "neutral" },
  decide: { label: "Decision", tone: "neutral" },
  invoice: { label: "Invoice", tone: "neutral" },
  expense: { label: "Expense", tone: "neutral" },
  import: { label: "Import", tone: "signal" },
  reset: { label: "Reset", tone: "signal" },
};

/** Every write made through the product: who, when and what. Newest first. */
export function ChangeLogTab() {
  const { data, error } = useApi<AuditEntry[]>("/api/audit");
  const [q, setQ] = useState("");
  const [who, setWho] = useState("all");
  const [action, setAction] = useState("all");

  const all = data ?? [];
  const people = [...new Set(all.map((a) => a.actor ?? "Unknown"))].sort();
  const actions = [...new Set(all.map((a) => a.action))].sort();
  const needle = q.trim().toLowerCase();
  const rows = all.filter(
    (a) =>
      (who === "all" || (a.actor ?? "Unknown") === who) &&
      (action === "all" || a.action === action) &&
      (!needle || [a.summary, a.actor, a.entity, a.entity_id, a.action].some((x) => x?.toLowerCase().includes(needle))),
  );

  return (
    <Card className="p-6">
      <CardHead title="Change log" hint="Every change made through the product, by a person or by the analyst on a person's confirmation. Latest 200, newest first. Times are when the change was made, in India time." />
      {error ? (
        <ErrorNote error={error} />
      ) : !data ? (
        <Loading label="Loading the change log" />
      ) : data.length === 0 ? (
        <Empty title="No change has been recorded" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-[280px]">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
              <Input aria-label="Search the change log" placeholder="Search what changed" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
            </div>
            <Select aria-label="Who" value={who} onChange={(e) => setWho(e.target.value)} className="!w-auto min-w-[150px]">
              <option value="all">Everyone</option>
              {people.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Select aria-label="Kind of change" value={action} onChange={(e) => setAction(e.target.value)} className="!w-auto min-w-[160px]">
              <option value="all">Every kind of change</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {ACTION[a]?.label ?? title(a)}
                </option>
              ))}
            </Select>
            {rows.length !== data.length && <span className="tnum ml-auto text-[13px] text-mute">{rows.length} of {data.length}</span>}
          </div>
          {rows.length === 0 ? (
            <Empty title="No change matches" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse">
                <thead>
                  <tr>
                    <Th>When</Th>
                    <Th>Who</Th>
                    <Th>Kind</Th>
                    <Th>What changed</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const kind = ACTION[a.action] ?? { label: title(a.action), tone: "neutral" as const };
                    return (
                      <tr key={a.id} title={`${title(a.entity)}${a.entity_id ? ` ${a.entity_id}` : ""}`}>
                        <Td className="tnum whitespace-nowrap !align-top text-ink-soft">{fmtDateTime(a.at)}</Td>
                        <Td className="whitespace-nowrap !align-top font-medium">{a.actor ?? <span className="font-normal text-mute">Unknown</span>}</Td>
                        <Td className="!align-top">
                          <Chip tone={kind.tone}>{kind.label}</Chip>
                        </Td>
                        <Td className="!align-top leading-snug">{a.summary ?? <span className="text-mute">No summary</span>}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
