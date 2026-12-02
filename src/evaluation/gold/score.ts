/**
 * Core gold v2 scorer: compares one extractor output with one reviewed GoldDoc and
 * lists reader-visible errors by severity. A document is "clean" when it has no
 * fatal or major error — the headline number is the share of clean documents.
 * Spec: docs/superpowers/specs/2026-12-02-extraction-gold-foundation.md
 */
import { compareTexts, compareTokens, isWordToken, normalize, tokenize, type Hunk } from "./equivalence";
import type { Bbox, GoldDoc, GoldElement, GoldKind, OutputBlock, OutputPaper, PageBox } from "./types";

export type Severity = "fatal" | "major" | "minor";
export type ErrorKind =
  | "missing"
  | "garbled"
  | "intrusion"
  | "order"
  | "split"
  | "merged"
  | "heading-missed"
  | "false-heading"
  | "caption-in-body"
  | "wrong-type"
  | "chrome-in-body"
  | "figure-missing"
  | "figure-crop"
  | "table-missing"
  | "table-cells"
  | "equation-missing"
  | "title"
  | "alt-title-missing"
  | "author-missing"
  | "affiliation-missing"
  | "email-missing"
  | "untranslated-silent"
  | "false-warning";
export type GoldError = { severity: Severity; kind: ErrorKind; elementId?: string; blockId?: string; detail: string };

export type DocMetrics = {
  body: { gold: number; found: number; exact: number };
  tokens: { gold: number; matched: number };
  minorHunks: number;
  headings: { gold: number; found: number; predicted: number; correct: number };
  figures: { gold: number; measured: number; ok: number };
  tables: { gold: number; cellF1Sum: number };
  warnings: { onCorrect: number; missedOnError: number };
  /** The gold has e-mails but the output has no e-mail field. */
  emailsUnmeasured?: boolean;
};
export type DocScore = { id: string; clean: boolean; errors: GoldError[]; metrics: DocMetrics };

const BODY: ReadonlySet<GoldKind> = new Set(["abstract", "paragraph", "list-item", "keywords"]);
const ORDERED: ReadonlySet<GoldKind> = new Set([...BODY, "heading"]);
const SEARCHED: ReadonlySet<GoldKind> = new Set([...ORDERED, "caption", "footnote", "reference"]);
const EXPECTED_TYPE: Partial<Record<GoldKind, readonly string[]>> = {
  abstract: ["paragraph"],
  paragraph: ["paragraph"],
  "list-item": ["paragraph"],
  keywords: ["paragraph"],
  heading: ["heading"],
  caption: ["figure", "table"],
  footnote: ["footnote"],
  reference: ["reference"],
};
const GRAM = 4;
const SEP = "\u0001";

type Stream = { tokens: string[]; block: number[]; blocks: OutputBlock[]; index: Map<string, number[]> };

function buildStream(blocks: OutputBlock[]): Stream {
  const tokens: string[] = [];
  const block: number[] = [];
  blocks.forEach((b, i) => {
    for (const t of tokenize(normalize(b.text))) {
      tokens.push(t);
      block.push(i);
    }
  });
  const index = new Map<string, number[]>();
  for (let i = 0; i + GRAM <= tokens.length; i++) {
    const key = tokens.slice(i, i + GRAM).join(SEP);
    const list = index.get(key);
    if (list) list.push(i);
    else index.set(key, [i]);
  }
  return { tokens, block, blocks, index };
}

type Located = { start: number; end: number; coverage: number };

