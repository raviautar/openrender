// Sheets with totals among their rows, made at random from a seed: groups of plain rows, one to three levels of totals
// above or below what they add up, typed or as formulas, labels from a mixed list (or none), a title line or not, blank
// rows between groups or not, numbers kept as text or not. And what fools a reader of numbers: a plain row that is the
// sum of the two before it, a second column that is the first times a price, a group of one row, zeros, a negative
// correction, a typed total a cent off, a share in % beside the sums (an average in a total row), an average row under
// it all. Each comes with the sum of its plain rows, by hand.
//   sheetOf(seed) -> {seed, rows (for cells.set at A1), measures: [name], expect: {name: sum}, shape: "..."}

const PLAIN = {
  months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  stores: ["Amsterdam", "Utrecht", "Berlin", "Hamburg", "Paris", "Lyon", "Gent", "Basel", "Porto", "Turin", "Graz", "Malmö"],
  items: ["Paper", "Pens", "Toner", "Desks", "Chairs", "Lamps", "Cables", "Mugs", "Coffee", "Tea", "Labels", "Folders"],
};
const TOTALS = ["H1", "H2", "1e halfjaar", "2e halfjaar", "Totaal", "Q1", "Q2", "", "Subtotal", "Total", "Grand total", "Summe", "Gesamt", "All"];
const MEASURES = [["Revenue", "Orders"], ["Amount", "Units"], ["Spent", "Budget"], ["Hours"], ["Sales"]];

// a small, seeded random: the same seed gives the same sheet
function rand(seed) {
  let s = seed >>> 0 || 1;
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  return { next, int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (l) => l[Math.floor(next() * l.length)], yes: (p = 0.5) => next() < p };
}
const col = (i) => String.fromCharCode(65 + i);
const round2 = (x) => Math.round(x * 100) / 100;

