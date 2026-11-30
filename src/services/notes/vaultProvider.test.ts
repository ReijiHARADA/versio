import { describe, expect, it } from "vitest";
import { noteRevision } from "./localProvider";
import { createVaultNoteProvider } from "./vaultProvider";

/** Stands in for the Rust commands over an in-memory folder. */
function fakeVault() {
  const files = new Map<string, string>();
  const invoke = async <T,>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => {
    const path = args.path as string;
    switch (cmd) {
      case "note_vault_list_notes":
        return [...files.keys()].map((p) => ({ path: p, modifiedMs: 1 })) as T;
      case "note_vault_exists":
        return files.has(path) as T;
      case "note_vault_read":
        return (files.has(path) ? { markdown: files.get(path), revision: await noteRevision(files.get(path)!) } : null) as T;
      case "note_vault_write": {
        const current = files.get(path);
        const rev = current == null ? null : await noteRevision(current);
        if (rev !== args.baseRevision) return { kind: "conflict", current: current == null ? null : { markdown: current, revision: rev } } as T;
        files.set(path, args.markdown as string);
        return { kind: "ok", revision: await noteRevision(args.markdown as string) } as T;
      }
      case "note_vault_rename":
        files.set(args.to as string, files.get(args.from as string)!);
        files.delete(args.from as string);
        return undefined as T;
    }
    throw new Error(cmd);
  };
  return { files, provider: createVaultNoteProvider({ id: "v1", name: "Vault", location: "/x", available: true }, invoke) };
}

describe("vault note provider", () => {
  it("lists, creates, writes and renames notes under the vault's provider id", async () => {
    const { files, provider } = fakeVault();
    files.set("研究/論文メモ.md", "# a");
    const created = await provider.create("新規");
    expect(created.id).toBe("vault-v1:新規.md");
    expect((await provider.list()).map((n) => n.id)).toEqual(["vault-v1:新規.md", "vault-v1:研究/論文メモ.md"]);
    const { revision } = (await provider.read("研究/論文メモ.md"))!;
    expect(await provider.write("研究/論文メモ.md", "# b", revision)).toEqual({ ok: true, revision: await noteRevision("# b") });
    expect(await provider.rename!("研究/論文メモ.md", "まとめ")).toMatchObject({ id: "vault-v1:研究/まとめ.md" });
    expect(files.get("研究/まとめ.md")).toBe("# b");
  });

  it("reports the newer text instead of overwriting an outside edit", async () => {
    const { files, provider } = fakeVault();
    files.set("a.md", "old");
    const { revision } = (await provider.read("a.md"))!;
    files.set("a.md", "Obsidian で編集");
    const result = await provider.write("a.md", "mine", revision);
    expect(result).toMatchObject({ ok: false, conflict: { markdown: "Obsidian で編集" } });
    expect(files.get("a.md")).toBe("Obsidian で編集");
  });
});
