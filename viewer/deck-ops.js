// OpenRender deck operations: edits to a deck (project/deck.json and its slide files) as a list of small
// operations. The server applies them to the latest deck.json (lib/store.mjs), in order and all or none, and the
// page shows the deck the server answers with. So a person and an agent building the same deck never overwrite each
// other. Plain JavaScript, runs in Node and in browsers.
//
// deck.json: {v: 1, size: "16:9" | "4:3" | "1728x1080" (any, its short side 1080), background, sections: [{id, name}],
//             slides: [{id, file, section?, notes, notesFrom?, skip?, transition?, layout?}]}       slides in order
//             notesFrom: what the notes were made from (viewer/slide-said.js), so the notes panel sees a slide changed since
//
//   slide.add      {id?, layout?, text?, html?, file?, after? | before? | index?, notes?, notesFrom?, skip?, transition?, section?}
//                  a slide of a layout (its placeholders filled from text: {key or placeholder words: words}), or
//                  of html (a whole file, or markup for its body); after the slide named by after (the end when no
//                  place is given). The result is {id, file}.
//   slide.update   {slide, notes?, notesFrom?, skip?, transition?, section?, layout?}       null clears one
//   slide.html     {slide | file, html, base?}  the slide's whole file; with base (textHash of the text it was made
//                  from, viewer/board-source.js) the server refuses it (409) when the file changed since
//   slide.layout   {slide, layout, fresh?}      another layout for a slide: one nobody has written on is made again from it;
//                  one with words has them put in their places in it, nothing lost (slide-layouts.js relayout); fresh
//                  (an Undo's): only a slide nobody has written on
//   slide.remove   {slide, base?}               its file goes too; base: as slide.html's
//   slide.move     {slide, after? | before? | index?}
//   section.add    {id?, name, slides?: [slide ids]}   a named section; the slides given (in a row) go in it
//   section.update {id, name}
//   section.remove {id}                         its slides stay, outside any section
//   sections.set   {sections, assign: {slide id: section id | null}}   all of them at once
//   deck.update    {size?, background?}         a new size moves and scales what is placed by position on every slide
//   deck.theme     {css}                        the deck's theme.css (its fonts, colours and text styles), whole
//
// undo: true on an op: its result has the ops that take it back, {..., undo: [op]} (deck-undo.js).
// A slide is named by its id or its file. Transitions: none, fade, push, magic.

import { bodyClass, layoutHtml, layoutOf, slideFromHtml, rescaleSlide, untouched, decorOf, relayout, SIZES, isSize, LAYOUT_IDS } from "./slide-layouts.js";
import { textHash } from "./board-source.js";
import { checkNotesFrom } from "./slide-said.js";
import { applyUndoOp, fieldsOf, placeNear, sectionsNow, undoAdded, undoFields, undoRemoved, undoSections } from "./deck-undo.js";
import { OpError, randomId } from "./canvas-ops.js";

export { OpError };
export const DECK_OPS = ["slide.add", "slide.update", "slide.html", "slide.layout", "slide.remove", "slide.move", "section.add", "section.update",
  "section.remove", "sections.set", "deck.update", "deck.theme"];
export const TRANSITIONS = ["none", "fade", "push", "magic"];
export const SLIDE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.html$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const MAX_OPS = 500;
export const MAX_NOTES = 20000;

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

export function emptyDeck() {
  return { v: 1, size: "16:9", background: "#ffffff", sections: [], slides: [] };
}

