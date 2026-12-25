// Lining up what is selected on a design, spacing it out, and its order (edit.js: the bar's Align, the menu, the keys). C is
// the editor's own: {E, D, S, keyType, keyName, isLocked, isLine, groupOf, union, boundsOf, moveOps}.
import { toast } from "./ui.js";
import { isBox, kindOf } from "./notes.js";
import { distributeMoves } from "./space-out.js";

// Lining things up leaves the lines stuck to them out: they follow their ends (followOps), not a box of their own.
const unstuckLines = ({ S, keyType, keyName, isLine }, keys) => keys.filter((k) => {
  const n = keyType(k) === "note" ? S.data.notes[keyName(k)] : null;
  return !(n && isLine(n) && [n.from, n.to].some((e) => e && keys.includes(e)));
});
// A group selected with other things moves as one (its bounds), so aligning or spacing out keeps its layout; with
// only the group selected, its members line up among themselves.
function unitsOf({ groupOf, union }, keys) {
  const by = new Map(), out = [];
  for (const k of keys) {
    const g = groupOf(k);
    if (g) { if (!by.has(g)) { by.set(g, []); out.push({ g }); } by.get(g).push(k); } else out.push({ keys: [k] });
  }
  let units = out.map((u) => (u.g ? { keys: by.get(u.g) } : u));
  if (units.length < 2) units = keys.map((k) => ({ keys: [k] }));
  return units.map((u) => ({ ...u, b: union(u.keys) })).filter((u) => u.b);
}

// Line up the selected boards and notes by their boxes.
export function lineUp(C, which) {
  const { E, D, isLocked, union, moveOps } = C;
  const keys = unstuckLines(C, [...E.sel].filter((k) => !isLocked(k)));
  const u = union(keys);
  if (!u || keys.length < 2) { if (E.sel.size < 2) toast("Select two or more to line them up"); else if ([...E.sel].some(isLocked)) toast("Locked ones stay where they are"); return; }
  const ops = [];
  for (const { keys: ks, b } of unitsOf(C, keys)) {
    let dx = 0, dy = 0;
    if (which === "left") dx = u.x - b.x;
    if (which === "center") dx = u.x + u.w / 2 - (b.x + b.w / 2);
    if (which === "right") dx = u.x + u.w - (b.x + b.w);
    if (which === "top") dy = u.y - b.y;
    if (which === "middle") dy = u.y + u.h / 2 - (b.y + b.h / 2);
    if (which === "bottom") dy = u.y + u.h - (b.y + b.h);
    if (Math.round(dx) || Math.round(dy)) ops.push(...moveOps(ks, dx, dy));
  }
  if (ops.length) D.commit(ops, { label: "Align" });
}

// Space the selected boards and notes out evenly along an axis: the first and the last stay, the gaps between
// them become equal.
export function spaceOut(C, axis) {
  const { E, D, isLocked, boundsOf, moveOps } = C;
  const keys = unstuckLines(C, [...E.sel].filter((k) => !isLocked(k)));
  // What sits on another selected item (a sticky on a board) goes with it, not spaced out on its own.
  const units = unitsOf(C, keys);
  const items = units.map((u, i) => ({ k: i, b: u.b }));
  const inside = (a, c) => a.x >= c.x && a.y >= c.y && a.x + a.w <= c.x + c.w && a.y + a.h <= c.y + c.h && (a.w < c.w || a.h < c.h);
  const holder = new Map();
  // On one of a unit's members, not merely within a group's overall box.
  const on = (x, y) => units[y.k].keys.some((k) => { const b = boundsOf(k); return b && inside(x.b, b); });
  for (const x of items) {
    const c = items.filter((y) => y !== x && on(x, y)).sort((p, q) => p.b.w * p.b.h - q.b.w * q.b.h)[0];
    if (c) holder.set(x.k, c.k);
  }
  const topOf = (k) => { let t = k; while (holder.has(t)) t = holder.get(t); return t; };
  const tops = items.filter((x) => !holder.has(x.k));
  if (tops.length < 3) { toast("Select three or more to space them out"); return; }
  const ops = distributeMoves(tops, axis)
    .flatMap(({ k, d }) => moveOps(items.filter((x) => topOf(x.k) === k).flatMap((x) => units[x.k].keys), axis === "x" ? d : 0, axis === "y" ? d : 0));
  if (ops.length) D.commit(ops, { label: "Space out" });
}

// Bring to front, Send to back, and one step either way. The artboards lie under the notes; a shape or a picture sent to the
// back goes behind them too (behind), as a section's ground does. One that would vanish there, wholly inside an
// artboard, stays in front of it.
export function reorder(C, front, step = false) {
  const { E, D, S, keyType, keyName, boundsOf } = C;
  const ids = [...E.sel].filter((k) => keyType(k) === "note").map(keyName);
  if (!ids.length) { if (E.sel.size) toast("To put a shape behind artboards, select the shape and send it to the back"); return; }
  const c = S.data;
  const all = c.noteOrder.filter((k) => c.notes[k]).concat(Object.keys(c.notes).filter((k) => !c.noteOrder.includes(k)));
  let order = all.slice();
  const goes = (id) => {
    const n = c.notes[id], b = boundsOf("n:" + id), page = D.pageOf(n);
    if (n.behind || !(isBox(n) || kindOf(n) === "image") || !b) return false;
    const boards = Object.values(c.boards).filter((x) => D.pageOf(x) === page && x.x < b.x + b.w && x.x + x.w > b.x && x.y < b.y + b.h && x.y + x.h > b.y);
    return boards.length > 0 && !boards.some((x) => x.x <= b.x && x.y <= b.y && x.x + x.w >= b.x + b.w && x.y + x.h >= b.y + b.h);
  };
  let flips = front ? ids.filter((id) => c.notes[id].behind) : ids.filter(goes);
  if (step) {
    const slots = [], sub = [];
    all.forEach((k, i) => { if (D.pageOf(c.notes[k]) === S.pageId) { slots.push(i); sub.push(k); } });
    // (one step from behind the artboards is in front of them; one step back goes there from under every other note)
    const picked = (k) => ids.includes(k) && !flips.includes(k);
    if (!front) flips = flips.filter((id) => sub.slice(0, sub.indexOf(id)).every((k) => ids.includes(k) || c.notes[k].behind));
    if (front) { for (let i = sub.length - 2; i >= 0; i--) if (picked(sub[i]) && !picked(sub[i + 1])) [sub[i], sub[i + 1]] = [sub[i + 1], sub[i]]; }
    else { for (let i = 1; i < sub.length; i++) if (picked(sub[i]) && !picked(sub[i - 1])) [sub[i], sub[i - 1]] = [sub[i - 1], sub[i]]; }
    slots.forEach((at, j) => { order[at] = sub[j]; });
  } else {
    const picked = all.filter((k) => ids.includes(k)), rest = all.filter((k) => !ids.includes(k));
    order = front ? rest.concat(picked) : picked.concat(rest);
  }
  const ops = flips.map((id) => ({ op: "note.update", id, set: { behind: front ? null : true } }));
  if (order.some((k, i) => k !== all[i]) || c.noteOrder.length !== all.length) ops.push({ op: "order.set", noteOrder: order });
  if (ops.length) D.commit(ops, { label: step ? (front ? "Bring forward" : "Send backward") : front ? "Bring to front" : "Send to back" });
}
