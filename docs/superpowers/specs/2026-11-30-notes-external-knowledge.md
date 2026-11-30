---
type: Spec
title: ノート機能と外部ナレッジ管理ツール連携
description: 論文の知識をユーザーの既存ノート環境（ローカル Markdown / Obsidian / Notion）へ直接書くノート機能の設計と実装順序
tags: [notes, obsidian, notion, editor, tabs, split-view]
status: draft
---

# ノート機能と外部ナレッジ管理ツール連携 — 設計

日付: 2026-11-30

## 目的

- 論文から得た知識の蓄積・統合・研究への活用を支援する。Versio 独自のナレッジ管理ツールは作らない。
- 外部ノートを正本とし、エクスポートではなく直接閲覧・編集する。Versio を消しても本文と出典は外部で読める。

## 決定事項

- UI は Versio 自前の React UI。外部アプリの WebView は埋め込まない（GPUI への移行はしない）。
- ノートは 5 つ目の route `/note/:noteId`。AGENTS.md の route 規則を更新する。
- タブは `note:<noteId>`。既存のタブ・分割・ドラッグ・コンテキストメニューをそのまま使う。
- 既存のコメント（annotation / NotesPanel / Memo）は変更しない。ノートとは独立。

## 識別子

- `noteId = <providerId>:<ref>`。`ref` は provider 内の参照（ローカル / Obsidian はルート相対パス、Notion は page id）。
- タブと route は `encodeURIComponent(noteId)`。

## Note Provider Interface

```ts
interface NoteProvider {
  id: string;                       // "local" | "obsidian:<vaultId>" | "notion"
  capabilities: NoteCapabilities;   // images, tables, rename, watch, ...
  list(): Promise<NoteSummary[]>;
  read(ref): Promise<{ markdown | blocks, revision }>;
  write(ref, content, baseRevision): Promise<{ revision } | { conflict }>;
  create(title): Promise<NoteSummary>;
}
```

- 保存は `baseRevision` 一致時だけ。ずれていれば競合として UI に出し、上書きしない。
- ローカル系の revision は内容の SHA-256。Notion は `last_edited_time`。
- ファイル I/O は Rust コマンド。対象はアプリ管理の `<AppData>/notes/` か、ユーザーが選んだ Vault の内側だけ（任意 absolute path への write API は作らない）。書き込みは一時ファイル → rename。
- 外部連携を設定していないときは `local` provider（`<AppData>/notes/`）。

## エディタ

- ProseMirror 系（Tiptap）。日本語 IME、Undo/Redo、Markdown ショートカット、見出し・太字・斜体・リスト・引用・リンク・画像・表。
- 未対応の構文 / ブロックは編集不可の塊として保持して書き戻す（壊さない）。
- 自動保存は debounce。閉じる・終了時は flush。
- provider の capabilities で使えない書式を出さない。

## 論文との連携

- 本文・図表をノートへドラッグ（pointer 追跡。HTML5 DnD は WKWebView で drop が来ない）。
- 引用は Versio 外でも読める Markdown にする:

  ```md
  > 訳文
  > 原文: "original"
  > — Smith et al. (2023), p.4, doi:10.xxxx [↗](versio://paper/<paperId>#<blockId>)
  ```

- `versio://` は paperId と blockId だけを受け、パスは受けない。
- 逆参照（論文 → ノート）はノートを走査して SQLite に作る再構築可能な索引。正本ではない。

## Notion

- 初期は Internal Integration トークンを貼り付けて Keychain に保存。共有されたページだけが対象。
- API は Rust から呼ぶ（トークンを WebView に出さない）。3 req/s のキュー + backoff。
- 書き戻しは変わったブロックだけ。編集前に `last_edited_time` を確認して競合判定。

## 実装順序（PR 単位）

1. タブ・route・ペインの汎用化、`local` provider、ノートの作成と一覧（仮の平文エディタ）
2. Tiptap エディタ（IME / Undo / 自動保存 / Markdown 往復）
3. Obsidian Vault 選択、外部変更検知（notify）、競合 UI
4. 引用 DnD、出典自動付与、原文対応、逆参照、該当箇所への移動
5. Notion（読む → 作る → 編集）
6. 外部変更・削除・オフライン・トークン失効・同時編集の検証
