// OpenRender: one change to an artifact's files, taken back file by file and thing by thing (an artboard, a note, a
// slide, a tab, a field), with everything done since kept. lib/take-back.mjs has the rules; this says what each type's
// files hold and what belongs together: an artboard is its place in canvas.json and its own file, a slide its line in
// deck.json and its file, a tab its line in doc.json and its Markdown.
//
//   stepBack(type, files, disk, ask, notes)   files: {rel: {was, now}} as Buffers, null where there was no file.
//                                             disk: {get(rel) -> Buffer | null, set(rel, Buffer | null)}, changed in place
//   movedAlong(type, steps, keys)             what moved with a chosen place as one (a group, a section's items): its keys
//   splitOff(type, files, keys)               the same change as two, one after the other (a doc's paragraphs too): [the rest, the places named by
//                                             their keys in placesOf]; files as above. Designs, whiteboards and slides by
//                                             artboard, note, item or slide; every type by whole file
//   placesOf(type, files, index?)             what the change touched (index: the deck's file as it is now, to number
//                                             a slide when the change didn't touch it): [{key, what, noun, label, before?, after?, ...where}]

import { withoutParts, withoutTags } from "../viewer/tags-out.js";
import { takeLines, takeDoc, takeValue, takeList, takeOrder, makeAsk, same } from "./take-back.mjs";
import { parseDoc, serializeDoc, plainOf } from "../viewer/doc-md.js";
import { diffBlocks } from "../viewer/doc-edits.js";
import { isArt, artName } from "../viewer/doc-art.js";
import { normalize as normalizeBoard } from "../viewer/board-ops.js";
import { byName } from "../viewer/canvas-ops.js";
import { normalizeDeck } from "../viewer/deck-ops.js";
import { authorPart } from "../viewer/ds-compile.js";
import { motionBack, motionPlaces, motionBetween } from "./motion-undo.mjs";
import { KINDS } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (b) => (b == null ? null : b.toString("utf8"));
const eq = (a, b) => (a == null || b == null ? a == null && b == null : Buffer.compare(a, b) === 0);
const parse = (b) => { if (b == null) return null; try { const j = JSON.parse(str(b)); return isObj(j) ? byName(j) : null; } catch { return null; } };
const text = (j) => Buffer.from(JSON.stringify(j, null, 2) + "\n");
const isText = (b) => b == null || (!b.includes(0) && Buffer.from(str(b), "utf8").equals(b));
const clip = (s, n = 60) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// The files a change is made of. The rest OpenRender keeps itself, or anyone can go back on in its own place: comments,
// suggestions, the timer, what a dashboard reported, drafts, uploads (named by their bytes).
const NOT_OURS = /^(artifact\.json|comments\.json|timer\.json|source\.json|doc\/suggestions\.json)$|^project\/(report|blobs|drafts)\/|(^|\/)\./;
export const tracked = (rel) => !NOT_OURS.test(rel);

const CANVAS = "project/canvas.json", DECK = "project/deck.json", BOARD = "whiteboard.json", DOC = "doc.json";
export const INDEX_OF = { design: CANVAS, slides: DECK, whiteboard: BOARD, doc: DOC, motion: "project/motion.json" };

// Fields that say when or by whom, not what: they never stand in the way.
const QUIET = ["lastChange", "updated", "earlier", "updatedAt"];

// ---------- one file on its own

function mergeFile(type, rel, cur, was, now, ask, at) {
  // A design system's README ends in a part OpenRender writes anew on every save.
  if (type === "design-system" && rel === "project/README.md" && cur && was && now) {
    const own = (b) => Buffer.from(authorPart(str(b)) + "\n");
    const v = mergeFile("", rel, own(cur), own(was), own(now), ask, at);
    return eq(v, own(cur)) ? cur : v;
  }
  // The code folder a design system is synced from, and what it gave, stay as they are now: what comes back is an edit
  // made here, which the next sync leaves alone or asks about (lib/ds-sync.mjs). The change that brought the first sync
  // takes its mark along.
  if (type === "design-system" && rel === "project/design-system.json") {
    const [c, w, n] = [parse(cur), parse(was), parse(now)];
    if (c && w?.source && n && !(same(c.source, w.source) && same(c.source, n.source))) {
      const held = (j) => text({ ...j, source: c.source });
      const v = mergeFile("", rel, held(c), held(w), held(n), ask, at);
      return eq(v, held(c)) ? cur : v;
    }
  }
  if (eq(was, now) || eq(cur, was)) return cur;
  if (eq(cur, now)) return was;
  const gone = { was: was && isText(was) ? str(was) : null, now: now && isText(now) ? str(now) : null, cur: cur && isText(cur) ? str(cur) : null };
  if (cur == null) return was == null ? null : ask({ ...at, ...gone, gone: true }) === "undo" ? was : null;
  if (now == null) return cur;                                                   // put back by someone already
  if (was == null || ![was, now, cur].every(isText)) return ask({ ...at, ...gone }) === "undo" ? was : cur;
  const [c, w, n] = [str(cur), str(was), str(now)];
  const ext = /\.([a-z0-9]+)$/i.exec(rel)?.[1].toLowerCase() || "";
  if (ext === "json") { const v = mergeJson(c, w, n, ask, at); if (v !== null) return v === c ? cur : Buffer.from(v); }
  if (type === "doc" && ext === "md") return Buffer.from(takeDoc(c, w, n, ask, at));
  const html = ext === "html" || ext === "svg";
  const words = ext === "md" || (html && (type === "design" || type === "slides"));
  return Buffer.from(takeLines(c, w, n, ask, at, { words, html }));
}

