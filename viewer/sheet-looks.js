// OpenRender sheets: looks a cell has from Excel beyond a plain fill and one style for all its words. Shared by the grid, the
// PDF and the Excel file; no DOM, no Node. In a cell's style (s):
//   pat   the pattern or the gradient of its fill, "darkUp #7030a0 #ffffff" or "linear 90 #ffffff #1f4e79"; s.fill is the
//         plain colour it comes down to, for whoever draws no patterns, and a pat goes by it: another fill, and it is over
//   uk    how it is underlined besides once: "double", "acc" (accounting: under the whole number) or "acc2"
//   vs    "super" or "sub"
//   ac    centred across the empty cells beside it that say so too (al is "center")
//   jy    "justify", "distributed" or "fill" (its words over and over), where al has no word for it
//   dd, du  a line from corner to corner, down or up, written as a border is
//   wrap: "shrink"  its words smaller until they fit
// And on the cell, rt: its words in pieces, each with what differs from the cell's own style: [{t, b?, i?, u?, st?, color?,
// size?, vs?, font?}]. It counts while the pieces together are the cell's words.
//
//   patOf(s) -> {kind, fg, bg, share} | {kind: "linear", deg, stops: [[at, color]]} | null
//   patFill(pat)                       the plain colour of a pat
//   runsOf(cell, text)                 its pieces, or null
//   keepRuns(runs, now)               the pieces after its words were changed to now: what stayed keeps its style
//   runsWithout(runs, keys)            ... after the whole cell was given one style for these

const SHARE = { gray0625: 1 / 16, gray125: 1 / 8, lightGray: 1 / 4, mediumGray: 1 / 2, darkGray: 3 / 4, lightHorizontal: 1 / 4, lightVertical: 1 / 4, lightDown: 1 / 4, lightUp: 1 / 4, lightGrid: 7 / 16, lightTrellis: 3 / 8,
  darkHorizontal: 1 / 2, darkVertical: 1 / 2, darkDown: 1 / 2, darkUp: 1 / 2, darkGrid: 1 / 2, darkTrellis: 3 / 4 };
const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mixed = (a, b, k) => { const x = rgb(a), y = rgb(b); return `#${x.map((n, i) => Math.round(y[i] + (n - y[i]) * k).toString(16).padStart(2, "0")).join("")}`; };

export function patFill(pat) {
  const [kind, a, ...rest] = String(pat).split(" ");
  if (kind === "linear") { const l = rest.filter((c) => HEX.test(c)); return l.length > 1 ? mixed(l[0], l.at(-1), 0.5) : null; }
  return Object.hasOwn(SHARE, kind) && HEX.test(a) && HEX.test(rest[0]) ? mixed(a, rest[0], SHARE[kind]) : null;
}
export function patOf(s) {
  if (typeof s?.pat !== "string" || !s.fill || patFill(s.pat) !== String(s.fill).toLowerCase()) return null;
  const [kind, a, ...rest] = s.pat.split(" ");
  if (kind === "linear") { const l = rest.filter((c) => HEX.test(c)); return { kind, deg: Number(a) || 0, stops: l.map((c, i) => [i / (l.length - 1), c]) }; }
  return { kind, fg: a, bg: rest[0], share: SHARE[kind] };
}
// The lines a pattern is made of: [{turn: degrees, wide, apart}]; none for one of dots, which is as good as its plain colour.
export function hatchOf(kind) {
  const wide = /^dark/.test(kind) ? 2 : 1, way = kind.replace(/^(light|dark)/, ""), turns = { Horizontal: [0], Vertical: [90], Down: [45], Up: [-45], Grid: [0, 90], Trellis: [45, -45] }[way];
  return (turns || []).map((turn) => ({ turn, wide, apart: 4 }));
}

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
