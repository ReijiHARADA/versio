import { describe, expect, it } from "vitest";
import { repairSpacedUrls, stripRunningHeadDoi } from "../../services/pdfExtraction/projection/urlRepair";

describe("repairSpacedUrls", () => {
  it("rejoins URLs split by letter-spacing", () => {
    expect(repairSpacedUrls("https:/ /doi.org/10.10 16/J.JBI.2020.103671.")).toBe("https://doi.org/10.1016/J.JBI.2020.103671.");
    expect(repairSpacedUrls("https:/ /physio net.org /con tent/mimiciv/3.1/, after")).toBe("https://physionet.org/content/mimiciv/3.1/, after");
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

describe("repairSpacedUrls in DOIs", () => {
  it("rejoins labelled DOIs, their parentheses and digit runs", () => {
    expect(repairSpacedUrls("doi: 10.1007/ s13410-021-00969-x")).toBe("doi: 10.1007/s13410-021-00969-x");
    expect(repairSpacedUrls("doi:10.1016/j. cogbrainres.2005.05.014")).toBe("doi:10.1016/j.cogbrainres.2005.05.014");
    expect(repairSpacedUrls("https://doi.org/10. 1016/s0024-6301(00)00064-9")).toBe("https://doi.org/10.1016/s0024-6301(00)00064-9");
    expect(repairSpacedUrls("https://doi.org/10.1016/j.anclin. 2007. 01. 002.")).toBe("https://doi.org/10.1016/j.anclin.2007.01.002.");
    expect(repairSpacedUrls("https://doi.org/10.3109/10903 127. 2011. 569852.")).toBe("https://doi.org/10.3109/10903127.2011.569852.");
  });

  it("leaves numbers that are not a DOI alone", () => {
    expect(repairSpacedUrls("ratio 10.1234/ 5 was")).toBe("ratio 10.1234/ 5 was");
    for (const text of ["doi:10.1016/0028-3932(94)00104-W Gonzalez-Franco, M.", "doi:10.1016/j.jhtm.2025.04.003 10.3389/frobt.2026.1857216", "doi:10.1111/j.1747-9991.2008.00141.x frontiersin.org"]) {
      expect(repairSpacedUrls(text)).toBe(text);
    }
  });
});

describe("stripRunningHeadDoi", () => {
  it("drops the running-head DOI read into a body line", () => {
    expect(stripRunningHeadDoi("phonology, morphosyntax, lexicon doi: 10.3389/fpsyg.2025.1573869 other forums is permitted")).toBe("phonology, morphosyntax, lexicon other forums is permitted");
    expect(stripRunningHeadDoi("the interconnectedness of STEM disciplines and their doi: 10.3389/feduc.2022.915333")).toBe("the interconnectedness of STEM disciplines and their");
  });
  it("keeps other DOIs", () => {
    expect(stripRunningHeadDoi("see doi: 10.1016/j.x.2020.01.001 for details")).toBe("see doi: 10.1016/j.x.2020.01.001 for details");
  });
});
