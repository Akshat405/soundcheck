"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Card, Chip, Disclosure, Empty, Input, QUAL_TONE, Select, Td } from "@/components/ui";
import { fmtDate, inr, title } from "@/lib/format";
import { CHANNELS, QUAL_STATUSES, SortTh, channelLabel, nextSort, sortRows, type BrandRow, type SortState } from "./shared";

type Key = "name" | "owner" | "first" | "qual" | "value";

const GET: Record<Key, (b: BrandRow) => number | string | null> = {
  name: (b) => b.brand_name.toLowerCase(),
  owner: (b) => (b.owner_name ?? "").toLowerCase(),
  first: (b) => (b.first_touch_campaign ?? "").toLowerCase(),
  qual: (b) => QUAL_STATUSES.indexOf(b.qualification_status ?? ""),
  value: (b) => b.confirmed_value_inr,
};

const PAGE = 25;
const NONE = "none";

/** What the row no longer shows as columns, kept one hover away. */
function progress(b: BrandRow): string {
  if (b.attempts === 0) return "Not contacted yet";
  const parts = [`${b.attempts} ${b.attempts === 1 ? "attempt" : "attempts"}`, b.meeting_held ? "meeting held" : b.replied ? "replied" : "no reply"];
  if (b.opportunities > 0) parts.push(`${b.opportunities} ${b.opportunities === 1 ? "opportunity" : "opportunities"}`);
  return parts.join(", ");
}

