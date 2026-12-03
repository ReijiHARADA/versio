/**
 * Core gold v2: human-reviewed ground truth, one ordered element list per document.
 * Design: docs/superpowers/specs/2026-12-02-extraction-gold-foundation.md
 * Data lives in the private repo ReijiHARADA/versio-gold (cloned to test-data/core-gold/).
 */

/** PDF points, top-left origin: [x0, y0, x1, y1]. */
export type Bbox = [number, number, number, number];
export type PageBox = { page: number; bbox: Bbox };

export type GoldKind =
  | "title"
  | "author"
  | "affiliation"
  | "abstract"
  | "keywords"
  | "heading"
  | "paragraph"
  | "list-item"
  | "figure"
  | "table"
  | "caption"
  | "equation"
  | "footnote"
  | "reference"
  /** A sub-figure label / caption inside a figure ("(a) Design stage"). Belongs to the figure, never to body text. */
  | "subcaption"
  /** A printed contact e-mail line; its address also goes to meta.emails. */
  | "email"
  /** Page furniture that must never appear in the body (page numbers, running heads, arXiv side stamp). */
  | "chrome";

export type GoldElement = {
  id: string;
  kind: GoldKind;
  /** heading level, 1 = top. */
  level?: number;
  /** As printed. Equivalence is decided by the scorer (equivalence.ts), not by editing this. */
  text: string;
  /** More than one box when the element runs across columns or pages. */
  boxes: PageBox[];
  /** BCP 47; defaults to the document language. A Japanese paper's English abstract sets "en". */
  lang?: string;
  cells?: string[][];
  /** caption / subcaption → the figure / table element it belongs to. */
  captionOf?: string;
  source: "jats" | "latex" | "draft";
  /** Why the draft was unsure; the review screen shows flagged elements first. */
  flagged?: string;
};

export type GoldStratum = { field: "humanities-social" | "science-engineering" | "life-medical" | "info-hci"; kind: "journal" | "conference" | "abstract" | "bulletin" | "preprint"; script: "en" | "ja-horizontal" | "ja-vertical" | "scan" | string };

export type GoldDoc = {
  version: 2;
  id: string;
  stratum: GoldStratum;
  split: "dev" | "test";
  /** SPDX-like license id; only CC-BY / CC-BY-SA / CC0 / public domain may enter core gold. */
  license: string;
  sourceUrl: string;
  pdfSha256: string;
  pages: number;
  meta: {
    title: string;
    /** Other-language title printed on the paper (a Japanese paper's English title). */
    altTitles?: string[];
    authors: Array<{ name: string; affiliations: number[] }>;
    affiliations: string[];
    /** Contact e-mails printed on the paper (corresponding author etc.). */
    emails?: string[];
    venue: string | null;
    doi: string | null;
    /** BCP 47 (en, ja, zh, ko, de, fr ...). */
    lang: string;
  };
  /** Reading order. */
  elements: GoldElement[];
  review: Array<{ by: string; date: string; minutes: number; changes: number }>;
};

export const ALLOWED_LICENSES = ["CC-BY-4.0", "CC-BY-3.0", "CC-BY-2.0", "CC-BY-2.1-JP", "CC-BY-SA-4.0", "CC-BY-SA-3.0", "CC0-1.0", "public-domain"] as const;

/** Extractor output, as the scorer sees it (built from an audit dump). */
export type OutputBlock = {
  id: string;
  type: string;
  text: string;
  boxes?: PageBox[];
  /** Figures / tables: the image crop the Reader shows; absent = no image. */
  crop?: PageBox;
  page?: number;
  warning?: string | null;
  /** false when the Reader shows the block untranslated. */
  translatable?: boolean;
  cells?: string[];
};
/** Fields the extractor does not produce yet stay undefined and are reported as unmeasured, not as errors. */
export type OutputPaper = { title: string | null; authors: string[]; affiliations?: string[]; emails?: string[]; doi?: string | null };
