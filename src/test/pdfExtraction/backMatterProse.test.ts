import { describe, expect, it } from "vitest";
import { isBackMatterProse } from "../../services/pdfExtraction/crf/applyReferences";

describe("isBackMatterProse", () => {
  it("flags credit, thanks and funding sentences cut like entries", () => {
    expect(isBackMatterProse("M.B.S., F.M. (Federico Melograna) and B.U. contributed equally to the study conception and design.")).toBe(true);
    expect(isBackMatterProse("Z. Y. Pan, J. J. He, and Z. K. Zheng conceived the idea. 767")).toBe(true);
    expect(isBackMatterProse("Funding statement declaration: This project is funded by the Polish National Centre (2023/01).")).toBe(true);
  });

  it("keeps bibliography entries", () => {
    expect(isBackMatterProse("12. Smith J, Doe A. Designing studies that contributed to care. BMJ. 2019;3:12–20.")).toBe(false);
    expect(isBackMatterProse("Ma, D. S., Correll, J. & Wittenbrink, B. The Chicago face database. Behav. Res. Methods 47, 1122 (2015).")).toBe(false);
  });
});