/** Where the gold tokens sit in the output stream (densest cluster of shared n-grams, ties → after `after`). */
function locate(stream: Stream, gold: string[], after: number): Located | null {
  const len = gold.length;
  if (len === 0) return null;
  if (len < GRAM) {
    let best: number | null = null;
    for (let i = 0; i + len <= stream.tokens.length; i++) {
      let ok = true;
      for (let k = 0; k < len && ok; k++) ok = stream.tokens[i + k] === gold[k];
      if (!ok) continue;
      if (best === null || (best < after && i >= after)) best = i;
      if (best >= after) break;
    }
    return best === null ? null : { start: best, end: best + len, coverage: 1 };
  }
  const hits: Array<{ s: number; g: number }> = [];
  for (let g = 0; g + GRAM <= len; g++) for (const s of stream.index.get(gold.slice(g, g + GRAM).join(SEP)) ?? []) hits.push({ s, g });
  if (hits.length === 0) return null;
  hits.sort((a, b) => a.s - b.s);
  const gap = Math.max(30, Math.round(len * 0.3));
  const grams = len - GRAM + 1;
  let best: { lo: number; hi: number; covered: number } | null = null;
  for (let lo = 0; lo < hits.length; ) {
    let hi = lo;
    while (hi + 1 < hits.length && hits[hi + 1].s - hits[hi].s <= gap) hi++;
    const covered = new Set(hits.slice(lo, hi + 1).map((h) => h.g)).size;
    const better = !best || covered > best.covered || (covered === best.covered && hits[best.lo].s < after && hits[lo].s >= after);
    if (better) best = { lo, hi, covered };
    lo = hi + 1;
  }
  if (!best) return null;
  const coverage = best.covered / grams;
  if (coverage < 0.2) return null;
  const first = hits.slice(best.lo, best.hi + 1).reduce((a, b) => (b.s - b.g < a.s - a.g ? b : a));
  const last = hits.slice(best.lo, best.hi + 1).reduce((a, b) => (b.s + (len - b.g) > a.s + (len - a.g) ? b : a));
  const start = Math.max(0, first.s - first.g);
  const end = Math.min(stream.tokens.length, last.s + (len - last.g));
  return { start, end, coverage };
}

/** Out-only hunks at the edges come from a neighbouring element, not from this one. */
function trimEdges(hunks: Hunk[], goldLen: number): Hunk[] {
  return hunks.filter((h) => !(h.gold.length === 0 && (h.at === 0 || h.at === goldLen)));
}

const iou = (a: Bbox, b: Bbox) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const area = (r: Bbox) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
  return inter ? inter / (area(a) + area(b) - inter) : 0;
};
const unionBox = (boxes: Bbox[]): Bbox => [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
function boxIou(gold: PageBox[], out: PageBox[]): number {
  let total = 0;
  const pages = [...new Set(gold.map((b) => b.page))];
  for (const page of pages) {
    const o = out.filter((b) => b.page === page).map((b) => b.bbox);
    if (o.length) total += iou(unionBox(gold.filter((b) => b.page === page).map((b) => b.bbox)), unionBox(o));
  }
  return pages.length ? total / pages.length : 0;
}

/** Indices (into `values`) on a longest increasing run; the rest are out of order. */
function longestIncreasing(values: number[]): Set<number> {
  const tails: number[] = [];
  const prev = new Array<number>(values.length).fill(-1);
  for (let i = 0; i < values.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]] < values[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (let k = tails.at(-1) ?? -1; k >= 0; k = prev[k]) keep.add(k);
  return keep;
}

/** Names skip normalize(): its list-marker rule would eat the initial in "J. Smith". */
const nameParts = (name: string) => name.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[*†‡§¶‖⁎∗✉☆★✝\d]/g, "").split(/[\s.,]+/).filter(Boolean);
const nameKey = (name: string) => {
  const parts = nameParts(name);
  if (parts.length <= 1) return parts.join("");
  return `${parts.at(-1)}|${parts[0][0]}`;
};
const nameKeys = (name: string) => {
  const parts = nameParts(name);
  // "Smith, Jane" and "Jane Smith"; CJK names without spaces compare whole.
  return new Set([nameKey(name), parts.join(""), parts.length > 1 ? `${parts[0]}|${parts[1][0]}` : ""].filter(Boolean));
};

function cellF1(gold: string[][], out: string[] | undefined): number {
  const g = gold.flat().map((c) => normalize(c)).filter(Boolean);
  const o = (out ?? []).map((c) => normalize(c)).filter(Boolean);
  if (g.length === 0) return 1;
  const pool = new Map<string, number>();
  for (const c of o) pool.set(c, (pool.get(c) ?? 0) + 1);
  let hit = 0;
  for (const c of g) {
    const n = pool.get(c) ?? 0;
    if (n > 0) {
      hit++;
      pool.set(c, n - 1);
    }
  }
  const p = o.length ? hit / o.length : 0;
  const r = hit / g.length;
  return p + r ? (2 * p * r) / (p + r) : 0;
}

