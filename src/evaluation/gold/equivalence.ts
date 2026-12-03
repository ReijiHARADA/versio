/**
 * "Does it read the same?" — the single place that decides when extractor text
 * equals gold text. Spec: docs/superpowers/specs/2026-12-02-extraction-gold-foundation.md
 * (同じに読めるかの判定).
 *
 * A. same:  removed by normalize() on BOTH sides (each rule below says why).
 * B. minor: counted and reported, never fails a document (classifyHunk → "minor").
 * C. error: a word missing/extra/garbled (classifyHunk → "error").
 *
 * Adding a rule: give the reason and an example, add a unit test, and keep the
 * mutation tests in score.test.ts green — a rule that hides a C error is not allowed.
 */

/** LaTeX commands whose argument is shown as-is (formatting only). */
const LATEX_FORMAT = new Set("mathbf mathrm mathit mathsf mathtt mathcal mathbb boldsymbol textbf textit textrm texttt text emph operatorname left right big Big bigg Bigg displaystyle scriptstyle".split(" "));
const LATEX_SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  times: "×", cdot: "·", pm: "±", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", sim: "∼", infty: "∞", sum: "Σ", prod: "Π", int: "∫", partial: "∂", nabla: "∇", in: "∈", rightarrow: "→", to: "→", leftarrow: "←", Rightarrow: "⇒", ldots: "...", cdots: "...", dots: "...", circ: "∘", degree: "°", percent: "%",
};

