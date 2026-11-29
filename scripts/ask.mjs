// Dev helper: ask the analyst from the terminal and print the stream.
// Usage: node scripts/ask.mjs "question" [as_of] [thread_id]
const [q, asOf, thread] = process.argv.slice(2);
const base = process.env.BASE || "http://localhost:3210";
const t0 = Date.now();
const res = await fetch(`${base}/api/chat`, { method: "POST", headers: { "content-type": "application/json", "x-actor": "Riya%20Kapoor" }, body: JSON.stringify({ message: q, as_of: asOf && asOf !== "latest" ? asOf : null, thread_id: thread || null, page: "Overview" }) });
if (!res.ok) { console.log("HTTP", res.status, (await res.text()).slice(0, 500)); process.exit(1); }
const dec = new TextDecoder(); let buf = ""; let text = "";
for await (const chunk of res.body) {
  buf += dec.decode(chunk, { stream: true });
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.type === "thread") console.log(`[thread ${e.id}]`);
    else if (e.type === "text") text += e.delta;
    else if (e.type === "step") console.log(`  · ${e.step.name}: ${e.step.title}${e.step.error ? "  ERROR: " + e.step.error : e.step.rowCount != null ? `  (${e.step.rowCount} rows, ${e.step.ms} ms)` : ""}${process.env.SHOW_SQL && e.step.sql ? "\n      " + e.step.sql.replace(/\s+/g, " ").slice(0, 600) : ""}`);
    else if (e.type === "proposal") console.log(`  · PROPOSAL ${e.proposal.id} (${e.proposal.kind}):\n` + e.proposal.items.map((x, n) => `      [${n}] ${x.type === "task" ? `${x.title} | ${x.owner_name} | due ${x.due_date} | ${x.priority}` : JSON.stringify(x)}`).join("\n"));
    else if (e.type === "done") console.log(`\n${text}\n\n[done in ${((Date.now() - t0) / 1000).toFixed(1)}s · msg ${e.message_id} · ${e.display.model} · in ${e.display.usage.input} (cached ${e.display.usage.cached}) out ${e.display.usage.output}]`);
    else if (e.type === "error") console.log(`\n${text}\nERROR: ${e.message}`);
  }
}
