// Arrows and lines that stick, on a design. An end drawn on a note or a board holds on to it: the arrow note keeps
// from (its x, y end) and to (its x2, y2 end) as "n:<note id>" or "b:<board file>", and that end follows the thing
// when it moves or changes size. An arrow moved on its own lets go of what it no longer touches. Plain JavaScript,
// no imports: the browser runs it on every edit it shows and sends (design.js), the server on edits an agent sends
// (lib/store.mjs), so an arrow follows whoever moves the note.

const LINES = new Set(["arrow", "line"]);
const PLACE = ["x", "y", "w", "h", "x2", "y2"];
const num = (v) => typeof v === "number" && Number.isFinite(v);
const round = (v) => Math.round(v * 100) / 100;

export const isLine = (n) => !!n && LINES.has(n.kind);

// Where a point on a thing goes when the thing goes from a to b: it keeps its place in the box when the box has a
// size, else it moves as far as the thing did.
function carry(px, py, a, b) {
  let x = px + (b.x - a.x), y = py + (b.y - a.y);
  if (num(a.w) && num(b.w) && a.w > 0) x = b.x + (px - a.x) * (b.w / a.w);
  if (num(a.h) && num(b.h) && a.h > 0) y = b.y + (py - a.y) * (b.h / a.h);
  return [round(x), round(y)];
}

function merged(it, set) {
  const out = { ...it };
  for (const [k, v] of Object.entries(set || {})) { if (v === null) delete out[k]; else out[k] = v; }
  return out;
}

// ops, and after them the updates that keep the arrows of canvas c on what they hold. Arrows the ops already move
// keep their place; one whose end the ops move off its thing (and don't rebind) lets go of it.
export function followOps(c, ops) {
  if (!c?.notes || !Array.isArray(ops) || !ops.length) return ops;
  const moved = new Map();        // "n:id" | "b:file" -> [before, after]
  const ends = new Map();         // arrow id -> {start, end, bind} the ops already set
  const gone = new Set();
  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    if (op.op === "note.remove") gone.add("n:" + op.id);
    if (op.op === "board.remove") gone.add("b:" + op.file);
    if ((op.op !== "note.update" && op.op !== "board.update") || !op.set || typeof op.set !== "object") continue;
    const key = op.op === "note.update" ? "n:" + op.id : "b:" + op.file;
    const before = moved.get(key)?.[0] ?? (op.op === "note.update" ? c.notes[op.id] : c.boards?.[op.file]);
    if (!before) continue;
    if (PLACE.some((k) => k in op.set)) moved.set(key, [before, merged(moved.get(key)?.[1] ?? before, op.set)]);
    if (op.op === "note.update" && isLine(before)) {
      const e = ends.get(op.id) || { start: false, end: false, bind: new Set() };
      if ("x" in op.set || "y" in op.set) e.start = true;
      if ("x2" in op.set || "y2" in op.set) e.end = true;
      if ("from" in op.set) e.bind.add("from");
      if ("to" in op.set) e.bind.add("to");
      ends.set(op.id, e);
    }
  }
  if (!moved.size) return ops;
  const extra = [];
  for (const [id, n] of Object.entries(c.notes)) {
    if (!isLine(n) || n.locked || (!n.from && !n.to)) continue;
    const own = ends.get(id);
    const after = moved.get("n:" + id)?.[1] ?? n;
    const set = {};
    for (const [end, xk, yk] of [["from", "x", "y"], ["to", "x2", "y2"]]) {
      const key = n[end];
      if (!key || gone.has(key) || own?.bind.has(end)) continue;
      const setByOps = end === "from" ? own?.start : own?.end;
      const m = moved.get(key);
      if (setByOps) {
        // Moved with its thing (both in the same edit): still on it. Moved alone: it lets go.
        if (!m) set[end] = null;
        continue;
      }
      if (!m) continue;
      const [x, y] = carry(after[xk] ?? n[xk], after[yk] ?? n[yk], m[0], m[1]);
      set[xk] = x; set[yk] = y;
    }
    if (Object.keys(set).length) extra.push({ op: "note.update", id, set });
  }
  return extra.length ? ops.concat(extra) : ops;
}

// For a pasted copy: from and to point at the copies of what was copied with the arrow, and let go of the rest.
export function rebind(note, keyMap) {
  const out = { ...note };
  for (const end of ["from", "to"]) {
    if (!out[end]) continue;
    if (keyMap.has(out[end])) out[end] = keyMap.get(out[end]); else delete out[end];
  }
  return out;
}
