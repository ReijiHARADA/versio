---
type: Handoff
title: レイアウト検出モデル主導の抽出（並行開発）
description: main の抽出経路を正としたまま、ページ画像のレイアウト検出モデルを主役にした抽出をブランチで育てている途中の状態。
tags: [extraction, layout-model, onnx, experiment]
status: draft
---

# レイアウト検出モデル主導の抽出（2026-12-01〜、並行開発）

- **依頼**: 体感で抽出精度をほぼ 100% に（全てローカル、幅広い人が使える）。**main の今の抽出経路が正**。モデル主導の経路はブランチで並行して開発する（2026-12-02 ユーザー指示）。
- **場所**: ブランチ `exp/layout-model`（origin に push 済み、PR は作らない）、worktree `app-worktrees/layout-model`。main に定期的にリベースする。
- **約束**: フラグなしではブランチの抽出は main と完全一致（要素正解 40 本の出力を突き合わせて確認済み、2026-12-02）。モデルの処理はすべて環境変数の下に置く: `LAYOUT_MODEL=first LAYOUT_MODEL_DIR=heron-int8 LAYOUT_MODEL_CHROME=1 LAYOUT_MODEL_LOCK=1`。
- **モデル**: Docling `docling-layout-heron-onnx`（Apache-2.0）を int8 に量子化（47MB、fp32 と同等）。検出結果は `test-data/extraction-audit/layout-regions/heron-int8/<docId>.json`（gitignore）。作り方は scratchpad の Python（pymupdf 100dpi → 640×640 uint8 → ONNX）。本番では Rust の ONNX Runtime で同梱する案（設計文書はブランチの `docs/superpowers/specs/2026-12-01-layout-model-design.md`、モデル主導に書き直す前の版）。
- **仕組み（ブランチ）**: `pdfLayout.ts` に表・図の枠、欄外、マストヘッドの切り分け、タイトル行の例外。canonical の最後に `resolver/modelLock.ts`（役割の確定、図の範囲、図の中の文字、ACM ジャーナルの大文字の著者行）。`relationResolver.ts` に図だけのページをまたぐ段落の結合。道具: `scripts/lm-dump.ts`（最終ブロック、`CANON=1` / `FIGS=1` / `FULL=1`）、`scripts/lm-trace.ts`（レイアウトのブロック）。
- **物差し**: HCI 30 本 `test-data/hci-gold/`（arXiv cs.HC・CC BY・ACM 形式、`GOLD_DIR=hci-gold MAX_PAGES=40 … fetch-element-gold.ts --hci 30`、ブランチのみ）。gold.json は下書きのコピーでレビュー前。ユーザーの CHI '23 論文 `test-data/user-papers/chi23-collab-ux.pdf`。
- **現状値（main ea95231e 基準）**: HCI タイトル 83.3→86.7%、著者 90.0→95.0%、表のセル 40.8→56.2%、見出しの精度 68%（未着手）。Europe PMC 段落 dev 98.1→98.3%、評価用 97.5→97.8%。ACL 図 92.2→96.9%。既存の物差しで下がる指標なし。
- **わかったこと**: 抽出の 3 段（layout → canonical → projection）の後ろ 2 段がページ内の判定を上書きする。モデルの判定は canonical の最後で確定させると効く。arXiv の段落 82% は主に行内数式の表記差（採点の限界）。
- **次の一手**: HCI の見出しの精度（正解側に ABSTRACT 等が無い分を切り分けてから）、所属、図の切り抜きの残り（CHI 論文 p7 の図 3 上半分）、警告なしの未翻訳・誤警告を `.app` で確認。
