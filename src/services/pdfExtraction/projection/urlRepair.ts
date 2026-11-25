/**
 * Letter-spaced or justified URLs come out of the PDF text layer with spaces inside them
 * (`https:/ /doi.org/10.10 16/J.JBI.2020.103671.`, `https://git hub.com/pfe iferd/genes trip`).
 * Rejoin the pieces of a URL: a piece goes on while the text before it ends inside the URL
 * (`/`, `.`, `-`, `_`, `=`, `&`, `?`, `#`) or the piece itself carries URL punctuation or digits.
 * A plain word (`and`, `The`), a parenthesis (`(accessed …`) or an abbreviation (`e.g.`) ends it.
 */
const URL_START = /\b(?:https?:\/\s*\/|www\.)/gi;
const OPEN_END = /[/.\-_=&?#:~%+]$/;
const URL_PIECE = /^[\p{L}\p{N}/.\-_=&?#:~%+]+$/u;
const URL_PUNCT = /[/_=&?#~%]|[.\-](?=[\p{L}\p{N}])/u;
const NOT_URL = /^(?:e\.g|i\.e|et|al|vs|cf|and|or|the|in|at|of|to|for|on|is|are|was|were)\b/i;

function isContinuation(previous: string, piece: string): boolean {
  if (!URL_PIECE.test(piece.replace(/[.,;:)\]]+$/, "")) || NOT_URL.test(piece)) return false;
  // The next URL (`… RE-GCN https://github.com/…`) starts on its own.
  if (/^(?:https?:|www\.)/i.test(piece)) return false;
  // A comma, semicolon or closing bracket ends the URL; so does a stop before a bare number (`…/a. 3 groups`).
  if (/[,;)\]]$/.test(previous) || (/[.:]$/.test(previous) && /^\p{N}+[.,;:]?$/u.test(piece))) return false;
  // A sentence-final stop before a capital is the end of the URL (`…/v2.5. The`).
  if (/[.,;:]$/.test(previous) && /^\p{Lu}/u.test(piece) && !/[/.\-_]/.test(piece.slice(1))) return false;
  return OPEN_END.test(previous) ? /^[\p{L}\p{N}]/u.test(piece) || /^[/.\-_]/.test(piece) : URL_PUNCT.test(piece) || /^[/.\-_]/.test(piece);
}

export function repairSpacedUrls(text: string): string {
  if (!/https?:|www\./i.test(text)) return text;
  let out = "";
  let last = 0;
  URL_START.lastIndex = 0;
  for (let match = URL_START.exec(text); match; match = URL_START.exec(text)) {
    if (match.index < last) continue;
    out += text.slice(last, match.index);
    const head = match[0].replace(/\s/g, "");
    let i = match.index + match[0].length;
    // The first piece right after the scheme.
    const first = /^\S*/.exec(text.slice(i))![0];
    let url = head + first;
    i += first.length;
    for (;;) {
      const next = /^\s+(\S+)/.exec(text.slice(i));
      if (!next || !isContinuation(url, next[1])) break;
      url += next[1];
      i += next[0].length;
    }
    out += url;
    last = i;
    URL_START.lastIndex = i;
  }
  return out + text.slice(last);
}
