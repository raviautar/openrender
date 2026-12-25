// OpenRender: what an artifact holds, part by part, for lib/unseen.mjs: every field of every thing in it as one flat map.
// No dependencies.
//
//   a part: key "<box>\t<field>" -> {v: its value as text, word, label}. A box is one thing: a sticky, a slide, a filter.
//   word: true for what a person writes, draws or fills in; the rest is how it looks and where it is
//   An empty value is no part, so a field somebody emptied is one that is gone.
//   unset: true on a setting that is as it came, set by nobody.
//
// A file is one part, its bytes' hash: files are written whole, or by finding the words in them (lib/base.mjs).

import fs from "./files.mjs";
import path from "node:path";
import { contentHash } from "./base.mjs";
import { readIf } from "./atomic.mjs";
import { authorPart, GENERATED } from "../viewer/ds-compile.js";
import { BLANK_BOARD } from "../viewer/canvas-ops.js";
import { untouched, bodyClass, themeCss } from "../viewer/slide-layouts.js";
import { isStarterPage } from "./dash-files.mjs";
import { leaves, lists, nameOf } from "../viewer/motion-ops.js";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const clip = (s, n = 40) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const asText = (v) => (v == null || v === "" || v === false ? "" : typeof v === "string" ? v : JSON.stringify(v));
export const boxOf = (key) => key.slice(0, key.indexOf("\t"));
export const fieldOf = (key) => key.slice(key.indexOf("\t") + 1);

const SAY = { text: "words", d: "drawing", w: "size", h: "size", x: "place across", y: "place down", x2: "end", y2: "end", fill: "colour", color: "colour", page: "page", rot: "turn" };
const said = (f) => own(SAY, f) ?? f;
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

function put(out, box, field, value, word, label, unset = false) {
  const v = asText(value);
  if (v !== "") out.set(`${box}\t${field}`, { v, word, label, ...(unset ? { unset } : {}) });
}
const thing = (kind, name, id) => (clip(name) ? `the ${kind} “${clip(name)}”` : `${kind} ${id}`);

const NOTE_WORDS = ["text", "d", "alt", "src"], NOT_SAID = ["kind", "author", "initial"];
function fields(out, box, o, words, name) {
  for (const [k, v] of Object.entries(o)) if (!NOT_SAID.includes(k)) put(out, box, k, v, words.includes(k), `${name}, its ${said(k)}`);
}

export function canvasParts(c, out = new Map()) {
  for (const p of c.pages || []) put(out, `page ${p.id}`, "name", p.name, true, `the name of page ${p.id}`);
  for (const [f, b] of Object.entries(c.boards || {})) if (b) fields(out, `board ${f}`, b, ["title"], `the board ${f.replace(/\.dc\.html$/, "")}`);
  for (const [k, n] of Object.entries(c.notes || {})) if (n) fields(out, `note ${k}`, n, NOTE_WORDS, thing(n.kind && n.kind !== "sticky" ? n.kind.replace(/\d$/, "") : "note", n.text, k));
  return out;
}

export function tweakParts({ tweaks = [], values = {} }, out = new Map()) {
  for (const t of tweaks) for (const [k, v] of Object.entries(t)) if (k !== "id") put(out, `tweak ${t.id}`, k, v, true, `the tweak ${t.label || t.id}, its ${k === "value" ? "starting value" : k}`);
  for (const [k, v] of Object.entries(values)) put(out, `tweak ${k}`, "turned to", v, true, `what the person turned ${k} to`);
  return out;
}

const ITEM_WORDS = ["text", "title", "label", "d", "alt", "src", "name", "target"];
export function boardParts(b, out = new Map()) {
  for (const p of b.pages || []) { put(out, `page ${p.id}`, "name", p.name, true, `the name of page ${p.id}`); put(out, `page ${p.id}`, "parent", p.parent, false, `where page ${p.id} is`); }
  for (const [k, it] of Object.entries(b.items || {})) {
    if (!it) continue;
    const { rows, ...more } = it, box = `item ${k}`, name = it.kind === "table" ? `the table ${k}` : thing(it.kind, it.text || it.title || it.label, k);
    fields(out, box, more, ITEM_WORDS, name);
    (Array.isArray(rows) ? rows : []).forEach((r, i) => (Array.isArray(r) ? r : []).forEach((v, j) => put(out, box, `${i},${j}`, v, true, `${name}, row ${i + 1} column ${j + 1}`)));
  }
  return out;
}

export function deckParts(d, out = new Map()) {
  for (const [k, as] of [["size", "16:9"], ["background", "#ffffff"]]) put(out, "deck", k, d[k], false, `the deck's ${k}`, d[k] === as);
  for (const s of d.sections || []) put(out, `section ${s.id}`, "name", s.name, true, `the name of section ${s.id}`);
  (d.slides || []).forEach((s, i) => { for (const k of ["notes", "skip", "transition", "section"]) put(out, `slide ${s.id}`, k, s[k], k === "notes", `slide ${i + 1} (${s.id}), its ${k}`); });
  return out;
}

