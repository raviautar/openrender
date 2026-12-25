// The same piece on many boards: a header, a button or a tab bar picked on one board, found on the others by what it
// is (its kind, classes, the elements in it, its place and, a little, its words), not by its exact text, and changed
// there the same way. Plain JavaScript on board-source.js, no DOM: design_ops (board.same) and the page's
// "Same on the other boards" both use it, so an agent and a person find the same elements.
//
//   pick(text, {find?, text?, path?}) -> {path} | {why}       the element on the board it was picked on
//   describe(text, path) -> sig                                what it is
//   findSame(text, sig) -> {path, name} | {why, names?}        the one like it on another board, or why there is none
//   sameEdits(text, path, how) -> edits for applyEdits         how: {html, keep, was} or {set}
//   placeOf(text, path) -> where it stands, to put it on a board without one: placeIn(text, place) -> {parent, index} | {why}
//   labelOf(text, path) -> "header.top-bar “Pool”"

import { parse, bodyOf, kids, nodeAt, pathOf, attrOf, textOf, nameWords, isLeaf, ChangeError } from "./board-source.js";

const LAND = { header: "banner", footer: "contentinfo", nav: "navigation", aside: "complementary", main: "main", form: "form" };
// A class that says which tab or item is the current one: it differs from board to board, so it is not what an element is.
const STATE = /^(is-|has-)?(active|current|selected|on|open|here|now)$/i;
const classesOf = (n) => (attrOf(n, "class") || "").split(/\s+/).filter((c) => c && !STATE.test(c));
const BUTTONISH = /(^|-)(btn|button|cta)(-|$)/i;
function kindOf(n) {
  const role = attrOf(n, "role");
  if (role) return role === "button" ? "button" : role;
  if (LAND[n.tag]) return LAND[n.tag];
  const type = (attrOf(n, "type") || "").toLowerCase();
  if (n.tag === "button" || (n.tag === "input" && ["button", "submit", "reset"].includes(type))) return "button";
  if (n.tag === "a" && classesOf(n).some((c) => BUTTONISH.test(c))) return "button";
  return n.tag;
}
// Kinds that say by themselves what an element is; a div or a span needs its classes or its insides to say it.
const PLAIN = new Set(["div", "span", "section", "article", "p", "li", "ul", "ol", "a", "img", "svg", "x-dc"]);
const wordSet = (w) => new Set(String(w || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
function jac(a, b) {
  const A = a instanceof Set ? a : new Set(a), B = b instanceof Set ? b : new Set(b);
  if (!A.size && !B.size) return 1;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}
function lcs(a, b) {
  const row = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) { let prev = 0; for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1]); prev = t; } }
  return row[b.length];
}

function sigOf(s, n) {
  const p = n.parent && n.parent.tag !== "#root" ? n.parent : null, sib = p ? kids(p) : [n], i = sib.indexOf(n);
  return { tag: n.tag, kind: kindOf(n), id: attrOf(n, "id"), cls: classesOf(n), shape: kids(n).map((k) => k.tag), words: nameWords(n, s), depth: (pathOf(n) || []).length, edge: i === 0 ? "first" : i === sib.length - 1 ? "last" : "mid", parent: p ? { tag: p.tag, cls: classesOf(p) } : null, leaf: isLeaf(n) };
}
export function describe(s, path) {
  const n = nodeAt(parse(s), path);
  if (!n) throw new ChangeError("that element isn't there any more");
  return sigOf(s, n);
}

// How much b looks like a, and whether that says it is the same piece and not just one of a kind.
function score(a, b) {
  if (a.kind !== b.kind) return { n: 0, sure: false };
  const cls = jac(a.cls, b.cls), shape = !a.shape.length && !b.shape.length ? 1 : lcs(a.shape, b.shape) / Math.max(a.shape.length, b.shape.length), words = jac(wordSet(a.words), wordSet(b.words));
  let n = 1 + (a.tag === b.tag ? 1 : 0) + (a.id && a.id === b.id ? 2 : 0) + 3 * (a.cls.length || b.cls.length ? cls : 0.5) + 2 * shape;
  n += (a.edge === b.edge ? 0.5 : 0) + (a.depth === b.depth ? 0.5 : 0);
  if (a.parent && b.parent && a.parent.tag === b.parent.tag) n += 0.5 + 0.5 * jac(a.parent.cls, b.parent.cls);
  n += (a.leaf ? 2.5 : 1) * words;
  const sure = !PLAIN.has(a.kind) || (a.id && a.id === b.id) || (a.cls.length > 0 && cls >= 0.5) || (a.shape.length >= 2 && shape >= 0.6 && (cls >= 0.34 || words >= 0.3));
  return { n, sure: !!sure };
}

export function labelOf(s, path) {
  const n = typeof path === "object" && path && !Array.isArray(path) ? path : nodeAt(parse(s), path);
  if (!n) return "?";
  const id = attrOf(n, "id"), cls = classesOf(n), w = nameWords(n, s);
  return `${n.tag}${id ? "#" + id : ""}${cls.length ? "." + cls.slice(0, 2).join(".") : ""}${w ? ` “${w.length > 24 ? w.slice(0, 23) + "…" : w}”` : ""}`;
}

