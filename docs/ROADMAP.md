---
type: Plan
title: Versio ロードマップ
description: これから達成するプロダクト目標だけを書く。
tags: [roadmap]
---

# Versio ロードマップ

> 2026-11-30  
> **これから達成するプロダクト目標**だけを書く。いまの実装は [CURRENT_STATE.md](./CURRENT_STATE.md)。製品の定義と起動は [README.md](../README.md)。

通常の実装修正では本書を更新しない。目標・優先度・スコープが変わったときだけ更新する（[AGENTS.md](../AGENTS.md)）。

抽出・翻訳の内部改善は **別ワークストリーム**（§B）。Product / UX と混同しない。

---

## プロダクト原則（変えない）

英語論文 PDF を、日本語の Web 記事を読む感覚で読める、ローカル動作のデスクトップリーダー。

- 意味構造（タイトル、セクション、段落、図表、引用、参考文献、ページ情報）は保つ
- 誌面レイアウト（2 段組・フォント・改ページ）は複製しない
- 日本語を主役にし、原文は一操作で確認できる
- 読書中 UI を増やさない。全体完了を待たずに読める
- ローカルファースト。外部 API を必須にしない

UI の置き方は [UI_INTERACTION_PRINCIPLES.md](./UI_INTERACTION_PRINCIPLES.md)。

---

## A. Product / UX

### A1. 配布ビルドでの体験確認

**Goal** — 開発ビルド相当の主要操作が、公証・配布 `.app` でも同じであること。

**Done when**

- インラインメモ、元 PDF オープン、参考文献 DOI/URL、Notion ZIP の実インポートを配布 `.app` で確認済み
- 本番 CSP 下で白画面にならず、同梱の PLaMo 翻訳サーバー（`llama-server`）が起動して翻訳できる
- 署名・公証済みの `.app` で上記を確認済み（現状は ad-hoc 署名 `.app` で Layer A / B が pass）

### A3. 設定・識別・配布チャネル

**Goal** — 設定が探しやすく、製品として渡せる形になる。

**Done when**

- 設定画面の情報設計が揃っている
- Apple Developer Program に加入し、Developer ID Application 証明書と公証用の認証情報を GitHub Secrets（`docs/MACOS_RELEASE.md` の名前）に登録済み
- 公証付き配布の手順（または CI）が再現できる（Release workflow は ad-hoc 署名では動作確認済み。Developer ID での実行は未確認）

**Timing** — 機能追加・リファクタリングが落ち着き、安定版として 2 版目を出す前。それまでは v0.1.0（ad-hoc 署名）のまま新しい版は出さない。

### A8. フォルダ・論文の固定（ピン留め）

**Goal** — よく使うフォルダや論文を、Figma のピン留めのようにタブ列の先頭へ固定して一操作で戻れる。

**Done when**

- 論文・フォルダの右クリック／三点メニューから固定・固定解除できる（「すべての論文」「インボックス」の固定タブと同じ列・同じ見た目）
- 固定は再起動後も残り、ゴミ箱に入れた論文・削除したフォルダの固定は自動で外れる
- 固定タブは閉じない・並べ替えできる。分割表示中の扱い（どちらの側に出すか）が決まっている

### A9. 手触りの演出（効果音・触覚フィードバック）

**Goal** — 主要な操作に控えめな音と、macOS のトラックパッド触覚フィードバックを付け、「押した・綴じた」感覚を強める。読書の邪魔はしない。

**Done when**

- 鳴らす／振動させる操作の一覧が決まっている（例: 取り込み完了、フォルダへのドロップ、タブのスナップ、分割の確定。ボタン全部には付けない）
- 効果音は既定オフまたは控えめで、設定でオン／オフでき、システムの「サウンドエフェクト」設定と動きを減らす設定を尊重する
- 触覚は Rust から `NSHapticFeedbackManager`（alignment / levelChange）を呼ぶ。ドラッグのスナップ・境目のダブルクリックなど位置が決まる瞬間に限る
- 音源のライセンスが Settings → ライセンスに載っている（候補: https://bencho.dev/sounds）

### A5. ライブラリ検索の改善（検索範囲は実装済み）

