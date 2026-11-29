/**
 * Rebuilds src/data/seed.json from the original, untouched workbook in
 * data/original/. Run with: npm run seed:build
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSponsorWorkbook } from "../src/lib/workbook.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "data/original/Sponsor Dataset.xlsx");
const dest = path.join(root, "src/data/seed.json");

const { data, report } = await parseSponsorWorkbook(fs.readFileSync(src));
if (report.errors.length) {
  console.error(report.errors.join("\n"));
  process.exit(1);
}
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify({ source: "data/original/Sponsor Dataset.xlsx", data }));
for (const t of report.tables) console.log(`${t.table.padEnd(30)} rows=${String(t.rows).padStart(4)} repeatedIds=${t.duplicateIds} sheet=${t.sheet}`);
console.log(`wrote ${path.relative(root, dest)} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB)`);
