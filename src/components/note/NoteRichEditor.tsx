import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { noteExtensions, type NoteImageResolver } from "../../services/notes/markdown/extensions";
import { NoteMarkdown } from "../../services/notes/markdown/noteMarkdown";
import type { NoteCapabilities } from "../../services/notes/types";
import { citationBlocks, type NoteCitation } from "../../services/notes/citation";
import { registerCitationDropTarget } from "./citationDrag";
import { createPortal } from "react-dom";
import { slashCommands, useSlashMenu } from "./slashCommands";
import styles from "./NoteRichEditor.module.css";
import { isImeComposing } from "../../utils/ime";

let shared: NoteMarkdown | null = null;
const noteMarkdown = () => (shared ??= new NoteMarkdown());

type Props = {
  markdown: string;
  capabilities: NoteCapabilities;
  onChange: (markdown: string) => void;
  /** Called with the editor once it exists. */
  onReady?: (editor: Editor | null) => void;
  /** A link in the note was clicked (⌘-click for web links, any click for `versio://` links). */
  onOpenLink?: (href: string) => void;
  /** What an image `src` in the note shows as (store paths, Notion uploads). */
  resolveImage?: NoteImageResolver;
  /** Copies a dropped figure's image into the note's store; returns the `src` to insert, or null. */
  saveCitationImage?: (citation: NoteCitation) => Promise<string | null>;
};

/**
 * WYSIWYG Markdown editor (Tiptap / ProseMirror). Undo/redo, IME and Markdown shortcuts
 * (`# `, `- `, `> `, `**bold**`, `[ ] `, ``` ``` ```) come from the extensions. Mounted once per
 * loaded version of the note: a reload remounts it instead of patching content under the cursor.
 */
export function NoteRichEditor({ markdown, capabilities, onChange, onReady, onOpenLink, resolveImage, saveCitationImage }: Props) {
  const saveImageRef = useRef(saveCitationImage);
  saveImageRef.current = saveCitationImage;
  const tablesRef = useRef(capabilities.tables);
  tablesRef.current = capabilities.tables;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onOpenLinkRef = useRef(onOpenLink);
  onOpenLinkRef.current = onOpenLink;
  const rootRef = useRef<HTMLDivElement>(null);
  /** Where a citation dragged over the note would land (y inside the root). */
  const [dropY, setDropY] = useState<number | null>(null);
  const initial = useMemo(() => noteMarkdown().parse(markdown), [markdown]);
  const editor = useEditor({
    extensions: [
      ...noteExtensions({ resolveImage }),
      slashCommands({ tables: capabilities.tables }),
      Placeholder.configure({ placeholder: "「/」でブロックを追加（見出し・リスト・コールアウト・区切り線…）" }),
    ],
    content: initial,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: styles.prose, "aria-label": "ノート本文", spellcheck: "false" },
      handleDOMEvents: {
        // WebKit sends the Enter that confirms an IME candidate after compositionend, so
        // ProseMirror no longer sees a composition and splits the block. Skip that keydown.
        keydown: (_view, event) => isImeComposing(event),
      },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]");
        const href = anchor?.getAttribute("href");
        if (!href) return false;
        if (!href.startsWith("versio://") && !(event.metaKey || event.ctrlKey)) return false;
        event.preventDefault();
        onOpenLinkRef.current?.(href);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => onChangeRef.current(noteMarkdown().serialize(e.getJSON())),
  });

  useEffect(() => {
    onReady?.(editor);
    return () => onReady?.(null);
  }, [editor, onReady]);

  // Citations dragged from a paper land between top-level blocks, before or after the one under the pointer.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const landing = (y: number): { pos: number; y: number } => {
      const { doc } = editor.state;
      const rootTop = root.getBoundingClientRect().top;
      let last = { pos: 0, y: 0 };
      for (let i = 0, pos = 0; i < doc.childCount; pos += doc.child(i).nodeSize, i++) {
        const dom = editor.view.nodeDOM(pos);
        if (!(dom instanceof HTMLElement)) continue;
        const rect = dom.getBoundingClientRect();
        if (y < rect.top + rect.height / 2) return { pos, y: rect.top - rootTop };
        last = { pos: pos + doc.child(i).nodeSize, y: rect.bottom - rootTop };
      }
      return last;
    };
    return registerCitationDropTarget({
      element: root,
      preview: (_x, y) => setDropY(landing(y).y),
      clear: () => setDropY(null),
      drop: (citation, _x, y) => {
        setDropY(null);
        const { pos } = landing(y);
        void (async () => {
          let imageSrc: string | null = null;
          if (citation.image && saveImageRef.current) {
            imageSrc = await saveImageRef.current(citation).catch((error: unknown) => {
              console.warn("[notes] figure image not saved", error);
              return null;
            });
          }
          if (editor.isDestroyed) return;
          editor
            .chain()
            .insertContentAt(Math.min(pos, editor.state.doc.content.size), [
              ...citationBlocks(citation, { imageSrc, tables: tablesRef.current }),
              { type: "paragraph" },
            ])
            .focus()
            .run();
        })();
      },
    });
  }, [editor]);

  return (
    <div ref={rootRef} className={styles.root} data-note-drop-target="">
      {dropY != null && <div className={styles.dropLine} style={{ top: dropY }} aria-hidden />}
      <Toolbar editor={editor} capabilities={capabilities} />
      <EditorContent editor={editor} className={styles.content} />
      <SlashMenu />
    </div>
  );
}