// JSON field by field, null when one of them isn't JSON. Where its lines or words come to the same, they are the result,
// so a file keeps its own layout and its long numbers.
function mergeJson(cur, was, now, ask, at) {
  let j;
  try { j = [cur, was, now].map((t) => JSON.parse(t)); } catch { return null; }
  const of = (q) => takeValue(...j, q, at, { skip: QUIET });
  const q = makeAsk(null), v = of(q);
  if (q.open.length) { const r = of(ask); return same(r, j[0]) ? cur : write(r); }
  if (same(v, j[0])) return cur;
  for (const words of [false, true]) {
    const p = makeAsk(null), t = takeLines(cur, was, now, p, {}, { words });
    try { if (!p.open.length && same(JSON.parse(t), v)) return t; } catch {}
  }
  return write(v);
  function write(x) { return JSON.stringify(x, null, /^[[{]\s*?\n([ \t]+)/.exec(cur)?.[1] ?? (cur.trim().includes("\n") ? 2 : 0)) + (cur.endsWith("\n") ? "\n" : ""); }
}

// ---------- things with a line in an index and a file of their own

// cur, was, now: the line in the index (undefined when it isn't there). Returns the line that stays, or null.
function linked({ type, cur, was, now, rel, files, disk, ask, at, notes, skip = [] }) {
  const f = files[rel];
  const here = disk.get(rel);
  if (was == null && now == null) {                                              // somebody else made it, the change may have written in it
    if (cur != null && f) disk.set(rel, mergeFile(type, rel, here, f.was, f.now, ask, at) ?? here);
    return cur ?? null;
  }
  if (was == null) {                                                             // the change made it
    if (cur == null) return null;
    const touched = !same(strip(cur, skip), strip(now, skip)) || (f && !eq(here, f.now));
    if (touched && ask({ ...at, was: null, now: [now, f ? str(f.now) : null], cur: [cur, str(here)] }) !== "undo") return cur;
    disk.set(rel, null);
    return null;
  }
  if (now == null) {                                                             // the change took it out
    if (cur != null) {
      if (!same(strip(cur, skip), strip(was, skip))) notes.push(`${at.label || rel} was made again since, so it stays as it is now`);
      return cur;
    }
    if (f?.was != null) disk.set(rel, f.was);
    return was;
  }
  if (cur == null) {                                                             // taken out since
    if (!f || eq(f.was, f.now) || f.was == null) {
      if (!same(was, now)) notes.push(`${at.label || rel} was removed since, so it stays removed`);
      return null;
    }
    if (ask({ ...at, was: [was, str(f.was)], now: [now, str(f.now)], cur: null, gone: true }) !== "undo") return null;
    disk.set(rel, f.was);
    return was;
  }
  if (f) disk.set(rel, mergeFile(type, rel, here, f.was, f.now, ask, at) ?? here);
  return takeValue(cur, was, now, ask, at, { skip });
}
const strip = (o, skip) => (skip.length && isObj(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !skip.includes(k))) : o);

// The other fields of an index: a size, a background, fonts.
function rest(out, cur, was, now, known, ask, at) {
  const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !known.includes(k)));
  const v = takeValue(pick(cur), pick(was), pick(now), ask, at, { skip: QUIET });
  for (const k of Object.keys(cur)) if (!known.includes(k) && !(k in v)) delete out[k];
  Object.assign(out, v);
}

const boardName = (f, b) => `“${clip(b?.title || f.replace(/\.dc\.html$/, ""), 40)}”`;
const noteName = (n) => { const t = clip(n?.text, 40), alt = n?.kind === "image" && clip(n.alt, 40); return alt ? `the picture “${alt}”` : t ? `the note “${t}”` : { arrow: "an arrow", line: "a line", rect: "a rectangle", oval: "an ellipse", pen: "a drawing", image: "a picture" }[n?.kind] || "a note"; };
const itemName = (i) => { const t = clip(i?.text || i?.title || i?.label, 40); const k = { sticky: "sticky", text: "text", shape: "shape", section: "section", connector: "arrow", stroke: "drawing", sticker: "sticker", image: "picture", video: "video", table: "table", pagecard: "page card" }[i?.kind] || "item"; return t ? `the ${k} “${t}”` : `${/^[aeiou]/.test(k) ? "an" : "a"} ${k}`; };
const slideName = (s, i) => `slide ${i + 1}`;

// A page the change made stays while something somebody else made is on it, or on a page under it.
function pagesBack(cur, was, now, held, ask, notes) {
  const under = (pid) => cur.filter((p) => p.parent === pid && p.id !== pid);
  const inUse = (pid, seen = []) => !seen.includes(pid) && (held(pid) || under(pid).some((p) => (now.find((q) => q.id === p.id)?.parent !== pid) || (!was.some((q) => q.id === p.id) && inUse(p.id, [...seen, pid]))));
  return takeList(cur, was, now, (c, w, n) => {
    const at = { where: `page:${(c || w || n).id}`, label: `the page “${clip((c || w || n).name, 40)}”` };
    if (w == null && c != null && inUse(c.id)) { notes.push(`The page “${clip(c.name, 40)}” stays: there are things on it made since`); return c; }
    if (w == null && c != null && !same(c, n)) return ask({ ...at, was: null, now: n, cur: c }) === "undo" ? null : c;
    if (c == null) return w == null || n == null ? w ?? null : null;
    return takeValue(c, w, n, ask, at);
  });
}

// What has no page sits on the first one: it stays on the one it was on when another page comes first.
function settle(items, C, W, out) {
  const ids = new Set(out.pages.map((p) => p.id)), first = out.pages[0]?.id;
  for (const [k, x] of Object.entries(items)) {
    const page = x.page ?? (C.has(k) ? C.first : W.first);
    if (!ids.has(page)) x.page = first;
    else if (x.page == null && page !== first) x.page = page;
  }
  for (const p of out.pages) if (p.parent != null && !ids.has(p.parent)) delete p.parent;
}

const units = (...maps) => [...new Set(maps.flatMap((m) => Object.keys(m || {})))];

// A file the change wrote whose line in the index isn't the change's: it goes back on its own. One removed since stays
// removed, and that is said.
function strays(type, files, re, listed, disk, ask, notes, label = (name) => name) {
  for (const [rel, f] of Object.entries(files)) {
    const name = rel.slice(8);
    if (!re.test(rel) || listed(name)) continue;
    const here = disk.get(rel);
    if (here != null) disk.set(rel, mergeFile(type, rel, here, f.was, f.now, ask, { where: rel, label: label(name) }));
    else if (f.was != null) notes.push(`${name} was removed since, so it stays removed`);
  }
}

function designBack(files, disk, ask, notes) {
  const f = files[CANVAS];
  const C = parse(disk.get(CANVAS));
  if (!C) return false;
  const W = parse(f?.was) || (f ? {} : C), N = parse(f?.now) || (f ? {} : C);
  const out = { ...C, boards: {}, notes: {} };
  for (const k of units(C.boards, W.boards)) {
    const at = { where: `board:${k}`, label: boardName(k, C.boards?.[k] || W.boards?.[k]) };
    const b = linked({ type: "design", cur: C.boards?.[k], was: W.boards?.[k], now: N.boards?.[k], rel: `project/${k}`, files, disk, ask, at, notes });
    if (b != null) out.boards[k] = { ...b };
  }
  for (const k of units(C.notes, W.notes)) {
    const c = C.notes?.[k], w = W.notes?.[k], n = N.notes?.[k];
    const at = { where: `note:${k}`, label: noteName(c || w) };
    const v = takeValue(c, w, n, ask, at);
    if (v != null) out.notes[k] = { ...v };
  }
  strays("design", files, /^project\/[^/]+\.dc\.html$/, (k) => C.boards?.[k] || W.boards?.[k], disk, ask, notes);
  const first = C.pages?.[0]?.id;
  const pageOf = (x) => x.page ?? first;
  const held = (pid) => [...Object.values(out.boards), ...Object.values(out.notes)].some((x) => pageOf(x) === pid);
  out.pages = pagesBack(C.pages || [], W.pages || [], N.pages || [], held, ask, notes);
  if (!out.pages.length) out.pages = C.pages || [];
  for (const k of ["boards", "notes"]) settle(out[k], { first, has: (id) => C[k]?.[id] }, { first: W.pages?.[0]?.id }, out);
  // An arrow whose end is gone stays where it is, joined to nothing.
  const there = (c, end) => !!(String(end).startsWith("b:") ? c.boards : c.notes)?.[String(end).slice(2)];
  for (const n of Object.values(out.notes)) for (const end of ["from", "to"]) if (n[end] && !there(out, n[end]) && there(C, n[end])) delete n[end];
  out.order = takeOrder(C.order, W.order, N.order, (k) => out.boards[k]);
  out.noteOrder = takeOrder(C.noteOrder, W.noteOrder, N.noteOrder, (k) => out.notes[k]);
  rest(out, C, W, N, ["boards", "notes", "pages", "order", "noteOrder"], ask, { where: "design", label: "the design's settings" });
  if (out.launch?.page != null && !out.pages.some((p) => p.id === out.launch.page)) out.launch = { ...out.launch, page: out.pages[0].id };
  if (!same(out, C)) disk.set(CANVAS, text(out));
  return true;
}

