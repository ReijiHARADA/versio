/**
 * Letter-spaced or justified URLs come out of the PDF text layer with spaces inside them
 * (`https:/ /doi.org/10.10 16/J.JBI.2020.103671.`, `https://git hub.com/pfe iferd/genes trip`).
 * Rejoin the pieces of a URL: a piece goes on while the text before it ends inside the URL
 * (`/`, `.`, `-`, `_`, `=`, `&`, `?`, `#`) or the piece itself carries URL punctuation or digits.
 * A plain word (`and`, `The`), a parenthesis (`(accessed …`) or an abbreviation (`e.g.`) ends it.
 */
const URL_START = /\b(?:https?:\/\s*\/|www\.|10\.\d{4,9}\s?\/)/gi;
const OPEN_END = /[/.\-_=&?#:~%+]$/;
const URL_PIECE = /^[\p{L}\p{N}/.\-_=&?#:~%+]+$/u;
// A DOI suffix keeps its parentheses (`10.1016/s0024-6301(00)00064-9`).
const DOI = /\b10\.\d{4,9}\//;
const URL_PUNCT = /[/_=&?#~%]|[.\-](?=[\p{L}\p{N}])/u;
const NOT_URL = /^(?:e\.g|i\.e|et|al|vs|cf|and|or|the|in|at|of|to|for|on|is|are|was|were)\b/i;

function isContinuation(previous: string, piece: string): boolean {
  const doi = DOI.test(previous + piece);
  const bare = piece.replace(/[.,;:)\]]+$/, "");
  if (!URL_PIECE.test(doi && !/^\(/.test(bare) ? bare.replace(/\([\p{L}\p{N}]*\)/gu, "") : bare) || NOT_URL.test(piece)) return false;
  // Inside a DOI a run of digits is a part of its suffix (`dmp. 2021. 264.`, `10903 127. 2011. 569852.`).
  if (doi && /^\p{N}+\.?$/u.test(piece) && /[\p{L}\p{N}]\.?$/u.test(previous)) return true;
  // The next URL (`… RE-GCN https://github.com/…`) starts on its own.
  if (/^(?:https?:|www\.|10\.\d{4,9}\/)/i.test(piece)) return false;
  // After a finished piece, a name (`Gonzalez-Franco,`) or a bare domain (`frontiersin.org` of the running footer) is
  // not part of the URL (a domain piece still belongs to the host: `https://physio net.org`).
  if (!OPEN_END.test(previous) && (/^\p{Lu}\p{Ll}/u.test(piece) || (/\/./.test(previous.replace(/^https?:\/\//i, "")) && /^[\p{L}\p{N}-]+\.[a-z]{2,4}[.,;]?$/u.test(piece)))) return false;
  // A comma, semicolon or closing bracket ends the URL; so does a stop before a bare number (`…/a. 3 groups`).
  if (/[,;)\]]$/.test(previous) || (/[.:]$/.test(previous) && /^\p{N}+[.,;:]?$/u.test(piece))) return false;
  // A sentence-final stop before a capital is the end of the URL (`…/v2.5. The`).
  if (/[.,;:]$/.test(previous) && /^\p{Lu}/u.test(piece) && !/[/.\-_]/.test(piece.slice(1))) return false;
  return OPEN_END.test(previous) ? /^[\p{L}\p{N}]/u.test(piece) || /^[/.\-_]/.test(piece) : URL_PUNCT.test(piece) || /^[/.\-_]/.test(piece);
}

export function repairSpacedUrls(text: string): string {
  if (!/https?:|www\.|\b10\.\d{4,9}\s?\//i.test(text)) return text;
  let out = "";
  let last = 0;
  URL_START.lastIndex = 0;
  for (let match = URL_START.exec(text); match; match = URL_START.exec(text)) {
    if (match.index < last) continue;
    // A bare DOI only after its `doi` label (`doi: 10.1007/ s13410-…`).
    if (/^10\./.test(match[0]) && !/doi[:\s]*$/i.test(text.slice(Math.max(0, match.index - 8), match.index))) continue;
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

/** Drop a Frontiers running-head DOI read into a body line; a paragraph that starts with it is the head itself. */
export function stripRunningHeadDoi(text: string): string {
  const out = text.replace(/(\S)\s+doi:\s*10\.3389\/[a-z]+\.\d{4}\.\d{5,8}(?=\s|$)/g, "$1");
  return out === text ? text : out.replace(/\s+/g, " ").trim();
}
