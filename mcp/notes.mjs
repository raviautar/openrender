// A design's notes as agents give them (add_note, update_note, design_ops): which fields each kind has (viewer/notes.js
// draws them), and what those are in canvas.json. A field a kind doesn't have is refused, or left aside and said.

import { retype } from "../viewer/canvas-ops.js";

export const STICKY_FILLS = ["yellow", "gray", "red", "orange", "green", "teal", "blue", "purple", "pink"];
export const NOTE_KINDS = ["sticky", "title", "arrow", "line", "rect", "oval", "pen", "image"];

const HAS = {
  sticky: ["text", "w", "size", "fill", "color", "bold", "italic"], title1: ["text", "size", "maxW", "color", "bold", "italic"],
  arrow: ["x2", "y2", "from", "to", "color", "width"], line: ["x2", "y2", "from", "to", "color", "width"],
  rect: ["w", "h", "fill", "color", "width", "text", "size", "bold", "italic"], oval: ["w", "h", "fill", "color", "width", "text", "size", "bold", "italic"],
  pen: ["d", "w", "h", "color", "width"], image: ["src", "alt", "w", "h"],
};
const NEEDS = { sticky: ["x", "y", "text"], title1: ["x", "y", "text"], arrow: ["x", "y", "x2", "y2"], line: ["x", "y", "x2", "y2"],
  rect: ["x", "y", "w", "h"], oval: ["x", "y", "w", "h"], pen: ["x", "y", "d"], image: ["x", "y", "w", "h", "src"] };
const NUMS = ["x", "y", "w", "h", "x2", "y2", "size", "maxW", "width"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export const kindOf = (n) => n?.kind || "sticky";
export const kindName = (kind) => { const k = kind === "title1" ? "title" : kind; return `${/^[aeio]/.test(k) ? "an" : "a"} ${k}`; };

// What given sets on a note of a kind: the set of a note.update, where null takes a field off. was: the note as it is.
// more: fields every kind has too. fail(message) throws. aside(message): told of a field the kind doesn't have, which is
// then left out; without it that fails.
export function noteSet(kind, given, was, fail, more = [], aside = null) {
  if (!Object.hasOwn(HAS, kind)) fail(`a note of kind ${kind} can only be removed`);      // a file written by hand
  const takes = [...HAS[kind], "x", "y", "page", ...more], set = {}, css = { ...(was.css || {}) };
  // A stroke's colour and width are in css (a rect's too, also one with a label); a sticky's and a title's colour is their words'.
  const drawn = kind !== "sticky" && kind !== "title1";
  let styled = false;
  for (const [k, v] of Object.entries(given)) {
    if (v === undefined) continue;
    if (!takes.includes(k)) {
      if (v === null) continue;
      (aside || fail)(`${kindName(kind)} has no ${k}; it takes ${takes.join(", ")}${kind === "title1" && k === "w" ? ". maxW is where a title wraps" : ""}${k === "css" ? (drawn ? ". Its outline is color and width" : '. For an outline, kind "rect" with color and width') : ""}`);
      continue;
    }
    if (v === null && (NEEDS[kind].includes(k) || k === "page")) fail(`${k} can't be taken off ${kindName(kind)}`);
    if (v !== null && NUMS.includes(k) && !isNum(v)) fail(`${k} must be a number`);
    if (k === "fill" && v !== null && kind === "sticky" && !STICKY_FILLS.includes(v) && !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) fail(`a sticky's fill is one of ${STICKY_FILLS.join(", ")}, or a colour as #rrggbb`);
    if (drawn && (k === "color" || k === "width")) {
      const name = k === "color" ? "stroke" : "stroke-width";
      styled = true;
      if (v === null) delete css[name]; else css[name] = String(v);
      if (k === "color" && v === null && was.color != null && !HAS[kind].includes("fill")) set.color = null;      // where older ones have it
    } else {
      set[k] = k === "locked" && v === false ? null : v;
      if (k === "fill" && drawn && was.color != null) set.color = null;
    }
  }
  if (styled) set.css = Object.keys(css).length ? css : null;
  return set;
}

// What given sets on note n, where given may name another kind (sticky, title, rect, oval turn into each other in place,
// keeping its id, so its comments and the arrows stuck to it stay). more(kind): fields every kind has too.
// -> {kind: the kind it has after, set}
export function changeSet(n, given, fail, more = () => [], aside = null) {
  const kind = kindOf(n), { kind: want, ...rest } = given;
  const to = want == null ? kind : want === "title" ? "title1" : want;
  if (to === kind) return { kind, set: noteSet(kind, rest, n, fail, more(kind), aside) };
  const base = retype(n, to);
  if (!base) fail(`only a sticky, a title, a rect and an oval turn into each other, not ${kindName(kind)} into ${kindName(to)}`);
  const was = { ...n };
  for (const [k, v] of Object.entries(base)) { if (v === null) delete was[k]; else was[k] = v; }
  return { kind: to, set: { ...base, ...noteSet(to, rest, was, fail, more(to), aside) } };
}

// A new note of a kind, from what was given: what is left out or null gets its usual.
export function newNote(kind, given, fail, more, aside) {
  const own = Object.fromEntries(Object.entries(given).filter(([, v]) => v != null));
  const n = { ...(kind === "sticky" ? {} : { kind }), ...noteSet(kind, own, {}, fail, more, aside) };
  for (const k of Object.keys(n)) if (n[k] === null) delete n[k];
  if (kind === "sticky") { n.w ??= 240; n.size ??= 16; }
  if (kind === "title1") n.size ??= 75;
  checkNote(kind, n, fail);
  return n;
}

export function checkNote(kind, n, fail) {
  const miss = NEEDS[kind].filter((k) => n[k] == null || n[k] === "");
  if (miss.length) fail(`${kindName(kind)} needs ${miss.join(", ")}`);
}

// Where an arrow or a line is stuck, as it is kept: "b:Home" is "b:Home.dc.html". One to something that isn't there would
// hold on to nothing.
export function ends(set, c, fail) {
  for (const k of ["from", "to"]) {
    if (set[k] == null) continue;
    const [, what, name] = /^([nb]):(.+)$/.exec(String(set[k])) || fail(`${k} is "b:<board>" or "n:<note id>", like "b:Home", not ${JSON.stringify(set[k])}`);
    const file = what === "b" && (Object.hasOwn(c.boards, name) ? name : `${name}.dc.html`);
    if (file ? !Object.hasOwn(c.boards, file) : !Object.hasOwn(c.notes, name)) fail(`${k}: no ${file ? "board" : "note"} ${name}; add it in an op before this one, or name one that is there (get_canvas shows them)`);
    set[k] = `${what}:${file || name}`;
  }
  return set;
}
