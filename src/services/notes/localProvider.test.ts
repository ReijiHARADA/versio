import { describe, expect, it } from "vitest";
import { createMemoryFileSystem } from "../../data/fs/memoryFs";
import { createLocalNoteProvider, fileNameForTitle, localImagePath, titleFromRef } from "./localProvider";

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

describe("local note rename", () => {
  it("renames the file, avoiding names in use", async () => {
    const fs = createMemoryFileSystem();
    const provider = createLocalNoteProvider(async () => fs);
    await provider.create("既存");
    const note = await provider.create("無題");
    const ref = note.id.slice("local:".length);
    await provider.write(ref, "本文", (await provider.read(ref))!.revision);
    const renamed = await provider.rename!(ref, "既存");
    expect(renamed).toEqual({ id: "local:既存 2.md", title: "既存 2" });
    expect(await fs.readText("notes/既存 2.md")).toBe("本文");
    expect(await fs.exists(`notes/${ref}`)).toBe(false);
    expect(await provider.rename!("既存 2.md", "既存 2")).toEqual(renamed);
  });
});

describe("local note remove", () => {
  it("moves the file into the hidden trash folder", async () => {
    const fs = createMemoryFileSystem();
    const provider = createLocalNoteProvider(async () => fs);
    const note = await provider.create("消すノート");
    await provider.remove!(note.id.slice("local:".length));
    expect(await provider.list()).toEqual([]);
    expect((await fs.list("notes/.trash")).some((p) => p.endsWith("-消すノート.md"))).toBe(true);
  });

  it("keeps images in notes/assets and links them relative to the note", async () => {
    const { fs, provider } = setup();
    const bytes = new Uint8Array([1, 2, 3]);
    const src = await provider.saveImage!("研究メモ.md", "Smith (2023) Fig 1.png", bytes);
    expect(src).toBe("assets/Smith%20%282023%29%20Fig%201.png");
    expect(await fs.readBytes("notes/assets/Smith (2023) Fig 1.png")).toEqual(bytes);
    expect(await provider.saveImage!("sub/a.md", "Smith (2023) Fig 1.png", bytes)).toBe("../assets/Smith%20%282023%29%20Fig%201%202.png");
    expect(await provider.readImage!("研究メモ.md", src)).toEqual(bytes);
  });

  it("never reads images outside notes/", () => {
    expect(localImagePath("a.md", "../library.sqlite")).toBeNull();
    expect(localImagePath("a.md", "../x.png")).toBeNull();
    expect(localImagePath("a.md", ".trash/x.png")).toBeNull();
    expect(localImagePath("sub/a.md", "../assets/x.png")).toBe("notes/assets/x.png");
  });
});
