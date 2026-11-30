import type { NoteProvider } from "./types";

/**
 * Images inside notes. Each store keeps the files its own way (a vault folder, `<AppData>/notes/`,
 * a Notion upload); the editor only sees the Markdown `src` and asks here for something to show.
 */

/** `src` the webview can load as is. */
export function isDirectImageSrc(src: string): boolean {
  return /^(https?:|data:|blob:)/i.test(src);
}

export function imageMime(name: string): string {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp" || ext === "gif") return `image/${ext}`;
  if (ext === "svg") return "image/svg+xml";
  return "image/png";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A Markdown `src` as a path: `%20` and friends decoded, any `#fragment` / `?query` dropped. */
export function srcToPath(src: string): string {
  const bare = src.replace(/[?#].*$/, "");
  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}

/** A path for a Markdown `src`: characters that would end or break the link are escaped. */
export function pathToSrc(path: string): string {
  return path.replace(/[%\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

/** Image file name for a figure: what the reader would recognise, safe for macOS / Obsidian / Notion. */
export function figureFileName(parts: { who: string; label: string; ext: string }): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  const base = `${clean(parts.who).slice(0, 60)} ${clean(parts.label).slice(0, 40)}`.trim().replace(/^\.+/, "") || "figure";
  return `${base}.${parts.ext.toLowerCase()}`;
}

const urls = new Map<string, string>();
const key = (noteId: string, src: string) => `${noteId}\u0000${src}`;

/** Shows freshly inserted image bytes without a round trip to the store. */
export function rememberNoteImage(noteId: string, src: string, bytes: Uint8Array): string {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: imageMime(src) }));
  const old = urls.get(key(noteId, src));
  if (old) URL.revokeObjectURL(old);
  urls.set(key(noteId, src), url);
  return url;
}

/** Something an `<img>` can show for `src` in the note, or null when the store cannot find it. */
export async function noteImageUrl(noteId: string, provider: NoteProvider, ref: string, src: string): Promise<string | null> {
  if (isDirectImageSrc(src)) return src;
  const cached = urls.get(key(noteId, src));
  if (cached) return cached;
  if (!provider.readImage) return null;
  const bytes = await provider.readImage(ref, src).catch(() => null);
  return bytes ? rememberNoteImage(noteId, src, bytes) : null;
}
