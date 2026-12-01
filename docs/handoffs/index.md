# 引き継ぎ（handoff）

セッションをまたいで続く作業ごとに 1 ファイル。途中の状態（ブランチ、worktree、基準 run、次の一手、判断待ち）だけを書き、長く使う知識は各分野の作業内容の文書に書く。書き方は [AGENTS.md](../../AGENTS.md) の「引き継ぎ」。

## 進行中

- [抽出の正解データと測り方の基盤](./2026-12-02-gold-foundation.md) — 人が確かめた 50 本の核の正解と採点 v2。最初の 3 本をユーザーが確認する段階
- [レイアウト検出モデル主導の抽出（並行開発）](./2026-12-01-layout-model.md) — main の抽出経路を正に、ブランチ `exp/layout-model` でモデル主導の抽出を育てる
- [ノート機能と外部ノート連携](./2026-11-30-notes.md) — ローカル Markdown / Obsidian / Notion を正本にするノート。1〜5 を PR、次は .app での総合確認
- [抽出・翻訳の残りを続けて直す](./2026-11-22-fulltime-extraction.md) — 確認なしで PR を回している作業。基準 run は `ft*`
- [段落の抽出品質（段落正解）](./2026-11-20-paragraph-quality.md) — intact 98% / 警告 500 / 誤警告 50 の依頼。作業内容は [extraction-next-steps.md](../extraction-next-steps.md)
- [要素ごとの抽出（要素正解）](./2026-11-20-element-gold.md) — タイトル・著者・見出し・脚注・図・表の改善。作業内容は [extraction-next-steps.md](../extraction-next-steps.md)

## 完了

- [UI フィードバック一括対応](./2026-11-30-ui-feedback-batch.md) — 2026-11-30 に列挙された UI 不具合・改善（#596〜#610）。⌘V とドロップの .app 確認が残り
- [論文 1000〜10000 本に耐える](./2026-11-26-library-scale.md) — IPC・一覧・検索本文・翻訳キャッシュ・起動時同期を直した（#573〜#603）
- [Reader の右 Inspector を 4 タブにまとめる](./2026-11-23-reader-inspector.md) — 情報（既定）/ メモ / 用語 / 検索。実装済み
