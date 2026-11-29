"use client";

import { useState } from "react";
import { AssumptionsTab } from "@/components/data/assumptions";
import { ChangeLogTab } from "@/components/data/change-log";
import { SourcesTab } from "@/components/data/sources";
import { SqlConsole } from "@/components/data/sql-console";
import { TargetsTab } from "@/components/data/targets";
import { ErrorNote, Loading, Page, Tabs } from "@/components/ui";
import { useApi } from "@/lib/client";
import { fmtDate } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";

type Tab = "sources" | "assumptions" | "targets" | "log" | "sql";

const TABS: { value: Tab; label: string }[] = [
  { value: "sources", label: "Sources" },
  { value: "assumptions", label: "Assumptions" },
  { value: "targets", label: "Targets" },
  { value: "log", label: "Change log" },
  { value: "sql", label: "SQL" },
];

export default function Data() {
  const { data: s, error } = useApi<Snapshot>("/api/snapshot", { asOf: true });
  const [tab, setTab] = useState<Tab>("sources");
  if (error) return <Page title="Data"><ErrorNote error={error} /></Page>;
  if (!s) return <Page title="Data"><Loading label="Reading the workbook" /></Page>;

  return (
    <Page title="Data" lede={`${s.meta.source_label.replace(/^(Original|Imported) workbook: /, "")}, records through ${fmtDate(s.meta.data_through)}.`}>
      <div className="mb-6">
        <Tabs value={tab} onChange={setTab} options={TABS} />
      </div>
      {tab === "sources" && <SourcesTab snap={s} />}
      {tab === "assumptions" && <AssumptionsTab />}
      {tab === "targets" && <TargetsTab clock={s.meta.clock} />}
      {tab === "log" && <ChangeLogTab />}
      {tab === "sql" && <SqlConsole />}
    </Page>
  );
}
