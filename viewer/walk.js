// Walking through what is on a page by keyboard, the parts that need no page: reading order, the levels of a tree of
// elements (Tab goes along a level, Return into one, Shift+Return out of it), and what a screen reader is told.

// Things with a box {x, y, w, h} in reading order: rows from the top, each from the left. Something belongs to a row when
// it starts above the middle of it (or of itself, when it is the lower one), so screens a little out of line are a row.
export function inRows(list, boxOf = (x) => x) {
  const left = list.map((it, i) => ({ it, i, b: boxOf(it) })).sort((p, q) => p.b.y - q.b.y || p.b.x - q.b.x || p.i - q.i), out = [];
  while (left.length) {
    const first = left[0].b;
    const row = left.filter(({ b }) => b === first || b.y < first.y + Math.max(1, Math.min(first.h, b.h) / 2));
    for (const r of row) left.splice(left.indexOf(r), 1);
    out.push(...row.sort((p, q) => p.b.x - q.b.x || p.b.y - q.b.y || p.i - q.i).map((r) => r.it));
  }
  return out;
}

// ---------- the levels of a board or a slide: its elements as inspect.js has them ({tag, role, run, kids})

const WHOLE = new Set(["Heading", "Text", "Image", "Shape", "Link", "Button"]);
const CELL = /^t[dh]$/, INNER = /^(tbody|thead|tfoot|tr|colgroup|col|caption)$/;
const same = (a, b) => String(a) === String(b);
const flat = (nodes) => nodes.flatMap((n) => (n.tag === "x-dc" ? flat(n.kids) : [n]));
const cells = (n) => n.kids.flatMap((k) => (CELL.test(k.tag) ? [k] : INNER.test(k.tag) ? cells(k) : []));

// What Return goes into: a table's cells, whatever rows they are in; nothing in a drawing.
export function kidsOf(node) {
  if (node.tag === "table") return cells(node);
  if (node.tag === "svg") return [];
  return flat(node.kids || []);
}
// The first level: past a frame that only wraps everything.
export function firstLevel(nodes) {
  let list = flat(nodes);
  while (list.length === 1 && !WHOLE.has(list[0].role) && list[0].tag !== "table" && kidsOf(list[0]).length) list = kidsOf(list[0]);
  return list;
}
// Where the element at run is: {node, list: its level, parent: the element a level up, null at the first one}.
export function placeOf(nodes, run) {
  const chain = [];
  for (let list = flat(nodes); list.length;) {
    const n = list.find((x) => same(x.run, run) || (x.run.length < run.length && same(x.run, run.slice(0, x.run.length))));
    if (!n) break;
    chain.push(n);
    if (same(n.run, run)) break;
    list = flat(n.kids || []);
  }
  const node = chain.at(-1);
  if (!node || !same(node.run, run)) return null;
  const top = firstLevel(nodes), has = (list) => list.some((x) => same(x.run, run));
  if (has(top)) return { node, list: top, parent: null };
  for (let i = chain.length - 2; i >= 0; i--) {
    const p = chain[i];
    if (INNER.test(p.tag)) continue;        // a cell's level is the whole table's
    const list = kidsOf(p);
    if (has(list)) return { node, list, parent: p };
  }
  // A row of a table, or the frame round everything: on its own, under what holds it.
  const up = chain.slice(0, -1).reverse().find((p) => !INNER.test(p.tag));
  return { node, list: [node], parent: up && !top.some((t) => t.run.length > up.run.length && same(t.run.slice(0, up.run.length), up.run)) ? up : null };
}

// ---------- what is said

const num = (v) => String(Math.round(v));
export const sizeText = (b) => (b ? `${num(b.w)} by ${num(b.h)}` : "");
export const atText = (b) => (b ? `at ${num(b.x)}, ${num(b.y)}` : "");

// Says what is selected, and then only what changed of it: after a move where it is, after a resize its size. A run of
// changes (a key held down, an undo of many things) is said once it rests.
//   tell()   what is selected now: {key, name, box, nth, more} or null; mute: the screen reader reads it by itself
//   quiet()  true while nothing should be said (typing, a drag): it is said after
export function createSpeaker({ tell, say, quiet = () => false, wait = 350, later = setTimeout, stop = clearTimeout }) {
  let was = null, timer = null, lead = "", only = "", until = 0;
  const full = (t) => [t.name, sizeText(t.box), atText(t.box), t.nth, t.more].filter(Boolean).join(", ");
  function flush() {
    timer = null;
    if (quiet()) { soon(); return; }
    const now = tell(), words = [];
    if (!now) { if (was) words.push("Nothing selected"); }
    else if (!was || was.key !== now.key) words.push(full(now));
    else {
      if (was.name !== now.name) words.push(now.name);
      if (sizeText(was.box) !== sizeText(now.box)) words.push(sizeText(now.box));
      if (atText(was.box) !== atText(now.box)) words.push(atText(now.box));
      if (was.nth !== now.nth && now.nth) words.push(now.nth);
      if (was.more !== now.more) words.push(now.more || "");
    }
    was = now;
    const text = now?.mute ? "" : words.filter(Boolean).join(", ");
    const out = [lead, text && Date.now() < until && only, text].filter(Boolean).join(". ");
    lead = "";
    if (text) only = "";
    if (out) say(out);
  }
  function soon() { stop(timer); timer = later(flush, wait); }
  return {
    update: soon,
    // Said whatever happened ("Undid Nudge"), before what it did to the selection.
    note(text) { lead = text; soon(); },
    // Said only when what is selected changes in the next moment (someone else's edit on its way here).
    because(text) { only = text; until = Date.now() + 2500; },
    flush() { stop(timer); flush(); },
  };
}
