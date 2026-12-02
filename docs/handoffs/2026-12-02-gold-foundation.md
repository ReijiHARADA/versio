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
- **今**（2026-12-03）: 38 本の下書きあり（確認済み 3 本）。開発用 23・評価用 15（分野ごとにランダム、私が中を見た 4 本は開発用）。ユーザーが `npm run gold:review` で確認を進める段階。
- **残り約 12 本**: 英語の HCI 誌 2・工学誌 3・生命誌 1・生命の予稿 1、日本語の工学誌 1・報告 1・縦書き 1・スキャン 1。候補集めの道具は scratchpad の `goldtools/`（`jstage_pick.py` / `epmc_pick.py` / `register.py`、雑誌ごとの計画 JSON）。Europe PMC の PDF 取得は 403 になったため、DOI の出版社ページの `citation_pdf_url` から取る形に変えたが、2026-12-03 は EBI の検索自体が不安定で止めた。
- **下書き**: レイアウトモデルの枠（scratchpad の `regions_core.py`、heron int8）→ `core-gold-draft.ts`。縦書きは列を右から左・段を上から下に読む（#733）が、モデルが縦書きに弱く要確認が多い。スキャンは PDF の OCR の文字の層に頼る。
- **main の抽出の初回の測定**（確認済み 3 本、採点は #722 で較正）: 3 本とも誤りあり。本文が正しく読める要素 CHI 93/101、Frontiers 169/181、自然言語処理 38/88。図の切り抜きが正しい割合 1/12、11/35、0/5。
- **次の一手**: 残り 12 本を集める → ユーザーの確認が進んだら、開発用で main とモデルの経路を測り、日本語の論文から抽出の改善に入る。評価用は節目にだけ数字を見る。