export function scoreDoc(gold: GoldDoc, blocks: OutputBlock[], paper: OutputPaper): DocScore {
  const errors: GoldError[] = [];
  const err = (severity: Severity, kind: ErrorKind, detail: string, el?: GoldElement, block?: OutputBlock) =>
    errors.push({ severity, kind, detail, ...(el ? { elementId: el.id } : {}), ...(block ? { blockId: block.id } : {}) });
  const metrics: DocMetrics = {
    body: { gold: 0, found: 0, exact: 0 },
    tokens: { gold: 0, matched: 0 },
    minorHunks: 0,
    headings: { gold: 0, found: 0, predicted: blocks.filter((b) => b.type === "heading").length, correct: 0 },
    figures: { gold: 0, measured: 0, ok: 0 },
    tables: { gold: 0, cellF1Sum: 0 },
    warnings: { onCorrect: 0, missedOnError: 0 },
  };
  const stream = buildStream(blocks);
  const located = new Map<string, { loc: Located; main: number }>();
  const covered = new Uint8Array(stream.tokens.length);
  const hostOf = new Map<number, GoldElement[]>();
  let cursor = 0;

  // 1. Text elements: find, compare, check the block type and how many blocks they spread over.
  for (const el of gold.elements) {
    if (!SEARCHED.has(el.kind)) continue;
    const body = BODY.has(el.kind);
    const g = tokenize(normalize(el.text));
    if (g.length === 0) continue;
    if (body) metrics.body.gold++;
    if (el.kind === "heading") metrics.headings.gold++;
    metrics.tokens.gold += g.length;
    const loc = locate(stream, g, cursor);
    if (!loc) {
      err(body || el.kind === "list-item" ? "fatal" : "major", el.kind === "heading" ? "heading-missed" : "missing", el.text.slice(0, 80), el);
      continue;
    }
    cursor = loc.start;
    const cmp = compareTokens(g, stream.tokens.slice(loc.start, loc.end));
    const hard = trimEdges(cmp.errors, g.length);
    metrics.tokens.matched += cmp.matched;
    metrics.minorHunks += cmp.minor.length;
    const perBlock = new Map<number, number>();
    for (let i = loc.start; i < loc.end; i++) {
      covered[i] = 1;
      if (isWordToken(stream.tokens[i])) perBlock.set(stream.block[i], (perBlock.get(stream.block[i]) ?? 0) + 1);
    }
    const main = [...perBlock].sort((a, b) => b[1] - a[1])[0]?.[0] ?? stream.block[loc.start];
    const block = blocks[main];
    located.set(el.id, { loc, main });
    if (body) {
      metrics.body.found++;
      if (hard.length === 0) metrics.body.exact++;
    }

    for (const h of hard) {
      const lost = h.gold.filter(isWordToken).length;
      const added = h.out.filter(isWordToken).length;
      if (lost === 0 && added >= 4) err("major", "intrusion", h.out.join(" ").slice(0, 80), el, block);
      else err(body && lost + added > 3 ? "fatal" : "major", "garbled", `${h.gold.join(" ")} → ${h.out.join(" ")}`.slice(0, 120), el, block);
    }
    const parts = [...perBlock].filter(([, n]) => n >= 2);
    if (parts.length > 1 && el.kind !== "heading") err("major", "split", `${parts.length} blocks`, el, block);

    const expected = EXPECTED_TYPE[el.kind] ?? [];
    if (!expected.includes(block.type)) {
      if (el.kind === "heading") err("major", "heading-missed", `as ${block.type}: ${el.text.slice(0, 60)}`, el, block);
      else if (el.kind === "caption" && block.type === "paragraph") err("major", "caption-in-body", el.text.slice(0, 60), el, block);
      else if (el.kind === "reference" || (el.kind === "footnote" && block.type === "paragraph")) err("minor", "wrong-type", `${el.kind} as ${block.type}`, el, block);
      else err("major", "wrong-type", `${el.kind} as ${block.type}: ${el.text.slice(0, 60)}`, el, block);
    } else if (el.kind === "heading") {
      metrics.headings.found++;
    }
    if (BODY.has(el.kind) || el.kind === "footnote" || el.kind === "reference") hostOf.set(main, [...(hostOf.get(main) ?? []), el]);

    if (body || el.kind === "heading") {
      if (block.translatable === false && !block.warning) err("major", "untranslated-silent", el.text.slice(0, 60), el, block);
      if (hard.length === 0 && block.warning) {
        metrics.warnings.onCorrect++;
        err("minor", "false-warning", block.warning, el, block);
      }
      if (hard.length > 0 && !block.warning) metrics.warnings.missedOnError++;
    }
  }

  // 2. Several gold elements in one block: merged paragraphs, footnotes or references inside body text.
  for (const [bi, els] of hostOf) {
    if (els.length < 2) continue;
    const kinds = new Set(els.map((e) => e.kind));
    const onlyLists = [...kinds].every((k) => k === "list-item");
    for (const el of els.slice(1)) err(onlyLists ? "minor" : "major", "merged", `${els[0].kind}+${el.kind}`, el, blocks[bi]);
  }

  // 3. Reading order of body elements and headings.
  const ordered = gold.elements.filter((e) => ORDERED.has(e.kind) && located.has(e.id));
  const starts = ordered.map((e) => located.get(e.id)!.loc.start);
  const keep = longestIncreasing(starts);
  ordered.forEach((e, i) => {
    if (!keep.has(i)) err("fatal", "order", e.text.slice(0, 60), e, blocks[located.get(e.id)!.main]);
  });

  // 4. Headings the extractor invented.
  blocks.forEach((b, i) => {
    if (b.type !== "heading") return;
    let total = 0;
    let hit = 0;
    for (let k = 0; k < stream.tokens.length; k++) if (stream.block[k] === i) {
      total++;
      if (covered[k] && gold.elements.some((e) => e.kind === "heading" && located.get(e.id)?.main === i)) hit++;
    }
    if (total && hit / total >= 0.5) metrics.headings.correct++;
    else if (total) err("major", "false-heading", b.text.slice(0, 60), undefined, b);
  });

  // 5. Page furniture and sub-figure captions inside body text.
  for (const el of gold.elements) {
    if (el.kind !== "chrome" && el.kind !== "subcaption") continue;
    const g = tokenize(normalize(el.text));
    if (g.filter(isWordToken).length < (el.kind === "chrome" ? 3 : 2)) continue;
    const loc = locate(stream, g, 0);
    if (!loc || loc.coverage < 0.8) continue;
    const b = blocks[stream.block[loc.start]];
    if (b.type === "paragraph" || b.type === "heading") err("major", el.kind === "chrome" ? "chrome-in-body" : "caption-in-body", el.text.slice(0, 60), el, b);
  }

  // 6. Figures, tables, equations by position.
  const withBoxes = (type: string) => blocks.filter((b) => b.type === type && b.boxes?.length);
  for (const el of gold.elements) {
    if (el.kind === "figure") {
      metrics.figures.gold++;
      const cands = withBoxes("figure");
      if (!blocks.some((b) => b.boxes?.length)) continue; // the output carries no boxes: unmeasured
      metrics.figures.measured++;
      const best = Math.max(0, ...cands.map((b) => boxIou(el.boxes, b.boxes!)));
      if (best < 0.1) err("major", "figure-missing", `p${el.boxes[0]?.page}`, el);
      else if (best < 0.9) err("major", "figure-crop", `IoU ${best.toFixed(2)}`, el);
      else metrics.figures.ok++;
    } else if (el.kind === "table") {
      metrics.tables.gold++;
      const caption = gold.elements.find((c) => c.kind === "caption" && c.captionOf === el.id);
      const viaCaption = caption && located.get(caption.id);
      let block = viaCaption && blocks[viaCaption.main].type === "table" ? blocks[viaCaption.main] : undefined;
      if (!block) {
        const cands = withBoxes("table").map((b) => ({ b, s: boxIou(el.boxes, b.boxes!) })).sort((a, b) => b.s - a.s);
        block = cands[0] && cands[0].s > 0.1 ? cands[0].b : undefined;
      }
      if (!block) {
        err("major", "table-missing", `p${el.boxes[0]?.page}`, el);
        continue;
      }
      const f1 = el.cells ? cellF1(el.cells, block.cells) : 1;
      metrics.tables.cellF1Sum += f1;
      if (f1 < 0.9) err("major", "table-cells", `cell F1 ${f1.toFixed(2)}`, el, block);
    } else if (el.kind === "equation") {
      const cands = withBoxes("equation");
      if (!blocks.some((b) => b.boxes?.length)) continue;
      const best = Math.max(0, ...cands.map((b) => boxIou(el.boxes, b.boxes!)));
      if (best < 0.1) err("major", "equation-missing", `p${el.boxes[0]?.page}`, el);
      else if (best < 0.5) err("minor", "equation-missing", `IoU ${best.toFixed(2)}`, el);
    }
  }

  // 7. Front matter.
  const t = paper.title ? compareTexts(gold.meta.title, paper.title) : null;
  if (!t || !t.equal) err("major", "title", paper.title ?? "(none)");
  for (const alt of gold.meta.altTitles ?? []) {
    const inTitle = paper.title && compareTexts(alt, paper.title).equal;
    const loc = locate(stream, tokenize(normalize(alt)), 0);
    if (!inTitle && !(loc && loc.coverage >= 0.8)) err("major", "alt-title-missing", alt.slice(0, 60));
  }
  const outNames = paper.authors.map(nameKeys);
  for (const a of gold.meta.authors) {
    const keys = nameKeys(a.name);
    if (!outNames.some((o) => [...keys].some((k) => o.has(k)))) err("major", "author-missing", a.name);
  }
  const outAff = paper.affiliations ?? [];
  const missingAff = gold.meta.affiliations.filter((a) => !outAff.some((o) => compareTexts(a, o).equal || normalize(o).includes(normalize(a))));
  if (missingAff.length) err("major", "affiliation-missing", `${missingAff.length}/${gold.meta.affiliations.length}: ${missingAff[0].slice(0, 50)}`);

  // Contact e-mails: only when the extractor outputs them at all (Versio does not keep e-mails yet).
  if (paper.emails && gold.meta.emails?.length) {
    const have = new Set(paper.emails.map((e) => e.toLowerCase()));
    const lost = gold.meta.emails.filter((e) => !have.has(e.toLowerCase()));
    if (lost.length) err("major", "email-missing", `${lost.length}/${gold.meta.emails.length}: ${lost[0]}`);
  }
  metrics.emailsUnmeasured = !paper.emails && Boolean(gold.meta.emails?.length);

  return { id: gold.id, clean: !errors.some((e) => e.severity !== "minor"), errors, metrics };
}

