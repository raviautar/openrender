// OpenRender: one change to an artifact's files, taken back file by file and thing by thing (an artboard, a note, a
// slide, a tab, a field), with everything done since kept. lib/take-back.mjs has the rules; this says what each type's
// files hold and what belongs together: an artboard is its place in canvas.json and its own file, a slide its line in
// deck.json and its file, a tab its line in doc.json and its Markdown.
//
//   stepBack(type, files, disk, ask, notes)   files: {rel: {was, now}} as Buffers, null where there was no file.
//                                             disk: {get(rel) -> Buffer | null, set(rel, Buffer | null)}, changed in place
//   placesOf(type, files)                     what the change touched: [{key, what, noun, label, before?, after?, ...where}]

import { takeLines, takeDoc, takeValue, takeList, takeOrder, same } from "./take-back.mjs";
import { parseDoc, serializeDoc, plainOf } from "../viewer/doc-md.js";
import { diffBlocks } from "../viewer/doc-edits.js";
import { normalize as normalizeBoard } from "../viewer/board-ops.js";
import { normalizeDeck } from "../viewer/deck-ops.js";
import { authorPart } from "../viewer/ds-compile.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (b) => (b == null ? null : b.toString("utf8"));
const eq = (a, b) => (a == null || b == null ? a == null && b == null : Buffer.compare(a, b) === 0);
const parse = (b) => { if (b == null) return null; try { const j = JSON.parse(str(b)); return isObj(j) ? j : null; } catch { return null; } };
const text = (j) => Buffer.from(JSON.stringify(j, null, 2) + "\n");
const isText = (b) => b == null || (!b.includes(0) && Buffer.from(str(b), "utf8").equals(b));
const clip = (s, n = 60) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// The files a change is made of. The rest OpenRender keeps itself, or anyone can go back on in its own place: comments,
// suggestions, the timer, what a dashboard reported, drafts, uploads (named by their bytes).
const NOT_OURS = /^(artifact\.json|comments\.json|timer\.json|source\.json|doc\/suggestions\.json)$|^project\/(report|blobs|drafts)\/|(^|\/)\./;
export const tracked = (rel) => !NOT_OURS.test(rel);

const CANVAS = "project/canvas.json", DECK = "project/deck.json", BOARD = "whiteboard.json", DOC = "doc.json";
export const INDEX_OF = { design: CANVAS, slides: DECK, whiteboard: BOARD, doc: DOC };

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
  if (eq(was, now) || eq(cur, was)) return cur;
  if (eq(cur, now)) return was;
  const gone = { was: was && isText(was) ? str(was) : null, now: now && isText(now) ? str(now) : null, cur: cur && isText(cur) ? str(cur) : null };
  if (cur == null) return was == null ? null : ask({ ...at, ...gone, gone: true }) === "undo" ? was : null;
  if (now == null) return cur;                                                   // put back by someone already
  if (was == null || ![was, now, cur].every(isText)) return ask({ ...at, ...gone }) === "undo" ? was : cur;
  const [c, w, n] = [str(cur), str(was), str(now)];
  const ext = /\.([a-z0-9]+)$/i.exec(rel)?.[1].toLowerCase() || "";
  if (ext === "json") {
    const [jc, jw, jn] = [parse(cur), parse(was), parse(now)];
    if (jc && jw && jn) { const v = takeValue(jc, jw, jn, ask, at, { skip: QUIET }); return same(v, jc) ? cur : text(v); }
  }
  if (type === "doc" && ext === "md") return Buffer.from(takeDoc(c, w, n, ask, at));
  const html = ext === "html" || ext === "svg";
  const words = ext === "md" || (html && (type === "design" || type === "slides"));
  return Buffer.from(takeLines(c, w, n, ask, at, { words, html }));
}

// ---------- things with a line in an index and a file of their own

