/**
 * Score an extraction-audit run against core gold v2.
 *   npx vite-node --script scripts/core-gold-score.ts -- --run coregold [--split dev|test|all] [--compare otherRun] [--json out.json]
 * Headline: share of clean documents (no fatal/major error) with a 95% bootstrap interval.
 * The test split is for milestones only: look at the numbers, never at the documents.
 */
import fs from "node:fs";
import path from "node:path";
import { scoreDoc, type DocScore } from "../src/evaluation/gold/score";
import { bootstrapDiff, bootstrapMean } from "../src/evaluation/gold/stats";
import type { GoldDoc, OutputBlock, OutputPaper } from "../src/evaluation/gold/types";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const arg = (name: string) => (args.indexOf(`--${name}`) >= 0 ? args[args.indexOf(`--${name}`) + 1] : undefined);
const goldDir = path.join(root, "test-data/core-gold");
const split = arg("split") ?? "dev";

type Dump = { id: string; paper: OutputPaper; blocks: OutputBlock[] };

function scoreRun(run: string): Map<string, { gold: GoldDoc; score: DocScore }> {
  const dir = path.join(root, "test-data/extraction-audit", run, "docs");
  const out = new Map<string, { gold: GoldDoc; score: DocScore }>();
  for (const id of fs.readdirSync(goldDir).sort()) {
    const goldFile = path.join(goldDir, id, "gold.json");
    if (!fs.existsSync(goldFile)) continue;
    const gold = JSON.parse(fs.readFileSync(goldFile, "utf8")) as GoldDoc;
    if (gold.review.length === 0) continue; // only reviewed gold is ground truth
    if (split !== "all" && gold.split !== split) continue;
    const dumpFile = path.join(dir, `${id}.json`);
    if (!fs.existsSync(dumpFile)) {
      console.warn(`no output for ${id} in ${run}`);
      continue;
    }
    const dump = JSON.parse(fs.readFileSync(dumpFile, "utf8")) as Dump;
    out.set(id, { gold, score: scoreDoc(gold, dump.blocks, dump.paper) });
  }
  return out;
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const run = arg("run") ?? "coregold";
const a = scoreRun(run);
const docs = [...a.values()];
const clean = docs.map((d) => (d.score.clean ? 1 : 0));
const ci = bootstrapMean(clean);
console.log(`${run} (${split}): clean ${clean.filter(Boolean).length}/${docs.length} = ${pct(ci.mean)}  [95% ${pct(ci.lo)}–${pct(ci.hi)}]`);
console.log(`  documents with a fatal error: ${docs.filter((d) => d.score.errors.some((e) => e.severity === "fatal")).length}`);

const strata = new Map<string, number[]>();
for (const d of docs) for (const key of [d.gold.stratum.field, d.gold.stratum.kind, d.gold.stratum.script]) strata.set(key, [...(strata.get(key) ?? []), d.score.clean ? 1 : 0]);
console.log("  by stratum:", [...strata].map(([k, v]) => `${k} ${v.filter(Boolean).length}/${v.length}`).join(", "));

const byKind = new Map<string, { fatal: number; major: number; minor: number }>();
for (const d of docs) for (const e of d.score.errors) {
  const c = byKind.get(e.kind) ?? { fatal: 0, major: 0, minor: 0 };
  c[e.severity]++;
  byKind.set(e.kind, c);
}
console.log("  errors:", [...byKind].sort((x, y) => y[1].fatal + y[1].major - (x[1].fatal + x[1].major)).map(([k, c]) => `${k} ${c.fatal}/${c.major}/${c.minor}`).join(", ") || "none");
const m = docs.reduce((s, d) => ({ body: s.body + d.score.metrics.body.gold, found: s.found + d.score.metrics.body.found, exact: s.exact + d.score.metrics.body.exact, minor: s.minor + d.score.metrics.minorHunks }), { body: 0, found: 0, exact: 0, minor: 0 });
console.log(`  body elements found ${m.found}/${m.body}, read the same ${m.exact}/${m.body}, minor differences ${m.minor}`);
if (split !== "test") for (const d of docs.filter((x) => !x.score.clean)) console.log(`  ✗ ${d.gold.id}: ${d.score.errors.filter((e) => e.severity !== "minor").map((e) => e.kind).join(", ")}`);

const other = arg("compare");
if (other) {
  const b = scoreRun(other);
  const ids = [...a.keys()].filter((id) => b.has(id));
  const diff = bootstrapDiff(ids.map((id) => (a.get(id)!.score.clean ? 1 : 0)), ids.map((id) => (b.get(id)!.score.clean ? 1 : 0)));
  console.log(`\n${other} − ${run}: ${diff.mean >= 0 ? "+" : ""}${pct(diff.mean)} [95% ${pct(diff.lo)}–${pct(diff.hi)}] ${diff.real ? "REAL" : "within noise"}`);
  for (const id of ids) {
    const x = a.get(id)!.score.clean;
    const y = b.get(id)!.score.clean;
    if (x !== y && split !== "test") console.log(`  ${y ? "+" : "−"} ${id}`);
  }
}
const json = arg("json");
if (json) fs.writeFileSync(json, JSON.stringify(docs.map((d) => d.score), null, 1));