/** The gold itself as extractor output: must score clean with no errors (self-consistency check). */
export function goldAsOutput(gold: GoldDoc): { blocks: OutputBlock[]; paper: OutputPaper } {
  const blocks: OutputBlock[] = [];
  const captionFor = new Map(gold.elements.filter((e) => e.kind === "caption" && e.captionOf).map((e) => [e.captionOf!, e]));
  const TYPE: Partial<Record<GoldKind, string>> = { abstract: "paragraph", paragraph: "paragraph", "list-item": "paragraph", keywords: "paragraph", heading: "heading", footnote: "footnote", reference: "reference", equation: "equation" };
  for (const e of gold.elements) {
    if (e.kind === "figure" || e.kind === "table") {
      const cap = captionFor.get(e.id);
      blocks.push({ id: e.id, type: e.kind, text: cap?.text ?? "", boxes: e.boxes, ...(e.cells ? { cells: e.cells.flat() } : {}) });
    } else if (TYPE[e.kind]) {
      blocks.push({ id: e.id, type: TYPE[e.kind]!, text: e.text, boxes: e.boxes });
    }
  }
  return {
    blocks,
    paper: { title: gold.meta.title, authors: gold.meta.authors.map((a) => a.name), affiliations: gold.meta.affiliations, doi: gold.meta.doi },
  };
}
