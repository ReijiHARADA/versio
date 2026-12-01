/** `Competing interests The authors declare …`: a back-matter declaration with its run-in label and a sentence or more. */
export function isBackMatterDeclaration(text: string): boolean {
  const t = text.trim();
  const m = /^(?:Funding|Financial support|Competing interests?|Conflicts? of interests?|Declaration of (?:competing )?interests?|Data availability(?: statement)?|Availability of data and materials|Authors?[’']?\s*contributions?(?: statement)?|Ethics approval(?: and consent to participate)?|Ethical approval|Consent for publication|Consent to participate|Acknowledge?ments?|Generative AI(?: and AI-assisted technologies)?(?: in the (?:writing|preparation) process)?|Declaration of generative AI(?: and AI-assisted technologies)?(?: in the (?:writing|preparation) process)?)[:.]?\s*/i.exec(t);
  if (!m) return false;
  // (Glued to the label, `Author contributionsNourhan …`, the text starts in a capital.)
  if (/^\p{L}/u.test(t.slice(m[0].length)) && !/\s|[:.]$/.test(m[0]) && !/^\p{Lu}/u.test(t.slice(m[0].length))) return false;
  const rest = t.slice(m[0].length);
  return rest.split(/\s+/).filter(Boolean).length >= 10 && /[.!?]/.test(rest);
}