function slidesBack(files, disk, ask, notes) {
  const f = files[DECK];
  if (!parse(disk.get(DECK)) && disk.get(DECK)) return false;
  const C = normalizeDeck(parse(disk.get(DECK))), W = f ? normalizeDeck(parse(f.was)) : C, N = f ? normalizeDeck(parse(f.now)) : C;
  const out = { ...C };
  const at = (s) => { const i = C.slides.findIndex((x) => x.id === s.id); return { where: `slide:${s.id}`, label: slideName(s, i >= 0 ? i : W.slides.findIndex((x) => x.id === s.id)) }; };
  out.slides = takeList(C.slides, W.slides, N.slides, (c, w, n) => {
    const s = c || w || n;
    // Its file's name went to another slide since: it comes back under a name of its own.
    if (!c && w && !n && files[`project/${w.file}`]?.was != null && C.slides.some((x) => x.file === w.file)) {
      let file, i = 2;
      do file = w.file.replace(/\.html$/, `-${i++}.html`); while (disk.get(`project/${file}`) != null);
      disk.set(`project/${file}`, files[`project/${w.file}`].was);
      return { ...w, file };
    }
    return linked({ type: "slides", cur: c, was: w, now: n, rel: `project/${s.file}`, files, disk, ask, at: at(s), notes });
  }, () => ask({ where: "slides", label: "the order of the slides", was: W.slides.map((s) => s.id), now: N.slides.map((s) => s.id), cur: C.slides.map((s) => s.id) }));
  strays("slides", files, /^project\/[^/]+\.html$/, (k) => [...W.slides, ...N.slides].some((s) => s.file === k), disk, ask, notes, (k) => { const i = C.slides.findIndex((s) => s.file === k); return i < 0 ? k : slideName(null, i); });
  const used = new Set(out.slides.map((s) => s.section).filter(Boolean));
  out.sections = takeList(C.sections, W.sections, N.sections, (c, w, n) => {
    if (c == null) return w == null || n == null ? w ?? null : null;
    const at = { where: `section:${c.id}`, label: `the section “${clip(c.name, 40)}”` };
    if (w == null && used.has(c.id)) { notes.push(`The section “${clip(c.name, 40)}” stays: there are slides in it that stay`); return c; }
    if (w == null) return !same(c, n) && ask({ ...at, was: null, now: n, cur: c }) !== "undo" ? c : null;
    return takeValue(c, w, n, ask, at);
  });
  for (const s of out.slides) if (s.section && !out.sections.some((x) => x.id === s.section)) delete s.section;
  rest(out, C, W, N, ["slides", "sections"], ask, { where: "deck", label: "the deck's size or background" });
  if (!same(out, C)) disk.set(DECK, text(out));
  return true;
}

// A doc counts the tabs it ever had (made), so a tab's id is never given out twice (lib/docs.mjs). The count never goes
// back: after an undo a new tab would get the id of the one that went, with its comments, and Put back would find it taken.
const tabNo = (j) => Math.max(0, ...(Array.isArray(j?.tabs) ? j.tabs : []).map((t) => Number(/^t(\d{1,9})$/.exec(t?.id)?.[1] || 0)));
const tabsMade = (j) => Math.max(Number.isInteger(j?.made) ? j.made : 0, tabNo(j));
function countTabs(out, ...others) {
  const n = Math.max(...others.map(tabsMade));
  if (n > tabNo(out)) out.made = n;
}

function docBack(files, disk, ask, notes) {
  const f = files[DOC];
  const C = parse(disk.get(DOC)) || { v: 1, tabs: [] }, W = f ? parse(f.was) || { tabs: [] } : C, N = f ? parse(f.now) || { tabs: [] } : C;
  const out = { ...C };
  const tabs = (j) => (Array.isArray(j.tabs) ? j.tabs.filter((t) => isObj(t) && t.id) : []);
  // A tab's file nobody listed yet is a tab too.
  const ct = tabs(C), done = new Set();
  const at = (t) => ({ where: `tab:${t.id}`, tab: t.id, label: `the tab “${clip(t.title || t.id, 40)}”` });
  out.tabs = takeList(ct, tabs(W), tabs(N), (c, w, n) => {
    const t = c || w || n;
    done.add(`doc/${t.id}.md`);
    return linked({ type: "doc", cur: c, was: w, now: n, rel: `doc/${t.id}.md`, files, disk, ask, at: at(t), notes });
  });
  if (!out.tabs.length) {
    const t = ct[0] || tabs(N)[0];
    if (t) {
      out.tabs = [t];
      if (disk.get(`doc/${t.id}.md`) == null) disk.set(`doc/${t.id}.md`, Buffer.from(""));
      notes.push(`${at(t).label} stays: a doc keeps at least one tab`);
    }
  }
  for (const [rel, x] of Object.entries(files)) if (/^doc\/[^/]+\.md$/.test(rel) && !done.has(rel)) disk.set(rel, mergeFile("doc", rel, disk.get(rel), x.was, x.now, ask, { where: rel, tab: rel.slice(4, -3), label: rel }));
  rest(out, C, W, N, ["tabs", "v", "title", "made"], ask, { where: "doc", label: "the page's settings" });
  countTabs(out, C, W, N);
  if (!same(out, C)) disk.set(DOC, text(out));
  return true;
}

function boardBack(files, disk, ask, notes) {
  const f = files[BOARD];
  if (!f) return true;
  if (disk.get(BOARD) && !parse(disk.get(BOARD))) return false;
  const C = normalizeBoard(parse(disk.get(BOARD))), W = normalizeBoard(parse(f.was)), N = normalizeBoard(parse(f.now));
  const out = { ...C, items: {} };
  const firstOf = (b) => b.pages[0]?.id;
  for (const k of units(C.items, W.items)) {
    const c = C.items[k], w = W.items[k], n = N.items[k];
    const v = takeValue(c, w, n, ask, { where: `item:${k}`, label: itemName(c || w) }, { one: ["from", "to"] });
    if (v != null) out.items[k] = { ...v };
  }
  out.pages = pagesBack(C.pages, W.pages, N.pages, (pid) => Object.values(out.items).some((x) => (x.page ?? firstOf(C)) === pid), ask, notes);
  if (!out.pages.length) out.pages = C.pages;
  settle(out.items, { first: firstOf(C), has: (id) => C.items[id] }, { first: firstOf(W) }, out);
  // What hung on something that is gone now stays where it was: an arrow keeps a free end, an item its place.
  const last = (k) => C.items[k] || N.items[k] || W.items[k];
  let freed = 0;
  for (const it of Object.values(out.items)) {
    if (it.parent != null && out.items[it.parent]?.kind !== "section") delete it.parent;
    if (it.kind !== "connector") continue;
    for (const end of ["from", "to"]) {
      const e = it[end];
      if (!e?.item || out.items[e.item]) continue;
      it[end] = freeEnd(e, last(e.item));
      freed++;
    }
  }
  if (freed) notes.push(`${freed} arrow end${freed === 1 ? "" : "s"} stay${freed === 1 ? "s" : ""} in place, joined to nothing now`);
  out.order = takeOrder(C.order, W.order, N.order, (k) => out.items[k]);
  rest(out, C, W, N, ["v", "items", "pages", "order"], ask, { where: "whiteboard", label: "the whiteboard's settings" });
  const b = normalizeBoard(out);
  if (!same(b, C)) disk.set(BOARD, text(b));
  return true;
}

