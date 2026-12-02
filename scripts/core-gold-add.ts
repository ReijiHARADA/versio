/**
 * Add one paper to core gold (test-data/core-gold = private repo ReijiHARADA/versio-gold).
 *   npx vite-node --script scripts/core-gold-add.ts -- --id <id> --pdf <file|url> --field info-hci --kind conference --writing en \
 *     --split dev --license CC-BY-4.0 --source-url <url> --lang en [--ref jats|latex --ref-file <path>]
 * Refuses licenses outside ALLOWED_LICENSES (see the repo README for the rights policy).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ALLOWED_LICENSES } from "../src/evaluation/gold/types";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const arg = (name: string) => (args.indexOf(`--${name}`) >= 0 ? args[args.indexOf(`--${name}`) + 1] : undefined);
const need = (name: string) => arg(name) ?? (() => { throw new Error(`--${name} is required`); })();
const goldDir = path.join(root, "test-data/core-gold");

const license = need("license");
if (!(ALLOWED_LICENSES as readonly string[]).includes(license)) throw new Error(`${license} is not allowed in core gold (${ALLOWED_LICENSES.join(", ")})`);
const id = need("id");
const pdfArg = need("pdf");
const pdf = /^https?:/.test(pdfArg)
  ? Buffer.from(await (await fetch(pdfArg, { headers: { "User-Agent": "VersioCorpusFetcher/1.0 (CC-licensed local evaluation corpus)" } })).arrayBuffer())
  : fs.readFileSync(pdfArg);
if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("not a PDF");
const dir = path.join(goldDir, id);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "source.pdf"), pdf);
const ref = arg("ref") as "jats" | "latex" | undefined;
if (ref) fs.copyFileSync(need("ref-file"), path.join(dir, ref === "jats" ? "jats.xml" : "element-draft.json"));

const manifestPath = path.join(goldDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { version: number; papers: Array<Record<string, unknown>> };
const entry = {
  id,
  stratum: { field: need("field"), kind: need("kind"), script: need("writing") },
  split: need("split"),
  license,
  sourceUrl: need("source-url"),
  pdfSha256: crypto.createHash("sha256").update(pdf).digest("hex"),
  lang: need("lang"),
  ...(ref ? { ref } : {}),
  added: new Date().toISOString().slice(0, 10),
};
manifest.papers = [...manifest.papers.filter((p) => p.id !== id), entry];
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${id}: ${(pdf.length / 1e6).toFixed(1)} MB, sha256 ${entry.pdfSha256.slice(0, 12)}…`);
