import { Extension, InputRule, Node, type AnyExtension, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import { NOTE_LINK_SCHEME } from "../types";

/**
 * Markdown the editor does not model (HTML, callouts, math, footnote definitions, front matter).
 * Shown as source and written back byte for byte.
 */
export const RawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      text: { default: "", rendered: false },
      kind: { default: "markdown", rendered: false },
      srcGap: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: "pre[data-raw-block]", getAttrs: (el) => ({ text: (el as HTMLElement).textContent ?? "" }) }];
  },
  renderHTML({ node }) {
    const text = String(node.attrs.text);
    // A Notion block Versio does not edit: name it and show its text instead of the comment syntax.
    const notion = /^<!-- notion:\S+ (\S+)\n?([\s\S]*?)\n?-->$/.exec(text);
    if (notion?.[1] === "image" && /^https:\/\/\S+$/.test(notion[2])) {
      const label = "Notion の画像（Versio では編集できません）";
      return ["figure", { "data-raw-block": "notion-image", contenteditable: "false", title: label }, ["img", { src: notion[2], alt: "" }]];
    }
    if (notion?.[1] === "child_page") {
      // A child page: a link that opens it as a note (Notion block ids are the page ids).
      const id = /^<!-- notion:(\S+) /.exec(text)?.[1] ?? "";
      const title = notion[2] || "無題";
      return ["a", { "data-raw-block": "notion-page", contenteditable: "false", href: `${NOTE_LINK_SCHEME}notion:${id}`, title: `「${title}」を開く` }, title];
    }
    if (notion) {
      const label = `Notion の ${notion[1]}（Versio では編集できません）`;
      return ["pre", { "data-raw-block": "notion", contenteditable: "false", title: label }, notion[2] ? `${label}\n${notion[2]}` : label];
    }
    return ["pre", { "data-raw-block": node.attrs.kind, contenteditable: "false" }, text];
  },
  renderMarkdown(node) {
    return node.attrs?.text ?? "";
  },
});

const RAW_INLINE_RE = /^(?:!?\[\[[^\]\n]+\]\]|\[\^[^\]\s]+\](?!:))/;

/** Inline syntax kept verbatim: Obsidian `[[links]]` / `![[embeds]]` and footnote refs `[^1]`. */
export const RawInline = Node.create({
  name: "rawInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { text: { default: "", rendered: false } };
  },
  parseHTML() {
    return [{ tag: "span[data-raw-inline]", getAttrs: (el) => ({ text: (el as HTMLElement).textContent ?? "" }) }];
  },
  renderHTML({ node }) {
    return ["span", { "data-raw-inline": "", contenteditable: "false" }, node.attrs.text];
  },
  renderText({ node }) {
    return node.attrs.text;
  },
  parseMarkdown(token, helpers) {
    return helpers.createNode("rawInline", { text: token.raw });
  },
  renderMarkdown(node) {
    return node.attrs?.text ?? "";
  },
  markdownTokenizer: {
    name: "rawInline",
    level: "inline",
    start(src: string) {
      const i = src.search(/!?\[\[|\[\^/);
      return i;
    },
    tokenize(src: string) {
      const match = RAW_INLINE_RE.exec(src);
      if (!match) return;
      return { type: "rawInline", raw: match[0], text: match[0] };
    },
  },
  addInputRules() {
    return [
      new InputRule({
        find: /(!?\[\[[^\]\n]+\]\])$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ text: match[1] }));
        },
      }),
    ];
  },
});

const CALLOUT_HEAD = /^ {0,3}> ?\[!([A-Za-z][\w-]*)\][+-]?[ \t]*(.*)$/;

/** Labels for the common Obsidian / GitHub callout types. */
export const CALLOUT_LABELS: Record<string, string> = {
  note: "メモ",
  info: "情報",
  tip: "ヒント",
  important: "重要",
  warning: "注意",
  caution: "警告",
  question: "質問",
  quote: "引用",
  summary: "要約",
  example: "例",
};

