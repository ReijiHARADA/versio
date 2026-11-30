import type { FileSystem } from "../../data/fs/types";
import type { NoteProvider, NoteSummary } from "./types";

/** App-local notes: plain Markdown files under `<AppData>/notes/`, used until an external store is set up. */
export const LOCAL_PROVIDER_ID = "local";
const DIR = "notes/";
const EXT = ".md";

export async function noteRevision(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Title of a note file: its name without the extension (as Obsidian shows it). */
export function titleFromRef(ref: string): string {
  const name = ref.slice(ref.lastIndexOf("/") + 1);
  return name.endsWith(EXT) ? name.slice(0, -EXT.length) : name;
}

/** File name for a title: characters macOS / Obsidian reject become spaces. */
export function fileNameForTitle(title: string): string {
  const base = title.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return (base || "無題のノート") + EXT;
}

/** First free `<dir><title>.md`, then `<title> 2.md`, … */
export async function freeNoteRef(exists: (ref: string) => Promise<boolean>, dir: string, title: string): Promise<string> {
  const name = fileNameForTitle(title);
  const stem = name.slice(0, -EXT.length);
  let ref = dir + name;
  for (let n = 2; await exists(ref); n++) ref = `${dir}${stem} ${n}${EXT}`;
  return ref;
}

const freeRef = (fs: FileSystem, dir: string, title: string) => freeNoteRef((ref) => fs.exists(DIR + ref), dir, title);

export function createLocalNoteProvider(getFs: () => Promise<FileSystem>): NoteProvider {
  const path = (ref: string) => {
    if (!ref.endsWith(EXT) || ref.includes("..") || ref.startsWith("/")) throw new Error("無効なノートです");
    return DIR + ref;
  };
  const summary = (ref: string): NoteSummary => ({ id: `${LOCAL_PROVIDER_ID}:${ref}`, title: titleFromRef(ref) });

  return {
    id: LOCAL_PROVIDER_ID,
    label: "Versio",
    capabilities: { rename: true, images: false, tables: true },
    async list() {
      const fs = await getFs();
      const files = await fs.list(DIR);
      return files
        .map((file) => (file.startsWith(DIR) ? file.slice(DIR.length) : file))
        .filter((ref) => ref.endsWith(EXT) && !ref.split("/").some((part) => part.startsWith(".")))
        .map(summary)
        .sort((a, b) => a.title.localeCompare(b.title, "ja", { numeric: true }));
    },
    async read(ref) {
      const text = await (await getFs()).readText(path(ref));
      return text == null ? null : { markdown: text, revision: await noteRevision(text) };
    },
    async write(ref, markdown, baseRevision) {
      const fs = await getFs();
      const current = await fs.readText(path(ref));
      const currentRevision = current == null ? null : await noteRevision(current);
      if (currentRevision !== baseRevision) {
        return { ok: false, conflict: current == null ? null : { markdown: current, revision: currentRevision! } };
      }
      await fs.writeText(path(ref), markdown);
      return { ok: true, revision: await noteRevision(markdown) };
    },
    async create(title) {
      const fs = await getFs();
      const ref = await freeRef(fs, "", title);
      await fs.writeText(path(ref), "");
      return summary(ref);
    },
    async remove(ref) {
      const fs = await getFs();
      const name = ref.slice(ref.lastIndexOf("/") + 1);
      // A hidden folder the list skips; nothing is deleted outright.
      await fs.rename(path(ref), `${DIR}.trash/${Date.now()}-${name}`);
    },
    async rename(ref, title) {
      const fs = await getFs();
      path(ref);
      const dir = ref.includes("/") ? ref.slice(0, ref.lastIndexOf("/") + 1) : "";
      if (dir + fileNameForTitle(title) === ref) return summary(ref);
      const next = await freeRef(fs, dir, title);
      await fs.rename(path(ref), path(next));
      return summary(next);
    },
  };
}
