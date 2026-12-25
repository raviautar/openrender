// Words typed in an element of an artboard or a slide that somebody else (a person, an agent) changed meanwhile: both
// people's words in it where they fit, word by word as in a doc (word-merge.js), else his on an artboard or a slide of
// their own beside it. Never none of them.
//
//   settle(typed, write, keep) -> what write answers, or null when they went beside it
//   typed: {from: the file's text as his board showed it, path, tag, was: the element's words then, text or html: as typed}
//   write(build)      as inspect.js writes a file: build(text now) -> [edit]
//   keep(html, from)  puts the whole file with his words beside it (design-save.js, slides.js keepWords)

import { mergeText } from "./word-merge.js";
import { ChangeError, applyEdits, inverseChange, samePlace } from "./board-source.js";

// The edit that puts both in, or null: other words in the same place, words with marks, or another element there now.
export function bothWords({ from, path, tag, was, text, html }, now) {
  if (html != null || !samePlace(from, now, path)) return null;
  const there = inverseChange(now, { path, tag, text: "" }).text, flat = (t) => (/\n/.test(text) ? t : t.replace(/\s+/g, " ").trim());
  const both = mergeText(flat(was), text, flat(there));
  return both == null ? null : { path, tag, text: both, was: { text: there } };
}

export async function settle(typed, write, keep) {
  let apart = false;
  const res = await write((now) => {
    const both = bothWords(typed, now);
    apart = !both;
    if (both) return [both];
    throw Object.assign(new ChangeError("these words were changed meanwhile"), { quiet: true });
  });
  if (!res && apart) keep(applyEdits(typed.from, [{ path: typed.path, tag: typed.tag, ...(typed.html != null ? { html: typed.html } : { text: typed.text }) }]).text, typed.from);
  return res;
}
