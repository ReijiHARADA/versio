import { isImeComposing } from "../../utils/ime";
import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { create } from "zustand";

/** A block the "/" menu can insert, Notion style. */
export type SlashItem = {
  id: string;
  label: string;
  hint: string;
  /** Extra words that find it ("callout", "hr", "h1", …). */
  keywords: string[];
  needs?: "tables";
  run: (editor: Editor, range: Range) => void;
};

const block = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);

export const SLASH_ITEMS: SlashItem[] = [
  { id: "text", label: "テキスト", hint: "", keywords: ["text", "paragraph", "p"], run: (e, r) => block(e, r).setParagraph().run() },
  { id: "h1", label: "見出し 1", hint: "#", keywords: ["h1", "heading", "midashi"], run: (e, r) => block(e, r).setHeading({ level: 1 }).run() },
  { id: "h2", label: "見出し 2", hint: "##", keywords: ["h2", "heading", "midashi"], run: (e, r) => block(e, r).setHeading({ level: 2 }).run() },
  { id: "h3", label: "見出し 3", hint: "###", keywords: ["h3", "heading", "midashi"], run: (e, r) => block(e, r).setHeading({ level: 3 }).run() },
  { id: "bullet", label: "箇条書き", hint: "-", keywords: ["bullet", "list", "ul"], run: (e, r) => block(e, r).toggleBulletList().run() },
  { id: "ordered", label: "番号付きリスト", hint: "1.", keywords: ["number", "ordered", "list", "ol"], run: (e, r) => block(e, r).toggleOrderedList().run() },
  { id: "todo", label: "ToDo リスト", hint: "[ ]", keywords: ["todo", "task", "check"], run: (e, r) => block(e, r).toggleTaskList().run() },
  { id: "quote", label: "引用", hint: ">", keywords: ["quote", "blockquote", "inyou"], run: (e, r) => block(e, r).toggleBlockquote().run() },
  { id: "callout", label: "コールアウト", hint: "> [!note]", keywords: ["callout", "note", "box"], run: (e, r) => block(e, r).toggleCallout("note").run() },
  { id: "divider", label: "区切り線", hint: "---", keywords: ["divider", "hr", "line", "separator"], run: (e, r) => block(e, r).setHorizontalRule().run() },
  { id: "code", label: "コード", hint: "```", keywords: ["code", "codeblock"], run: (e, r) => block(e, r).toggleCodeBlock().run() },
  {
    id: "table",
    label: "表",
    hint: "",
    keywords: ["table", "hyou"],
    needs: "tables",
    run: (e, r) => block(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
];

export function filterSlashItems(query: string, opts: { tables: boolean }): SlashItem[] {
  const q = query.trim().toLowerCase();
  return SLASH_ITEMS.filter((item) => (item.needs !== "tables" || opts.tables) && (!q || item.label.toLowerCase().includes(q) || item.keywords.some((k) => k.startsWith(q))));
}

type SlashState = {
  open: boolean;
  items: SlashItem[];
  index: number;
  rect: { left: number; top: number; bottom: number } | null;
  choose: ((item: SlashItem) => void) | null;
};

/** The open "/" menu (one editor has focus at a time). */
export const useSlashMenu = create<SlashState>()(() => ({ open: false, items: [], index: 0, rect: null, choose: null }));

const place = (clientRect?: (() => DOMRect | null) | null) => {
  const rect = clientRect?.();
  return rect ? { left: rect.left, top: rect.top, bottom: rect.bottom } : null;
};

/** Typing "/" at the start of a block or after a space opens the block menu. */
export function slashCommands(opts: { tables: boolean }) {
  return Extension.create({
    name: "slashCommands",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          pluginKey: new PluginKey("slashCommands"),
          char: "/",
          allowedPrefixes: [" ", "　"],
          items: ({ query }) => filterSlashItems(query, opts),
          command: ({ editor, range, props }) => props.run(editor, range),
          allow: ({ editor }) => !editor.isActive("codeBlock"),
          render: () => ({
            onStart: (props) =>
              useSlashMenu.setState({ open: props.items.length > 0, items: props.items, index: 0, rect: place(props.clientRect), choose: props.command }),
            onUpdate: (props) =>
              useSlashMenu.setState({ open: props.items.length > 0, items: props.items, index: 0, rect: place(props.clientRect), choose: props.command }),
            onExit: () => useSlashMenu.setState({ open: false, items: [], choose: null }),
            onKeyDown: ({ event }) => {
              const state = useSlashMenu.getState();
              if (!state.open) return false;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                const step = event.key === "ArrowDown" ? 1 : -1;
                useSlashMenu.setState({ index: (state.index + step + state.items.length) % state.items.length });
                return true;
              }
              if (event.key === "Enter" && !isImeComposing(event)) {
                const item = state.items[state.index];
                if (item) state.choose?.(item);
                return true;
              }
              if (event.key === "Escape") {
                useSlashMenu.setState({ open: false });
                return true;
              }
              return false;
            },
          }),
        }),
      ];
    },
  });
}