// The one element like sig on this board. Two that look alike as much (cards in a list, two buttons of one kind) are
// not guessed between: they are named, so whoever asked can say which.
export function findSame(s, sig) {
  const found = [];
  const walk = (n) => { for (const k of kids(n)) { const sc = score(sig, sigOf(s, k)); if (sc.n > 0 && sc.sure) found.push({ k, n: sc.n }); walk(k); } };
  walk(bodyOf(parse(s)));
  if (!found.length) return { why: `none like it` };
  found.sort((x, y) => y.n - x.n);
  const best = found[0], near = found.filter((f) => f !== best && f.n >= best.n * 0.88 && !inside(f.k, best.k) && !inside(best.k, f.k));
  if (near.length) return { why: `${near.length + 1} like it`, names: [best, ...near].slice(0, 3).map((f) => labelOf(s, f.k)) };
  return { path: pathOf(best.k), name: labelOf(s, best.k) };
}
const inside = (n, a) => { for (let p = n.parent; p; p = p.parent) if (p === a) return true; return false; };

// ---------- picking it on the first board: a simple CSS selector (tag, #id, .class, [attr] or [attr=value], parts
// joined by spaces for "inside"), and its words when the selector gives more than one.

function compound(t) {
  const c = { tag: null, id: null, cls: [], attrs: [] }, re = /([a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]|(\*)/giy;
  let m, at = 0;
  while (at < t.length && (re.lastIndex = at, (m = re.exec(t)))) {
    if (m[1]) c.tag = m[1].toLowerCase(); else if (m[2]) c.id = m[2]; else if (m[3]) c.cls.push(m[3]); else if (m[4]) c.attrs.push([m[4].toLowerCase(), m[5] ?? null]);
    at = re.lastIndex;
  }
  if (at < t.length) throw new ChangeError(`find takes a simple selector such as header, nav.tabs, button.primary or [role=tablist]; "${t}" is not one`);
  return c;
}
const fits = (n, c) => (!c.tag || n.tag === c.tag) && (!c.id || attrOf(n, "id") === c.id) && c.cls.every((x) => (attrOf(n, "class") || "").split(/\s+/).includes(x)) && c.attrs.every(([a, v]) => (v == null ? attrOf(n, a) != null : attrOf(n, a) === v));
export function select(s, selector, text) {
  const parts = String(selector || "").trim().split(/\s*>\s*|\s+/).filter(Boolean).map(compound), out = [];
  if (!parts.length) throw new ChangeError("find is a selector, such as header");
  const up = (n, i) => { for (let p = n.parent; p && i >= 0; p = p.parent) if (fits(p, parts[i])) i--; return i < 0; };
  const want = text == null ? null : String(text).replace(/\s+/g, " ").trim().toLowerCase();
  const walk = (n) => { for (const k of kids(n)) { if (fits(k, parts[parts.length - 1]) && up(k, parts.length - 2) && (want == null || nameWords(k, s).toLowerCase().includes(want))) out.push(k); walk(k); } };
  walk(bodyOf(parse(s)));
  // with words: the innermost that has them, since a box round a button has the button's words too
  return want == null ? out : out.filter((k) => !out.some((o) => o !== k && inside(o, k)));
}
export function pick(s, { find, text, path }) {
  if (Array.isArray(path)) return nodeAt(parse(s), path) ? { path } : { why: "nothing is at that path" };
  const all = select(s, find, text);
  if (!all.length) return { why: `nothing on it matches ${find}${text != null ? ` with “${text}”` : ""}` };
  if (all.length > 1) return { why: `${all.length} match ${find}${text != null ? ` with “${text}”` : ""}: ${all.slice(0, 3).map((k) => labelOf(s, k)).join(", ")}; give text, or a closer selector` };
  return { path: pathOf(all[0]) };
}

// ---------- what goes in its place

// The leaves with words in an element, in order: the pieces of text a board has its own of.
function leaves(root, s) {
  const out = [];
  const walk = (n) => { for (const k of kids(n)) { if (isLeaf(k)) { if (textOf(k, s)) out.push(k); } else walk(k); } };
  if (isLeaf(root)) { if (textOf(root, s)) out.push(root); } else walk(root);
  return out;
}
const keyOf = (n) => n.tag + "." + classesOf(n).sort().join(".");
// Pairs each new leaf with the old one it stands for: the same tag and classes first, in order, then the same tag.
function pair(news, olds) {
  const left = new Set(olds), out = new Map();
  for (const by of [keyOf, (n) => n.tag]) for (const n of news) {
    if (out.has(n)) continue;
    const o = olds.find((x) => left.has(x) && by(x) === by(n));
    if (o) { out.set(n, o); left.delete(o); }
  }
  return out;
}
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const CARRY = ["href", "aria-current", "aria-selected"];
function openTag(n, attrs) { return `<${n.tag}${attrs.map(([k, v]) => (v == null ? ` ${k}` : ` ${k}="${esc(v)}"`)).join("")}>`; }
// The new element as it goes onto one board: where a piece of text on that board was not the same as on the board it
// was picked on (a screen's own title), that board's words stay, with its link and which tab is its current one.
// was: the picked element's html before; or, when that is gone (changed by hand already), the list of the element on
// all the boards it goes to: words most of them have are shared, and take the new ones.
// words: false keeps none of its words (word for word the same everywhere), only its links and current tab.
export function keepOwn(newHtml, mineHtml, was, { words = true } = {}) {
  const nw = parse(newHtml), top = kids(nw);
  if (top.length !== 1) return newHtml;
  const mine = kids(parse(mineHtml))[0];
  if (!mine) return newHtml;
  const nl = leaves(top[0], newHtml), toMine = pair(nl, leaves(mine, mineHtml));
  const olds = (Array.isArray(was) ? was : was != null ? [was] : []).map((h) => ({ h, el: kids(parse(h))[0] })).filter((o) => o.el).map((o) => ({ h: o.h, to: pair(nl, leaves(o.el, o.h)) }));
  const isShared = (n, words) => {
    const agree = olds.filter((o) => { const w = o.to.get(n); return w && textOf(w, o.h) === words; }).length;
    return Array.isArray(was) ? olds.length >= 2 && agree * 2 > olds.length : agree > 0;
  };
  const cuts = [];
  for (const n of nl) {
    const m = toMine.get(n);
    if (!m) continue;
    const shared = isShared(n, textOf(m, mineHtml));
    if (words && !shared) cuts.push([n.openEnd, n.innerEnd ?? n.end, mineHtml.slice(m.openEnd, m.innerEnd ?? m.end)]);
    // which one is current, and where it leads, are this board's own
    const attrs = n.attrs.map((a) => [a.name, a.value]);
    for (const k of CARRY) {
      const v = attrOf(m, k), at = attrs.findIndex(([x]) => x === k);
      if (v != null) { if (at >= 0) attrs[at][1] = v; else attrs.push([k, v]); }
      else if (at >= 0 && k !== "href") attrs.splice(at, 1);
    }
    const state = (attrOf(m, "class") || "").split(/\s+/).filter((c) => STATE.test(c)), ci = attrs.findIndex(([k]) => k === "class");
    const own = ci < 0 ? [] : String(attrs[ci][1] || "").split(/\s+/).filter((c) => c && !STATE.test(c));
    if (ci >= 0 || state.length) { const v = [...own, ...state].join(" "); if (ci >= 0) attrs[ci][1] = v; else if (v) attrs.push(["class", v]); }
    const flat = (list) => JSON.stringify(list.map(([k, v]) => [k, k === "class" ? String(v || "").split(/\s+/).filter(Boolean).sort().join(" ") : v]).sort());
    if (flat(attrs) !== flat(n.attrs.map((a) => [a.name, a.value]))) cuts.push([n.start, n.openEnd, openTag(n, attrs)]);
  }
  let out = newHtml;
  for (const [a, b, t] of cuts.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + t + out.slice(b);
  return out;
}

// The edits that make the element at path on this board what was asked: {html, keep, was} replaces it (keep: each
// board's own words, was: the picked element's html before), {set: {style, attrs, text}} changes it in place.
export function sameEdits(s, path, how) {
  const n = nodeAt(parse(s), path);
  if (!n) throw new ChangeError("that element isn't there any more");
  if (how.set) return [{ path, tag: n.tag, ...how.set }];
  // keep: false: the words as given on every board, each board's own links and current tab still its own
  const mine = s.slice(n.start, n.end), html = keepOwn(how.html, mine, how.was, { words: how.keep !== false });
  return html.trim() === mine.trim() ? [] : [{ op: "replace", path, html }];
}

// Where it stands, to put it on a board that has none: in what (the body, or a box like its parent), and first, last
// or at its place.
export function placeOf(s, path) {
  const n = nodeAt(parse(s), path), p = n?.parent;
  if (!n) throw new ChangeError("that element isn't there any more");
  const sib = kids(p), i = sib.indexOf(n), ppath = pathOf(p) || [];
  return { parent: path.length > 1 ? describe(s, ppath) : null, chain: path.slice(0, -1).map((_, j) => describe(s, path.slice(0, j + 1))), edge: i === 0 ? "first" : i === sib.length - 1 ? "last" : "mid", index: i };
}
export function placeIn(s, place) {
  const root = parse(s);
  let parent = [];
  if (place.parent) {
    const f = findSame(s, place.parent);
    if (f.path) parent = f.path;
    else {
      // the same nest of boxes round the screen (body > x-dc > div.screen), one box each, by tag
      let n = bodyOf(root), ok = true;
      for (const d of place.chain) { const k = kids(n).filter((x) => x.tag === d.tag); if (k.length !== 1) { ok = false; break; } n = k[0]; }
      if (!ok) return { why: `no place like where it stands (${place.parent.tag}${place.parent.cls.length ? "." + place.parent.cls[0] : ""})` };
      parent = pathOf(n) || [];
    }
  }
  const p = parent.length ? nodeAt(root, parent) : bodyOf(root), count = kids(p).length;
  return { parent, index: place.edge === "first" ? 0 : place.edge === "last" ? count : Math.min(place.index, count) };
}