// "Web page", "Code file (Python)"
const kindName = (j) => { const k = Object.hasOwn(KINDS, j.kind) ? j.kind : "code", l = k === "code" && languageOf(j.language)?.name; return KINDS[k].one + (l ? ` (${l})` : ""); };
// A code render's kind names its file: when the change made it another kind, the two go back together or not at all.
// When somebody made it another kind since, its text is in another file now and the change is taken back there.
// Returns the files that are settled with it.
function codeBack(files, disk, ask) {
  const rel = "project/code.json", f = files[rel];
  const W = parse(f?.was), N = parse(f?.now);
  if (!W || !N || W.file === N.file) {
    const name = parse(disk.get(rel))?.file, to = `project/${name}`;
    const old = Object.keys(files).filter((r) => r !== rel && r !== to);
    if (typeof name !== "string" || files[to] || old.length !== 1 || disk.get(old[0]) != null || disk.get(to) == null) return [];
    disk.set(to, mergeFile("code", to, disk.get(to), files[old[0]].was, files[old[0]].now, ask, { where: to, label: "the code" }) ?? disk.get(to));
    return old;
  }
  const C = parse(disk.get(rel)) || N, at = (j) => `project/${j.file}`, mine = [rel, at(W), at(N)];
  const here = disk.get(at(C)), now = files[at(N)]?.now;
  // Asked about the kind, which is what changed; with the same text before and after there are no words to show.
  const [a, b] = [str(files[at(W)]?.was), str(now)], kinds = `${kindName(W)} to ${kindName(N)}`;
  const about = { where: "code", label: `the change from ${kinds}, with what was written since` };
  if ((C.file !== N.file || (now && !eq(here, now))) && ask({ ...about, ...(a === b ? { was: kindName(W), now: kindName(N) } : { was: a, now: b }), cur: str(here) }) !== "undo") return mine;
  disk.set(rel, mergeFile("code", rel, disk.get(rel), f.was, f.now, () => "undo", {}));
  if (C.file !== W.file) disk.set(at(C), null);
  for (const r of mine.slice(1)) if (files[r]) disk.set(r, files[r].was);
  return mine;
}

