import { describe, expect, it } from "vitest";
import { createMemoryFileSystem } from "../../data/fs/memoryFs";
import { createLocalNoteProvider, fileNameForTitle, titleFromRef } from "./localProvider";

const setup = () => {
  const fs = createMemoryFileSystem();
  return { fs, provider: createLocalNoteProvider(async () => fs) };
};

describe("local note provider", () => {
  it("creates unique Markdown files and lists them by title", async () => {
    const { provider } = setup();
    const a = await provider.create("研究メモ");
    const b = await provider.create("研究メモ");
    expect([a.id, b.id]).toEqual(["local:研究メモ.md", "local:研究メモ 2.md"]);
    expect((await provider.list()).map((n) => n.title)).toEqual(["研究メモ", "研究メモ 2"]);
  });

  it("writes only on the current revision and reports the newer text on conflict", async () => {
    const { fs, provider } = setup();
    const note = await provider.create("a");
    const ref = note.id.slice("local:".length);
    const first = await provider.read(ref);
    const saved = await provider.write(ref, "# 1", first!.revision);
    expect(saved.ok).toBe(true);
    await fs.writeText(`notes/${ref}`, "外部で編集");
    const stale = await provider.write(ref, "# 2", saved.ok ? saved.revision : "");
    expect(stale).toEqual({ ok: false, conflict: { markdown: "外部で編集", revision: expect.any(String) } });
    expect(await fs.readText(`notes/${ref}`)).toBe("外部で編集");
  });

  it("treats a deleted note as a conflict, and a null base recreates it", async () => {
    const { fs, provider } = setup();
    const ref = (await provider.create("b")).id.slice("local:".length);
    const { revision } = (await provider.read(ref))!;
    await fs.remove(`notes/${ref}`);
    expect(await provider.write(ref, "x", revision)).toEqual({ ok: false, conflict: null });
    expect((await provider.write(ref, "x", null)).ok).toBe(true);
  });

  it("rejects refs that leave the notes folder", async () => {
    const { provider } = setup();
    await expect(provider.read("../library.sqlite")).rejects.toThrow();
  });

  it("maps titles and file names", () => {
    expect(fileNameForTitle('a/b:c?')).toBe("a b c.md");
    expect(fileNameForTitle("  ")).toBe("無題のノート.md");
    expect(titleFromRef("sub/メモ.md")).toBe("メモ");
  });
});