const QUOTES = /[“”„‟"'‘’‚‛「」『』〝〟«»‹›`´]/g;
const DASHES = /[‐‑‒–—―−⁃]/g; // not ー (katakana prolonged sound mark), which is a letter
const MARKERS = /[*†‡§¶‖⁎∗✉☆★✝]/g;
const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー々〆";
const CJK_SPACE = new RegExp(`(?<=[${CJK}、。，．・：；！？（）])\\s+|\\s+(?=[${CJK}、。，．・：；！？（）])`, "gu");
const LIST_MARKER = /^\s*(?:[•·・▪◦‣■□●○◆◇➢➤►-]|[①-⑳]|\(?\d{1,2}\)|\(?[a-z]\)|[a-z]\.)\s+/u;

/** Inline LaTeX ($x^{2}$, \alpha) reads the same as its typeset form (x2 after NFKC of x²). */
function flattenLatex(s: string): string {
  if (!/[\\$^_]/.test(s)) return s;
  return s
    .replace(/\\([A-Za-z]+)/g, (m, name: string) => LATEX_SYMBOLS[name] ?? (LATEX_FORMAT.has(name) ? "" : m))
    .replace(/\\([%&#_{}$])/g, "$1")
    .replace(/(?<=\S)\s*[\^_]\s*(?=[{\p{L}\p{N}])/gu, "")
    .replace(/[{}$]/g, "");
}

/**
 * Rule A (same to a reader). Applied to gold and output alike.
 * - NFKC: ligatures (ﬁ→fi), full/half width, vertical presentation forms (︒→。), superscript digits.
 * - soft hyphen / zero-width characters: invisible.
 * - hyphen at a line end ("infor-\nmation"): typesetting, not text.
 * - case and small caps (ABSTRACT = Abstract).
 * - quote, dash and bracket styles (“x” = "x" = 「x」; – = — = -; 【】 = []).
 * - footnote / affiliation markers (* † ‡).
 * - citation spacing ([1,2] = [1, 2]).
 * - list markers and heading-number punctuation ("2. Background" = "2 Background").
 * - whitespace, including spaces next to CJK characters (Japanese has no word spaces).
 * - punctuation at the element's start and end.
 */
export function normalize(text: string): string {
  let s = flattenLatex(text);
  s = s
    .normalize("NFKC")
    .replace(/[­​-‍⁠﻿]/g, "")
    .replace(/(\p{L})-[ \t]*\n\s*(\p{L})/gu, "$1$2")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(QUOTES, "")
    .replace(DASHES, "-")
    .replace(/[【〔［〘〚]/g, "[")
    .replace(/[】〕］〙〛]/g, "]")
    .replace(MARKERS, "")
    .replace(/\[\s*([\d\s,;–-]+?)\s*\]/g, (_, inner: string) => `[${inner.replace(/\s+/g, "")}]`)
    .replace(/\s+/g, " ")
    .trim()
    .replace(LIST_MARKER, "")
    .replace(/^(\d+(?:\.\d+)*)\.(?=\s)/, "$1")
    .replace(CJK_SPACE, "")
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "");
  return s;
}

const TOKEN = new RegExp(`[${CJK}]|(?:(?![${CJK}])[\\p{L}\\p{N}\\p{M}])+|[^\\s\\p{L}\\p{N}\\p{M}]`, "gu");

/** Words for Latin-like scripts, single characters for CJK, one token per symbol. */
export function tokenize(normalized: string): string[] {
  return normalized.match(TOKEN) ?? [];
}

export const isWordToken = (t: string) => /[\p{L}\p{N}]/u.test(t);

export type Hunk = { at: number; gold: string[]; out: string[] };

/** Token diff (LCS). Returns the non-matching hunks and the number of matched gold tokens. */
export function diffTokens(gold: string[], out: string[]): { hunks: Hunk[]; matched: number; outMatched: number[] } {
  const n = gold.length;
  const m = out.length;
  if (n * m > 4_000_000) return coarseDiff(gold, out);
  const dp = new Array<Uint32Array>(n + 1);
  for (let i = 0; i <= n; i++) dp[i] = new Uint32Array(m + 1);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = gold[i] === out[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hunks: Hunk[] = [];
  const outMatched: number[] = [];
  let cur: Hunk | null = null;
  let i = 0;
  let j = 0;
  const flush = () => {
    if (cur) hunks.push(cur);
    cur = null;
  };
  while (i < n || j < m) {
    if (i < n && j < m && gold[i] === out[j]) {
      flush();
      outMatched.push(j);
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      cur ??= { at: i, gold: [], out: [] };
      cur.out.push(out[j++]);
    } else {
      cur ??= { at: i, gold: [], out: [] };
      cur.gold.push(gold[i++]);
    }
  }
  flush();
  return { hunks, matched: dp[0][0], outMatched };
}

/** Very long elements: compare token multisets (order inside a huge block is rarely the question). */
function coarseDiff(gold: string[], out: string[]): { hunks: Hunk[]; matched: number; outMatched: number[] } {
  const counts = new Map<string, number>();
  for (const t of out) counts.set(t, (counts.get(t) ?? 0) + 1);
  const missing: string[] = [];
  for (const t of gold) {
    const c = counts.get(t) ?? 0;
    if (c > 0) counts.set(t, c - 1);
    else missing.push(t);
  }
  const extra = [...counts].flatMap(([t, c]) => Array<string>(c).fill(t));
  const need = new Map<string, number>();
  for (const t of gold) need.set(t, (need.get(t) ?? 0) + 1);
  const outMatched: number[] = [];
  out.forEach((t, j) => {
    const c = need.get(t) ?? 0;
    if (c > 0) {
      need.set(t, c - 1);
      outMatched.push(j);
    }
  });
  return { hunks: missing.length || extra.length ? [{ at: 0, gold: missing, out: extra }] : [], matched: gold.length - missing.length, outMatched };
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}+/gu, "").replace(/-/g, "");

/**
 * Rule B (minor) vs C (error) for one hunk.
 * Minor: the same letters split or joined differently ("infor mation", "informa-tion"),
 * accents lost, or only symbols differ. Anything that adds, drops or changes a word is an error.
 */
export function classifyHunk(h: Hunk): "minor" | "error" {
  const g = h.gold.join("");
  const o = h.out.join("");
  if (fold(g) === fold(o)) return "minor";
  if (!h.gold.some(isWordToken) && !h.out.some(isWordToken)) return "minor";
  return "error";
}

export type Comparison = { equal: boolean; minor: Hunk[]; errors: Hunk[]; matched: number; goldTokens: number; outMatched: number[] };

export function compareTexts(gold: string, out: string): Comparison {
  const g = tokenize(normalize(gold));
  const o = tokenize(normalize(out));
  return compareTokens(g, o);
}

export function compareTokens(g: string[], o: string[]): Comparison {
  const { hunks, matched, outMatched } = diffTokens(g, o);
  const minor: Hunk[] = [];
  const errors: Hunk[] = [];
  for (const h of hunks) (classifyHunk(h) === "minor" ? minor : errors).push(h);
  return { equal: errors.length === 0, minor, errors, matched, goldTokens: g.length, outMatched };
}

/** Same to a reader (rule A only, no minor differences either). */
export const sameText = (a: string, b: string) => normalize(a) === normalize(b);
