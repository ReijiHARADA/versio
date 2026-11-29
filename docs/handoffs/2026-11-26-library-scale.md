---
type: Handoff
title: 論文 1000〜10000 本に耐える
description: ライブラリ規模ベンチで見つけたボトルネックを順に直す作業の途中の状態。
tags: [performance, sqlite, library, search]
status: deprecated
---

# 論文 1000〜10000 本に耐える（2026-11-26〜）

- **依頼**: 論文が 1000〜10000 本になっても動くようにする。直す順番（[ベンチ文書](../research/library-scale-bench-2026-11.md)の「直す順番」）の 1〜4 を進める。
- **済み**: #573 ベンチ、#575 IPC を raw body に、#577 一覧の仮想化、#578 検索本文をネイティブ索引へ、#595 翻訳キャッシュをネイティブへ・benchmarks の上限、#600 起動時の paper.json を 1 回で読む、#601 ワークスペース画面の仮想化・サイドバーの件数上限、#603 注釈の 1 文字語。
- **作業中**: なし（完了）。結果と測り方は [ベンチ文書](../research/library-scale-bench-2026-11.md)。