/**
 * Callout box (Notion's callout, Obsidian's `> [!note] Title`). Its body is ordinary blocks; in
 * Markdown it is a blockquote whose first line names the type.
 */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { type: { default: "note", rendered: false }, title: { default: "", rendered: false } };
  },
  parseHTML() {
    return [
      {
        tag: "div[data-callout]",
        contentElement: "div[data-callout-body]",
        getAttrs: (el) => ({ type: (el as HTMLElement).dataset.callout || "note", title: (el as HTMLElement).dataset.calloutTitle || "" }),
      },
    ];
  },
  renderHTML({ node }) {
    const type = String(node.attrs.type).toLowerCase();
    const label = node.attrs.title || CALLOUT_LABELS[type] || type;
    return [
      "div",
      { "data-callout": type, "data-callout-title": node.attrs.title },
      ["div", { "data-callout-head": "", contenteditable: "false" }, label],
      ["div", { "data-callout-body": "" }, 0],
    ];
  },
  parseMarkdown(token, helpers) {
    const t = token as unknown as { calloutType: string; title: string; tokens?: unknown[] };
    const children = (helpers.parseBlockChildren ?? helpers.parseChildren)((t.tokens ?? []) as never[]);
    return helpers.createNode("callout", { type: t.calloutType, title: t.title }, children.length ? children : [helpers.createNode("paragraph")]);
  },
  renderMarkdown(node, h) {
    const head = `> [!${node.attrs?.type ?? "note"}]${node.attrs?.title ? ` ${node.attrs.title}` : ""}`;
    const body = (node.content ?? [])
      .map((child: JSONContent, index: number) =>
        (h.renderChild?.(child, index) ?? h.renderChildren([child]))
          .split("\n")
          .map((line: string) => (line.trim() === "" ? ">" : `> ${line}`))
          .join("\n")
      )
      .join("\n>\n");
    return body.replace(/^> ?$/, "") ? `${head}\n${body}` : head;
  },
  markdownTokenizer: {
    name: "callout",
    level: "block",
    start(src: string) {
      const match = /^ {0,3}> ?\[!/m.exec(src);
      return match ? match.index : -1;
    },
    tokenize(src, _tokens, lexer) {
      const block = /^(?: {0,3}>[^\n]*(?:\n|$))+/.exec(src);
      if (!block) return;
      const lines = block[0].replace(/\n$/, "").split("\n");
      const head = CALLOUT_HEAD.exec(lines[0]);
      if (!head) return;
      const inner = lines
        .slice(1)
        .map((line) => line.replace(/^ {0,3}> ?/, ""))
        .join("\n");
      return { type: "callout", raw: block[0], calloutType: head[1].toLowerCase(), title: head[2].trim(), tokens: lexer.blockTokens(inner) };
    },
  },
  addCommands() {
    return {
      toggleCallout:
        (type = "note") =>
        ({ commands, editor }) =>
          editor.isActive(this.name) ? commands.lift(this.name) : commands.wrapIn(this.name, { type }),
    };
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: { toggleCallout: (type?: string) => ReturnType };
  }
}

/** Top-level blocks remember the Markdown they came from, so unedited blocks are written back verbatim. */
const SourceAttrs = Extension.create({
  name: "noteSource",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "blockquote", "callout", "bulletList", "orderedList", "taskList", "codeBlock", "table", "horizontalRule", "image"],
        attributes: {
          srcMd: { default: null, rendered: false, keepOnSplit: false },
          srcNorm: { default: null, rendered: false, keepOnSplit: false },
          srcGap: { default: null, rendered: false, keepOnSplit: false },
        },
      },
    ];
  },
});

export type NoteImageResolver = (src: string) => Promise<string | null>;

/**
 * Images whose Markdown `src` is a path in the note's store (or a Notion upload): the node keeps
 * the `src` as written and the view shows what `resolve` finds for it.
 */
const NoteImage = Image.extend<{ resolve: NoteImageResolver | null } & Record<string, unknown>>({
  addOptions() {
    return { ...this.parent?.(), resolve: null };
  },
  addNodeView() {
    const resolve = this.options.resolve as NoteImageResolver | null;
    if (!resolve) return null;
    return ({ node: initial }) => {
      const img = document.createElement("img");
      let shown: string | null = null;
      const show = (node: typeof initial) => {
        img.alt = String(node.attrs.alt ?? "");
        if (node.attrs.title) img.title = String(node.attrs.title);
        const src = String(node.attrs.src ?? "");
        if (src === shown) return;
        shown = src;
        img.removeAttribute("src");
        void resolve(src).then((url) => {
          if (shown === src && url) img.src = url;
        });
      };
      show(initial);
      return {
        dom: img,
        update: (node) => {
          if (node.type !== initial.type) return false;
          show(node);
          return true;
        },
      };
    };
  },
});

/**
 * Every syntax the editor can read stays registered whatever the store supports, so nothing in a
 * file is dropped on load; provider capabilities only limit what the toolbar offers to insert.
 */
export function noteExtensions(options: { resolveImage?: NoteImageResolver } = {}): AnyExtension[] {
  return [
    StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ["versio"] } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    NoteImage.configure({ resolve: options.resolveImage ?? null }),
    Callout,
    RawBlock,
    RawInline,
    SourceAttrs,
  ];
}
