import { describe, expect, it } from "vitest";
import { demoteArxivSideStamp } from "../../services/pdfExtraction/resolver/documentResolver";
import type { CanonicalNode } from "../../services/pdfExtraction/canonical/types";

const node = (role: CanonicalNode["role"], text: string): CanonicalNode => ({
  id: text.slice(0, 8),
  role,
  text,
  pageStart: 1,
  pageEnd: 1,
  boundingBoxes: [],
  confidence: 0.8,
  evidence: [],
  sourceAnchor: { page: 1, boundingBoxes: [], normalizedTextHash: text },
});

describe("arXiv side stamp", () => {
  it("is page chrome, so it never heads the abstract beside it (arXiv 2608.17297)", () => {
    expect(demoteArxivSideStamp(node("copyright", "arXiv:2608.17297v1 [cs.HC] 18 Aug 2026")).role).toBe("header");
  });

  it("leaves prose that mentions an arXiv id alone", () => {
    expect(demoteArxivSideStamp(node("paragraph", "arXiv:2608.17297v1 [cs.HC] 18 Aug 2026 describes the study.")).role).toBe("paragraph");
    expect(demoteArxivSideStamp(node("reference", "arXiv:2401.01234 [cs.CL] 3 Jan 2024")).role).toBe("header");
  });
});
