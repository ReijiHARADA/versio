---
type: Reference
title: Versio
description: 製品の定義・対応環境・セットアップ・ドキュメント入口。
tags: [readme]
---

<p align="center">
  <img src="./docs/assets/versio-hero.jpg" alt="Versio — 論文を、もっと気軽に読む" width="720">
</p>

<h1 align="center">Versio</h1>

<p align="center">
  <b>論文を、もっと気軽に読む。</b><br>
  英語論文の PDF を、読みやすい日本語の 1 カラムに再構成するローカル動作の macOS アプリ
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20(Apple%20Silicon)-black" alt="platform">
  <img src="https://img.shields.io/badge/built%20with-Tauri%202-24C8DB" alt="Tauri 2">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License">
</p>

---

## Versio とは

論文は見つけやすくなりましたが、固定レイアウトの PDF は小さな画面では読みにくく、翻訳・メモ・文献整理のために複数のツールを行き来する負担が残っています。

Versio は、誌面の見た目を複製するのではなく、タイトル・見出し・段落・図表・参考文献といった**意味構造を保ったまま**、画面幅に合う 1 カラムへ再構成します。

**取り込む → 読みやすく変換 → 読む・訳す → メモを残す → 持ち歩く** までを、ひとつのアプリで完結させます。

- **ローカル完結** — 翻訳は端末内の PLaMo 3 Translate 2B（同梱 llama-server）で実行し、外部 API を必須にしません
- **誤読を防ぐ設計** — 翻訳後に数値・引用・否定表現などの不整合を点検し、問題があれば警告や原文表示に切り替えます
- **スマホでも読める** — 論文を EPUB に変換して持ち歩けます。実在する論文 PDF 1,432 本で変換を試し、1,423 本（99.4%）で成功しました

> 抽出・翻訳の精度は現在も改善中です。最新の状態は [CURRENT_STATE.md](./docs/CURRENT_STATE.md) を参照してください。

## 主な機能

| | |
| --- | --- |
| **ライブラリ** | PDF の取り込み、階層フォルダ、インボックス / お気に入り / 最近読んだ論文、⌘K 検索 |
| **リーダー** | 日本語 1 カラム本文、目次、原文の段落展開、読書位置の保存、論文内検索（⌘F） |
| **メモと用語** | 訳文上のインラインメモ、用語集の参照・編集 |
| **図表** | 本文内表示と拡大表示 |
| **書き出し** | 訳文 Markdown / Notion 用 ZIP / EPUB（「スマホで読む」で同期先へ送信）、フォルダ単位の一括 ZIP |
| **元 PDF** | いま読んでいる付近のページを元 PDF で開く |

## 対応環境

- macOS（Apple Silicon。翻訳は Metal で端末内実行）
- Tauri 2 デスクトップアプリ（推奨）。ブラウザ UI のみの開発モードも利用可（OCR なし）
- Windows / クラウド同期 / 常設 AI チャットは現時点では対象外です（[ROADMAP.md](./docs/ROADMAP.md)）

## インストール

1. [Releases](https://github.com/ReijiHARADA/versio/releases/latest) から `Versio_<version>_aarch64.dmg` をダウンロードし、`Versio.app` を「アプリケーション」へドラッグします（Apple Silicon の Mac 専用）。
2. 現在の配布版は Apple の公証を受けていないため、初回は「開けません」と表示されます。「システム設定」→「プライバシーとセキュリティ」を開き、Versio の「このまま開く」を押してください（2 回目以降は通常どおり起動します）。
3. 初回起動時に、翻訳モデル PLaMo 3 Translate 2B（約 1.8 GB）のダウンロードを案内します。翻訳は端末内で行われ、論文が外部へ送られることはありません。
4. 新しい版が出ると、起動時またはメニュー「Versio」→「アップデートを確認…」から更新できます。

## 開発者向け：ソースから動かす

```bash
npm install

# 推奨: Tauri 開発アプリ（翻訳用 llama-server はアプリが起動）
npm run tauri:dev

# ブラウザ UI のみ（翻訳なし）
npm run dev   # http://localhost:5173
```

```bash
# 日常確認用 .app（dmg なし）
npm run tauri:build:fast

# リリース確認（clean + .app + .dmg）
npm run tauri:build:clean
open "src-tauri/target/release/bundle/macos/Versio.app"
```

セットアップやトラブルシュートは [QUICKSTART.md](./docs/QUICKSTART.md)、ビルド時間の目安は [docs/BUILD_TIMINGS.md](./docs/BUILD_TIMINGS.md) にあります。

```bash
npm test
npm run lint
npm run verify:browser   # Playwright（dev / preview 起動後）
```

## ロードマップ

個人向けの機能は無料・オープンソースで公開しています。今後は、読んだ論文・注釈・コメントを研究室に蓄積し、先輩の知見を後輩へ引き継げる**研究室向けの共有機能**の開発を予定しています。詳細は [ROADMAP.md](./docs/ROADMAP.md) を参照してください。

## ドキュメント

| 文書 | 内容 |
| --- | --- |
| [CURRENT_STATE.md](./docs/CURRENT_STATE.md) | いまの実装の状態（機能・制限・検証） |
| [ROADMAP.md](./docs/ROADMAP.md) | これから達成するプロダクト目標 |
| [QUICKSTART.md](./docs/QUICKSTART.md) | 起動・環境・トラブルシュート |
| [UI_INTERACTION_PRINCIPLES.md](./docs/UI_INTERACTION_PRINCIPLES.md) | UI の設計原則 |
| [DATA_ARCHITECTURE.md](./docs/DATA_ARCHITECTURE.md) | Paper Package / SQLite |
| [ACADEMIC_PDF_EXTRACTION_ARCHITECTURE.md](./docs/ACADEMIC_PDF_EXTRACTION_ARCHITECTURE.md) | PDF 抽出のアーキテクチャ |
| [TRANSLATION_CORPUS_AUDIT.md](./docs/history/TRANSLATION_CORPUS_AUDIT.md) | 旧エンジン（MADLAD）時代の翻訳品質監査（履歴） |
| [P0_HARDENING.md](./docs/history/P0_HARDENING.md) | 2026-09 のセキュリティ・起動・再現ビルドの改善メモ（履歴） |
| [docs/](./docs/) | ベンチマーク・評価・リリース手順など |
| [docs/research/](./docs/research/) | 翻訳モデルの評価・実験ノート |
| [AGENTS.md](./AGENTS.md) | コーディングエージェント向けの実装制約 |

## ライセンス

[MIT License](./LICENSE) © 2026 Reiji HARADA（HOHO）

利用しているサードパーティのソフトウェア・モデルについては [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) を参照してください。

---

<p align="center"><sub>第 11 回 芝浦ビジネスモデルコンペティション（SBMC）応募作品</sub></p>