**現在の検索対象** — ⌘K は題・著者・本文・訳文・ハイライト・メモを横断検索する（類義語辞書・論文中の略語定義・PLaMo の訳語で展開）。索引はデスクトップ版が `search-index.sqlite`（FTS5 trigram）、ブラウザ版が sql.js。分割表示では最後に触った側のペインだけを検索する。詳細は [CURRENT_STATE.md](./CURRENT_STATE.md)。

**Goal** — 論文数が増えても、検索結果の理由と範囲を分かりやすくする。UI を先に膨らませない。

**Done when**（優先度が上がった時点で具体化）

- 必要なら題名／本文／メモ、著者、年、ワークスペースで絞り込める
- 結果に一致箇所または一致対象を表示できる
- 並び順と上限を、関連度・更新日時などの観点で明文化する

### A6. Inspector の AI チャット（Sign in with ChatGPT）

**Goal** — 読んでいる論文について Inspector で質問でき、回答の根拠になった原文へすぐ戻れる。推論はユーザー自身の ChatGPT 契約枠で行い、Versio は API キーもサーバーも持たない。オプトインの機能で、翻訳・読書は従来どおりローカルだけで完結する。

**背景** — これまで AI チャットを置かなかったのは、チャットに足るローカルモデルを費用を抑えてアプリに同梱・常駐させるのが現実的でなかったため。SIWC ならユーザー自身の ChatGPT 契約枠で推論でき、Versio 側にモデルも API 費用も要らないので、導入を検討する。

**方針**

