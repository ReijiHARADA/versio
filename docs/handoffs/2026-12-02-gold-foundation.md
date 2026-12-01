---
type: Handoff
title: 抽出の正解データと測り方の基盤
description: 人が確かめた 50 本の核の正解（core gold v2）と採点を作っている途中の状態。
tags: [extraction, evaluation, gold]
status: draft
---

# 抽出の正解データと測り方の基盤（2026-12-02〜）

- **依頼**: 本格的な改善の前に、物差し（正解データと測り方）を強固にする。分野を問わず日本の研究者・学生が読む文書が対象。ユーザーが 50 本を確認する（1 本 5〜10 分）。設計: [2026-12-02-extraction-gold-foundation.md](../superpowers/specs/2026-12-02-extraction-gold-foundation.md)。
- **済み**: 採点 v2（#696、`src/evaluation/gold/`、変異の検査 48 件）。下書きと確認画面（#697）。非公開リポジトリ `ReijiHARADA/versio-gold` を `test-data/core-gold/` に clone（権利の決まりは README）。
- **今**: 最初の 3 本の下書き（CHI '23 `arxiv-2302.11845`、Frontiers `epmc-PMC13616713`、自然言語処理 `jstage-jnlp-30-125`）。ユーザーが `npm run gold:review`（http://127.0.0.1:8790）で確認し、所要時間を測る段階。
- **下書きの作り方**: レイアウトモデルの枠（`<id>/regions.json`、scratchpad の Python + heron int8 で作成。TS 化は未）→ `npx vite-node --script scripts/core-gold-draft.ts -- --ids <id> --force`。Versio の抽出は使わない。
- **候補集め**: J-STAGE の CC BY 誌を雑誌ごとに 1 本ずつ見て探している（scratchpad の `goldtools/jstage_scan.py`）。見つかった CC BY 誌: 自然言語処理、デジタル・ヒューマニティーズ、大学 IR コンソーシアム大会（予稿）、学術情報処理研究、保全生態学研究、地理科学、自由学園最高学部紀要、SPring-8/SACLA 利用研究成果集。
- **わかったこと**: main の抽出は自然言語処理（J-STAGE）の論文で大きく崩れる（ページ全体が表になる、段落が行ごとに切れる）。正解ができたら最初に測る。
- **次の一手**: 3 本の確認の所要時間を見て画面か下書きを直す → 割り当て表（承認済み）どおりに 50 本を集める → 開発用 30・評価用 20 にランダムに分ける。
