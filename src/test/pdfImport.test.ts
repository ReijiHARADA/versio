import { describe, expect, it } from "vitest";
import {
  pdfPaths,
  importWorkspaceNodeIdFromLocation,
  isPdfFilename,
} from "../services/pdfImport";

describe("pdfImport helpers", () => {
  it("accepts pdf filenames regardless of case", () => {
    expect(isPdfFilename("paper.pdf")).toBe(true);
    expect(isPdfFilename("paper.PDF")).toBe(true);
    expect(isPdfFilename("notes.txt")).toBe(false);
  });

  it("keeps every pdf path from a dropped list", () => {
    expect(
      pdfPaths(["/tmp/notes.txt", "/tmp/study.PDF", "/tmp/other.pdf"])
    ).toEqual(["/tmp/study.PDF", "/tmp/other.pdf"]);
    expect(pdfPaths(["/tmp/notes.txt"])).toEqual([]);
  });

  it("uses the open project for import membership", () => {
    expect(importWorkspaceNodeIdFromLocation("/project/abc", "")).toBe("abc");
    expect(importWorkspaceNodeIdFromLocation("/reader/p1", "?workspace=xyz")).toBe("xyz");
    expect(importWorkspaceNodeIdFromLocation("/", "")).toBeUndefined();
  });
});
