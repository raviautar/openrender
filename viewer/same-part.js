// The same piece on many boards: a header, a button or a tab bar picked on one board, found on the others by what it
// is (its kind, classes, the elements in it, its place and, a little, its words), not by its exact text, and changed
// there the same way. Plain JavaScript on board-source.js, no DOM: design_ops (board.same) and the page's
// "Same on the other boards" both use it, so an agent and a person find the same elements.
//
//   pick(text, {find?, text?, path?}) -> {path} | {why}       the element on the board it was picked on
//   describe(text, path) -> sig                                what it is
//   findSame(text, sig) -> {path, name} | {why, names?}        the one like it on another board, or why there is none
//   sameEdits(text, path, how) -> {edits} for applyEdits, or {why} it is left alone   how: {html, keep, was} or {set}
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
// Kinds that say by themselves what an element is; a div or a span needs its classes or its insides to say it; a table,
// a button, a field or a list is one of many of its kind: the same one only by its classes, or the same shape and words.
const PLAIN = new Set(["div", "span", "section", "article", "p", "li", "ul", "ol", "a", "img", "svg", "x-dc"]);
const STRICT = new Set(["table", "button", "input", "select", "textarea", "ul", "ol", "form"]);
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
  return { tag: n.tag, kind: kindOf(n), type: (attrOf(n, "type") || "").toLowerCase(), id: attrOf(n, "id"), cls: classesOf(n), shape: kids(n).map((k) => k.tag), words: nameWords(n, s), depth: (pathOf(n) || []).length, edge: i === 0 ? "first" : i === sib.length - 1 ? "last" : "mid", parent: p ? { tag: p.tag, cls: classesOf(p) } : null, leaf: isLeaf(n) };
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
  if (a.kind === "input" && a.type !== b.type) return { n: 0, sure: false };
  const sure = STRICT.has(a.kind) ? (a.id && a.id === b.id) || (a.cls.length > 0 && b.cls.length > 0 && cls >= 0.5) || (!a.cls.length && !b.cls.length && shape >= 0.6 && words >= 0.5)
    : !PLAIN.has(a.kind) || (a.id && a.id === b.id) || (a.cls.length > 0 && cls >= 0.5) || (a.shape.length >= 2 && shape >= 0.6 && (cls >= 0.34 || words >= 0.3));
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