// An animation, as its leaves (viewer/motion-ops.js): a key is a part of its own, by its time. What is drawn over what isn't said.
const MOTION_WORDS = ["text", "src", "svg", "code", "d", "name", "alt"];
const long = (v) => (typeof v === "string" && v.length > 2000 ? `${v.slice(0, 400)}… ${contentHash(v)}` : v);      // an SVG's or a code's text
export function motionParts(m, out = new Map()) {
  const els = new Map(lists(m).flatMap(([l]) => l.map((e) => [e.id, e])));
  const things = { el: (id) => { const e = els.get(id); return `the ${e.type} “${clip(nameOf(e))}”${clip(nameOf(e)) === id ? "" : ` (${id})`}`; }, scene: (id) => `the scene ${id}`, caption: (id) => `the caption ${id}`, sound: (id) => `the sound ${id}` };
  for (const [p, v] of leaves(m)) {
    const [kind, id, ...rest] = p.split("/");
    if (kind === "doc" ? id === "v" : kind === "orders" || rest.at(-1) === "id") continue;
    if (kind === "place") { put(out, `el ${id}`, "scene", v, false, `the scene ${things.el(id)} is in`); continue; }
    const at = kind === "doc" ? [id, ...rest] : rest, k = at.indexOf("keys"), name = kind === "doc" ? "the animation" : things[kind](id);
    put(out, kind === "doc" ? "doc" : `${kind} ${id}`, at.join("."), long(v), kind !== "doc" && at.length === 1 && MOTION_WORDS.includes(at[0]), `${name}, its ${k < 0 ? (kind === "caption" && at[0] === "text" ? "words" : said(at.join("."))) : `key of ${said(at[k + 1])} at ${at[k + 2].slice(1)} s`}`);
  }
  return out;
}

export function docParts(meta, out = new Map()) {
  for (const t of meta.tabs || []) put(out, `tab ${t.id}`, "title", t.title, true, `the name of tab ${t.id}`);
  for (const [k, v] of Object.entries(meta.fonts || { headings: "serif", body: "sans" })) put(out, "doc", `font of ${k}`, v, false, `the font of the ${k}`, !meta.fonts);
  put(out, "doc", "wide", meta.wide ? "wide" : "normal", false, "the page's width", !meta.wide);
  return out;
}

// One document of a dashboard, by its path (dash/params, data/notes/n1): a part for each value in it.
const QUIET = ["updated", "earlier"];
export function dashDoc(rel, value, out = new Map()) {
  if (value == null) return out;
  if (/(^|\/)files\/[^/]+$/.test(rel)) return filePart(`project/${rel}`, value.text, out, "data");
  const walk = (o, at) => { for (const [k, v] of Object.entries(o)) { if (!at.length && QUIET.includes(k)) continue; if (isObj(v) && Object.keys(v).length) walk(v, [...at, k]); else put(out, `doc ${rel}`, [...at, k].join("."), v === false ? "false" : v, true, `${rel}, ${[...at, k].join(".")}`); } };
  if (isObj(value)) walk(value, []);
  return out;
}

// What a sheet holds besides its cells. Ranges move with the rows, so they are told apart: where.
const WHERE = /^(range|at|ref|from|to|source|rows|cols|merges|protected ranges)\b/;
export const isWhere = (key) => WHERE.test(fieldOf(key));
export function bookParts({ book, sheets }, out = new Map()) {
  for (const [k, ref] of Object.entries(book.names || {})) put(out, `name ${k}`, "ref", ref, true, `the name ${k}`);
  for (const s of book.sheets) {
    const S = sheets[s.id], tab = `“${s.name}”`, box = `tab ${s.id}`;
    put(out, box, "name", s.name, true, `the name of tab ${s.id}`);
    put(out, box, "hidden", s.hidden, false, `whether ${tab} is hidden`);
    if (!S) continue;
    if (S.frozen?.rows || S.frozen?.cols) put(out, box, "frozen", S.frozen, false, `what is frozen on ${tab}`);
    for (const [k, l] of [["merges", S.merges], ["protected ranges", S.protectedRanges]]) if (l?.length) put(out, box, k, l, false, `the ${k} of ${tab}`);
    // (A width the sheet chose itself, to fit what is typed, is nobody's.)
    for (const k of ["rows", "cols"]) for (const [i, v] of Object.entries(S[k] || {})) if (!v?.fit) put(out, box, `${k} ${i}`, v, false, `the size of ${k.slice(0, 3)} ${i} on ${tab}`);
    for (const t of S.tables || []) {
      const { id, filters, ...more } = t, name = `the table ${t.name ? `“${t.name}”` : id} on ${tab}`;
      for (const [k, v] of Object.entries(more)) put(out, `table ${id}`, k, v, k === "name" || k === "query", `${name}, its ${k === "query" ? "search" : k}`);
      for (const [c, f] of Object.entries(filters || {})) put(out, `table ${id}`, `filter ${c}`, f, true, `${name}, the filter of column ${c}`);
    }
    for (const ch of S.charts || []) for (const [k, v] of Object.entries(ch)) if (k !== "id") put(out, `chart ${ch.id}`, k, v, k === "title", `the chart ${ch.title ? `“${clip(ch.title)}”` : ch.id} on ${tab}, its ${k}`);
    for (const f of S.cf || []) for (const k of ["range", "rule"]) put(out, `colour rule ${f.id}`, k, f[k], false, `the ${f.rule?.kind === "check" ? "data validation" : "colour rule"} ${f.id} on ${tab}`);
  }
  return out;
}