const NAMES = { "project/theme.css": "the theme", "project/tweaks.json": "the tweaks", "project/dash/meta.json": "the dashboard's title", "project/dash/params.json": "the filters", "project/dash/look.json": "the look", "project/dash/settings.json": "the settings", "project/files/index.html": "the page", "project/tokens.json": "the tokens", "project/design-system.json": "the system's index", "project/README.md": "the README", "project/code.json": "the kind of code" };
export function fileName(rel) {
  if (NAMES[rel]) return NAMES[rel];
  const ds = /^project\/datasets\/(.+)\.json$/.exec(rel);
  if (ds) return `the dataset ${ds[1]}`;
  const row = /^project\/rows\/(.+)\.json$/.exec(rel);
  if (row) return `the saved row ${row[1]}`;
  return rel.replace(/^project\//, "");
}

export function stepBack(type, files, disk, ask, notes = []) {
  const back = { design: designBack, slides: slidesBack, doc: docBack, whiteboard: boardBack, motion: motionBack }[type];
  const added = (rel, f) => f.was == null && /^assets\//.test(rel);
  // Nobody wrote since: every file is what it was, to the byte.
  if (back && Object.entries(files).every(([rel, f]) => added(rel, f) || eq(disk.get(rel), f.now))) {
    for (const [rel, f] of Object.entries(files)) if (!added(rel, f)) disk.set(rel, f.was);
    const W = type === "doc" && files[DOC] ? parse(files[DOC].was) : null, N = W && parse(files[DOC].now);
    if (N && tabsMade(N) > tabsMade(W)) { countTabs(W, N); disk.set(DOC, text(W)); }
    return;
  }
  if (back && !back(files, disk, ask, notes)) throw Object.assign(new Error("This render can't be read right now, so nothing was undone. Try again in a moment."), { status: 409 });
  const settled = type === "code" ? codeBack(files, disk, ask) : [];
  const mine = (rel) => rel === INDEX_OF[type] || (type === "design" && /^project\/[^/]+\.dc\.html$/.test(rel)) || (type === "slides" && /^project\/[^/]+\.html$/.test(rel)) || (type === "doc" && /^doc\/[^/]+\.md$/.test(rel));
  for (const [rel, f] of Object.entries(files)) {
    if ((back && mine(rel)) || settled.includes(rel)) continue;
    // A picture that was added is named by nothing once the rest is back; it stays, as after a restore.
    if (added(rel, f)) continue;
    disk.set(rel, mergeFile(type, rel, disk.get(rel), f.was, f.now, ask, { where: rel, label: fileName(rel) }));
  }
}

// ---------- one place of a change on its own

// The index with the things in keys still as they were before the change: {was, now} -> the state in between.
function indexBetween(type, f, keys) {
  if (type === "motion") return motionBetween(f, keys);
  const [W, N] = [parse(f.was), parse(f.now)];
  if (!W || !N) return null;
  const out = JSON.parse(JSON.stringify(N));
  let hit = false;
  const maps = (name, order, letter) => {
    for (const k of units(W[name], N[name])) {
      if (!keys.has(`${letter}:${k}`) || same(W[name]?.[k], N[name]?.[k])) continue;
      hit = true;
      const was = W[name]?.[k];
      out[name] ||= {};
      if (was == null) delete out[name][k]; else out[name][k] = was;
      const list = (out[order] || []).filter((x) => x !== k), old = (W[order] || []).indexOf(k), now = (N[order] || []).indexOf(k);
      if (was != null && (old >= 0 || now >= 0)) list.splice(now >= 0 ? now : old, 0, k);
      if (out[order]) out[order] = list;
    }
  };
  if (type === "design") { maps("boards", "order", "b"); maps("notes", "noteOrder", "n"); }
  if (type === "whiteboard") maps("items", "order", "i");
  if (type === "slides") {
    const [w, n] = [W.slides || [], N.slides || []];
    for (const file of new Set([...w, ...n].map((x) => x.file))) {
      const was = w.find((x) => x.file === file), now = n.find((x) => x.file === file), at = out.slides.findIndex((x) => x.file === file);
      if (!keys.has(`s:${file}`) || same(was, now)) continue;
      hit = true;
      if (!was) out.slides.splice(at, 1);
      else if (at >= 0) out.slides[at] = was;
      else out.slides.splice(w.indexOf(was), 0, was);
    }
  }
  if (!hit) return null;
  if (type === "design") tidy(out, W, N, ["boards", "notes"]);
  if (type === "whiteboard") tidy(out, W, N, ["items"]);
  return text(out);
}
// What is put back stands on its own: the page it is on comes back with it, and nothing hangs on a thing that is gone
// (an arrow keeps a free end where the thing was, an item its place).
function tidy(out, W, N, maps) {
  const first = out.pages?.[0]?.id, old = W.pages || [], has = (id) => out.pages.some((p) => p.id === id);
  if (Array.isArray(out.pages)) for (const name of maps) for (const [k, x] of Object.entries(out[name] || {})) {
    if (!x || (x.page == null ? x !== W[name]?.[k] || first === old[0]?.id : has(x.page))) continue;
    const pid = x.page ?? old[0]?.id, page = old.find((p) => p.id === pid);
    if (page && !has(pid)) out.pages.splice(Math.min(old.indexOf(page), out.pages.length), 0, page);
    if (x.page == null && page) out[name][k] = { ...x, page: pid };
  }
  if (out.notes) for (const n of Object.values(out.notes)) for (const end of ["from", "to"]) {
    const at = n?.[end] == null ? "" : String(n[end]);
    if (at && !(at.startsWith("b:") ? out.boards : out.notes)?.[at.slice(2)]) delete n[end];
  }
  if (out.items) for (const it of Object.values(out.items)) {
    if (it.parent != null && out.items[it.parent]?.kind !== "section") delete it.parent;
    if (it.kind === "connector") for (const end of ["from", "to"]) if (it[end]?.item && !out.items[it[end].item]) it[end] = freeEnd(it[end], N.items?.[it[end].item] || W.items?.[it[end].item]);
  }
}
// Where an arrow's end was on a thing that is gone.
function freeEnd(e, t) {
  const [x, y, w, h] = [t?.x || 0, t?.y || 0, t?.w || t?.size || 0, t?.h || t?.size || 0];
  return { x: x + (e.side === "left" ? 0 : e.side === "right" ? w : w / 2), y: y + (e.side === "top" ? 0 : e.side === "bottom" ? h : h / 2) };
}

export function splitOff(type, files, keys) {
  const left = {}, taken = {}, index = INDEX_OF[type];
  for (const [rel, f] of Object.entries(files)) {
    const name = rel.startsWith("project/") ? rel.slice(8) : rel;
    if (rel === index && type !== "doc") {
      const mid = indexBetween(type, f, keys);
      if (mid) { left[rel] = { was: f.was, now: mid }; taken[rel] = { was: mid, now: f.now }; continue; }
    }
    const tab = type === "doc" && /^doc\/[^/]+\.md$/.test(rel) ? rel.slice(4, -3) : null, ours = tab && new Set([...keys].filter((k) => k.startsWith(`${tab}:`)));
    const mid = ours?.size ? docBetween(tab, str(f.was), str(f.now), ours) : null;
    if (mid != null) { left[rel] = { was: f.was, now: Buffer.from(mid) }; taken[rel] = { was: Buffer.from(mid), now: f.now }; continue; }
    if (keys.has(`f:${rel}`) || (type === "design" && keys.has(`b:${name}`)) || (type === "slides" && keys.has(`s:${name}`))) taken[rel] = f; else left[rel] = f;
  }
  return [left, taken];
}

// ---------- what a change touched, for the page, the card and the list of changes

const what = (w, n) => (w == null ? "added" : n == null ? "removed" : "changed");
const LONG = 6000;
const cut = (s) => (s == null ? null : s.length > LONG ? s.slice(0, LONG) + "…" : s);
const plainHtml = (h) => (h == null ? null : cut(withoutTags(withoutParts(h, ["script", "style", "helmet", "head"])).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()));

const wordSets = new WeakMap();
const wordsOf = (x) => { let w = wordSets.get(x); if (!w) wordSets.set(x, w = new Set((isArt(x) ? x.text : plainOf(x)).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])); return w; };
// How alike two lines are by their words (0 to 1); a chart is only like a chart, a diagram a diagram.
function alike(b, a) {
  if (isArt(b) !== isArt(a) || (isArt(b) && b.type !== a.type)) return 0;
  const x = wordsOf(b), y = wordsOf(a);
  if (!x.size || !y.size) return x.size === y.size && b.type === a.type ? 1 : 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return (2 * n) / (x.size + y.size);
}

// Lines taken out and put in at one place, as [taken out, put in] pairs in the doc's order: each changed line is paired
// with the new line most like it, so a line put in next to a changed one reads as added, not as the changed one. With
// as many in as out and none alike (a rewrite), they pair in order, as changed.
// Over PAIR_WORK (pairs of lines and their words, about 0.1 s) the lines pair in order, one for one, as for a rewrite:
// a doc whose lines were all rewritten doesn't hold the server.
export const PAIR_WORK = 1e7;
function pairUp(dels, adds) {
  const n = dels.length, m = adds.length, MIN = 0.3;
  const size = (l) => l.reduce((t, b) => t + wordsOf(b).size, 0);
  if (n * m > PAIR_WORK || n * m + Math.min(size(dels) * m, size(adds) * n) > PAIR_WORK) {
    return Array.from({ length: Math.max(n, m) }, (_, i) => [dels[i] || null, adds[i] || null]);
  }
  const S = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), A = (i, j) => alike(dels[i], adds[j]);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const s = A(i, j);
    S[i][j] = Math.max(S[i + 1][j], S[i][j + 1], s >= MIN ? s + S[i + 1][j + 1] : -1);
  }
  if (!S[0][0] && n === m) return dels.map((b, i) => [b, adds[i]]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    const s = i < n && j < m ? A(i, j) : 0;
    if (s >= MIN && S[i][j] === s + S[i + 1][j + 1]) out.push([dels[i++], adds[j++]]);
    else if (i < n && (j >= m || S[i][j] === S[i + 1][j])) out.push([dels[i++], null]);
    else out.push([null, adds[j++]]);
  }
  return out;
}