export function sheetOf(seed) {
  const R = rand(seed * 7919 + 13);
  const kind = R.pick(Object.keys(PLAIN)), names = PLAIN[kind];
  const measures = R.pick(MEASURES), cents = R.yes(0.25);
  const levels = R.int(1, 3), groupsN = levels === 1 ? R.int(1, 4) : levels === 2 ? R.int(2, 4) : 4;
  const sizes = Array.from({ length: groupsN }, () => R.int(2, levels === 3 ? 3 : 4));
  const title = R.yes(0.3), gap = R.yes(0.5), blanks = R.yes(0.4), text = R.yes(0.3);
  const where = Array.from({ length: levels }, () => (R.yes(0.35) ? "above" : "below")), typed = Array.from({ length: levels }, () => R.yes(0.5));
  const chance = R.yes(0.35), price = measures.length > 1 && R.yes(0.4), ones = R.yes(0.25), zeros = R.yes(0.2), minus = R.yes(0.25), cent = cents && R.yes(0.5), rate = R.yes(0.2), mean = R.yes(0.15);
  if (ones && sizes.length > 1) sizes[R.int(0, sizes.length - 1)] = 1;
  // a value for a plain row: wide enough that one rarely is the sum of two others
  const value = (m) => (zeros && R.yes(0.15) ? 0 : cents ? round2(R.int(1000, 99999) / 100 * (m + 1)) : R.int(120, 9800) * (m + 1));
  // the second column at a price, when it is
  const priced = (vals) => (price ? vals.map((v, m) => (m === 1 ? (cents ? round2(vals[0] * 2.5) : vals[0] * 10) : v)) : vals);
  let n = 0;
  const plain = () => {
    const label = kind === "months" ? names[n % 12] : names[n % names.length] + (n >= names.length ? ` ${Math.floor(n / names.length) + 1}` : "");
    n++;
    return { label, vals: priced(measures.map((_, m) => value(m))), plain: true, share: R.int(1, 60) };
  };
  // the tree: level 1 a group's subtotal, level 2 a total of two groups (or all), level 3 the grand total
  let groups = sizes.map((k) => ({ rows: Array.from({ length: k }, plain) }));
  // a real row that happens to be the two before it, in every column
  if (chance) for (const g of groups) if (g.rows.length >= 3) { g.rows[2].vals = g.rows[0].vals.map((v, m) => round2(v + g.rows[1].vals[m])); break; }
  // a correction: less than nothing
  if (minus) { const g = groups.find((x) => x.rows.length >= 2); if (g) g.rows.push({ label: "Correction", vals: priced(measures.map((_, m) => -(cents ? round2(R.int(100, 5000) / 100) : R.int(5, 90) * (m + 1)))), plain: true, share: 0 }); }
  const labelOf = (one) => { let l = R.pick(TOTALS); while (one && !l) l = R.pick(TOTALS); return l; };
  const node = (kids, lv) => ({ kids, lv, label: labelOf(kids.length === 1) });
  let tops = groups.map((g) => node(g.rows, 1));
  if (levels >= 2) tops = levels === 3 ? [node(tops.slice(0, 2), 2), node(tops.slice(2), 2)] : [node(tops, 2)];
  if (levels === 3) tops = [node(tops, 3)];
  // lay it out: a total above or below its rows, a blank row between groups
  const lines = [];
  const lay = (x) => {
    if (x.plain) { lines.push(x); return; }
    const t = { total: true, lv: x.lv, label: x.label, of: [] };
    const above = where[x.lv - 1] === "above";
    if (above) lines.push(t);
    const from = lines.length;
    x.kids.forEach(lay);
    t.of = lines.slice(from).filter((l) => (x.lv === 1 ? l.plain : l.total && l.lv === x.lv - 1));
    if (!above) lines.push(t);
    if (blanks && x.lv === 1) lines.push({ blank: true });
  };
  for (const t of tops) lay(t);
  while (lines.at(-1)?.blank) lines.pop();
  // the rows of the sheet: the header under an optional title, then the lines; totals as formulas or typed
  const head = title ? (gap ? 3 : 2) : 1, rowOf = new Map();
  lines.forEach((l, i) => rowOf.set(l, head + 1 + i));
  const plainRows = lines.filter((l) => l.plain);
  const sumOf = (t, m) => round2(t.of.reduce((s, l) => s + (l.plain ? l.vals[m] : sumOf(l, m)), 0));
  const asText = (v) => (cents ? v.toFixed(2) : String(v));
  const plainOf = (t) => t.of.flatMap((l) => (l.plain ? [l] : plainOf(l)));
  const shareOf = (l) => (l.plain ? l.share : Math.round(plainOf(l).reduce((s, x) => s + x.share, 0) / plainOf(l).length * 10) / 10);
  let off = cent;
  const rows = [];
  if (title) rows.push([`${R.pick(["Results", "Costs", "Figures"])} 2026`], ...(gap ? [[]] : []));
  rows.push(["", ...measures, ...(rate ? ["Share %"] : [])].map((x, i) => (i ? x : kind === "months" ? "Month" : kind === "stores" ? "Store" : "Item")));
  for (const l of lines) {
    if (l.blank) { rows.push([]); continue; }
    if (l.plain) { rows.push([l.label, ...l.vals.map((v) => (text && R.yes(0.2) ? { v: asText(v) } : v)), ...(rate ? [l.share] : [])]); continue; }
    rows.push([l.label, ...measures.map((_, m) => {
      // typed a cent off, once
      if (typed[l.lv - 1] && off && m === 0) { off = false; return round2(sumOf(l, m) + 0.01); }
      if (typed[l.lv - 1]) return sumOf(l, m);
      const cells = l.of.map((o) => `${col(m + 1)}${rowOf.get(o)}`);
      const run = l.of.every((o, i) => i === 0 || rowOf.get(o) === rowOf.get(l.of[i - 1]) + 1);
      return run && l.of.length > 1 ? `=SUM(${cells[0]}:${cells.at(-1)})` : `=${cells.join("+")}`;
    }), ...(rate ? [shareOf(l)] : [])]);
  }
  if (mean) rows.push(["Average", ...measures.map((_, k) => round2(plainRows.reduce((s, l) => s + l.vals[k], 0) / plainRows.length)), ...(rate ? [Math.round(plainRows.reduce((s, l) => s + l.share, 0) / plainRows.length * 10) / 10] : [])]);
  const expect = Object.fromEntries(measures.map((m, k) => [m, round2(plainRows.reduce((s, l) => s + l.vals[k], 0))]));
  const shape = `${kind}, ${measures.length} measure(s)${cents ? " with cents" : ""}, ${levels} level(s) of totals ${where.join("/")} ${typed.map((t) => (t ? "typed" : "formula")).join("/")}, groups ${sizes.join("+")}${title ? (gap ? ", a title and an empty row" : ", a title right above") : ""}${blanks ? ", blank rows" : ""}${text ? ", numbers as text" : ""}${[chance && "a row the sum of two before it", price && "a column at a price", ones && "a group of one", zeros && "zeros", minus && "a correction", cent && "a typed total a cent off", rate && "a share in %", mean && "an average row"].filter(Boolean).map((x) => ", " + x).join("")}`;
  return { seed, rows, measures, expect, shape, cents };
}
