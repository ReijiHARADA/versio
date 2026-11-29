---
type: Handoff
title: UI フィードバック一括対応（2026-11-30）
description: ユーザーが列挙した UI 不具合・改善を順に PR にしている途中の状態
tags: [ui, library, tabs, split-view]
status: deprecated
---

# UI フィードバック一括対応

**依頼** — 2026-11-30 の列挙のうち、固定（ピン留め）・効果音／触覚・数式／表の抽出は ROADMAP（A8 / A9 / B2、#596）へ。それ以外はすべて対応する。

**worktree** — `app-worktrees/library-feedback`（PR ごとにブランチを積む。dev server は port 5291、Playwright スクリプトは `.cache/fb/`）

## 済み（main にマージ済み）

- #596 ROADMAP に A8 固定・A9 手触り・B2 数式／表
- #597 複数 PDF 取り込み、ゴミ箱の論文の再取り込みで復元、分割中のサイドバーは最後に触った側のペインへ
- #598 ダークモードのタブ継ぎ目・縁の眩しさ、Chrome 式のタブ縮小、検索欄との重なり、取り込み時の暗幕
- #599 リスト表示のフォルダ全幅、設定の入れ子スクロール、ライセンス一覧の整理
- #602 通知スタック、題名で探す→Google Scholar、⌘V 取り込み、右クリックで分割、分割中のドラッグ移動と検索範囲

## マージ済み（続き）

- #605 デザイン、#610 利用規約（#606 の作り直し）、#607 リポジトリ整理、#608 文書同期、#609 EPUB の epubcheck 対応

## 未確認

- ⌘V 取り込み（デスクトップ経路 `clipboard_pdf_paths`）と Finder からの複数ドロップは `.app` で手元確認がまだ
- 使わなくなった `services/bibliography/searchReference.ts`（Crossref/OpenAlex 検索）の削除は未着手