// A chart or diagram as a person reads a change to it: only its lines that differ, and a chart's rows by their names
// ("Q4: 2025 19, 2026 44") rather than its whole code. Added, removed or made from another kind of line (a placeholder
// filled with a chart): all of its lines.
function artShown(b, a) {
  const lines = (x) => {
    if (!isArt(x)) return [plainOf(x) || (x.type === "pending" ? `Still to come: ${x.intent}` : "")].filter(Boolean);
    const t = (x.text || "").split("\n");
    if (x.type !== "chart") return t;
    const k = t.indexOf(""), set = k < 0 ? [] : t.slice(0, k), rows = k < 0 ? t : t.slice(k + 1), names = (rows[0] || "").split(",");
    const row = (r) => (/"/.test(r) ? r : ((c) => `${c[0]}: ${c.slice(1).map((v, i) => `${names[i + 1] ?? ""} ${v}`.trim()).join(", ")}`)(r.split(",")));
    return [...set.filter((l) => !/^id:/.test(l)), ...rows.slice(0, 1), ...rows.slice(1).filter(Boolean).map(row)];
  };
  if (!b || !a || b.type !== a.type) return { before: b ? cut(lines(b).join("\n")) : null, after: a ? cut(lines(a).join("\n")) : null };
  const B = lines(b), N = lines(a);
  return { before: cut(B.filter((l) => !N.includes(l)).join("\n")), after: cut(N.filter((l) => !B.includes(l)).join("\n")) };
}

const docLabel = (b) => clip((isArt(b) ? artName(b) : plainOf(b)) || (b.type === "pending" ? `Still to come: ${b.intent}` : ""), 80) || { divider: "a line", image: "a picture", toc: "the table of contents" }[b.type] || "an empty line";
// A tab's blocks from one text to another in order: {same} for one that stayed, {b, a, key, head} for a place that
// changed (b: before, a: after, either null), as the list of what changed names it.
function docSeq(tab, was, now) {
  const B = parseDoc(was || ""), A = parseDoc(now || ""), d = diffBlocks(B, A), out = [], seen = new Map();
  // Two places that read the same (two lines, two pictures without words, one heading in two sections) are two keys: the
  // second is "… (2)", so undoing one never takes the other.
  const keyOf = (b) => { const k = `${tab}:${docLabel(b)}`, n = (seen.get(k) || 0) + 1; seen.set(k, n); return n > 1 ? `${k} (${n})` : k; };
  let head = null;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    if (x.op !== "del" && /^h[1-6]$/.test(x.block.type)) head = clip(plainOf(x.block), 60);
    if (x.op === "same") { out.push({ same: x.block }); continue; }
    // Blocks taken out and put in at one place: one for one, changed.
    let j = i;
    while (j < d.length && d[j].op === "del") j++;
    let k = j;
    while (k < d.length && d[k].op === "add") k++;
    const dels = d.slice(i, j).map((y) => y.block), adds = d.slice(j, k).map((y) => y.block);
    for (const [b, a] of pairUp(dels, adds)) {
      if (a && /^h[1-6]$/.test(a.type)) head = clip(plainOf(a), 60);
      out.push({ b, a, key: keyOf(a || b), head, A });
    }
    i = k - 1;
  }
  return out;
}

function docPlaces(files, out) {
  for (const [rel, f] of Object.entries(files)) {
    const m = /^doc\/([^/]+)\.md$/.exec(rel);
    if (!m) continue;
    const tab = m[1], seq = docSeq(tab, str(f.was), str(f.now));
    const at = new Map((seq.find((x) => x.A)?.A || []).map((b, i) => [b, i]));
    const one = (b) => serializeDoc([{ ...b, indent: 0, raw: null }]).trim();
    for (const { b, a, key, head, same } of seq) {
      if (same || ((a && a.type === "p" && !plainOf(a)) && !b)) continue;
      out.push({ key, tab, what: what(b, a), noun: isArt(a || b) ? (a || b).type : "paragraph", label: docLabel(a || b), section: head, ...(a ? { block: at.get(a), words: clip(isArt(a) ? a.text : plainOf(a), 200) } : {}), before: b ? cut(one(b)) : null, after: a ? cut(one(a)) : null,
        // As a person reads it (the page shows these; before and after stay Markdown, for an agent to put back).
        shown: isArt(a || b) ? artShown(b, a) : { before: b ? cut(plainOf(b)) : null, after: a ? cut(plainOf(a)) : null } });
    }
  }
}

// A tab's text with the places named by keys as they were before and the rest as after: the point between the rest of
// a change and those places, for undoing one paragraph of a change. Null when that can't be told.
export function docBetween(tab, was, now, keys) {
  const seq = docSeq(tab, was, now);
  if (!seq.some((x) => !x.same && keys.has(x.key))) return null;
  const write = (back) => serializeDoc(seq.flatMap((x) => (x.same ? [x.same] : back(x) ? (x.b ? [x.b] : []) : x.a ? [x.a] : [])));
  if (write(() => false) !== (now || "") || write(() => true) !== (was || "")) return null;
  return write((x) => keys.has(x.key));
}

// What a stylesheet says, rule by rule: {selector (with the @media around it): {property: value}}. This and tagsOf go
// through a text once, whatever is in it: on the hosted site others wait meanwhile.
function rulesOf(css) {
  const out = new Map(), at = [];
  let buf = "", bare = "";
  for (let i = 0; ;) { const a = css.indexOf("/*", i); bare += css.slice(i, a < 0 ? undefined : a) + " "; const b = a < 0 ? -1 : css.indexOf("*/", a + 2); if (b < 0) break; i = b + 2; }
  const put = (sel, body) => {
    const m = out.get(sel) || out.set(sel, new Map()).get(sel);
    let from = 0, deep = 0;
    for (let k = 0; k <= body.length; k++) {
      const c = body[k];
      if (c === "(") deep++; else if (c === ")") deep = Math.max(0, deep - 1);
      if (k < body.length && (c !== ";" || deep)) continue;
      const d = body.slice(from, k), i = d.indexOf(":");
      if (i > 0) m.set(d.slice(0, i).trim(), d.slice(i + 1).trim().replace(/\s+/g, " "));
      from = k + 1;
    }
  };
  for (const c of bare) {
    if (c === "{") { at.push(buf.slice(buf.lastIndexOf(";") + 1).trim().replace(/\s+/g, " ")); buf = ""; }
    else if (c === "}") { if (buf.trim() && at.length && at.length < 9) put(at.join(" "), buf); at.pop(); buf = ""; }
    else buf += c;
  }
  return out;
}
// A page's elements as they stand, {tag, t: what is in the tag, words: () what follows it}, and what is in its <style>s.
function tagsOf(html) {
  const tags = [], css = [], NAME = /<([a-zA-Z][\w-]*)/y;
  for (let i = 0; (i = html.indexOf("<", i)) >= 0;) {
    if (html.startsWith("<!--", i)) { const e = html.indexOf("-->", i + 4); if (e < 0) break; i = e + 3; continue; }
    NAME.lastIndex = i;
    const m = NAME.exec(html);
    if (!m) { i++; continue; }
    const from = NAME.lastIndex, tag = m[1].toLowerCase();
    let j = from, q = "";
    for (; j < html.length; j++) { const c = html[j]; if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === ">") break; }
    if (j >= html.length) break;
    i = j + 1;
    if (tag === "style" || tag === "script") {
      const end = new RegExp(`</${tag}`, "gi");
      end.lastIndex = i;
      const e = end.exec(html);
      if (tag === "style") css.push(html.slice(i, e?.index));
      if (!e) break;
      i = end.lastIndex;
      continue;
    }
    const a = i;
    tags.push({ tag, t: html.slice(from, j), words: () => { const e = html.indexOf("<", a); return html.slice(a, e < 0 ? undefined : e).replace(/\s+/g, " ").trim(); } });
  }
  return { tags, css: css.join("\n") };
}
const attrsOf = (t) => { const out = new Map(); for (const m of t.matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) if (!out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ""); return out; };
const decls = (style) => rulesOf(`x{${style}}`).get("x") || new Map();

