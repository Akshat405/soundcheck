/** Number and date formatting shared by server and client. */
export { fmtDate, fmtDateTime, addDays, diffDays } from "./time";

/** ₹22.4L style. Lakh is the natural unit for these deal sizes. */
/** Rounds half up without binary-float surprises (12.45 -> 12.5, not 12.4). */
const fixed = (x: number, d: number) => (Math.round(x * 10 ** d + 1e-7) / 10 ** d).toFixed(d);

export function inr(n: number | null | undefined, digits?: number): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  const a = Math.abs(n);
  if (a >= 10000000) return `₹${fixed(n / 10000000, digits ?? 2)}Cr`;
  if (a >= 100000) return `₹${fixed(n / 100000, digits ?? (a >= 1000000 ? 1 : 2))}L`;
  if (a >= 1000) return `₹${fixed(n / 1000, digits ?? 0)}k`;
  return `₹${Math.round(n)}`;
}

/** ₹22,40,000 with Indian digit grouping. */
export function inrFull(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function pct(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  return `${(n * 100).toFixed(digits)}%`;
}

export function num(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  return n.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export const title = (s: string | null | undefined) => (s ?? "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
