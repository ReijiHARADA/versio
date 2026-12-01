import { Lexer, Marked, type Token, type Tokens } from "marked";

// Our own instance: the editor's Markdown extensions register tokenizers on the global `marked`.
const MARKED_OPTIONS = new Marked().defaults;
const lexBlocks = (md: string) => new Lexer(MARKED_OPTIONS).lex(md);
const lexInline = (md: string) => Lexer.lexInline(md, MARKED_OPTIONS);

/**
 * Notion blocks ⇄ Markdown for the note editor, built to leave the page intact:
 * - each top-level Notion block is one Markdown chunk; saving changes only the blocks whose chunk changed
 * - blocks Versio does not edit (toggles, callouts, tables, databases, nested items, …) become an
 *   HTML comment placeholder that the editor shows as read-only and that maps back to the same block
 */

export type RichText = {
  type: string;
  plain_text: string;
  href?: string | null;
  text?: { content: string; link: { url: string } | null };
  equation?: { expression: string };
  annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; code?: boolean; color?: string };
};

export type NotionBlock = { id: string; type: string; has_children?: boolean; [key: string]: unknown };

export type Chunk = { id: string; type: string; md: string; editable: boolean };
export type NewChunk = { md: string; placeholderId: string | null };

const LIST_TYPES = new Set(["bulleted_list_item", "numbered_list_item", "to_do"]);

function escapeMd(text: string): string {
  return text.replace(/([\\`*_[\]<>~])/g, "\\$1");
}

export function richTextToMarkdown(items: RichText[]): string {
  return items
    .map((raw) => {
      const item = { ...raw, plain_text: raw.plain_text ?? raw.text?.content ?? "" };
      if (item.type === "equation") return `$${item.equation?.expression ?? item.plain_text}$`;
      const a = item.annotations ?? {};
      let out = a.code ? `\`${item.plain_text.replace(/`/g, "ˋ")}\`` : escapeMd(item.plain_text);
      if (!out.trim()) return out;
      if (a.strikethrough) out = `~~${out}~~`;
      if (a.italic) out = `*${out}*`;
      if (a.bold) out = `**${out}**`;
      const href = item.text?.link?.url ?? item.href ?? null;
      return href && item.type === "text" ? `[${out}](${href})` : out;
    })
    .join("")
    .replace(/\n/g, "  \n");
}

type Marks = { bold?: boolean; italic?: boolean; strikethrough?: boolean; code?: boolean; link?: string };

/** Notion caps one text item at 2000 characters. */
function textItems(content: string, marks: Marks): object[] {
  const out: object[] = [];
  for (let i = 0; i < content.length; i += 2000) {
    out.push({
      type: "text",
      text: { content: content.slice(i, i + 2000), link: marks.link ? { url: marks.link } : null },
      annotations: { bold: !!marks.bold, italic: !!marks.italic, strikethrough: !!marks.strikethrough, underline: false, code: !!marks.code, color: "default" },
    });
  }
  return out;
}

function inlineTokensToRichText(tokens: Token[] | undefined, marks: Marks): object[] {
  const out: object[] = [];
  for (const token of tokens ?? []) {
    switch (token.type) {
      case "strong":
        out.push(...inlineTokensToRichText((token as Tokens.Strong).tokens, { ...marks, bold: true }));
        break;
      case "em":
        out.push(...inlineTokensToRichText((token as Tokens.Em).tokens, { ...marks, italic: true }));
        break;
      case "del":
        out.push(...inlineTokensToRichText((token as Tokens.Del).tokens, { ...marks, strikethrough: true }));
        break;
      case "codespan":
        out.push(...textItems((token as Tokens.Codespan).text, { ...marks, code: true }));
        break;
      case "link": {
        const link = token as Tokens.Link;
        const href = /^(https?:|mailto:)/.test(link.href) ? link.href : undefined;
        out.push(...inlineTokensToRichText(link.tokens, { ...marks, link: href }));
        if (!href && /^versio:/.test(link.href)) out.push(...textItems(` (${link.href})`, marks));
        break;
      }
      case "br":
        out.push(...textItems("\n", marks));
        break;
      case "text": {
        const text = token as Tokens.Text;
        if (text.tokens?.length) out.push(...inlineTokensToRichText(text.tokens, marks));
        else out.push(...textItems(decode(text.text), marks));
        break;
      }
      case "escape":
        out.push(...textItems((token as Tokens.Escape).text, marks));
        break;
      default:
        out.push(...textItems(decode((token as { raw: string }).raw), marks));
    }
  }
  return out;
}