// Everything in a page's or a stylesheet's look that a change made different, a line for each rule or element:
// [".btn: border-radius 999px → 10px, outline none → 2px solid", "a “Found them”: href Run.dc.html → Route.dc.html"].
// [] when there is nothing to say so. For whoever reads the change in words (list_changes); the page draws lookOf.
export function looksOf(was, now, { css = false, most = 10 } = {}) {
  if (was === now || was == null || now == null) return [];
  const short = (v) => (v == null ? "none" : v.length > 60 ? v.slice(0, 57) + "…" : v), lines = [];
  const diff = (name, a, b) => {
    const ks = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
    if (ks.length) lines.push(`${name}: ${ks.slice(0, 6).map((k) => `${k} ${short(a.get(k))} → ${short(b.get(k))}`).join(", ")}${ks.length > 6 ? ` and ${ks.length - 6} more` : ""}`);
  };
  const x = css ? { css: was } : tagsOf(was), y = css ? { css: now } : tagsOf(now), A = rulesOf(x.css), B = rulesOf(y.css);
  for (const sel of new Set([...A.keys(), ...B.keys()])) {
    if (!A.has(sel) || !B.has(sel)) lines.push(`${sel}: ${B.has(sel) ? "new" : "gone"}`);
    else diff(sel, A.get(sel), B.get(sel));
  }
  if (!css && x.tags.length === y.tags.length && x.tags.every((e, i) => e.tag === y.tags[i].tag)) y.tags.forEach((e, i) => {
    if (e.t === x.tags[i].t) return;
    const words = e.words(), name = `${e.tag}${words ? ` “${short(words).slice(0, 30)}”` : ""}`, a = attrsOf(x.tags[i].t), b = attrsOf(e.t);
    diff(name, decls(a.get("style") || ""), decls(b.get("style") || ""));
    for (const k of ["class", "href", "src"]) if ((a.get(k) || "") !== (b.get(k) || "")) lines.push(`${name}: ${k} ${short(a.get(k) || "none")} → ${short(b.get(k) || "none")}`);
  });
  return lines.length > most ? [...lines.slice(0, most), `and ${lines.length - most} more`] : lines;
}

// Where two versions of a file differ, out to whole declarations or attributes ("background:var(--a)" -> "...(--b)"):
// {before, after, at?}, each at most 160 characters; null when they don't. at: what they are on, the element's tag for
// a style="" ("header") or the rule's selector in a stylesheet ("a.cta"), so the page can say it in words.
export function lookOf(was, now) {
  if (was === now) return null;
  let s = 0, e = 0;
  while (s < was.length && s < now.length && was[s] === now[s]) s++;
  while (e < was.length - s && e < now.length - s && was[was.length - 1 - e] === now[now.length - 1 - e]) e++;
  const stop = /[;{}"'<>\n]/;
  while (s > 0 && !stop.test(was[s - 1])) s--;
  while (e > 0 && !stop.test(was[was.length - e])) e--;
  const cut = (x) => { x = x.trim(); return x.length > 160 ? x.slice(0, 157) + "…" : x; };
  const lt = was.lastIndexOf("<", s - 1), gt = was.lastIndexOf(">", s - 1), open = was.lastIndexOf("{", s - 1), shut = was.lastIndexOf("}", s - 1);
  let at = lt > gt ? /^<([a-zA-Z][\w-]*)/.exec(was.slice(lt))?.[1]?.toLowerCase() : null;
  if (!at && open > shut && open > gt) at = was.slice(Math.max(shut, gt, was.lastIndexOf(";", open)) + 1, open).trim().slice(-80) || null;
  return { before: cut(was.slice(s, was.length - e)), after: cut(now.slice(s, now.length - e)), ...(at ? { at } : {}) };
}

function listPlaces(type, files, out, index = null) {
  const rel = INDEX_OF[type], f = files[rel];
  const W = parse(f?.was), N = parse(f?.now);
  const words = (i) => i?.text ?? i?.title ?? i?.label ?? i?.name ?? null;
  const fields = (a, b) => (a && b ? [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])) : []);
  const say = (a, b, x) => { const w = words(x); const ks = fields(a, b).filter((k) => !["text", "title", "label", "name"].includes(k)); return [w, ks.length && x ? ks.map((k) => `${k}: ${clip(JSON.stringify((k === "page" && (N || W)?.pages?.find?.((p) => p.id === x[k])?.name) || (x[k] ?? null)), 60)}`).join(", ") : null].filter(Boolean).join("\n") || null; };
  if (type === "design") {
    const w = W || {}, n = N || {};
    // Only somewhere else: the page it went to by its name, "" for another spot on its page; null when more of it changed.
    const movedTo = (a, b) => { const ks = fields(a, b); return !ks.length || ks.some((k) => !["x", "y", "x2", "y2", "page"].includes(k)) ? null : ks.includes("page") ? n.pages?.find((p) => p.id === b.page)?.name ?? "" : ""; };
    // Only a board's file written: its name from the design as it is now, so a board is always called by its title.
    const cur = !f && index ? parse(index) : null;
    for (const k of units(w.boards, n.boards, Object.fromEntries(Object.keys(files).filter((r) => /\.dc\.html$/.test(r)).map((r) => [r.slice(8), 1])))) {
      const a = w.boards?.[k], b = n.boards?.[k], h = files[`project/${k}`];
      if (same(a, b) && !h) continue;
      const is = f ? what(a, b) : "changed";
      if (f && a == null && b == null) continue;
      const htmlWas = plainHtml(str(h?.was)), htmlNow = plainHtml(str(h?.now));
      // The same words but another look (a colour, a size): what in its file changed, so "what changed" can say.
      const look = h && h.was != null && h.now != null && htmlWas === htmlNow ? lookOf(str(h.was), str(h.now)) : null, looks = h ? looksOf(h.was == null ? null : str(h.was), h.now == null ? null : str(h.now)) : [];
      const moved = h ? null : movedTo(a, b);
      out.push({ key: `b:${k}`, board: k, page: (b || a)?.page ?? null, what: is, noun: "artboard", label: (b || a || cur?.boards?.[k])?.title || k.replace(/\.dc\.html$/, ""), before: h ? htmlWas : say(a, b, a), after: h ? htmlNow : say(a, b, b), ...(look ? { look } : {}), ...(looks.length ? { looks } : {}), ...(moved != null ? { moved } : {}) });
    }
    for (const k of units(w.notes, n.notes)) {
      const a = w.notes?.[k], b = n.notes?.[k];
      if (same(a, b)) continue;
      out.push({ key: `n:${k}`, note: k, page: (b || a).page ?? null, what: what(a, b), noun: "note", label: clip(words(b || a), 60) || noteName(b || a), before: say(a, b, a), after: say(a, b, b), ...(movedTo(a, b) != null ? { moved: movedTo(a, b) } : {}) });
    }
  } else if (type === "whiteboard") {
    const w = normalizeBoard(W), n = normalizeBoard(N);
    for (const k of units(w.items, n.items)) {
      const a = w.items[k], b = n.items[k];
      if (same(a, b)) continue;
      out.push({ key: `i:${k}`, item: k, page: (b || a).page ?? null, what: what(a, b), noun: "item", label: clip(words(b || a), 60) || itemName(b || a), before: say(a, b, a), after: say(a, b, b) });
    }
  } else {
    const w = f ? normalizeDeck(W) : null, n = f ? normalizeDeck(N) : null;
    const ids = new Map();
    for (const s of [...(w?.slides || []), ...(n?.slides || [])]) ids.set(s.file, s.id);
    // A slide written on its own: numbered by the deck as it is now.
    const cur = !f && index ? normalizeDeck(parse(index) || {}) : null;
    for (const r of Object.keys(files)) if (/^project\/[^/]+\.html$/.test(r) && !ids.has(r.slice(8))) ids.set(r.slice(8), cur?.slides.find((s) => s.file === r.slice(8))?.id ?? null);
    for (const [file, sid] of ids) {
      const a = w?.slides.find((s) => s.file === file), b = n?.slides.find((s) => s.file === file), h = files[`project/${file}`];
      if (same(a, b) && !h) continue;
      const i = (b ? n : w || cur)?.slides.findIndex((s) => s.file === file) ?? -1;
      const notes = (s) => (s && a && b && a.notes !== b.notes ? `Notes: ${s.notes}` : null);
      out.push({ key: `s:${file}`, slide: sid, file, what: w && n && sid ? what(a, b) : what(h?.was, h?.now), noun: "slide", label: i >= 0 ? `Slide ${i + 1}` : file, before: [plainHtml(str(h?.was)), notes(a)].filter(Boolean).join("\n") || null, after: [plainHtml(str(h?.now)), notes(b)].filter(Boolean).join("\n") || null });
    }
    if (w && n && !same(w.slides.map((s) => s.id).filter((x) => n.slides.some((s) => s.id === x)), n.slides.map((s) => s.id).filter((x) => w.slides.some((s) => s.id === x)))) out.push({ key: "order", what: "changed", noun: "order", label: "The order of the slides", before: null, after: null });
  }
  if (W && N) {
    const a = W.pages || [], b = N.pages || [];
    for (const p of b) if (!a.some((q) => q.id === p.id)) out.push({ key: `p:${p.id}`, page: p.id, what: "added", noun: "page", label: p.name, before: null, after: p.name });
    for (const p of a) if (!b.some((q) => q.id === p.id)) out.push({ key: `p:${p.id}`, what: "removed", noun: "page", label: p.name, before: p.name, after: null });
  }
}

