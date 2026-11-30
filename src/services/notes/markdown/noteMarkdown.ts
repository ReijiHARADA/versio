import type { AnyExtension, JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { noteExtensions } from "./extensions";

/**
 * Markdown ⇄ editor document for notes, built not to damage the user's files:
 * - every top-level block keeps its source; a block the user did not change is written back as it was
 * - syntax the editor does not model (HTML, callouts, math, footnote definitions, front matter)
 *   becomes a raw block that is never re-rendered
 */

const FRONT_MATTER_RE = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

type Token = { type: string; raw: string; text?: string };

function isRawToken(token: Token): boolean {
  if (token.type === "html" || token.type === "def") return true;
  const raw = token.raw.trimStart();
  if (token.type === "blockquote" && /^>\s*\[![^\]]+\]/.test(raw)) return true; // Obsidian callout
  if (token.type === "paragraph" && (/^\$\$/.test(raw) || /^\[\^[^\]]+\]:/.test(raw))) return true; // math, footnote def
  return false;
}

export class NoteMarkdown {
  private manager: MarkdownManager;

  constructor(extensions: AnyExtension[] = noteExtensions()) {
    this.manager = new MarkdownManager({ extensions });
  }

  private render(node: JSONContent): string {
    return this.manager.serialize({ type: "doc", content: [node] }).replace(/^\n+|\s+$/g, "");
  }

  parse(markdown: string): JSONContent {
    const content: JSONContent[] = [];
    let body = markdown.replace(/\r\n/g, "\n");
    // Line breaks between the previous block and the next one, as written.
    let gap = "";
    const push = (node: JSONContent) => {
      node.attrs = { ...node.attrs, srcGap: content.length ? Math.max(1, gap.split("\n").length - 1) : 0 };
      content.push(node);
      gap = "";
    };
    const front = FRONT_MATTER_RE.exec(body);
    if (front) {
      push({ type: "rawBlock", attrs: { text: front[0].replace(/\n$/, ""), kind: "frontmatter" } });
      gap = front[0].endsWith("\n") ? "\n" : "";
      body = body.slice(front[0].length);
    }
    const tokens = this.manager.instance.lexer(body) as unknown as Token[];
    for (const token of tokens) {
      if (token.type === "space") {
        gap += token.raw;
        continue;
      }
      const lead = /^(?:[ \t]*\n)*/.exec(token.raw)![0];
      const trimmed = token.raw.slice(lead.length);
      const raw = trimmed.replace(/\s+$/, "");
      gap += lead;
      if (!raw) {
        gap += trimmed;
        continue;
      }
      if (isRawToken(token)) {
        push({ type: "rawBlock", attrs: { text: raw, kind: "markdown" } });
      } else {
        const nodes = this.manager.parse(raw).content ?? [];
        if (nodes.length === 1 && nodes[0].type !== "rawBlock") {
          const node = nodes[0];
          const srcNorm = this.render({ ...node, attrs: { ...node.attrs } });
          node.attrs = { ...node.attrs, srcMd: raw, srcNorm };
          push(node);
        } else {
          for (const node of nodes) push(node);
        }
      }
      gap = trimmed.slice(raw.length);
    }
    return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
  }

  serialize(doc: JSONContent): string {
    let out = "";
    for (const node of doc.content ?? []) {
      const { srcMd, srcNorm, srcGap, ...attrs } = (node.attrs ?? {}) as Record<string, unknown>;
      const md = this.render({ ...node, attrs });
      const kept = srcMd != null && md === srcNorm;
      const block = kept ? (srcMd as string) : md;
      if (!block) continue;
      // Blocks read from the file keep the line breaks they had before them; new ones get a blank line.
      const breaks = (kept || node.type === "rawBlock") && typeof srcGap === "number" && srcGap > 0 ? srcGap : 2;
      out += out ? "\n".repeat(breaks) + block : block;
    }
    return out ? out + "\n" : "";
  }
}