function decode(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function markdownInlineToRichText(md: string): object[] {
  return inlineTokensToRichText(lexInline(md), {});
}

function plain(items: RichText[] | undefined): string {
  return (items ?? []).map((item) => item.plain_text ?? item.text?.content ?? "").join("");
}

function placeholder(block: NotionBlock): string {
  const data = block[block.type] as { rich_text?: RichText[]; title?: string } | undefined;
  const preview = (plain(data?.rich_text) || data?.title || "").replace(/-->/g, "—>").slice(0, 200);
  return `<!-- notion:${block.id} ${block.type}${preview ? `\n${preview}` : ""}\n-->`;
}

/** One Notion block as Markdown; blocks Versio does not edit become a placeholder. */
export function blockToChunk(block: NotionBlock): Chunk {
  const data = block[block.type] as Record<string, unknown> | undefined;
  const rich = (data?.rich_text ?? []) as RichText[];
  const make = (md: string): Chunk => ({ id: block.id, type: block.type, md, editable: true });
  if (block.has_children || !data) return { id: block.id, type: block.type, md: placeholder(block), editable: false };
  switch (block.type) {
    case "paragraph":
      return make(richTextToMarkdown(rich));
    case "heading_1":
    case "heading_2":
    case "heading_3":
      if (data.is_toggleable) break;
      return make(`${"#".repeat(Number(block.type.slice(-1)))} ${richTextToMarkdown(rich)}`);
    case "bulleted_list_item":
      return make(`- ${richTextToMarkdown(rich)}`);
    case "numbered_list_item":
      return make(`1. ${richTextToMarkdown(rich)}`);
    case "to_do":
      return make(`- [${data.checked ? "x" : " "}] ${richTextToMarkdown(rich)}`);
    case "quote":
      return make(
        richTextToMarkdown(rich)
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n")
      );
    case "callout": {
      // Edits send only the text, so the page keeps the callout's icon and colour.
      const body = richTextToMarkdown(rich)
        .split("\n")
        .map((line) => (line.trim() ? `> ${line}` : ">"))
        .join("\n");
      return make(rich.length ? `> [!note]\n${body}` : "> [!note]");
    }
    case "code": {
      const language = String(data.language ?? "plain text");
      const body = plain(rich);
      const fence = body.includes("```") ? "~~~~" : "```";
      return make(`${fence}${language === "plain text" ? "" : language}\n${body}\n${fence}`);
    }
    case "divider":
      return make("---");
    case "image": {
      const image = data as { type?: string; external?: { url: string }; file?: { url: string }; caption?: RichText[] };
      // Uploaded files have expiring URLs: keep them as placeholders so a save never writes a dead link
      // back. The placeholder carries the current URL so the editor can still show the picture.
      if (image.type === "file" && image.file?.url && /^https:\/\//.test(image.file.url)) {
        return { id: block.id, type: block.type, md: `<!-- notion:${block.id} image\n${image.file.url.replace(/-->/g, "")}\n-->`, editable: false };
      }
      if (image.type !== "external" || !image.external) break;
      return make(`![${escapeMd(plain(image.caption))}](${image.external.url})`);
    }
  }
  return { id: block.id, type: block.type, md: placeholder(block), editable: false };
}

/** The page as Markdown: list items of one list on consecutive lines, other blocks a blank line apart. */
export function chunksToMarkdown(chunks: { type: string; md: string }[]): string {
  let out = "";
  chunks.forEach((chunk, i) => {
    const prev = chunks[i - 1];
    const sep = !prev ? "" : LIST_TYPES.has(chunk.type) && prev.type === chunk.type ? "\n" : "\n\n";
    out += sep + chunk.md;
  });
  return out ? out + "\n" : "";
}

/** `src` of an image uploaded from Versio and not yet attached to the page. */
export const NOTION_UPLOAD_SCHEME = "notion-upload:";

export function notionUploadId(src: string): string | null {
  if (!src.startsWith(NOTION_UPLOAD_SCHEME)) return null;
  const id = src.slice(NOTION_UPLOAD_SCHEME.length);
  return /^[0-9a-f-]{8,64}$/i.test(id) ? id : null;
}

/** The page's Markdown without the expiring URLs of uploaded images, for revisions that only change with the page. */
export function stableNotionMarkdown(md: string): string {
  return md.replace(/^(<!-- notion:\S+ image\n)https:\/\/\S+$/gm, "$1");
}

const PLACEHOLDER_RE = /^<!-- notion:(\S+) /;

/** Editor Markdown back into block-sized chunks (a list splits into its items). */
export function markdownToChunks(md: string): NewChunk[] {
  const out: NewChunk[] = [];
  for (const token of lexBlocks(md)) {
    if (token.type === "space") continue;
    if (token.type === "list") {
      for (const item of (token as Tokens.List).items) {
        const raw = item.raw.replace(/\s+$/, "");
        out.push({ md: raw, placeholderId: null });
      }
      continue;
    }
    const raw = token.raw.replace(/^\n+/, "").replace(/\s+$/, "");
    if (!raw) continue;
    out.push({ md: raw, placeholderId: PLACEHOLDER_RE.exec(raw)?.[1] ?? null });
  }
  return out;
}

/** Comparison key: list markers and numbering do not count as edits. */
export function chunkKey(md: string): string {
  return md.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+/, "$1- ").trim();
}

