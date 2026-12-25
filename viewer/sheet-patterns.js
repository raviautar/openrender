// OpenRender sheets: the patterns and gradients a fill can have from Excel, as a cell's style says them (sheet-looks.js pat).
// Shared by the grid, the PDF and the Excel file; no DOM, no Node.
//
//   patOf(s) -> {kind, fg, bg, share} | {kind: "linear", deg, stops: [[at, color]]} | null
//   patFill(pat)                       the plain colour of a pat
//   hatchOf(kind)                      the lines it is made of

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