export function BrandsTable({ brands, clock, onOpen }: { brands: BrandRow[]; clock: string; onOpen: (id: string) => void }) {
  const [f, setF] = useState({ q: "", qual: "", industry: "", owner: "", channel: "" });
  const [sort, setSort] = useState<SortState<Key>>({ key: "name", dir: "asc" });
  const [page, setPage] = useState(0);
  const set = (patch: Partial<typeof f>) => {
    setF((cur) => ({ ...cur, ...patch }));
    setPage(0);
  };
  const by = (k: Key) => {
    setSort((s) => nextSort(s, k, k === "value" ? "desc" : "asc"));
    setPage(0);
  };

  const options = useMemo(() => {
    const owners = new Map<string, string>();
    for (const b of brands) if (b.owner_id) owners.set(b.owner_id, b.owner_name ?? b.owner_id);
    return {
      industry: [...new Set(brands.map((b) => b.industry).filter((x): x is string => !!x))].sort(),
      owner: [...owners.entries()].sort((a, b) => a[1].localeCompare(b[1])),
      untouched: brands.some((b) => !b.first_touch_channel),
    };
  }, [brands]);

  const rows = useMemo(() => {
    const term = f.q.trim().toLowerCase();
    const found = brands.filter(
      (b) =>
        (!term || b.brand_name.toLowerCase().includes(term)) &&
        (!f.qual || (b.qualification_status ?? NONE) === f.qual) &&
        (!f.industry || b.industry === f.industry) &&
        (!f.owner || b.owner_id === f.owner) &&
        (!f.channel || (b.first_touch_channel ?? NONE) === f.channel),
    );
    return sortRows(found, sort, GET);
  }, [brands, f, sort]);

  const filtered = Object.values(f).some(Boolean);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const p = Math.min(page, pages - 1);
  const visible = rows.slice(p * PAGE, p * PAGE + PAGE);
  const h = { sort, onSort: by };

  if (brands.length === 0) {
    return <Empty title="No brand on this date">Nothing was on the list by {fmtDate(clock)}.</Empty>;
  }

  return (
    <Card className="overflow-hidden">
      <div className="px-7 pb-5 pt-7">
        <div className="flex flex-wrap items-center gap-3">
          <Input type="search" aria-label="Find a brand" className="!w-[240px]" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Find a brand" />
          <Select aria-label="Status" className="!w-[170px]" value={f.qual} onChange={(e) => set({ qual: e.target.value })}>
            <option value="">Any status</option>
            {QUAL_STATUSES.map((q) => (
              <option key={q} value={q}>
                {title(q)}
              </option>
            ))}
          </Select>
          {filtered && (
            <Button variant="ghost" onClick={() => set({ q: "", qual: "", industry: "", owner: "", channel: "" })}>
              Clear
            </Button>
          )}
          <span className="tnum ml-auto text-[13.5px] text-mute">{filtered ? `${rows.length} of ${brands.length}` : `${brands.length} brands`}</span>
        </div>
        <Disclosure label="More filters" className="mt-3">
          <div className="flex flex-wrap items-center gap-3">
            <Select aria-label="Industry" className="!w-[200px]" value={f.industry} onChange={(e) => set({ industry: e.target.value })}>
              <option value="">Any industry</option>
              {options.industry.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
            <Select aria-label="Owner" className="!w-[170px]" value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
              <option value="">Any owner</option>
              {options.owner.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
            <Select aria-label="First-touch channel" className="!w-[210px]" value={f.channel} onChange={(e) => set({ channel: e.target.value })}>
              <option value="">Any first-touch channel</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {channelLabel(c)}
                </option>
              ))}
              {options.untouched && <option value={NONE}>Not contacted yet</option>}
            </Select>
          </div>
        </Disclosure>
      </div>

      {rows.length === 0 ? (
        <div className="px-7 pb-7">
          <Empty title="No brand matches these filters" />
        </div>
      ) : (
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0">
            <thead>
              <tr>
                <SortTh k="name" {...h} className="pl-7">Brand</SortTh>
                <SortTh k="owner" {...h}>Owner</SortTh>
                <SortTh k="first" {...h} hint="The campaign of the brand's earliest attempt.">First touch</SortTh>
                <SortTh k="qual" {...h} hint="The latest qualification version on the selected date.">Status</SortTh>
                <SortTh k="value" {...h} right className="pr-7" hint="Confirmed value of signed deals. A reported amount, not cash received.">Signed value</SortTh>
              </tr>
            </thead>
            <tbody>
              {visible.map((b) => (
                <tr key={b.brand_id} onClick={() => onOpen(b.brand_id)} title={progress(b)} className="group cursor-pointer transition-colors hover:bg-wash">
                  <Td className="py-3 pl-7">
                    <button type="button" className="text-left font-semibold leading-snug underline-offset-2 group-hover:underline">
                      {b.brand_name}
                    </button>
                    <div className="text-[12.5px] text-mute">{b.industry ?? "No industry"}</div>
                  </Td>
                  <Td className="whitespace-nowrap text-ink-soft">{b.owner_name ?? "No owner"}</Td>
                  <Td className="text-ink-soft">{b.first_touch_campaign ?? <span className="text-mute">Not contacted yet</span>}</Td>
                  <Td>
                    <Chip tone={b.opted_out ? "signal" : (QUAL_TONE[b.qualification_status ?? ""] ?? "neutral")} title={b.opted_out ? "A contact at this brand asked not to be contacted." : undefined}>
                      {b.qualification_status ? title(b.qualification_status) : "No record"}
                      {b.opted_out && ", opted out"}
                    </Chip>
                  </Td>
                  <Td right className="pr-7 font-semibold">
                    {b.confirmed_value_inr > 0 ? inr(b.confirmed_value_inr) : <span className="font-normal text-mute">none</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > PAGE && (
        <div className="flex items-center justify-end gap-2 px-7 py-4">
          <span className="tnum mr-2 text-[13.5px] text-mute">
            {p * PAGE + 1} to {Math.min(rows.length, p * PAGE + PAGE)} of {rows.length}
          </span>
          <Button size="sm" variant="ghost" disabled={p === 0} onClick={() => setPage(p - 1)} aria-label="Previous page">
            <ChevronLeft size={15} /> Previous
          </Button>
          <Button size="sm" variant="ghost" disabled={p >= pages - 1} onClick={() => setPage(p + 1)} aria-label="Next page">
            Next <ChevronRight size={15} />
          </Button>
        </div>
      )}
    </Card>
  );
}
