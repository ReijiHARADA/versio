import type { JSONContent } from "@tiptap/core";

/**
 * A passage or figure taken from a paper into a note. It is written as plain Markdown (a quote, the
 * source, a DOI link and a `versio://` link back to the block), so the note still reads and cites
 * correctly outside Versio.
 */
export type NoteCitation = {
  paperId: string;
  blockId: string;
  kind: "text" | "figure";
  /** What the user took: the selected (usually translated) text, or a figure / table caption. */
  text: string;
  /** Source-language text of the block when `text` is a translation of it. */
  original: string | null;
  page: number | null;
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
};

const SCHEME = "versio://paper/";

export function citationLink(paperId: string, blockId: string): string {
  return `${SCHEME}${encodeURIComponent(paperId)}#${encodeURIComponent(blockId)}`;
}

export function parseCitationLink(href: string): { paperId: string; blockId: string | null } | null {
  if (!href.startsWith(SCHEME)) return null;
  const rest = href.slice(SCHEME.length);
  const hash = rest.indexOf("#");
  const paperId = decodeURIComponent(hash < 0 ? rest : rest.slice(0, hash));
  if (!paperId || paperId.includes("/")) return null;
  return { paperId, blockId: hash < 0 ? null : decodeURIComponent(rest.slice(hash + 1)) || null };
}

/** Paper ids a note's Markdown links to. */
export function citedPaperIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(/versio:\/\/paper\/([^\s#)\]>"']+)/g)) {
    try {
      ids.add(decodeURIComponent(match[1]));
    } catch {
      // malformed escape: skip
    }
  }
  return ids;
}

/** Family name for an in-text citation: "Smith, J." / "John Smith" → "Smith"; CJK names stay whole. */
function familyName(author: string): string {
  const name = author.trim();
  if (name.includes(",")) return name.slice(0, name.indexOf(",")).trim();
  if (/[぀-ヿ㐀-鿿]/.test(name)) return name.replace(/\s+/g, "");
  const parts = name.split(/\s+/);
  return parts[parts.length - 1] ?? name;
}

/** "Smith (2023)", "Smith & Lee (2023)", "Smith et al. (2023)"; the title when no author is known. */
export function inTextCitation(c: Pick<NoteCitation, "authors" | "year" | "title">): string {
  const names = c.authors.map(familyName).filter(Boolean);
  const who =
    names.length === 0 ? c.title || "出典不明" : names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names[0]} et al.`;
  return c.year ? `${who} (${c.year})` : who;
}

const text = (value: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const link = (value: string, href: string): JSONContent => text(value, [{ type: "link", attrs: { href } }]);

/** Editor content for a citation: a quote with the original and the source line. */
export function citationContent(c: NoteCitation): JSONContent {
  const quoted = c.text.trim().replace(/\s*\n\s*/g, " ");
  const original = c.original?.trim().replace(/\s*\n\s*/g, " ");
  const source: JSONContent[] = [text(`— ${inTextCitation(c)}`)];
  if (c.page) source.push(text(`, p. ${c.page}`));
  if (c.doi) source.push(text(", "), link(`doi:${c.doi}`, `https://doi.org/${c.doi}`));
  source.push(text(" "), link("Versio で開く", citationLink(c.paperId, c.blockId)));
  const paragraphs: JSONContent[] = [{ type: "paragraph", content: [text(c.kind === "figure" ? quoted : `“${quoted}”`)] }];
  if (original && original !== quoted) {
    paragraphs.push({ type: "paragraph", content: [text("原文: ", [{ type: "italic" }]), text(original, [{ type: "italic" }])] });
  }
  paragraphs.push({ type: "paragraph", content: source });
  return { type: "blockquote", content: paragraphs };
}

const SENTENCE_RE = /[^。！？!?.]+(?:[。！？!?]+|\.(?=\s|$))?\s*/g;

function sentences(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const match of text.matchAll(SENTENCE_RE)) {
    if (match[0].trim()) out.push({ start: match.index!, end: match.index! + match[0].length });
  }
  return out;
}

/**
 * The part of `original` that corresponds to `selected` inside `translated`: when both split into
 * the same number of sentences, the sentences the selection touches; otherwise the whole original.
 */
export function correspondingOriginal(translated: string, original: string, selected: string): string {
  const at = translated.indexOf(selected.trim());
  if (at < 0) return original;
  const ja = sentences(translated);
  const en = sentences(original);
  if (ja.length < 2 || ja.length !== en.length) return original;
  const end = at + selected.trim().length;
  const first = ja.findIndex((s) => s.end > at);
  let last = first;
  while (last + 1 < ja.length && ja[last + 1].start < end) last++;
  if (first < 0) return original;
  return original.slice(en[first].start, en[last].end).trim();
}
