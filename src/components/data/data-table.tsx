"use client";

import clsx from "clsx";
import { Td, Th } from "@/components/ui";
import type { Cell, DataRow } from "./types";

/** A stored value as text. Nothing is reformatted: timestamps and IDs read exactly as they are kept. */
export function cellText(v: Cell | undefined): string {
  if (v == null) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** Raw rows in a scrolling grid with a sticky header. Used by the table browser and the SQL console. */
export function DataTable({ columns, rows, maxHeight = 520 }: { columns: string[]; rows: DataRow[]; maxHeight?: number }) {
  // Right-align a column when every value it holds is a number.
  const numeric = new Set(columns.filter((c) => rows.some((r) => r[c] != null) && rows.every((r) => r[c] == null || typeof r[c] === "number")));
  return (
    <div className="scroll-thin overflow-auto rounded-2xl border border-line" style={{ maxHeight }}>
      <table className="w-full border-separate border-spacing-0">
        <thead className="sticky top-0 z-10 bg-paper">
          <tr>
            {columns.map((c, i) => (
              <Th key={`${c}-${i}`} right={numeric.has(c)} className="!normal-case !tracking-normal font-mono">
                {c}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-wash/70">
              {columns.map((c, j) => {
                const v = r[c];
                const text = cellText(v);
                return (
                  <Td key={`${c}-${j}`} right={numeric.has(c)} title={text.length > 36 ? text : undefined} className={clsx("max-w-[340px] truncate whitespace-nowrap !py-1.5 !text-[13px]", typeof v === "object" && v != null && "font-mono !text-[12px]")}>
                    {v == null ? <span className="text-mute">null</span> : text}
                  </Td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