function Toolbar({ editor, capabilities }: { editor: Editor; capabilities: NoteCapabilities }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      callout: e.isActive("callout"),
      link: e.isActive("link"),
      table: e.isActive("table"),
    }),
  });
  const chain = () => editor.chain().focus();
  /** URL being typed for the selection's link (null: toolbar shows the buttons). */
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const setLink = () => setLinkDraft((editor.getAttributes("link").href as string | undefined) ?? "https://");
  const applyLink = (href: string) => {
    setLinkDraft(null);
    if (href.trim() === "") chain().extendMarkRange("link").unsetLink().run();
    else chain().extendMarkRange("link").setLink({ href: href.trim() }).run();
  };
  if (linkDraft != null) {
    return (
      <div className={styles.toolbar} role="toolbar" aria-label="リンク">
        <input
          className={styles.linkInput}
          autoFocus
          value={linkDraft}
          aria-label="リンク先の URL"
          onChange={(event) => setLinkDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeComposing(event)) applyLink(linkDraft);
            if (event.key === "Escape") {
              setLinkDraft(null);
              editor.commands.focus();
            }
          }}
        />
        <button type="button" className={styles.tool} onClick={() => applyLink(linkDraft)}>
          設定
        </button>
        <button type="button" className={styles.tool} onClick={() => applyLink("")}>
          解除
        </button>
      </div>
    );
  }
  const items: { key: string; label: string; title: string; on: boolean; run: () => void; hidden?: boolean }[] = [
    { key: "h2", label: "H2", title: "見出し 2（## ）", on: active.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    { key: "h3", label: "H3", title: "見出し 3（### ）", on: active.h3, run: () => chain().toggleHeading({ level: 3 }).run() },
    { key: "bold", label: "B", title: "太字（⌘B）", on: active.bold, run: () => chain().toggleBold().run() },
    { key: "italic", label: "I", title: "斜体（⌘I）", on: active.italic, run: () => chain().toggleItalic().run() },
    { key: "bullet", label: "•", title: "箇条書き（- ）", on: active.bullet, run: () => chain().toggleBulletList().run() },
    { key: "ordered", label: "1.", title: "番号付きリスト（1. ）", on: active.ordered, run: () => chain().toggleOrderedList().run() },
    { key: "task", label: "☑", title: "チェックリスト（[ ] ）", on: active.task, run: () => chain().toggleTaskList().run() },
    { key: "quote", label: "❝", title: "引用（> ）", on: active.quote, run: () => chain().toggleBlockquote().run() },
    { key: "callout", label: "💡", title: "コールアウト（/callout）", on: active.callout, run: () => chain().toggleCallout("note").run() },
    { key: "divider", label: "—", title: "区切り線（---）", on: false, run: () => chain().setHorizontalRule().run() },
    { key: "link", label: "🔗", title: "リンク", on: active.link, run: setLink },
    {
      key: "table",
      label: "表",
      title: "表を挿入",
      on: active.table,
      hidden: !capabilities.tables,
      run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ];
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="書式">
      {items
        .filter((item) => !item.hidden)
        .map((item) => (
          <button
            key={item.key}
            type="button"
            className={`${styles.tool} ${item.on ? styles.toolOn : ""}`}
            title={item.title}
            aria-label={item.title}
            aria-pressed={item.on}
            onMouseDown={(event) => event.preventDefault()}
            onClick={item.run}
          >
            {item.label}
          </button>
        ))}
    </div>
  );
}

/** The "/" block menu, beside the caret. */
function SlashMenu() {
  const { open, items, index, rect, choose } = useSlashMenu();
  if (!open || !rect || items.length === 0) return null;
  const below = rect.bottom + 280 < window.innerHeight;
  return createPortal(
    <div
      className={styles.slashMenu}
      role="listbox"
      aria-label="ブロックを追加"
      style={below ? { left: rect.left, top: rect.bottom + 6 } : { left: rect.left, bottom: window.innerHeight - rect.top + 6 }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={i === index}
          className={`${styles.slashItem} ${i === index ? styles.slashItemOn : ""}`}
          onMouseEnter={() => useSlashMenu.setState({ index: i })}
          onClick={() => choose?.(item)}
        >
          <span>{item.label}</span>
          {item.hint && <span className={styles.slashHint}>{item.hint}</span>}
        </button>
      ))}
    </div>,
    document.body
  );
}
