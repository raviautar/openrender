// Exact text to replace, as an agent gives it, found in a file: where it is, where it is but for its spaces and line
// breaks, and, when it isn't there, the nearest that is. One for edit_file (mcp/tools.mjs), edit_code (lib/code.mjs) and
// edit_doc (doc-edits.js).

// Where a text that isn't there nearly is: the place that starts or ends as it does, as it reads now.
export function nearText(text, find) {
  const most = (has) => { let lo = 0, hi = find.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (has(mid)) lo = mid; else hi = mid - 1; } return lo; };
  const head = most((n) => text.includes(find.slice(0, n))), tail = most((n) => text.includes(find.slice(find.length - n)));
  if (Math.max(head, tail) < 8) return "";
  const long = Math.min(240, find.length + 40);
  const at = head >= tail ? text.indexOf(find.slice(0, head)) : Math.max(0, text.indexOf(find.slice(find.length - tail)) + tail - long);
  return text.slice(at, at + long).trim();
}

export function spotsOf(text, find) {
  const out = [];
  for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) out.push([i, i + find.length]);
  return out;
}
// The same but for spaces and line breaks, whose number doesn't count: the one place or wording that is there. Spaces
// at the ends of find count too, or it could be found inside a word; when the file has none there, both go.
export function looseSpots(text, find, replace) {
  const at = [];
  let flat = "";
  for (let i = 0; i < text.length; i++) {
    const gap = /\s/.test(text[i]);
    if (gap && flat.endsWith(" ")) continue;
    flat += gap ? " " : text[i]; at.push(i);
  }
  const end = (k) => (k < at.length ? at[k] : text.length);
  const look = (w) => spotsOf(flat, w).map(([a, b]) => [at[a], end(b)]);
  let want = find.replace(/\s+/g, " "), spots = look(want);
  if (!spots.length && want !== want.trim()) {
    want = want.trim(); replace = replace.trim();
    const word = (c) => c != null && /[\p{L}\p{N}_-]/u.test(c);
    spots = look(want).filter(([a, b]) => !(word(want[0]) && word(text[a - 1])) && !(word(want.at(-1)) && word(text[b])));
  }
  // A run of spaces after the last word stays with what follows.
  if (!/\s$/.test(want)) spots = spots.map(([a, b]) => { while (b > a && /\s/.test(text[b - 1])) b--; return [a, b]; });
  const texts = new Set(spots.map(([a, b]) => text.slice(a, b)));
  return { spots: texts.size > 1 ? [] : spots, replace };
}