// Words in one piece: text with marks and icons in it (<a><svg/> Home</a>, <h1>My <em>bookings</em></h1>) is one, kept or
// taken whole; a box of several pieces is not.
const INL = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "em", "font", "i", "kbd", "mark", "q", "s", "samp", "small", "span", "strike", "strong", "sub", "sup", "time", "u", "var", "label"]);
const ICON = new Set(["svg", "img", "picture", "i", "use", "br"]);
const isEl = (n) => n && !n.text;
const inlineish = (n) => n.children.every((c) => !isEl(c) || ICON.has(c.tag) || (INL.has(c.tag) && inlineish(c)));
// ...and with words of its own between them, or one part with words at most: tabs in a bar are pieces each.
const oneText = (k, s) => k.children.some((c) => c.text && !c.raw && s.slice(c.start, c.end).trim()) || k.children.filter((c) => isEl(c) && norm(textOf(c, s))).length <= 1;
function pieces(root, s) {
  const out = [], is = (k) => !!norm(textOf(k, s)) && inlineish(k) && oneText(k, s);
  const walk = (n) => { for (const k of kids(n)) { if (is(k)) out.push(k); else walk(k); } };
  if (is(root)) out.push(root); else walk(root);
  return out;
}
// Every element in it, itself first: where links and the current tab are carried.
function elements(root) {
  const out = [root];
  const walk = (n) => { for (const k of kids(n)) { out.push(k); walk(k); } };
  walk(root);
  return out;
}
const keyOf = (n) => n.tag + "." + classesOf(n).sort().join(".");
// Pairs each new one with the old one it stands for: the same kind and words first, then the same kind in order, then
// the same tag in order.
function pair(news, sN, olds, sO) {
  const left = new Set(olds), out = new Map();
  const stages = [(n, s) => keyOf(n) + "\0" + textOf(n, s), (n) => keyOf(n), (n) => n.tag];
  for (const st of stages) for (const n of news) {
    if (out.has(n)) continue;
    const k = st(n, sN), o = olds.find((x) => left.has(x) && st(x, sO) === k);
    if (o) { out.set(n, o); left.delete(o); }
  }
  return out;
}
// new -> this board's, through the picked element as it was when there is one (so a label put in front of the others
// doesn't push each piece onto the next one's words), else straight.
function through(news, sN, mines, sM, W) {
  if (!W) return pair(news, sN, mines, sM);
  const toW = pair(news, sN, W.of, W.h), wToM = pair(W.of, W.h, mines, sM), out = new Map();
  for (const n of news) { const m = wToM.get(toW.get(n)); if (m) out.set(n, m); }
  return out;
}
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const CARRY = ["href", "aria-current", "aria-selected"];
// (one written <use/> stays so: in an svg an open <use> would take in what follows it)
function openTag(n, attrs) { return `<${n.tag}${attrs.map(([k, v]) => (v == null ? ` ${k}` : ` ${k}="${esc(v)}"`)).join("")}${n.selfClose ? "/>" : ">"}`; }
const norm = (t) => String(t || "").replace(/\s+/g, " ").trim();
// What a board has of its own in an element, beyond its words: pictures, fields, buttons without words (an icon), values
// typed in, what a press does.
const named = (e) => attrOf(e, "aria-label") || attrOf(e, "title") || attrOf(e, "placeholder") || attrOf(e, "name") || "";
function extras(root, s) {
  const out = [];
  for (const e of elements(root)) {
    if (e.tag === "img") out.push(["picture", attrOf(e, "src") || ""]);
    if (/^(input|select|textarea)$/.test(e.tag) && attrOf(e, "type") !== "hidden") out.push(["field", named(e) || attrOf(e, "type") || e.tag]);
    if ((e.tag === "button" || e.tag === "a" || attrOf(e, "role") === "button") && !norm(textOf(e, s))) out.push(["button", named(e)]);
    for (const a of e.attrs) if (/^on/i.test(a.name) || (a.name === "value" && /^(input|textarea|option)$/.test(e.tag)) || a.name === "action") out.push([a.name === "value" ? "value" : a.name, a.value]);
  }
  return out;
}
const sayExtra = ([k, v]) => (k === "picture" ? `its own picture (${v.split("/").pop() || "one"})` : k === "field" ? `its own field (“${v}”)` : k === "button" ? (v ? `its own button (“${v}”)` : "its own icon button") : k === "value" ? `the value typed in it (“${v}”)` : `what a press on it does (${k})`);
// The new element as it goes onto one board: {html, lost}. Where a piece of text on that board was not the same as on
// the board it was picked on (a screen's own title), that board's words stay, and so do its links and which tab is its
// current one, on every element. was: the picked element's html before; or, when that is gone (changed by hand
// already), the list of the element on all the boards it goes to: words most of them have are shared, and take the new
// ones. lost: what this board has of its own that the new element would take away (a fourth tab, its own picture, what
// a press does): then it is left alone, and said why. words: false: its words as given (word for word the same), its own
// links and current tab still its own, and nothing counted as lost.
function unclear(np, sN, mp, sM) {
  const left = new Set(mp), rest = [], k2 = (n, s) => keyOf(n) + "\0" + norm(textOf(n, s));
  for (const n of np) { const m = mp.find((x) => left.has(x) && k2(x, sM) === k2(n, sN)); if (m) left.delete(m); else rest.push(n); }
  const by = (l) => l.reduce((o, n) => ((o[keyOf(n)] = (o[keyOf(n)] || 0) + 1), o), {});
  const a = by(rest), b = by([...left]);
  return Object.keys(a).some((k) => b[k] && a[k] !== b[k]);
}
export function keepOwn(newHtml, mineHtml, was, { words = true } = {}) {
  const top = kids(parse(newHtml));
  const mine = kids(parse(mineHtml))[0];
  if (top.length !== 1 || !mine) return { html: newHtml, lost: [] };
  const root = top[0], list = Array.isArray(was) ? was : null;
  const W = !list && was != null ? (() => { const el = kids(parse(was))[0]; return el ? { h: was, el, of: pieces(el, was), all: elements(el) } : null; })() : null;
  const olds = (list || []).map((h) => ({ h, el: kids(parse(h))[0] })).filter((o) => o.el).map((o) => ({ ...o, of: pieces(o.el, o.h) }));
  const np = pieces(root, newHtml), mp = pieces(mine, mineHtml), toMine = through(np, newHtml, mp, mineHtml, W);
  const toOld = olds.map((o) => ({ ...o, to: pair(np, newHtml, o.of, o.h) }));
  const shared = (n, m) => {
    const t = textOf(m, mineHtml);
    if (W) { const w = pair(np, newHtml, W.of, W.h).get(n); return !!w && textOf(w, W.h) === t; }
    const agree = toOld.filter((o) => { const w = o.to.get(n); return w && textOf(w, o.h) === t; }).length;
    return olds.length >= 2 && agree * 2 > olds.length;
  };
  const cuts = [];
  if (words) for (const n of np) {
    const m = toMine.get(n);
    if (m && !shared(n, m)) cuts.push([n.openEnd, n.innerEnd ?? n.end, mineHtml.slice(m.openEnd, m.innerEnd ?? m.end)]);
  }
  // which one is current, and where it leads, are this board's own: on every element that has a match on it
  const elMine = through(elements(root), newHtml, elements(mine), mineHtml, W && { h: W.h, of: W.all });
  for (const [n, m] of elMine) {
    const attrs = n.attrs.map((a) => [a.name, a.value]);
    for (const k of CARRY) {
      if (k === "href" && n.tag !== "a") continue;      // an icon's <use href> is the new one's
      const v = attrOf(m, k), at = attrs.findIndex(([x]) => x === k);
      if (v != null) { if (at >= 0) attrs[at][1] = v; else attrs.push([k, v]); }
      else if (at >= 0 && k !== "href") attrs.splice(at, 1);
    }
    const state = (attrOf(m, "class") || "").split(/\s+/).filter((c) => STATE.test(c)), ci = attrs.findIndex(([k]) => k === "class");
    const own = ci < 0 ? [] : String(attrs[ci][1] || "").split(/\s+/).filter((c) => c && !STATE.test(c));
    if (ci >= 0 || state.length) { const v = [...own, ...state].join(" "); if (ci >= 0) attrs[ci][1] = v; else if (v) attrs.push(["class", v]); }
    const flat = (l) => JSON.stringify(l.map(([k, v]) => [k, k === "class" ? String(v || "").split(/\s+/).filter(Boolean).sort().join(" ") : v]).sort());
    if (flat(attrs) !== flat(n.attrs.map((a) => [a.name, a.value]))) cuts.push([n.start, n.openEnd, openTag(n, attrs)]);
  }
  let html = newHtml;
  for (const [a, b, t] of cuts.sort((x, y) => y[0] - x[0])) html = html.slice(0, a) + t + html.slice(b);
  if (!words) return { html, lost: [] };
  // without the picked one as it was: pieces of one kind that are not as many here as in the new one, and not the same
  // words, can't be told apart (which one is new?): left alone rather than guessed
  if (!W && unclear(np, newHtml, mp, mineHtml)) return { html, lost: [], unclear: true };
  // what is this board's own: not in the picked element as it was; with the list, in fewer than half of them
  const outEl = kids(parse(html))[0], outWords = new Set(pieces(outEl, html).map((p) => norm(textOf(p, html)))), outX = new Set(extras(outEl, html).map((x) => JSON.stringify(x)));
  const others = W ? [{ words: new Set(W.of.map((p) => norm(textOf(p, W.h)))), x: new Set(extras(W.el, W.h).map((x) => JSON.stringify(x))) }]
    : olds.map((o) => ({ words: new Set(o.of.map((p) => norm(textOf(p, o.h)))), x: new Set(extras(o.el, o.h).map((x) => JSON.stringify(x))) }));
  // (one other board only: what isn't in the new one is its own)
  const own = (has) => (W ? !has(others[0]) : others.length < 2 || others.filter(has).length * 2 <= others.length);
  const lost = [];
  for (const p of mp) { const t = norm(textOf(p, mineHtml)); if (!outWords.has(t) && own((o) => o.words.has(t))) lost.push(`its own words “${t.length > 30 ? t.slice(0, 29) + "…" : t}”`); }
  for (const x of extras(mine, mineHtml)) { const k = JSON.stringify(x); if (!outX.has(k) && own((o) => o.x.has(k))) lost.push(sayExtra(x)); }
  return { html, lost: [...new Set(lost)] };
}

// The edits that make the element at path on this board what was asked: {html, keep, was} replaces it (keep: each
// board's own words, was: the picked element's html before), {set: {style, attrs, text}} changes it in place.
// -> {edits} or {why}: what of its own the board would lose, so it is left alone.
export function sameEdits(s, path, how) {
  const n = nodeAt(parse(s), path);
  if (!n) throw new ChangeError("that element isn't there any more");
  if (how.set) return { edits: [{ path, tag: n.tag, ...how.set }] };
  const mine = s.slice(n.start, n.end), { html, lost, unclear: odd } = keepOwn(how.html, mine, how.was, { words: how.keep !== false });
  if (odd) return { why: "its words don't line up with the new one's, so which of them is new isn't clear" };
  if (lost.length) return { why: `${lost.slice(0, 2).join(" and ")}${lost.length > 2 ? ` and ${lost.length - 2} more` : ""} would go` };
  return { edits: html.trim() === mine.trim() ? [] : [{ op: "replace", path, html }] };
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
