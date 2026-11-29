---
type: Handoff
title: UI フィードバック一括対応（2026-11-30）
description: ユーザーが列挙した UI 不具合・改善を順に PR にしている途中の状態
tags: [ui, library, tabs, split-view]
status: draft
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

## レビュー待ち（積み重ね PR。上から順にマージ）

- #605 デザイン（フラットボタン＋押下、フォルダ作成ダイアログ、フォルダ色の選択、モーショントークン、インスペクタの動き、カード下端の見切れ）— **比較画像で OK をもらってからマージ**
- #606 利用規約への同意（文面は下書き、公開前に要確認）
- #607 リポジトリ整理（`.cursor`、旧文書を docs/history へ）
- #608 CURRENT_STATE / ROADMAP 同期
- #609 EPUB を epubcheck 準拠に（main 直、独立）

## 未確認

- ⌘V 取り込み（デスクトップ経路 `clipboard_pdf_paths`）と Finder からの複数ドロップは `.app` で手元確認がまだ
- 使わなくなった `services/bibliography/searchReference.ts`（Crossref/OpenAlex 検索）の削除は未着手
