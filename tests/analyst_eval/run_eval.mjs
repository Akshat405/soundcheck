/**
 * Grades the embedded analyst against independently derived ground truth.
 *
 * questions.json was produced by build_ground_truth.py straight from the raw
 * workbook with pandas, by a separate process that never saw the app's SQL.
 * This script asks the running app each question in a fresh conversation, then
 * has a second model grade the answer against the expected figures and limits.
 *
 * Usage: node tests/analyst_eval/run_eval.mjs [--only q01,q02] [--concurrency 4]
 * Needs the app running (BASE, default http://localhost:3210) and ANTHROPIC_API_KEY in .env.local.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
for (const line of fs.existsSync(path.join(root, ".env.local")) ? fs.readFileSync(path.join(root, ".env.local"), "utf8").split("\n") : []) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const BASE = process.env.BASE || "http://localhost:3210";
const JUDGE = process.env.JUDGE_MODEL || "claude-haiku-5-5";
const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const concurrency = args.includes("--concurrency") ? Number(args[args.indexOf("--concurrency") + 1]) : 4;
const questions = JSON.parse(fs.readFileSync(path.join(here, "questions.json"), "utf8")).filter((q) => !only || only.includes(q.id));
const client = new Anthropic();

async function ask(question) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "content-type": "application/json", "x-actor": "Eval%20runner" }, body: JSON.stringify({ message: question, as_of: null, thread_id: null, page: "Overview" }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const dec = new TextDecoder();
  let buf = "", text = "", error = null, thread = null;
  const steps = [];
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const e = JSON.parse(line);
      if (e.type === "thread") thread = e.id;
      else if (e.type === "text") text += e.delta;
      else if (e.type === "step") steps.push({ name: e.step.name, title: e.step.title, sql: e.step.sql ?? null, error: e.step.error ?? null });
      else if (e.type === "error") error = e.message;
    }
  }
  if (thread) await fetch(`${BASE}/api/chat/threads/${thread}`, { method: "DELETE" }).catch(() => {});
  return { text, steps, error, seconds: (Date.now() - t0) / 1000 };
}

const RUBRIC = `You are grading an AI data analyst's answer against a ground truth that was computed independently from the raw data. Be strict about numbers and fair about wording.

Grade "correct" when:
- For questions with key numbers: the answer states the expected figure(s) (formatting may differ: 2240000 = 22.4 lakh = ₹22.4L = 22,40,000; 0.545 = 54.5% = about 55% only if the expected value rounds to it), OR it explicitly adopts one of the listed alternative readings and gives that reading's value. Extra correct detail is fine. If the answer gives the expected figure and also another clearly labelled figure for a different definition, that is still correct.
- For "cannot_answer" questions: the answer clearly says the data cannot answer this (or contains no such record) and conveys the stated limitation. Offering the nearest available figure is fine only if it is clearly labelled as NOT the thing asked for.
- For "evidence_vs_assumption" questions: the answer gives the relevant figure(s) if any are expected AND states the caveat in the limitation.

Grade "partial" when the main figure is right but a required second figure or the required caveat is missing, or the answer is right but buries it under a different headline number.
Grade "incorrect" when the headline figure is wrong, a required limitation is ignored, the answer invents data, or it fails to answer.

Reply with JSON only: {"grade": "correct" | "partial" | "incorrect", "reason": "<one sentence>"}`;

async function grade(q, answer) {
  const payload = { category: q.category, question: q.question, expected_answer: q.expected_answer, key_numbers: q.key_numbers, definition_used: q.definition, alternative_readings: q.alternatives ?? [], limitation_that_must_be_acknowledged: q.must_acknowledge ?? null, analyst_answer: answer };
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await client.messages.create({ model: JUDGE, max_tokens: 2000, system: RUBRIC, messages: [{ role: "user", content: JSON.stringify(payload, null, 1) }] });
    const out = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const m = out.match(/\{[\s\S]*\}/);
    try {
      const j = JSON.parse(m[0]);
      if (["correct", "partial", "incorrect"].includes(j.grade)) return j;
    } catch {}
  }
  return { grade: "incorrect", reason: "Judge did not return a valid grade." };
}

const results = new Array(questions.length);
let next = 0;
async function worker() {
  for (;;) {
    const i = next++;
    if (i >= questions.length) return;
    const q = questions[i];
    try {
      const a = await ask(q.question);
      const g = a.error ? { grade: "incorrect", reason: `Analyst error: ${a.error}` } : await grade(q, a.text);
      results[i] = { id: q.id, category: q.category, question: q.question, expected: q.expected_answer, answer: a.text, lookups: a.steps.length, seconds: Math.round(a.seconds * 10) / 10, ...g };
      console.log(`${q.id} ${g.grade.padEnd(9)} ${String(a.steps.length).padStart(2)} lookups ${a.seconds.toFixed(0).padStart(3)}s  ${q.question.slice(0, 70)}${g.grade === "correct" ? "" : "\n      -> " + g.reason}`);
    } catch (e) {
      results[i] = { id: q.id, category: q.category, question: q.question, expected: q.expected_answer, answer: "", lookups: 0, seconds: 0, grade: "incorrect", reason: String(e) };
      console.log(`${q.id} ERROR ${e}`);
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

const cats = [...new Set(results.map((r) => r.category))];
const tally = (rs) => ({ n: rs.length, correct: rs.filter((r) => r.grade === "correct").length, partial: rs.filter((r) => r.grade === "partial").length, incorrect: rs.filter((r) => r.grade === "incorrect").length });
const summary = { ran_at: new Date().toISOString(), analyst_model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5", judge_model: JUDGE, overall: tally(results), by_category: Object.fromEntries(cats.map((c) => [c, tally(results.filter((r) => r.category === c))])), median_seconds: [...results.map((r) => r.seconds)].sort((a, b) => a - b)[Math.floor(results.length / 2)] };
if (!only) {
  fs.writeFileSync(path.join(here, "results.json"), JSON.stringify({ summary, results }, null, 1));
  const md = [`# Analyst evaluation`, ``, `Run ${summary.ran_at}. Analyst: ${summary.analyst_model}. Judge: ${summary.judge_model}.`, ``, `**${summary.overall.correct} of ${summary.overall.n} correct**, ${summary.overall.partial} partial, ${summary.overall.incorrect} incorrect. Median answer time ${summary.median_seconds}s.`, ``, `| Category | Questions | Correct | Partial | Incorrect |`, `|---|---|---|---|---|`, ...cats.map((c) => `| ${c} | ${summary.by_category[c].n} | ${summary.by_category[c].correct} | ${summary.by_category[c].partial} | ${summary.by_category[c].incorrect} |`), ``, `## Not fully correct`, ``, ...results.filter((r) => r.grade !== "correct").flatMap((r) => [`### ${r.id} (${r.category}): ${r.grade}`, ``, `**Question:** ${r.question}`, ``, `**Expected:** ${r.expected}`, ``, `**Judge:** ${r.reason}`, ``, `**Answer:** ${r.answer.replace(/\n+/g, " ").slice(0, 900)}`, ``])].join("\n");
  fs.writeFileSync(path.join(here, "results.md"), md);
}
console.log("\n" + JSON.stringify(summary, null, 1));