export function placesOf(type, files, index = null) {
  const out = [];
  if (type === "doc") docPlaces(files, out);
  else if (type === "motion") motionPlaces(files, out);
  else if (INDEX_OF[type]) listPlaces(type, files, out, index);
  for (const [rel, f] of Object.entries(files)) {
    if (type === "doc" && /^doc\//.test(rel)) continue;
    if (rel === INDEX_OF[type]) {
      if (type !== "doc") continue;
      const W = parse(f.was) || {}, N = parse(f.now) || {};
      const a = W.tabs || [], b = N.tabs || [];
      for (const t of b) if (!a.some((x) => x.id === t.id)) out.push({ key: `t:${t.id}`, tab: t.id, what: "added", noun: "tab", label: t.title, before: null, after: t.title });
      for (const t of a) if (!b.some((x) => x.id === t.id)) out.push({ key: `t:${t.id}`, what: "removed", noun: "tab", label: t.title, before: t.title, after: null });
      for (const t of b) { const o = a.find((x) => x.id === t.id); if (o && o.title !== t.title) out.push({ key: `t:${t.id}`, tab: t.id, what: "renamed", noun: "tab", label: t.title, before: o.title, after: t.title }); }
      if (!!W.wide !== !!N.wide) out.push({ key: "wide", what: "changed", noun: "page width", label: "The page's width", before: W.wide ? "wide" : "normal", after: N.wide ? "wide" : "normal" });
      if (!same(W.fonts, N.fonts)) out.push({ key: "fonts", what: "changed", noun: "font", label: "The fonts", before: JSON.stringify(W.fonts ?? null), after: JSON.stringify(N.fonts ?? null) });
      continue;
    }
    if ((type === "design" || type === "slides") && /^project\/[^/]+\.html$/.test(rel)) continue;
    const data = /^project\/datasets\/(.+)\.json$/.exec(rel)?.[1];
    const t = (b) => (b == null || !isText(b) ? null : cut(type === "design-system" && rel === "project/README.md" ? authorPart(str(b)) : str(b)));
    const name = fileName(rel), looks = rel.endsWith(".css") && isText(f.was) && isText(f.now) ? looksOf(f.was == null ? null : str(f.was), f.now == null ? null : str(f.now), { css: true }) : [];
    out.push({ key: `f:${rel}`, path: rel, ...(data ? { source: data } : {}), what: what(f.was, f.now), noun: data ? "dataset" : type === "data" && rel.startsWith("project/rows/") ? "row" : "file", label: name[0].toUpperCase() + name.slice(1), before: t(f.was), after: t(f.now), ...(looks.length ? { looks } : {}) });
  }
  return out;
}


// What moved along with a chosen place in the same change (a design's group, the items of a whiteboard section), by the
// same amount and with nothing else of it changed: one move, so the Undo of that place takes it back too, as the page's
// own Undo takes a drag back whole. steps: the change's files ({rel: {was, now}}) in order; keys: the chosen places.
// -> the keys to take along
export function movedAlong(type, steps, keys) {
  const rel = INDEX_OF[type];
  if ((type !== "design" && type !== "whiteboard") || !rel) return [];
  const touched = steps.filter((f) => f[rel]);
  if (!touched.length) return [];
  const read = (b) => (type === "whiteboard" ? normalizeBoard(parse(b)) : parse(b) || {});
  const W = read(touched[0][rel].was), N = read(touched.at(-1)[rel].now);
  const maps = type === "design" ? { b: "boards", n: "notes" } : { i: "items" };
  const at = (o, k) => o?.[maps[k[0]]]?.[k.slice(2)];
  const POS = new Set(["x", "y", "x2", "y2", "page"]);
  const out = new Set();
  for (const k of keys) {
    const a = at(W, k), b = at(N, k);
    if (!a || !b || !Number.isFinite(b.x - a.x)) continue;
    const dx = b.x - a.x, dy = b.y - a.y, page = b.page ?? null;
    if (!dx && !dy && (a.page ?? null) === page) continue;
    const mine = (x) => (a.group != null && x.group === a.group) || (type === "whiteboard" && x.parent === k.slice(2));
    for (const [p, m] of Object.entries(maps)) for (const [id, y] of Object.entries(N[m] || {})) {
      const key = `${p}:${id}`, x = W[m]?.[id];
      if (keys.has(key) || !x || !mine(y) || !mine(x)) continue;
      const only = [...new Set([...Object.keys(x), ...Object.keys(y)])].every((f) => POS.has(f) || same(x[f], y[f]));
      if (only && y.x - x.x === dx && y.y - x.y === dy && (y.page ?? null) === page) out.add(key);
    }
  }
  return [...out];
}
