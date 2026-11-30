---
type: Report
title: macOS ウィンドウのドラッグリサイズ中にカード外周の余白が崩れる件（2026-11）
description: ドラッグ中だけ右の余白が消える／太る現象は WKWebView の仕様で、Versio の CSS や描画コストでは直せないことを切り分けた記録。
tags: [macos, tauri, wkwebview, resize, layout]
status: stable
generated: 2026-11-30
sources:
  - https://developer.apple.com/forums/thread/796512
---

## 症状

macOS の `.app` でウィンドウ端をドラッグしてリサイズしている間だけ、メインカードの外周の余白が崩れる。

- 縮めるとき: カードの右端と右上の検索欄が窓の端で切れ、右の余白（`--card-gap` 10px）が消える。
- 広げるとき: 右の余白が一時的に太くなる。
- 手を離すと 1 フレームで正しい位置に戻る。AppleScript でサイズを一気に変えたときや、ブラウザ（Chromium）で表示幅を 700〜1440px の間で変えたときは起きない。

## 切り分け

1. 実機 Versio のウィンドウ端を CGEvent で実際にドラッグし、ドラッグ中に `screencapture` したフレームで再現した。
2. Chromium で表示幅を変えながら `long-animation-frame` を観測したところ、Library・Reader とも 50ms を超えるフレームは 0 件だった。
3. **白い枠を 1 つ置いただけの最小の WKWebView アプリ**（Swift）で同じドラッグをしたところ、こちらも右の余白が消えた。Versio の CSS・React・クロソイドのマスクとは無関係。
4. `NSWindow.preservesContentDuringLiveResize = false` を試したが変化はなかった（不採用）。

WKWebView はウィンドウのライブリサイズ中にページの描画を止め、その間は古いサイズの画面を左上基準で表示する（Apple Developer Forums の報告）。Tauri / wry 側にも、これを直した記録は見つからなかった。

## 直す手段と判断

| 手段 | 直るか | 費用 |
| --- | --- | --- |
| CSS / 描画の軽量化 | 直らない（最小ページでも起きる） | — |
| WebKit の非公開 API | 未検証 | OS の更新で壊れる心配がある |
| Rust で書き直す（Tauri のまま） | 直らない（問題は WebView 側） | — |
| ネイティブ UI（AppKit / SwiftUI） | 直る | ほぼ全面的な作り直し |
| Rust の GPU 描画 UI（gpui / iced / egui） | 実装次第（描画を各フレームで同期させるものなら直る） | ほぼ全面的な作り直し |
| Electron（Chromium） | 可能性はあるが未確認 | 容量・メモリの増加、Tauri 前提部分の移植 |

ずれて見えるのはドラッグ中の数十 ms だけで、手を離せばすぐ戻るため、**現状のまま受け入れる**。再検討するなら、まず Electron の最小ウィンドウで実際にドラッグし、本当に直るかだけを確かめる。
