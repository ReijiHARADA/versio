/**
 * Local review screen for core gold v2 (127.0.0.1 only; nothing leaves the machine).
 *   npm run gold:review   →  http://127.0.0.1:8790
 * Reads and writes test-data/core-gold/<id>/gold.json (the private repo ReijiHARADA/versio-gold).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const goldDir = process.env.GOLD_DIR ?? path.join(root, "test-data/core-gold");
const pdfjsDir = path.join(root, "node_modules/pdfjs-dist");
const port = Number(process.env.PORT ?? 8790);
const SAFE_ID = /^[A-Za-z0-9._-]+$/;

const send = (res: http.ServerResponse, code: number, body: string | Buffer, type = "text/plain; charset=utf-8") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
};

function listDocs() {
  const manifest = JSON.parse(fs.readFileSync(path.join(goldDir, "manifest.json"), "utf8")) as { papers: Array<{ id: string; split: string; stratum: unknown }> };
  return manifest.papers.map((p) => {
    const file = path.join(goldDir, p.id, "gold.json");
    if (!fs.existsSync(file)) return { id: p.id, split: p.split, stratum: p.stratum, state: "no-draft" };
    const g = JSON.parse(fs.readFileSync(file, "utf8")) as { review: unknown[]; elements: Array<{ flagged?: string }>; pages: number };
    return { id: p.id, split: p.split, stratum: p.stratum, pages: g.pages, state: g.review.length ? "reviewed" : "draft", flagged: g.elements.filter((e) => e.flagged).length };
  });
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const parts = url.pathname.split("/").filter(Boolean);
    try {
      if (url.pathname === "/") return send(res, 200, fs.readFileSync(path.join(import.meta.dirname, "index.html")), "text/html; charset=utf-8");
      if (parts[0] === "pdfjs" && (parts[1] === "pdf.min.js" || parts[1] === "pdf.worker.min.js"))
        return send(res, 200, fs.readFileSync(path.join(pdfjsDir, "legacy/build", parts[1])), "text/javascript");
      if ((parts[0] === "cmaps" || parts[0] === "standard_fonts") && parts[1] && SAFE_ID.test(parts[1]))
        return send(res, 200, fs.readFileSync(path.join(pdfjsDir, parts[0], parts[1])), "application/octet-stream");
      if (parts[0] === "api" && parts[1] === "docs") return send(res, 200, JSON.stringify(listDocs()), "application/json");
      const id = parts[2] ?? parts[1];
      if (!id || !SAFE_ID.test(id)) return send(res, 404, "not found");
      if (parts[0] === "pdf") return send(res, 200, fs.readFileSync(path.join(goldDir, id, "source.pdf")), "application/pdf");
      if (parts[0] === "api" && parts[1] === "reset" && req.method === "POST") {
        const draft = path.join(goldDir, id, "draft.json");
        if (!fs.existsSync(draft)) return send(res, 404, "no draft.json");
        const file = path.join(goldDir, id, "gold.json");
        if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
        fs.copyFileSync(draft, file);
        return send(res, 200, "reset");
      }
      if (parts[0] === "api" && parts[1] === "doc") {
        const file = path.join(goldDir, id, "gold.json");
        if (req.method === "GET") return send(res, 200, fs.readFileSync(file), "application/json");
        if (req.method === "PUT") {
          let body = "";
          req.on("data", (c) => (body += c));
          req.on("end", () => {
            const doc = JSON.parse(body) as { version: number; id: string; elements: unknown[] };
            if (doc.version !== 2 || doc.id !== id || !Array.isArray(doc.elements)) return send(res, 400, "bad document");
            if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
            fs.writeFileSync(file, `${JSON.stringify(doc, null, 1)}\n`);
            send(res, 200, "saved");
          });
          return;
        }
      }
      send(res, 404, "not found");
    } catch (error) {
      send(res, 500, String(error));
    }
  })
  .listen(port, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${port}`;
    console.log(`正解データの確認: ${url}  （ブラウザが開きます。終えるときはこの画面で Ctrl+C）`);
    if (process.platform === "darwin" && !process.env.NO_OPEN) spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  });
