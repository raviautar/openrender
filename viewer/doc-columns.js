// How wide a doc table's columns are, from their words, so a reload shows the same: a column's share follows its longest
// words, and none is narrower than its longest word or number, which never breaks inside ("12,96 0").
// cols: a column's cells as plain text, one list a column. page: how many characters fit across the table.
// -> each column's part of the table in percent, or null when not even the longest words fit (then it scrolls sideways)
export function columnShares(cols, page) {
  const wide = (x) => x.length + 0.16 * (x.match(/\d/g) || []).length;   // a figure's digits are all as wide as its widest, more than a letter, in bold most
  const want = [], least = [], add = (l) => l.reduce((a, x) => a + x, 0);
  for (const cells of cols) {
    const long = Math.max(0, ...cells.map((t) => t.length)), word = Math.min(24, Math.max(0, ...cells.flatMap((t) => t.split(/\s+/).map(wide))));
    least.push(word + 3); want.push(Math.max(Math.min(long, 36), word, 3));
  }
  if (add(least) > page) return null;
  // The columns whose share would be under their least have that; the others divide what is left, again until all hold.
  const low = least.map((x) => (100 * x) / page), held = new Set();
  let out = [];
  for (let more = true; more;) {
    more = false;
    const room = 100 - add(low.filter((_, c) => held.has(c))), rest = add(want.filter((_, c) => !held.has(c)));
    out = want.map((x, c) => (held.has(c) ? low[c] : (room * x) / rest));
    for (const [c, x] of out.entries()) if (!held.has(c) && x < low[c] - 1e-9) { held.add(c); more = true; }
    if (held.size === want.length) { const all = add(low); return low.map((x) => (100 * x) / all); }
  }
  return out;
}
