// OpenRender sheets: looks a cell has from Excel beyond a plain fill and one style for all its words. Shared by the grid, the
// PDF and the Excel file; no DOM, no Node. In a cell's style (s):
//   pat   the pattern or the gradient of its fill, "darkUp #7030a0 #ffffff" or "linear 90 #ffffff #1f4e79"; s.fill is the
//         plain colour it comes down to, for whoever draws no patterns, and a pat goes by it: another fill, and it is over (sheet-patterns.js)
//   uk    how it is underlined besides once: "double", "acc" (accounting: under the whole number) or "acc2"
//   vs    "super" or "sub"
//   ac    centred across the empty cells beside it that say so too (al is "center")
//   jy    "justify", "distributed" or "fill" (its words over and over), where al has no word for it
//   dd, du  a line from corner to corner, down or up, written as a border is
//   wrap: "shrink"  its words smaller until they fit
// And on the cell, rt: its words in pieces, each with what differs from the cell's own style: [{t, b?, i?, u?, st?, color?,
// size?, vs?, font?}]. It counts while the pieces together are the cell's words.
//
//   runsOf(cell, text)                 its pieces, or null
//   keepRuns(runs, now)               the pieces after its words were changed to now: what stayed keeps its style
//   runsWithout(runs, keys)            ... after the whole cell was given one style for these

export function runsOf(cell, text = cell?.v) {
  const l = cell?.rt;
  return Array.isArray(l) && l.length && typeof text === "string" && l.every((x) => typeof x?.t === "string") && l.map((x) => x.t).join("") === text ? l : null;
}
const styleOf = ({ t, ...x }) => x;
const joined = (l) => { const out = []; for (const x of l) { if (!x.t) continue; const last = out.at(-1); if (last && JSON.stringify(styleOf(last)) === JSON.stringify(styleOf(x))) last.t += x.t; else out.push({ ...x }); } return out; };
const plain = (l) => l.every((x) => Object.keys(x).length === 1);
export function keepRuns(runs, now) {
  const was = runs.map((x) => x.t).join("");
  if (typeof now !== "string" || !now) return null;
  let a = 0, b = 0;
  while (a < was.length && a < now.length && was[a] === now[a]) a++;
  while (b < was.length - a && b < now.length - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
  if (!a && !b) return null;
  const cut = (from, to) => { const out = []; let at = 0; for (const x of runs) { const p = Math.max(from, at), q = Math.min(to, at + x.t.length); if (q > p) out.push({ ...x, t: x.t.slice(p - at, q - at) }); at += x.t.length; } return out; };
  const head = cut(0, a), tail = cut(was.length - b, was.length), out = joined([...head, { ...styleOf(head.at(-1) || tail[0]), t: now.slice(a, now.length - b) }, ...tail]);
  return plain(out) ? null : out;
}
export function runsWithout(runs, keys) {
  const out = joined(runs.map((x) => { const y = { ...x }; for (const k of keys) delete y[k]; return y; }));
  return plain(out) ? null : out;
}
