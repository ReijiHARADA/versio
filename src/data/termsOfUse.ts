/**
 * Versio terms of use, shown once before first use (and again whenever TERMS_VERSION changes).
 * Draft written for the app; have it reviewed before a public release.
 */
export const TERMS_VERSION = "2026-11-30";

export type TermsSection = { heading: string; body: string[] };

export const TERMS_TITLE = "Versio 利用規約";

export const TERMS_SECTIONS: TermsSection[] = [
  {
    heading: "1. この規約について",
    body: [
      "この規約は、Versio（以下「本アプリ」）を利用するすべての方に適用されます。本アプリを使い始めることで、この規約に同意したものとみなします。",
    ],
  },
  {
    heading: "2. ソフトウェアのライセンス",
    body: [
      "本アプリのソースコードは MIT License で提供されます。同梱する翻訳モデル・辞書・ライブラリには、それぞれのライセンスが適用されます。一覧は「設定 → ライセンス」で確認できます。",
    ],
  },
  {
    heading: "3. 取り込む論文と著作権",
    body: [
      "本アプリに取り込む PDF・訳文・メモの権利は、それぞれの権利者に帰属します。取り込みと翻訳は、ご自身の研究・学習など、著作権法や出版社の利用条件で認められた範囲で行ってください。",
      "本アプリで作った訳文や書き出したファイルを公開・再配布する場合は、原著作物の利用条件を確認してください。",
    ],
  },
  {
    heading: "4. 機械翻訳の正確さ",
    body: [
      "訳文は翻訳モデルが自動で作ったもので、誤訳・訳抜け・数値の取り違えを含むことがあります。引用・判断・発表に使う前に、必ず原文で確認してください。",
    ],
  },
  {
    heading: "5. データの扱い",
    body: [
      "論文本文・訳文・メモ・ライブラリは、この Mac の中にだけ保存されます。翻訳もこの Mac の中で行い、論文の内容を外部に送ることはありません。",
      "次の場合に限り、本アプリはインターネットに接続します：翻訳モデルのダウンロード（Hugging Face）、アップデートの確認、DOI・arXiv ID・題名からの論文の取得や書誌情報の検索（doi.org、arXiv、Crossref、OpenAlex など）、リンクをブラウザで開くとき。",
    ],
  },
  {
    heading: "6. 免責",
    body: [
      "本アプリは現状のまま提供され、特定の目的への適合性や、データが失われないことを保証しません。大切なデータは「設定 → ライブラリとデータ」からバックアップしてください。",
      "本アプリの利用によって生じた損害について、開発者は法令で認められる範囲で責任を負いません。",
    ],
  },
  {
    heading: "7. 規約の変更",
    body: [
      "この規約は変更することがあります。内容が変わったときは、次に本アプリを開いたときにあらためて同意をお願いします。",
    ],
  },
];

const KEY = "versio.termsAccepted";

/** Unreadable storage counts as accepted, like the intro: never lock the user out of the app. */
export function hasAcceptedTerms(storage: Storage = globalThis.localStorage): boolean {
  try {
    return storage.getItem(KEY) === TERMS_VERSION;
  } catch {
    return true;
  }
}

export function markTermsAccepted(storage: Storage = globalThis.localStorage): void {
  try {
    storage.setItem(KEY, TERMS_VERSION);
  } catch {
    // asked again next launch; harmless
  }
}