/** Notion block JSON for a new or edited chunk. */
export function chunkToBlock(md: string): { type: string; [key: string]: unknown } {
  const token = lexBlocks(md).find((t) => t.type !== "space");
  const rich = (text: string) => ({ rich_text: markdownInlineToRichText(text) });
  if (!token) return { type: "paragraph", paragraph: rich("") };
  switch (token.type) {
    case "heading": {
      const heading = token as Tokens.Heading;
      const level = Math.min(3, heading.depth);
      return { type: `heading_${level}`, [`heading_${level}`]: rich(heading.text) };
    }
    case "list": {
      const list = token as Tokens.List;
      const item = list.items[0];
      const text = item.text.split("\n")[0];
      if (item.task) return { type: "to_do", to_do: { ...rich(text.replace(/^\[[ xX]\]\s*/, "")), checked: !!item.checked } };
      const type = list.ordered ? "numbered_list_item" : "bulleted_list_item";
      const nested = item.text.split("\n").slice(1).join("\n").trim();
      const children = nested ? markdownToChunks(nested.replace(/^ {2,4}/gm, "")).map((c) => chunkToBlock(c.md)) : [];
      return { type, [type]: { ...rich(text), ...(children.length ? { children } : {}) } };
    }
    case "blockquote": {
      const text = (token as Tokens.Blockquote).text;
      const callout = /^\[![\w-]+\][+-]?[ \t]*(.*)(?:\n([\s\S]*))?$/.exec(text);
      if (callout) {
        const body = [callout[1], callout[2] ?? ""].filter((part) => part.trim()).join("\n");
        return { type: "callout", callout: rich(body.replace(/\n/g, "  \n")) };
      }
      return { type: "quote", quote: rich(text.replace(/\n/g, "  \n")) };
    }
    case "code": {
      const code = token as Tokens.Code;
      return { type: "code", code: { rich_text: textItems(code.text, {}), language: code.lang || "plain text" } };
    }
    case "hr":
      return { type: "divider", divider: {} };
    case "paragraph": {
      const para = token as Tokens.Paragraph;
      const only = para.tokens?.length === 1 ? para.tokens[0] : null;
      if (only?.type === "image" && /^https?:/.test((only as Tokens.Image).href)) {
        const image = only as Tokens.Image;
        return { type: "image", image: { type: "external", external: { url: image.href }, caption: markdownInlineToRichText(image.text) } };
      }
      const upload = only?.type === "image" ? notionUploadId((only as Tokens.Image).href) : null;
      if (upload) {
        const image = only as Tokens.Image;
        return { type: "image", image: { type: "file_upload", file_upload: { id: upload }, caption: markdownInlineToRichText(image.text) } };
      }
      return { type: "paragraph", paragraph: rich(para.text) };
    }
    default:
      // Tables, HTML and other syntax Notion blocks do not map to: keep the source as text.
      return { type: "paragraph", paragraph: { rich_text: textItems(token.raw.trim(), {}) } };
  }
}

