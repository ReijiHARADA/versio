import { Extension, InputRule, Node, type AnyExtension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";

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

/** Top-level blocks remember the Markdown they came from, so unedited blocks are written back verbatim. */
const SourceAttrs = Extension.create({
  name: "noteSource",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "blockquote", "bulletList", "orderedList", "taskList", "codeBlock", "table", "horizontalRule", "image"],
        attributes: {
          srcMd: { default: null, rendered: false, keepOnSplit: false },
          srcNorm: { default: null, rendered: false, keepOnSplit: false },
          srcGap: { default: null, rendered: false, keepOnSplit: false },
        },
      },
    ];
  },
});

/**
 * Every syntax the editor can read stays registered whatever the store supports, so nothing in a
 * file is dropped on load; provider capabilities only limit what the toolbar offers to insert.
 */
export function noteExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ["versio"] } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Image,
    RawBlock,
    RawInline,
    SourceAttrs,
  ];
}