// Whether there is nothing of anybody's in a file: a blank board, a slide as its layout left it, a new dashboard's page.
export function nothingIn(type, rel, text) {
  if (!text.trim()) return true;
  if (type === "design") return text === BLANK_BOARD;
  if (type === "data") return isStarterPage(text);
  if (type !== "slides") return false;
  if (rel === "project/theme.css") return text === themeCss();
  try { return untouched(text, /layout-([\w-]+)/.exec(bodyClass(text))?.[1]); } catch { return false; }
}
// data: a string, bytes, or null for no file.
export function filePart(rel, data, out = new Map(), type = "") {
  if (data == null) return out;
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data)), text = /\.(html|css|md|js|json|svg|txt)$/i.test(rel) ? buf.toString("utf8") : null;
  if (text != null && nothingIn(type, rel, text)) return out;
  const name = rel.replace(/^project\//, "");
  put(out, `file ${rel}`, "", contentHash(type === "design-system" && rel === "project/README.md" ? authorPart(text) : buf), true, type === "design" && /\.dc\.html$/.test(rel) ? `what is on the board ${name.replace(/\.dc\.html$/, "")}` : type === "slides" && /\.html$/.test(rel) ? `what is on the slide ${name}` : `what is in ${name}`);
  return out;
}

// What a file's bytes hold, as parts: a design's canvas, a board, a deck or a doc's index by what is in it, a dashboard's
// document by its fields, any other file as one.
const INDEX = { "project/canvas.json": canvasParts, "whiteboard.json": boardParts, "project/deck.json": deckParts, "doc.json": docParts };
export function partsIn(type, rel, buf) {
  const out = new Map();
  if (buf == null) return out;
  const json = () => { try { return JSON.parse(buf.toString("utf8")); } catch { return null; } };
  if (Object.hasOwn(INDEX, rel)) { const j = json(); return isObj(j) ? INDEX[rel](j, out) : out; }
  if (type === "data" && /^project\/.*\.json$/.test(rel) && !/\/files\/[^/]+$/.test(rel)) return dashDoc(rel.replace(/^project\//, "").replace(/\.json$/, ""), json(), out);
  return filePart(rel, buf, out, type);
}

// Files under dir (from root), as [path from root], hidden ones left out.
export function filesUnder(root, dir) {
  const out = [];
  const walk = (rel) => {
    let names = [];
    try { names = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const f of names) { if (f.name.startsWith(".")) continue; const r = `${rel}/${f.name}`; if (f.isDirectory()) walk(r); else if (f.isFile()) out.push(r); }
  };
  walk(dir);
  return out.sort();
}

// The whole of an artifact as it is on disk, a sheet's cells left out. The readers: how each type is read (lib/http.mjs).
export function partsOf(type, id, root, read) {
  const out = new Map();
  const files = (list) => { for (const rel of list) { const b = readIf(path.join(root, rel)); if (b) filePart(rel, b, out, type); } };
  if (type === "design") {
    const { canvas } = read.canvas(id);
    canvasParts(canvas, out);
    tweakParts(read.tweaks(id), out);
    files(filesUnder(root, "project").filter((f) => /\.dc\.html$/.test(f)));
  } else if (type === "whiteboard") boardParts(read.board(id), out);
  else if (type === "slides") {
    deckParts(read.deck(id), out);
    files(filesUnder(root, "project").filter((f) => /\.(html|css)$/.test(f)));
  } else if (type === "doc") {
    const meta = read.doc(id);
    docParts(meta, out);
    files(meta.tabs.map((t) => `doc/${t.id}.md`));
  } else if (type === "data") {
    for (const f of filesUnder(root, "project")) {
      const rel = f.replace(/^project\//, "");
      if (/^(blobs|report)\//.test(rel) || /^drafts\/[^/]+\.json$/.test(rel)) continue;
      const b = readIf(path.join(root, f));
      if (!b) continue;
      if (/(^|\/)files\/[^/]+$/.test(rel)) { filePart(f, b, out, type); continue; }
      try { dashDoc(rel.replace(/\.json$/, ""), JSON.parse(b.toString("utf8")), out); } catch {}
    }
  } else if (type === "design-system") files(filesUnder(root, "project").filter((f) => !GENERATED(f.replace(/^project\//, ""))));
  else if (type === "code") files(filesUnder(root, "project").filter((f) => !/\.json$/.test(f)));
  else if (type === "motion") motionParts(read.motion(id), out);
  else if (type === "sheet") bookParts(read.sheet(id), out);
  return out;
}