export type PageOp =
  | { op: "update"; id: string; block: { type: string; [key: string]: unknown } }
  | { op: "delete"; id: string }
  /** `after`: an existing block id, "previous" (right after the blocks the previous insert created), or "start". */
  | { op: "insert"; after: string; blocks: { type: string; [key: string]: unknown }[] };

/**
 * Edits that turn the page's blocks into the edited Markdown, touching only changed blocks:
 * unchanged chunks are kept (matched by longest common subsequence), a changed chunk of the same
 * block type is updated in place, and the rest are deleted / inserted. Inserts go after the block
 * placed just before them (`after` the previous kept, updated or inserted block).
 */
export function planPageUpdate(old: Chunk[], next: NewChunk[]): PageOp[] {
  const a = old.map((c) => (c.editable ? chunkKey(c.md) : `placeholder:${c.id}`));
  const b = next.map((c) => (c.placeholderId ? `placeholder:${c.placeholderId}` : chunkKey(c.md)));
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);

  const ops: PageOp[] = [];
  let anchor = "start";
  let anchorFromInsert = false;
  const insert = (md: string) => {
    const last = ops[ops.length - 1];
    if (last?.op === "insert" && anchorFromInsert) last.blocks.push(chunkToBlock(md));
    else ops.push({ op: "insert", after: anchorFromInsert ? "previous" : anchor, blocks: [chunkToBlock(md)] });
    anchorFromInsert = true;
  };
  // A block Versio shows read-only (child page, database, toggle with children, table, …) is never
  // deleted, even when its placeholder left the editor (a paste over a selected placeholder does
  // that): deleting a child_page block sends the whole page to Notion's trash.
  const remove = (chunk: Chunk) => {
    if (chunk.editable) return void ops.push({ op: "delete", id: chunk.id });
    anchor = chunk.id;
    anchorFromInsert = false;
  };
  const flush = (oldU: Chunk[], newU: NewChunk[]) => {
    const pairs = Math.min(oldU.length, newU.length);
    for (let k = 0; k < pairs; k++) {
      const block = chunkToBlock(newU[k].md);
      if (oldU[k].editable && !newU[k].placeholderId && block.type === oldU[k].type) {
        ops.push({ op: "update", id: oldU[k].id, block });
        anchor = oldU[k].id;
        anchorFromInsert = false;
      } else {
        remove(oldU[k]);
        if (!newU[k].placeholderId) insert(newU[k].md);
      }
    }
    for (const chunk of oldU.slice(pairs)) remove(chunk);
    for (const chunk of newU.slice(pairs)) if (!chunk.placeholderId) insert(chunk.md);
  };

  let i = 0;
  let j = 0;
  let oldU: Chunk[] = [];
  let newU: NewChunk[] = [];
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush(oldU, newU);
      oldU = [];
      newU = [];
      anchor = old[i].id;
      anchorFromInsert = false;
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) newU.push(next[j++]);
    else oldU.push(old[i++]);
  }
  flush(oldU, newU);
  return ops;
}
