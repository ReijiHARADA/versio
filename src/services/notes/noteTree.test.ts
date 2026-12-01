import { describe, expect, it } from "vitest";
import { nestNotes } from "./noteTree";

describe("nestNotes", () => {
  it("puts child pages under their listed parent and keeps orphans at the top", () => {
    const { roots, children } = nestNotes([
      { id: "notion:a", title: "親" },
      { id: "notion:b", title: "子", parentId: "notion:a" },
      { id: "notion:c", title: "孫", parentId: "notion:b" },
      { id: "notion:d", title: "親が共有されていない", parentId: "notion:x" },
    ]);
    expect(roots.map((n) => n.title)).toEqual(["親", "親が共有されていない"]);
    expect(children.get("notion:a")?.map((n) => n.title)).toEqual(["子"]);
    expect(children.get("notion:b")?.map((n) => n.title)).toEqual(["孫"]);
  });
});
