---
type: Note
title: 翻訳モデルのベンチ
description: 翻訳モデルを切り替える前に再実行するローカル LLM ベンチと、過去のベンチ結果。
tags: [translation, bench]
---

# 翻訳モデルのベンチ

本番の翻訳は PLaMo 3 Translate 2B（`src-tauri/src/plamo.rs`）です。旧 MADLAD-400 の Python 翻訳サーバー（2026-11-17 削除、旧 `translation-server/`）の跡を 2026-11-30 にここへ移しました。

- `local_llm_bench/`: 翻訳モデルを切り替える前に再実行するローカル LLM ベンチ。
- `results/`: 過去のベンチ結果（MADLAD 時代を含む）。

PLaMo を選んだ根拠と結果は [docs/research/local-llm-translation-bench-2026-11.md](../../docs/research/local-llm-translation-bench-2026-11.md) にあります。