const KNOWN = ["id", "file", "notes", "notesFrom", "section", "skip", "transition", "layout", "__proto__", "constructor", "prototype"];
// The deck in its right shape: what is missing gets its default, slides without a usable file are dropped.
// A layout of the deck's own PowerPoint file (deck.json pptxLayouts, lib/pptx-template.mjs), by its name: the slide is
// made from the layout of ours of its kind, and goes out to PowerPoint again on the file's layout itself.
const OURS_OF = { title: "title", secHead: "section", twoObj: "two-columns", twoTxTwoObj: "two-columns", picTx: "image-caption", objTx: "image-caption", tbl: "table", blank: "blank" };
export function fileLayout(d, name) {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return (Array.isArray(d?.pptxLayouts) ? d.pptxLayouts : []).find((l) => l && String(l.name || "").toLowerCase() === n && l.part) || null;
}
// {layout of ours, own: the file's layout or null}, or null when neither has that name
function anyLayout(d, name) {
  const own = fileLayout(d, name);
  if (own) return { layout: layoutOf(OURS_OF[own.type] || "title-body"), own };
  const l = layoutOf(name);
  return l ? { layout: l, own: null } : null;
}
// A slide made on one of the file's layouts: that layout's background, and the date, footer and number the deck's other
// slides have (data-oa-ph, lib/pptx-read.mjs), from one on the same layout or else any.
function onFileLayout(d, own, html, read) {
  if (typeof own.bg === "string" && /^[#\w(][^;"<>{}]{0,400}$/.test(own.bg)) html = html.replace(/<body\b([^>]*?)(?: style="([^"]*)")?([^>]*)>/i, (m, a, st, b) => `<body${a} style="${st ? `${st}; ` : ""}background: ${own.bg}"${b}>`);
  if (!own.foot) return html;
  const others = d.slides.filter((s) => s.pptxLayout === own.part).concat(d.slides.filter((s) => s.pptxLayout !== own.part));
  for (const s of others.slice(0, 40)) {
    let t;
    try { t = read(s.file); } catch { continue; }
    const feet = String(t || "").split("\n").filter((l) => /^\s*<(p|div)\b[^>]*\sdata-oa-ph="(dt|ftr|sldNum)"[^>]*>.*<\/\1>\s*$/.test(l));
    if (feet.length) return html.replace(/<\/body>/i, `${feet.join("\n")}\n</body>`);
  }
  return html;
}
const layoutsSaid = (d) => [...LAYOUT_IDS, ...(Array.isArray(d?.pptxLayouts) ? d.pptxLayouts.map((l) => JSON.stringify(l.name)) : [])].join(", ");

export function normalizeDeck(raw) {
  const d = isObj(raw) ? clone(raw) : {};
  const out = { v: 1, size: isSize(d.size) ? d.size : "16:9", background: typeof d.background === "string" && d.background.trim() ? d.background.trim() : "#ffffff" };
  out.sections = (Array.isArray(d.sections) ? d.sections : []).filter((s) => isObj(s) && ID.test(String(s.id || "")))
    .map((s) => ({ id: String(s.id), name: typeof s.name === "string" ? s.name : "" }));
  const secIds = new Set(out.sections.map((s) => s.id));
  const seen = new Set(), files = new Set();
  out.slides = [];
  for (const s of Array.isArray(d.slides) ? d.slides : []) {
    if (!isObj(s)) continue;
    const file = typeof s.file === "string" && SLIDE_FILE.test(s.file) ? s.file : null;
    if (!file || files.has(file)) continue;
    let id = typeof s.id === "string" && ID.test(s.id) ? s.id : file.replace(/\.html$/, "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "s";
    while (seen.has(id)) id = id.slice(0, 32) + "-" + randomId(4);
    seen.add(id);
    files.add(file);
    const t = { id, file, notes: typeof s.notes === "string" ? s.notes : "" };
    if (s.section != null && secIds.has(String(s.section))) t.section = String(s.section);
    if (s.notesFrom != null) { try { t.notesFrom = checkNotesFrom(s.notesFrom, MAX_NOTES); } catch {} }
    if (s.skip) t.skip = true;
    if (TRANSITIONS.includes(s.transition) && s.transition !== "none") t.transition = s.transition;
    if (typeof s.layout === "string" && LAYOUT_IDS.includes(s.layout)) t.layout = s.layout;
    // What a newer version wrote about a slide stays in the file, though nothing here knows it.
    for (const [k, v] of Object.entries(s)) if (!(k in t) && !KNOWN.includes(k)) t[k] = v;
    out.slides.push(t);
  }
  for (const [k, v] of Object.entries(d)) if (!(k in out) && !["slides", "sections"].includes(k) && !/^(__proto__|constructor|prototype)$/.test(k)) out[k] = v;
  return out;
}

export const slideIndex = (d, ref) => d.slides.findIndex((s) => s.id === ref || s.file === ref);
export function slideOf(d, ref) {
  const i = slideIndex(d, ref);
  if (i < 0) throw new Error(`no slide ${JSON.stringify(ref)}; the slides are ${d.slides.map((s) => s.id).join(", ") || "none yet"}`);
  return d.slides[i];
}

// Where a slide goes: after or before another, at an index, or at the end.
function placeOf(d, op, without = null) {
  const list = without ? d.slides.filter((s) => s !== without) : d.slides;
  if (op.after != null && op.after !== "") {
    const i = list.findIndex((s) => s.id === op.after || s.file === op.after);
    if (i < 0) throw new Error(`no slide ${JSON.stringify(op.after)} to go after`);
    return i + 1;
  }
  if (op.before != null && op.before !== "") {
    const i = list.findIndex((s) => s.id === op.before || s.file === op.before);
    if (i < 0) throw new Error(`no slide ${JSON.stringify(op.before)} to go before`);
    return i;
  }
  if (op.index != null) {
    if (!Number.isInteger(op.index)) throw new Error("index is a whole number");
    return Math.max(0, Math.min(list.length, op.index));
  }
  return list.length;
}

function notesOf(v) {
  if (v == null) return "";
  if (typeof v !== "string") throw new Error("notes are text");
  if (v.length > MAX_NOTES) throw new Error(`notes are longer than ${MAX_NOTES} characters`);
  return v;
}

// A slide's id and file as an op gives them: the file is written by that name.
function checkId(id) { if (typeof id !== "string" || !ID.test(id)) throw new Error("a slide id is letters, digits, - and _ (up to 40)"); }
function checkFile(file) { if (typeof file !== "string" || !SLIDE_FILE.test(file)) throw new Error("a slide file is a name ending in .html"); }

function setFields(d, s, op) {
  if ("notes" in op) s.notes = notesOf(op.notes);
  if ("notesFrom" in op) { const f = checkNotesFrom(op.notesFrom, MAX_NOTES); if (f) s.notesFrom = f; else delete s.notesFrom; }
  if ("skip" in op) { if (op.skip) s.skip = true; else delete s.skip; }
  if ("transition" in op) {
    if (op.transition == null || op.transition === "none") delete s.transition;
    else if (!TRANSITIONS.includes(op.transition)) throw new Error(`transition is one of ${TRANSITIONS.join(", ")}`);
    else s.transition = op.transition;
  }
  if ("section" in op) {
    if (op.section == null || op.section === "") delete s.section;
    else if (!d.sections.some((x) => x.id === op.section)) throw new Error(`no section ${JSON.stringify(op.section)}`);
    else s.section = op.section;
  }
  if ("layout" in op) {
    if (op.layout == null) delete s.layout;
    else if (!anyLayout(d, op.layout)) throw new Error(`no layout ${JSON.stringify(op.layout)}; the layouts are ${layoutsSaid(d)}`);
    else { const g = anyLayout(d, op.layout); s.layout = g.layout.id; if (g.own) s.pptxLayout = g.own.part; else delete s.pptxLayout; }
  }
  // the layout of the deck's PowerPoint file it goes out on (deck.json pptxLayouts), by its part: Undo, Duplicate, paste
  if ("pptxLayout" in op) {
    if (op.pptxLayout == null) delete s.pptxLayout;
    else if (!(Array.isArray(d.pptxLayouts) ? d.pptxLayouts : []).some((l) => l && l.part === op.pptxLayout)) throw new Error(`no layout ${JSON.stringify(op.pptxLayout)} in the deck's PowerPoint file`);
    else s.pptxLayout = op.pptxLayout;
  }
}

// A slide's speaker-notes asides (one with no class, or with the class notes, as in reveal.js; the board shim never shows
// them on the slide), taken out: {html without them, notes (their words)}. An aside with another class (a sidebar, a
// callout) stays on the slide.
export function liftAside(html) {
  const notes = [];
  const out = String(html).replace(/<aside(\s[^>]*)?>([\s\S]*?)<\/aside>\s*/gi, (whole, attrs, inner) => {
    const cls = /(?:^|\s)class(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?(?=\s|$)/i.exec(attrs || "");
    if (cls && !(cls[1] ?? cls[2] ?? cls[3] ?? "").split(/\s+/).includes("notes")) return whole;
    const words = inner.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div)>/gi, "\n").replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
      .split("\n").map((x) => x.trim()).filter(Boolean).join("\n");
    if (words) notes.push(words);
    return "";
  });
  return { html: out, notes: notes.join("\n\n") };
}

// A deck's notes with the words of its slides' asides in them: a slide written before asides were notes, or straight on
// disk, still has one in its file. read: (file) -> its text.
export function withAsides(deck, read) {
  for (const s of deck.slides) {
    const t = read(s.file);
    const words = t != null && /<aside/i.test(t) ? liftAside(t).notes : "";
    if (words && !(s.notes || "").includes(words)) s.notes = s.notes ? `${s.notes}\n\n${words}` : words;
  }
  return deck;
}

// Apply ops to a copy of the deck. read(file) gives a slide file's text as it is now (null when unknown: the page,
// which only shows the deck, passes nothing). Returns {deck, files: {write: Map(file -> text), remove: [file]},
// results}. All or none: the first bad op throws an OpError.
export function applyDeckOps(deck, ops, { read = () => null, makeId = () => randomId(8) } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw new OpError("ops is a list of one or more operations");
  if (ops.length > MAX_OPS) throw new OpError(`at most ${MAX_OPS} ops at once`);
  const d = normalizeDeck(deck);
  const write = new Map(), gone = new Set(), results = [];
  const text = (file) => (write.has(file) ? write.get(file) : gone.has(file) ? null : read(file));
  const used = (file) => (write.has(file) || (!gone.has(file) && d.slides.some((s) => s.file === file)));
  ops.forEach((op, i) => {
    try { results.push(applyOne(d, op, { write, gone, text, used, makeId }, !!op?.undo) ?? null); } catch (e) {
      throw new OpError(`op ${i + 1} (${op?.op ?? "?"}): ${e.message}`);
    }
  });
  return { deck: d, files: { write, remove: [...gone].filter((f) => !write.has(f)) }, results };
}

// The ops that take back a list of ops, from their results: the last op first.
export const undoOf = (results) => [...(results || [])].reverse().flatMap((r) => r?.undo || []);

function setDeck(d, op, { text, write }) {
  if ("size" in op && op.size != null) {
    if (!isSize(op.size)) throw new Error(`size is ${Object.keys(SIZES).join(" or ")}, or another like 1728x1080 whose short side is 1080`);
    if (op.size !== d.size) {
      for (const s of d.slides) {
        const t = text(s.file);
        if (t != null) write.set(s.file, rescaleSlide(t, d.size, op.size));
      }
      d.size = op.size;
    }
  }
  if ("background" in op) {
    const bg = op.background == null ? "#ffffff" : String(op.background).trim();
    if (!bg || bg.length > 200 || /[;{}<>]/.test(bg)) throw new Error("background is a CSS colour, like #ffffff");
    d.background = bg;
  }
}

// An op the way the rest of the code reads it: its fields out of a set, as the other types' ops have them, and a slide it
// names as id under slide. Whoever looks at an op before it is applied (a base in it, its notes) goes through this too.
export function asMeant(op) {
  if (!isObj(op) || typeof op.op !== "string") return op;
  if (isObj(op.set) && /^(slide|section|deck)\.update$/.test(op.op)) { const { set, ...rest } = op; op = { ...set, ...rest }; }
  if (op.slide == null && op.id != null && /^slide\.(update|html|layout|remove|move)$/.test(op.op)) op = { ...op, slide: op.id };
  return op;
}

function applyOne(d, op, ctx, undo) {
  const { write, gone, text, used, makeId } = ctx;
  if (!isObj(op) || typeof op.op !== "string") throw new Error("an op is {op: \"slide.add\", ...}");
  op = asMeant(op);
  switch (op.op) {
    case "slide.add": {
      let id = op.id != null ? String(op.id) : null;
      if (id != null) checkId(id);
      if (id && d.slides.some((s) => s.id === id)) throw new Error(`there is a slide ${id} already`);
      if (!id) do id = makeId(); while (d.slides.some((s) => s.id === id));
      let file = op.file != null ? String(op.file) : `slide-${id}.html`;
      checkFile(file);
      if (used(file)) { if (op.file != null) throw new Error(`there is a slide file ${file} already`); file = `slide-${id}-${makeId().slice(0, 4)}.html`; }
      let html;
      const got = op.layout != null ? anyLayout(d, op.layout) : null, layout = got?.layout || null;
      if (op.layout != null && !layout) throw new Error(`no layout ${JSON.stringify(op.layout)}; the layouts are ${layoutsSaid(d)}`);
      if (op.html != null) {
        if (typeof op.html !== "string") throw new Error("html is the slide's file, or markup for its body");
        if (isObj(op.text) && Object.keys(op.text).length) throw new Error("text fills a layout's placeholders and html is the slide itself: give one of them");
        html = slideFromHtml(op.html);
      } else html = layoutHtml(layout ? layout.id : "blank", isObj(op.text) ? op.text : null, typeof got?.own?.decor === "string" ? got.own.decor : decorOf(d, layout ? layout.id : "blank"));
      if (got?.own && op.html == null) html = onFileLayout(d, got.own, html, text);
      const at = placeOf(d, op);
      const s = { id, file, notes: "" };
      setFields(d, s, Object.fromEntries(["notes", "notesFrom", "skip", "transition", "section"].filter((k) => k in op).map((k) => [k, op[k]])));
      if (layout) s.layout = layout.id;
      else if (op.html == null) s.layout = "blank";
      if (got?.own) s.pptxLayout = got.own.part;
      if ("pptxLayout" in op) setFields(d, s, { pptxLayout: op.pptxLayout });
      d.slides.splice(at, 0, s);
      write.set(file, html);
      gone.delete(file);
      return { id, file, index: at, ...(undo ? { undo: undoAdded(s, html) } : {}) };
    }
    case "slide.update": {
      const s = slideOf(d, op.slide), was = fieldsOf(s);
      setFields(d, s, op);
      return { id: s.id, ...(undo ? { undo: undoFields(s, was) } : {}) };
    }
    case "slide.html": {
      const s = slideOf(d, op.slide ?? op.file);
      if (typeof op.html !== "string") throw new Error("html is the slide's whole file");
      const was = text(s.file), html = slideFromHtml(op.html, bodyClass(was));
      write.set(s.file, html);
      // A whole slide written with another layout's body is that layout now; an undo says which it had.
      const layout = "had" in op ? layoutOf(op.had)?.id : LAYOUT_IDS.find((l) => new RegExp(`<body[^>]*\\blayout-${l}(?![\\w-])`, "i").test(html));
      const had = s.layout ?? null, hadFile = s.pptxLayout ?? null;
      if (layout) s.layout = layout; else if ("had" in op) delete s.layout;
      // (another layout here: no longer the file's layout it had; an undo says which it had)
      if ("had" in op && "pptxLayout" in op) setFields(d, s, { pptxLayout: op.pptxLayout });
      else if ((s.layout ?? null) !== had) delete s.pptxLayout;
      return { id: s.id, file: s.file, ...(undo && was != null ? { undo: [{ op: "slide.html", slide: s.id, html: was, base: textHash(html), had, pptxLayout: hadFile }] } : {}) };
    }
    case "slide.layout": {
      const s = slideOf(d, op.slide), g = anyLayout(d, op.layout), l = g?.layout || null, was = s.layout, html = text(s.file), wasFile = s.pptxLayout ?? null;
      if (!l) throw new Error(`no layout ${JSON.stringify(op.layout)}; the layouts are ${layoutsSaid(d)}`);
      // the file's layout it goes out on: the one named, none for one of ours (an undo says which it had)
      const onFile = () => setFields(d, s, { pptxLayout: "pptxLayout" in op ? op.pptxLayout : g.own ? g.own.part : null });
      // A slide with words in it: they go to their places in the new layout, nothing lost (relayout); Undo puts the
      // file back as it was.
      if (html != null && !(was && untouched(html, was, decorOf(d, was)))) {
        if (op.fresh) throw new Error("the slide is not empty any more");
        const now = relayout(html, l.id, { decor: decorOf(d, l.id), was: was ? decorOf(d, was) : null });
        s.layout = l.id;
        onFile();
        write.set(s.file, now);
        return { id: s.id, file: s.file, ...(undo ? { undo: [{ op: "slide.html", slide: s.id, html, base: textHash(now), had: was ?? null, pptxLayout: wasFile }] } : {}) };
      }
      s.layout = l.id;
      onFile();
      write.set(s.file, layoutHtml(l.id, null, typeof g.own?.decor === "string" ? g.own.decor : decorOf(d, l.id)));
      return { id: s.id, file: s.file, ...(undo && (was !== l.id || wasFile !== (s.pptxLayout ?? null)) ? { undo: [{ op: "slide.layout", slide: s.id, layout: was, fresh: true, pptxLayout: wasFile }] } : {}) };
    }
    case "slide.remove": {
      const i = slideIndex(d, op.slide);
      if (i < 0) throw new Error(`no slide ${JSON.stringify(op.slide)}`);
      const back = undo ? { undo: undoRemoved(d, d.slides[i], text(d.slides[i].file)) } : {};
      const [s] = d.slides.splice(i, 1);
      write.delete(s.file);
      gone.add(s.file);
      return { id: s.id, file: s.file, ...back };
    }
    case "slide.move": {
      const s = slideOf(d, op.slide);
      const at = placeOf(d, op, s), near = placeNear(d, s);
      d.slides.splice(near.index, 1);
      d.slides.splice(at, 0, s);
      return { id: s.id, index: at, ...(undo && at !== near.index ? { undo: [{ op: "undo.moved", slide: s.id, near, left: placeNear(d, s) }] } : {}) };
    }
    case "section.add": {
      const was = undo && sectionsNow(d);
      let id = op.id != null ? String(op.id) : null;
      if (id != null && !ID.test(id)) throw new Error("a section id is letters, digits, - and _");
      if (id && d.sections.some((x) => x.id === id)) throw new Error(`there is a section ${id} already`);
      if (!id) do id = "sec-" + makeId().slice(0, 6); while (d.sections.some((x) => x.id === id));
      const name = op.name == null ? "" : String(op.name).replace(/\s+/g, " ").trim().slice(0, 200);
      d.sections.push({ id, name });
      for (const ref of Array.isArray(op.slides) ? op.slides : []) slideOf(d, ref).section = id;
      // Sections in the order their slides come.
      const first = (sid) => { const i = d.slides.findIndex((s) => s.section === sid); return i < 0 ? Infinity : i; };
      d.sections.sort((a, b) => first(a.id) - first(b.id));
      return { id, ...(undo ? { undo: undoSections(was, d) } : {}) };
    }
    case "section.update": {
      const sec = d.sections.find((x) => x.id === op.id), was = undo && sectionsNow(d);
      if (!sec) throw new Error(`no section ${JSON.stringify(op.id)}`);
      if ("name" in op) sec.name = op.name == null ? "" : String(op.name).replace(/\s+/g, " ").trim().slice(0, 200);
      return { id: sec.id, ...(undo ? { undo: undoSections(was, d) } : {}) };
    }
    case "section.remove": {
      const i = d.sections.findIndex((x) => x.id === op.id);
      if (i < 0) throw new Error(`no section ${JSON.stringify(op.id)}`);
      const was = undo && sectionsNow(d);
      d.sections.splice(i, 1);
      for (const s of d.slides) if (s.section === op.id) delete s.section;
      return { id: op.id, ...(undo ? { undo: undoSections(was, d) } : {}) };
    }
    case "sections.set": {
      if (!Array.isArray(op.sections)) throw new Error("sections is a list of {id, name}");
      const was = undo && sectionsNow(d);
      d.sections = op.sections.filter((s) => isObj(s) && ID.test(String(s.id || ""))).map((s) => ({ id: String(s.id), name: String(s.name ?? "") }));
      const ids = new Set(d.sections.map((s) => s.id));
      for (const s of d.slides) if (s.section && !ids.has(s.section)) delete s.section;
      for (const [ref, sec] of Object.entries(isObj(op.assign) ? op.assign : {})) {
        const i = slideIndex(d, ref);
        if (i < 0) continue;
        if (sec == null || !ids.has(sec)) delete d.slides[i].section; else d.slides[i].section = sec;
      }
      return undo ? { undo: undoSections(was, d) } : null;
    }
    case "deck.theme": {
      if (typeof op.css !== "string" || op.css.length > 200000) throw new Error("css is the deck's whole theme.css, at most 200 KB");
      const was = text("theme.css");
      write.set("theme.css", op.css);
      return undo && was != null && was !== op.css ? { undo: [{ op: "deck.theme", css: was }] } : null;
    }
    case "deck.update": {
      if (op.size === undefined && op.background === undefined) throw new Error("deck.update takes size or background");
      const was = { size: d.size, background: d.background }, back = {}, now = {};
      setDeck(d, op, ctx);
      for (const k of ["size", "background"]) if (was[k] !== d[k]) { back[k] = was[k]; now[k] = d[k]; }
      return undo && Object.keys(back).length ? { undo: [{ op: "undo.deck", was: back, now }] } : null;
    }
    default: {
      const r = applyUndoOp(d, op, { ...ctx, slideOf, checkId, checkFile, setFields, setDeck: (dk, set) => setDeck(dk, set, ctx) });
      if (r) return r;
      throw new Error(`unknown op; the ops are ${DECK_OPS.join(", ")}`);
    }
  }
}

// Runs of slides by section, for the grid: [{section: {id, name} | null, slides: [slide]}].
export function sectionRuns(d) {
  const runs = [];
  for (const s of d.slides) {
    const sec = s.section ? d.sections.find((x) => x.id === s.section) || null : null;
    const last = runs[runs.length - 1];
    if (last && (last.section?.id ?? null) === (sec?.id ?? null)) last.slides.push(s);
    else runs.push({ section: sec, slides: [s] });
  }
  return runs;
}