- 認証と推論は OpenAI 公式の [Sign in with ChatGPT（SIWC）](https://developers.openai.com/siwc) の「ChatGPT plan usage」を使う。OAuth 認可コード + PKCE（S256）、公開クライアント（client secret なし）、コールバックは `http://127.0.0.1:<port>/auth/callback` のループバック（`localhost` は不可）。推論は `https://api.openai.com/v1/responses` だけ（`store: false` / `stream: true` 必須、`response.completed` で完了扱い）。モデルは `/v1/models` から、そのアカウントで使えるものを選ぶ
- コンテキストは閲覧中の論文（Paper Package の原文・訳文）、選択範囲、図表（キャプション、可能なら画像）。送る範囲はブロック ID 単位で組み立て、回答の引用はブロック ID（`{ paperId, blockId }`）に結び付けて、クリックで Reader の該当原文へジャンプする
- プロバイダーは抽象化する（認証・モデル一覧・ストリーム推論・利用上限エラーを共通の型で扱う）。SIWC を最初の実装にし、他社 LLM（API キー）とローカル LLM（同梱 `llama-server` など）を後から足せる形にする
- チャット履歴はローカル（SQLite、論文に紐づく）に保存する。外部へ送るのは質問時に組み立てたコンテキストだけで、送信先と送る内容（範囲）を送信前に明示する。トークンは Rust 側の保護された保存先（macOS キーチェーンなど）に置き、WebView のストレージ・ログ・URL に出さない
- UI は [UI_INTERACTION_PRINCIPLES.md](./UI_INTERACTION_PRINCIPLES.md) に従い Inspector の 1 パネルにする。本文操作で自動的に開かない

**公式仕様で確認したこと（2026-11-26 時点、Preview）**

- 現在の SIWC は Preview。公式文書は「ChatGPT plan usage」を **オープンソースかつローカルで動くアプリ** 向けとして説明し、有料・リモートホストのアプリは [interest form](https://openai.com/form/sign-in-with-chatgpt-interest/) の提出が必要。一方で client ID の発行ページは「一部の商用パートナー向け、ほかは waitlist」とも書いており、個人の OSS アプリが dynamic registration だけで使えるかは文面からは確定できない
- 使えないもの: `temperature` / `top_p` / `max_output_tokens` / `truncation` / `background`、HTTP での `previous_response_id`、file search、Code Interpreter、hosted MCP、Files API など。会話の状態は Versio 側で持つ。テキスト・画像・ファイル入力はモデルが対応していれば可
- 利用上限: Plus は 5 時間の上限を ChatGPT を使う全アプリで共有（Pro は 5 時間上限なし）。上限到達はストリーム途中の `response.failed`（`subscription_sharing_usage_limit_exceeded` など）で届き、黙って別の課金経路に切り替えてはいけない
- UI 要件: サインインボタンは「Continue with ChatGPT」。プラン利用を有効にした初回だけ「ChatGPT プランを使っている」ことを知らせるモーダルを出す。利用状況の近くに「Manage usage」（`https://chatgpt.com/settings/usage`）へのリンクを置く。同意画面は OpenAI がブラウザで出す
- トークン: access / refresh / ID トークンは保護されたローカル保存先に置き、ブラウザストレージ・ログ・ソース管理・URL に入れない。refresh token は回転するので同じセッションの更新を直列化する。サインアウト時は revocation endpoint で失効させてから消す。`ext_agent_host_id` はメールやユーザー ID ではない不透明な値にする
- 未確認: 利用規約・データの扱い（OpenAI 側の保持）に関する SIWC 固有の条件、ボタンの承認済みデザイン（`/siwc/website`）、ローカルファイルへの資格情報保存の詳細

**着手の条件** — 実装前に、Versio（MIT、ローカル動作の macOS アプリ、無償配布）が dynamic registration の対象になるか、waitlist / interest form が要るかを確定させる。仕様が Preview のあいだは変わりうるので、着手時に公式文書を読み直す。

**Done when**

- 設定から ChatGPT でサインイン／サインアウトでき、トークンはキーチェーンなど WebView の外にだけ残る
- Inspector で、閲覧中の論文・選択範囲・図表を文脈に質問でき、回答の引用から原文ブロックへジャンプできる
- 送信前に送信先と送る範囲が分かり、履歴は論文ごとにローカルに残る（削除できる）
- 上限到達・サインイン切れ・オフラインで、何が起きたかと次の操作（Manage usage、再サインイン）が分かる
- プロバイダーの型が SIWC 以外（API キー型、ローカル LLM）を足せる形になっている（実装は SIWC のみで可）
- AI チャットを使わない・サインインしない場合、外部通信は発生せず既存機能はすべて今までどおり動く

### A7. クロスプラットフォーム（Windows など）

**Goal** — macOS 以外（まず Windows）でも、取り込み・抽出・翻訳・ライブラリ・書き出しが macOS 版と同じように使える。研究室・大学での導入で OS を選ばない。

**Done when**

- Windows 版の署名付きインストーラーを配布でき、同じ Paper Package / SQLite のデータ形式で動く
- 同梱の PLaMo 翻訳サーバー（`llama-server`）が Windows でもシステムライブラリだけで起動し、翻訳できる（GPU なし環境の速度も実測済み）
- macOS 固有の機能に代わりがある、または「この OS では使えない」と分かる: スキャン PDF の OCR（Apple Vision）、元 PDF を開く（Preview）、メニューバー
- Linux は Windows 版の後に需要を見て判断する

**Timing** — macOS 版の公証付き配布（A3）が安定した後。

---

## B. Extraction / Translation（別ストリーム）

詳細仕様・ベンチ・監査手順は専門文書へ。ここは受け入れ目標のみ。

参照: [ACADEMIC_PDF_EXTRACTION_ARCHITECTURE.md](./ACADEMIC_PDF_EXTRACTION_ARCHITECTURE.md)、[TRANSLATION_CORPUS_AUDIT.md](./history/TRANSLATION_CORPUS_AUDIT.md)

### B0. 継続的な保守リファクタリング

**Goal** — 抽出・翻訳の改善を積み重ねても、責務の集中や重複が増えず、変更の影響範囲を把握できる状態を保つ。

**運用**

- 大きな抽出アルゴリズム変更、または同じ領域への3回目の修正を区切りに、保守リファクタリングのチェックポイントを設ける。
- 挙動変更とリファクタリングを同じコミットに混ぜず、既存テストを先に固定してから責務分離・重複削減を行う。
- 各チェックポイントで typecheck、lint、変更対象の回帰テストを実行し、`CURRENT_STATE.md` に対象・結果・残課題を記録する。
- 巨大ファイル、重複した判定、不要になった診断コード、古い実験ログを確認し、削除ではなく履歴文書への移動を優先する。

**Done when** — 直近のリファクタリング対象、テスト結果、次の候補が記録され、機能変更と保守変更を追跡できる。

### B1. 読み順と構造の残差

**Goal** — 代表的な 2 段組・図表多め論文で、左列→右列とキャプション分離が安定する。

**Done when**

- 人が確かめた核の正解（core gold、分野・文書の種類・言語で層を分けた 50 本）の評価用 20 本で、致命・重の誤りがない論文が 90% 以上、かつ致命が 0 本。設計は [2026-12-02-extraction-gold-foundation.md](./superpowers/specs/2026-12-02-extraction-gold-foundation.md)（2026-12-02 承認）
- 補助: JATS 正解の段落監査（評価用 test セット）で intact 98% 以上、警告ブロック 500 以下、誤警告 50 以下。ゲートを緩めて警告を外さない
- 現状値と測り方は [docs/extraction-next-steps.md](./extraction-next-steps.md)
- 壊れた PDF ごとに heuristic if を増やさない方針を維持する

### B2. 数式・引用・表

**Goal** — 取れた構造は翻訳で欠落・改変しない。取れない数式は読める代替がある。

**Done when**

- 検出できた数式・紐付け可能な引用が品質ゲートで守られる
- 取れない数式は元 PDF 領域画像などのフォールバックがある
- 表が本文位置で確認でき、キャプション訳が読める
- 数式を組版して表示できる（現状は数式ライブラリ未導入。KaTeX など MIT 系で WKWebView で動くもの。LaTeX 文字列が取れた式だけ組版し、取れない式は元 PDF 領域画像）
- 表はセル構造（行・列・結合）を保って本文位置に表として出せ、セル単位で訳せる

**方針**

- 通常の pdfLaTeX 出力はタグ付き PDF ではなく、数式・表の構造は PDF に残っていない（LaTeX の tagging project で作った少数の PDF のみ）。タグ付き PDF（StructTree）があれば使うが、主経路にはしない
- arXiv の論文は LaTeX ソース（`/e-print/<id>`）を取得できる場合がある。ソースがあれば数式・表をソースから取る経路を検討する（取得はユーザー操作起点・ローカル保存、取れなければ PDF 抽出のまま）
- 表・数式の抽出の現状値と失敗例を先に測ってから着手する（[docs/extraction-next-steps.md](./extraction-next-steps.md)）

### B3. 翻訳の一貫性

**Goal** — PLaMo 3 Translate 2B で、タイトル／見出しの抜けを減らし、用語の論文内一貫性を保つ。用語集の訳語指定（実装済み）を使い、`translationCheck.ts` の決定的チェックで受け入れる。

**Done when** — 監査コーパスで当該失敗が減り、原文との 1 対 1 を崩さない。エンジンを替えるときは `docs/research/local-llm-translation-bench-2026-11.md` のベンチを取り直す。

**論文翻訳特化モデル（検証中）** — CC 論文の合成対訳で CAT-Translate 3.3B（MIT）を QLoRA し、PLaMo を超えられるかを打ち切り条件つきで確かめる。方針は [docs/research/translation-ft-pipeline-plan-2026-11.md](./research/translation-ft-pipeline-plan-2026-11.md)。

- 最初に教師（gpt-oss-20b / 120b）を測り、PLaMo（MQM 0.59）以上でなければ計画を止めて PLaMo を使い続ける
- QLoRA 約 1,000 件で、学習なしの MQM 3.89 との差が半分以上縮まる（2.2 以下）ことが続行の条件
- 採用するのは、PLaMo と同等以上の品質で、論文 1 本の処理時間・メモリ・`translationCheck` の不合格率が悪くならないときだけ
- 学習データに PLaMo / 商用 API / MADLAD の出力を使わない

### B4. 長論文・多様フォーマットの実測

**Goal** — 50–100 ページ級と主要出版社フォーマットで、抽出＋Reader が実用速度で動く。

**Done when** — 実 PDF 計測結果があり、退行テストまたは手順に残っている。

### B5. 学術論文に特化した翻訳品質評価基盤（未着手・構想のみ）

**Goal** — 学術論文特有の誤訳を、既存指標と最小限の独自指標の組み合わせで検出し、受理・拒否・原文 fallback の判断根拠にできる評価基盤を持つ。

**既存の評価手法（土台と比較候補）**

- **MQM**：誤訳の分類・重大度評価の基盤
- **COMET / COMETKiwi / XCOMET / MetricX**：意味保持・翻訳品質推定・誤訳検出の比較候補
- **ACES**：評価指標自体の誤訳検出能力の検証
- **GEMBA-MQM / CATER**：参照訳不要の LLM ベース評価の参考

**Versio 独自の評価項目**

- 数値・単位・統計量（p 値、信頼区間など）の保持
- 引用・図表参照・数式・変数の保持
- 否定・条件・比較・因果関係の保持
- 主張の確実性・不確実性の保持
- 専門用語の論文内・論文間での一貫性
- 情報の欠落・追加・捏造の検出

**開発方針**

- 既存指標で十分に評価できる項目は独自開発しない
- 学術論文特有の誤訳に対する既存指標の検出能力を検証し、不足部分のみ独自指標で補完する
- 参照訳不要・ローカル実行可能・商用利用可能な方式を優先する
- 重大な誤訳は総合スコアにかかわらず受理しない
- PDF 抽出エラーと翻訳エラーを分離して評価する（抽出側は B1 の core gold を使う。確かめた原文を翻訳の入力にすれば、抽出の誤りが翻訳の評価に混ざらない。重さの区分は MQM に合わせる）
- 人手評価と独立テストデータを用いて、誤訳検出率・誤受理率・誤拒否率・原文 fallback 率を検証する
- 既存の品質目標（重大な意味改変・捏造の最小化、通常本文の fallback 率 5% 以下）を維持する
- 将来的な多言語対応と、評価仕様・ベンチマークの公開を考慮する

**Done when** — 独立テストデータと人手評価で、重大誤訳の検出率・誤受理率・誤拒否率・原文 fallback 率が測られ、既存指標で足りない項目と補う独自指標が根拠つきで決まっている。現段階では実装しない。

---

## C. 今はやらないこと

利用実態を見るまで着手しない。

- 図中文字の OCR / 翻訳
- 元レイアウト維持型 PDF 書き出し
- Word / EPUB / HTML 入力、手書きメモ
- 論文要約・RQ 抽出・批判的評価を常設 UI にする
- クラウド同期・共同編集・Chrome 拡張追加
- 論文メタデータの横断自動取得

---

## Completed（参照用・最小）

次は CURRENT_STATE に移済み。ROADMAP の「未達」としては扱わない。

- ライブラリ lazy load / FTS、モデル lifecycle、セキュリティ硬化
- section 遅延描画、Import 失敗分類・重複導線、citation / 用語 Popover、主要 a11y
- 正式名称（Versio）・アプリアイコン、ライブラリの表紙サムネイル・タグ
- インラインメモ、Shared Element 図表拡大、Rust 完結の書き出し、パス trail / サイドバーリサイズ
- フォルダ単位の一括書き出し（Markdown / Notion / 検証 / EPUB を階層つき ZIP。入口はフォルダ画面とサイドバーメニュー）
- 翻訳エンジンを PLaMo 3 Translate 2B（同梱 `llama-server`、初回ダウンロード）へ移行し、MADLAD / Python 翻訳サーバーを削除
- 初回起動のイントロとモデル導入画面（オンボーディング）、利用規約への同意
- ライブラリの見分けやすさ（DnD のドロップ先表示、フォルダ・タグのラベル色）
- 右インスペクタ（情報 / メモ / 用語）、BibTeX コピーとフォルダ単位の BibTeX / RIS 書き出し
- ⌘F 論文内検索、論文キーワードの抽出と表示、用語集の訳語を PLaMo に指定
- Import の中断・再開（実行中ジョブ／日本語化中の論文カードから中断。成功済み抽出・訳は保持。partial は「続きから再開」、failed は「翻訳を再試行」。ユーザー中断後は auto-resume しない）
