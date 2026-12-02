import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryFileSystem } from "../../data/fs/memoryFs";
import type { FileSystem } from "../../data/fs/types";
import { resetStorageForTests, setTestFileSystem } from "../../data/runtime";
import { emptyTrash, listTrashItems, purgeExpiredTrash } from "../trashService";
import { createLocalNoteProvider } from "./localProvider";
import { setNoteProvidersForTests } from "./noteService";
import {
  moveNoteToTrash,
  permanentlyDeleteTrashedNote,
  restoreNoteFromTrash,
} from "./noteTrash";

describe("note trash", () => {
  let fs: FileSystem;

  beforeEach(async () => {
    fs = createMemoryFileSystem();
    setTestFileSystem(fs);
    await resetStorageForTests();
    setNoteProvidersForTests([createLocalNoteProvider(async () => fs)]);
  });

  afterEach(async () => {
    setTestFileSystem(null);
    await resetStorageForTests();
  });

  it("lists a trashed note in the Versio trash and moves it back", async () => {
    await fs.writeText("notes/研究/メモ.md", "本文");
    const trashId = await moveNoteToTrash("local:研究/メモ.md", "メモ");

    expect(await fs.exists("notes/研究/メモ.md")).toBe(false);
    const items = await listTrashItems();
    expect(items).toMatchObject([{ kind: "note", id: trashId, name: "メモ", storeLabel: "Versio", providerId: "local" }]);

    const note = await restoreNoteFromTrash(trashId);
    expect(note).toEqual({ id: "local:研究/メモ.md", title: "メモ" });
    expect(await fs.readText("notes/研究/メモ.md")).toBe("本文");
    expect(await listTrashItems()).toEqual([]);
  });

  it("restores beside a note that took the old name", async () => {
    await fs.writeText("notes/メモ.md", "古い");
    const trashId = await moveNoteToTrash("local:メモ.md", "メモ");
    await fs.writeText("notes/メモ.md", "新しい");

    const note = await restoreNoteFromTrash(trashId);
    expect(note.id).toBe("local:メモ 2.md");
    expect(await fs.readText("notes/メモ 2.md")).toBe("古い");
    expect(await fs.readText("notes/メモ.md")).toBe("新しい");
  });

  it("deletes the trashed file for good", async () => {
    await fs.writeText("notes/メモ.md", "本文");
    const trashId = await moveNoteToTrash("local:メモ.md", "メモ");
    await permanentlyDeleteTrashedNote(trashId);

    expect(await fs.list("notes/.trash")).toEqual([]);
    expect(await listTrashItems()).toEqual([]);
  });

  it("forgets an entry whose file is gone from the store's trash", async () => {
    await fs.writeText("notes/メモ.md", "本文");
    const trashId = await moveNoteToTrash("local:メモ.md", "メモ");
    for (const file of await fs.list("notes/.trash")) await fs.remove(file);

    await expect(restoreNoteFromTrash(trashId)).rejects.toThrow("ゴミ箱にノートが見つかりません");
    expect(await listTrashItems()).toEqual([]);
  });

  it("keeps the entry when its store is not connected", async () => {
    await fs.writeText("notes/メモ.md", "本文");
    const trashId = await moveNoteToTrash("local:メモ.md", "メモ");
    // Another store is connected, but not the one the note came from.
    setNoteProvidersForTests([{ ...createLocalNoteProvider(async () => fs), id: "vault-x" }]);

    await expect(restoreNoteFromTrash(trashId)).rejects.toThrow("「Versio」に接続されていないため元に戻せません");
    expect(await listTrashItems()).toHaveLength(1);
  });

  it("empties and expires notes with the rest of the trash", async () => {
    await fs.writeText("notes/a.md", "a");
    await fs.writeText("notes/b.md", "b");
    await moveNoteToTrash("local:a.md", "a");
    await moveNoteToTrash("local:b.md", "b");

    const later = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000);
    expect((await purgeExpiredTrash(later)).notes).toBe(2);
    expect(await fs.list("notes/.trash")).toEqual([]);

    await fs.writeText("notes/c.md", "c");
    await moveNoteToTrash("local:c.md", "c");
    expect(await emptyTrash()).toEqual({ papers: 0, folders: 0, notes: 1 });
  });
});