// cur, was, now: the line in the index (undefined when it isn't there). Returns the line that stays, or null.
function linked({ type, cur, was, now, rel, files, disk, ask, at, notes, skip = [] }) {
  const f = files[rel];
  const here = disk.get(rel);
  if (was == null && now == null) return cur ?? null;
  if (was == null) {                                                             // the change made it
    if (cur == null) return null;
    const touched = !same(strip(cur, skip), strip(now, skip)) || (f && !eq(here, f.now));
    if (touched && ask({ ...at, was: null, now: [now, f ? str(f.now) : null], cur: [cur, str(here)] }) !== "undo") return cur;
    disk.set(rel, null);
    return null;
  }
  if (now == null) {                                                             // the change took it out
    if (cur != null) return cur;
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
const noteName = (n) => { const t = clip(n?.text, 40); return t ? `the note “${t}”` : { arrow: "an arrow", line: "a line", rect: "a rectangle", oval: "an ellipse", pen: "a drawing" }[n?.kind] || "a note"; };
const itemName = (i) => { const t = clip(i?.text || i?.title || i?.label, 40); const k = { sticky: "sticky", text: "text", shape: "shape", section: "section", connector: "arrow", stroke: "drawing", sticker: "sticker", image: "picture", video: "video", table: "table", pagecard: "page card" }[i?.kind] || "item"; return t ? `the ${k} “${t}”` : `${/^[aeiou]/.test(k) ? "an" : "a"} ${k}`; };
const slideName = (s, i) => `slide ${i + 1}`;

// A page the change made stays while something somebody else made is on it.
function pagesBack(cur, was, now, held, ask, notes) {
  return takeList(cur, was, now, (c, w, n) => {
    const at = { where: `page:${(c || w || n).id}`, label: `the page “${clip((c || w || n).name, 40)}”` };
    if (w == null && c != null && held(c.id)) { notes.push(`The page “${clip(c.name, 40)}” stays: there are things on it made since`); return c; }
    if (w == null && c != null && !same(c, n)) return ask({ ...at, was: null, now: n, cur: c }) === "undo" ? null : c;
    if (c == null) return w == null || n == null ? w ?? null : null;
    return takeValue(c, w, n, ask, at);
  });
}

const units = (...maps) => [...new Set(maps.flatMap((m) => Object.keys(m || {})))];

// A file the change wrote in whose artboard or slide was removed since: it stays removed, and that is said.
function gone(files, re, there, notes) {
  for (const rel of Object.keys(files)) if (re.test(rel) && !there(rel.slice(8))) notes.push(`${rel.slice(8)} was removed since, so it stays removed`);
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
    if (b != null) out.boards[k] = b;
  }
  for (const k of units(C.notes, W.notes)) {
    const c = C.notes?.[k], w = W.notes?.[k], n = N.notes?.[k];
    const at = { where: `note:${k}`, label: noteName(c || w) };
    const v = takeValue(c, w, n, ask, at);
    if (v != null) out.notes[k] = v;
  }
  gone(files, /^project\/[^/]+\.dc\.html$/, (k) => C.boards?.[k] || W.boards?.[k], notes);
  const first = C.pages?.[0]?.id;
  const pageOf = (x) => x.page ?? first;
  const held = (pid) => [...Object.values(out.boards), ...Object.values(out.notes)].some((x) => pageOf(x) === pid);
  out.pages = pagesBack(C.pages || [], W.pages || [], N.pages || [], held, ask, notes);
  if (!out.pages.length) out.pages = C.pages || [];
  for (const x of [...Object.values(out.boards), ...Object.values(out.notes)]) if (x.page != null && !out.pages.some((p) => p.id === x.page)) x.page = out.pages[0]?.id;
  out.order = takeOrder(C.order, W.order, N.order, (k) => out.boards[k]);
  out.noteOrder = takeOrder(C.noteOrder, W.noteOrder, N.noteOrder, (k) => out.notes[k]);
  rest(out, C, W, N, ["boards", "notes", "pages", "order", "noteOrder"], ask, { where: "design", label: "the design's settings" });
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
    return linked({ type: "slides", cur: c, was: w, now: n, rel: `project/${s.file}`, files, disk, ask, at: at(s), notes });
  }, () => ask({ where: "slides", label: "the order of the slides", was: W.slides.map((s) => s.id), now: N.slides.map((s) => s.id), cur: C.slides.map((s) => s.id) }));
  gone(files, /^project\/[^/]+\.html$/, (k) => [...C.slides, ...W.slides].some((s) => s.file === k), notes);
  const used = new Set(out.slides.map((s) => s.section).filter(Boolean));
  out.sections = takeList(C.sections, W.sections, N.sections, (c, w, n) => {
    if (c == null) return w == null || n == null ? w ?? null : null;
    if (w == null) return used.has(c.id) ? c : null;
    return takeValue(c, w, n, ask, { where: `section:${c.id}`, label: `the section “${clip(c.name, 40)}”` });
  });
  for (const s of out.slides) if (s.section && !out.sections.some((x) => x.id === s.section)) delete s.section;
  rest(out, C, W, N, ["slides", "sections"], ask, { where: "deck", label: "the deck's size or background" });
  if (!same(out, C)) disk.set(DECK, text(out));
  return true;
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
  rest(out, C, W, N, ["tabs", "v", "title"], ask, { where: "doc", label: "the fonts" });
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
    const v = takeValue(c, w, n, ask, { where: `item:${k}`, label: itemName(c || w) });
    if (v != null) out.items[k] = { ...v };
  }
  out.pages = pagesBack(C.pages, W.pages, N.pages, (pid) => Object.values(out.items).some((x) => (x.page ?? firstOf(C)) === pid) || C.pages.some((p) => p.parent === pid && !N.pages.some((q) => q.id === p.id)), ask, notes);
  if (!out.pages.length) out.pages = C.pages;
  // What hung on something that is gone now stays where it was: an arrow keeps a free end, an item its place.
  const last = (k) => C.items[k] || N.items[k] || W.items[k];
  let freed = 0;
  for (const it of Object.values(out.items)) {
    if (it.parent != null && out.items[it.parent]?.kind !== "section") delete it.parent;
    if (it.page != null && !out.pages.some((p) => p.id === it.page)) it.page = out.pages[0].id;
    if (it.kind !== "connector") continue;
    for (const end of ["from", "to"]) {
      const e = it[end];
      if (!e?.item || out.items[e.item]) continue;
      const t = last(e.item) || {};
      const [x, y, w, h] = [t.x || 0, t.y || 0, t.w || t.size || 0, t.h || t.size || 0];
      it[end] = { x: x + (e.side === "left" ? 0 : e.side === "right" ? w : w / 2), y: y + (e.side === "top" ? 0 : e.side === "bottom" ? h : h / 2) };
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

// A code render's kind names its file: when the change made it another kind, the two go back together or not at all.
function codeBack(files, disk, ask) {
  const rel = "project/code.json", f = files[rel];
  const W = parse(f?.was), N = parse(f?.now);
  if (!W || !N || W.file === N.file) return false;
  const now = files[`project/${N.file}`], here = disk.get(`project/${N.file}`);
  if (now && !eq(here, now.now) && ask({ where: "code", label: "the code", was: str(files[`project/${W.file}`]?.was), now: str(now.now), cur: str(here) }) !== "undo") return true;
  for (const [r, x] of Object.entries(files)) disk.set(r, x.was);
  return true;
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
  const back = { design: designBack, slides: slidesBack, doc: docBack, whiteboard: boardBack }[type];
  if (back && !back(files, disk, ask, notes)) throw Object.assign(new Error(`${INDEX_OF[type]} can't be read right now`), { status: 409 });
  if (type === "code" && codeBack(files, disk, ask)) return;
  const mine = (rel) => rel === INDEX_OF[type] || (type === "design" && /^project\/[^/]+\.dc\.html$/.test(rel)) || (type === "slides" && /^project\/[^/]+\.html$/.test(rel)) || (type === "doc" && /^doc\/[^/]+\.md$/.test(rel));
  for (const [rel, f] of Object.entries(files)) {
    if (back && mine(rel)) continue;
    // A picture that was added is named by nothing once the rest is back; it stays, as after a restore.
    if (f.was == null && /^assets\//.test(rel)) continue;
    disk.set(rel, mergeFile(type, rel, disk.get(rel), f.was, f.now, ask, { where: rel, label: fileName(rel) }));
  }
}

// ---------- what a change touched, for the page, the card and the list of changes

const what = (w, n) => (w == null ? "added" : n == null ? "removed" : "changed");
const LONG = 6000;
const cut = (s) => (s == null ? null : s.length > LONG ? s.slice(0, LONG) + "…" : s);
const plainHtml = (h) => (h == null ? null : cut(h.replace(/<(script|style|helmet|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()));

function docPlaces(files, out) {
  for (const [rel, f] of Object.entries(files)) {
    const m = /^doc\/([^/]+)\.md$/.exec(rel);
    if (!m) continue;
    const tab = m[1];
    const B = parseDoc(str(f.was) || ""), A = parseDoc(str(f.now) || "");
    const d = diffBlocks(B, A);
    const at = new Map(A.map((b, i) => [b, i]));
    let head = null;
    const one = (b) => serializeDoc([{ ...b, indent: 0, raw: null }]).trim();
    const label = (b) => clip(plainOf(b) || (b.type === "pending" ? `Still to come: ${b.intent}` : ""), 80) || { divider: "a line", image: "a picture", toc: "the table of contents" }[b.type] || "an empty line";
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      if (x.op !== "del" && /^h[123]$/.test(x.block.type)) head = clip(plainOf(x.block), 60);
      if (x.op === "same") continue;
      // Blocks taken out and put in at one place: one for one, changed.
      let j = i;
      while (j < d.length && d[j].op === "del") j++;
      let k = j;
      while (k < d.length && d[k].op === "add") k++;
      const dels = d.slice(i, j).map((y) => y.block), adds = d.slice(j, k).map((y) => y.block);
      for (let n = 0; n < Math.max(dels.length, adds.length); n++) {
        const b = dels[n], a = adds[n];
        if (a && /^h[123]$/.test(a.type)) head = clip(plainOf(a), 60);
        if ((a && a.type === "p" && !plainOf(a)) && !b) continue;
        out.push({ key: `${tab}:${label(a || b)}`, tab, what: what(b, a), noun: "paragraph", label: label(a || b), section: head, ...(a ? { block: at.get(a), words: clip(plainOf(a), 200) } : {}), before: b ? cut(one(b)) : null, after: a ? cut(one(a)) : null });
      }
      i = k - 1;
    }
  }
}

function listPlaces(type, files, out) {
  const rel = INDEX_OF[type], f = files[rel];
  const W = parse(f?.was), N = parse(f?.now);
  const words = (i) => i?.text ?? i?.title ?? i?.label ?? i?.name ?? null;
  const fields = (a, b) => (a && b ? [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])) : []);
  const say = (a, b, x) => { const w = words(x); const ks = fields(a, b).filter((k) => !["text", "title", "label", "name"].includes(k)); return [w, ks.length && x ? ks.map((k) => `${k}: ${clip(JSON.stringify(x[k] ?? null), 60)}`).join(", ") : null].filter(Boolean).join("\n") || null; };
  if (type === "design") {
    const w = W || {}, n = N || {};
    for (const k of units(w.boards, n.boards, Object.fromEntries(Object.keys(files).filter((r) => /\.dc\.html$/.test(r)).map((r) => [r.slice(8), 1])))) {
      const a = w.boards?.[k], b = n.boards?.[k], h = files[`project/${k}`];
      if (same(a, b) && !h) continue;
      const is = f ? what(a, b) : "changed";
      if (f && a == null && b == null) continue;
      const htmlWas = plainHtml(str(h?.was)), htmlNow = plainHtml(str(h?.now));
      out.push({ key: `b:${k}`, board: k, page: (b || a)?.page ?? null, what: is, noun: "artboard", label: (b || a)?.title || k.replace(/\.dc\.html$/, ""), before: h ? htmlWas : say(a, b, a), after: h ? htmlNow : say(a, b, b) });
    }
    for (const k of units(w.notes, n.notes)) {
      const a = w.notes?.[k], b = n.notes?.[k];
      if (same(a, b)) continue;
      out.push({ key: `n:${k}`, note: k, page: (b || a).page ?? null, what: what(a, b), noun: "note", label: clip(words(b || a), 60) || "a note", before: say(a, b, a), after: say(a, b, b) });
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
    for (const r of Object.keys(files)) if (/^project\/[^/]+\.html$/.test(r) && !ids.has(r.slice(8))) ids.set(r.slice(8), null);
    for (const [file, sid] of ids) {
      const a = w?.slides.find((s) => s.file === file), b = n?.slides.find((s) => s.file === file), h = files[`project/${file}`];
      if (same(a, b) && !h) continue;
      const i = (b ? n : w)?.slides.findIndex((s) => s.file === file) ?? -1;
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

export function placesOf(type, files) {
  const out = [];
  if (type === "doc") docPlaces(files, out);
  else if (INDEX_OF[type]) listPlaces(type, files, out);
  for (const [rel, f] of Object.entries(files)) {
    if (type === "doc" && /^doc\//.test(rel)) continue;
    if (rel === INDEX_OF[type]) {
      if (type !== "doc") continue;
      const W = parse(f.was) || {}, N = parse(f.now) || {};
      const a = W.tabs || [], b = N.tabs || [];
      for (const t of b) if (!a.some((x) => x.id === t.id)) out.push({ key: `t:${t.id}`, tab: t.id, what: "added", noun: "tab", label: t.title, before: null, after: t.title });
      for (const t of a) if (!b.some((x) => x.id === t.id)) out.push({ key: `t:${t.id}`, what: "removed", noun: "tab", label: t.title, before: t.title, after: null });
      if (!same(W.fonts, N.fonts)) out.push({ key: "fonts", what: "changed", noun: "font", label: "The fonts", before: JSON.stringify(W.fonts ?? null), after: JSON.stringify(N.fonts ?? null) });
      continue;
    }
    if ((type === "design" || type === "slides") && /^project\/[^/]+\.html$/.test(rel)) continue;
    const data = /^project\/datasets\/(.+)\.json$/.exec(rel)?.[1];
    const t = (b) => (b == null || !isText(b) ? null : cut(type === "design-system" && rel === "project/README.md" ? authorPart(str(b)) : str(b)));
    const name = fileName(rel);
    out.push({ key: `f:${rel}`, path: rel, ...(data ? { source: data } : {}), what: what(f.was, f.now), noun: data ? "dataset" : type === "data" && rel.startsWith("project/rows/") ? "row" : "file", label: name[0].toUpperCase() + name.slice(1), before: t(f.was), after: t(f.now) });
  }
  return out;
}

