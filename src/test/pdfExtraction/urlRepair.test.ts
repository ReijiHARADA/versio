import { describe, expect, it } from "vitest";
import { repairSpacedUrls } from "../../services/pdfExtraction/projection/urlRepair";

describe("repairSpacedUrls", () => {
  it("rejoins URLs split by letter-spacing", () => {
    expect(repairSpacedUrls("https:/ /doi.org/10.10 16/J.JBI.2020.103671.")).toBe("https://doi.org/10.1016/J.JBI.2020.103671.");
    expect(repairSpacedUrls("https:/ /arxiv. org/abs /240 2.04400v2 (accessed September 17, 2024).")).toBe("https://arxiv.org/abs/2402.04400v2 (accessed September 17, 2024).");
    expect(repairSpacedUrls("https://git hub.com/pfe iferd/genes trip/rel eases/tag/v2.5 and The")).toBe("https://github.com/pfeiferd/genestrip/releases/tag/v2.5 and The");
    expect(repairSpacedUrls("https:/ /doi.org/10.24 963/ ijcai.2019/825. The method")).toBe("https://doi.org/10.24963/ijcai.2019/825. The method");
  });

  it("stops at the words, numbers and punctuation after a URL", () => {
    for (const text of ["available at https://x.org, 2023 and more", "see https://x.org/a. 3 groups were", "see www.example.com for details", "at https://x.org/abc. We found", "https://github.com/Lee-zix/RE-GCN https://github.com/Liyyy2122/TiRGN", "10 https://github.com/JaySaligia/PPT 11 https://x.org"]) {
      expect(repairSpacedUrls(text)).toBe(text);
    }
  });
});

describe("repairSpacedUrls across line breaks", () => {
  it("rejoins pieces separated by a newline or several spaces", () => {
    expect(repairSpacedUrls("https:/\n/doi.org/10.10\n16/J.JBI")).toBe("https://doi.org/10.1016/J.JBI");
  });
});
