// OpenRender docs on the server: tabs of Markdown, versions, suggestions and exports. No dependencies.
//
//   <artifact>/doc.json                 {v: 1, title, tabs: [{id, title}], fonts?: {headings, body}, wide?: true}
//   <artifact>/doc/<tab>.md             a tab's Markdown (viewer/doc-md.js says what it may hold)
//   <artifact>/doc/suggestions.json     {v: 1, items: [suggestion], withdrawn?}  (viewer/doc-edits.js), never in the
//                                       Markdown. Those of a deleted tab stay here, shown nowhere: they are back with it.
//                                       withdrawn: the last ones an agent took back, so it can bring one back
//   <artifact>/doc/.history/index.json  the versions, oldest first: [{id, at, startedAt, author, restoredFrom?}]
//   <artifact>/doc/.history/<v>.json    a version: {tabs, md: {tab: Markdown}}
//   <artifact>/assets/                  images and videos
//
// A write may carry base, the hash of the Markdown it was made from: when the tab changed since, it is refused with
// 409 and the latest {markdown, hash}, and the writer merges (the page does it block by block). Every write makes
// a version or extends the last one when that one began less than a minute before, by anyone. A write
// that may take words away (an agent's, unless it only adds; one over the whole tab that doesn't say what it read) never
// extends a version the person is in, so their words as they were stay in the history.

import fs, { exportsDir } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { alone, marked, thin, within } from "./version-mark.mjs";
import { spawn } from "node:child_process";
import { StoreError, staysIn } from "./store.mjs";
import { sweep, launchArgs, WROTE_FILE, logBrowserFailure, endedHow } from "./thumbs.mjs";
import { capture as cdpCapture, cdpWanted, launchEnv } from "./cdp.mjs";
import { docx } from "./docx.mjs";
import { readDocx } from "./docx-in.mjs";
import { exportLook } from "./doc-look.mjs";
import { openArtPictures } from "./doc-art-export.mjs";
import { sentPictures, undrawnDiagrams } from "./doc-sent.mjs";
import { imageSize } from "./pptx.mjs";
import { plainText, outwardLinks, plainMarkdown, leftOfMarkdown, markdownTabs, apartNotes } from "../viewer/doc-text.js";
import { isArt, readArt, artProblem, artName, diagramError, smallPrint, paperOf } from "../viewer/doc-art.js";
import { headings, plainOf, parseDoc, serializeDoc, hashText, docPage, readText, wordCount, blockKey } from "../viewer/doc-md.js";
import { shapeTablePart, shapeWas, withPlace } from "../viewer/doc-table-edits.js";
import { applyEdits, EditError, ofTable, suggestionsForEdits, acceptInto, placeOf, overWords, lostLine, anchorIn, sectionOf, describeSuggestion, diffBlocks, locate, locateSpan, plainsOf } from "../viewer/doc-edits.js";
import { pendingIn, withoutPending } from "../viewer/doc-pending.js";
import { TAB_RE } from "./doc-files.mjs";
import { linesTo, knowLines, carryLines, settleLines } from "./doc-lines.mjs";
import { dict } from "../viewer/own.js";
import { pairBlocks, counted } from "../viewer/doc-compare.js";
import { putBackPlan, kindSaid } from "../viewer/doc-put-back.js";
import { TEXT_TYPES } from "../viewer/doc-md.js";
import { cloneBlock } from "../viewer/doc-merge.js";
import { writeAtomic, writeAll, removeFile, asOne, whenDone, readIf, readToChange, readVersionIndex } from "./atomic.mjs";
import { contentHash, sameBase } from "./base.mjs";
import { mathml, problems as mathProblems } from "../viewer/doc-math.js";
import { firstVersion, needsFirst } from "./versions.mjs";
import { readMarkdown } from "./doc-in.mjs";

export { TAB_RE };
const VERSION_MS = 60 * 1000;
const MAX_VERSIONS = 500;
const SAID = 100;              // the newest versions say what they changed
const SAID_MS = 300;           // the time one look at the list may spend working that out
const MAX_SAVED = 200;         // a tab's texts (hashes) remembered per version
const MAX_WITHDRAWN = 50;
const ONLY_PERSON = "the user accepts or rejects a suggestion, on its card in the doc. You can reply to it, and change or withdraw one of your own (answer_suggestion)";
const MAX_MD = 5 << 20;
const MANY_LINES = 50000;      // a version pair past this many lines is counted line by line (docChanges)

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 8) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();

const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };

class Conflict extends StoreError {
  constructor(data) { super(409, "the tab changed since it was read, so nothing was written; read it again and make your change on top"); this.data = data; }
}
export { Conflict };

// What a version of a doc changed against the one before it, in a few words: "2 lines changed · 1 line added, in Notes".
// a, b: {tabs, md}; a null before the first. "" when its words are the same (fonts, the page's width).
export function docChanges(a, b) {
  if (!a) return "First version";
  const parts = [], say = (n, what) => { if (n) parts.push(`${n} line${n === 1 ? "" : "s"} ${what}`); };
  const was = new Map(a.tabs.map((t) => [t.id, t])), is = new Map(b.tabs.map((t) => [t.id, t]));
  for (const t of b.tabs) { const o = was.get(t.id); if (!o) parts.push(`tab “${t.title}” added`); else if (o.title !== t.title) parts.push(`tab “${o.title}” renamed “${t.title}”`); }
  for (const t of a.tabs) if (!is.has(t.id)) parts.push(`tab “${t.title}” removed`);
  let changed = 0, added = 0, removed = 0;
  // A table or a picture that came or went is named as one ("a table removed"), not counted as a line: it is what
  // somebody looks for in the list when one is missing.
  const whole = { add: { table: 0, image: 0 }, del: { table: 0, image: 0 } };
  const text = (v, t) => dict(v.md || {})[t.id] ?? "", both = b.tabs.filter((t) => was.has(t.id) && text(a, t) !== text(b, t) && text(a, t).length + text(b, t).length < 2 << 20);
  // (counted as the compare bar counts them, doc-side.js: a line that came back with some of its words changed is one)
  const textOf = (x) => (Array.isArray(x.inl) && TEXT_TYPES.includes(x.type) && !isArt(x) ? readText(x.inl) : null);
  for (const t of both) {
    // A tab of very many lines (a list of 290,000 words took 2 s a look, holding the instance): its lines counted as a
    // plain list, what is new and what went, without reading it as a doc or pairing what changed.
    const x = text(a, t), y = text(b, t), lines = (s) => s.split("\n").filter((l) => l.trim());
    if (x.length + y.length > 2e5 && lines(x).length + lines(y).length > MANY_LINES) {
      const left = new Map();
      for (const l of lines(x)) left.set(l, (left.get(l) || 0) + 1);
      for (const l of lines(y)) { const k = left.get(l); if (k) left.set(l, k - 1); else added++; }
      for (const k of left.values()) removed += k;
      continue;
    }
    const ops = pairBlocks(diffBlocks(parseDoc(x), parseDoc(y)), textOf), n = counted(ops);
    const here = { add: { table: 0, image: 0 }, del: { table: 0, image: 0 } };
    for (const o of ops) if ((o.op === "add" || o.op === "del") && o.block && o.block.type in here[o.op]) { here[o.op][o.block.type]++; if (o.op === "add") n.added--; else n.removed--; }
    // one went and one came in the same tab: that one changed (a cell, a caption)
    for (const k of ["table", "image"]) { const both = Math.min(here.add[k], here.del[k]); n.changed += both; whole.add[k] += here.add[k] - both; whole.del[k] += here.del[k] - both; }
    changed += n.changed; added += n.added; removed += n.removed;
  }
  const things = (k, one, many) => (k === 1 ? `a ${one}` : `${k} ${many}`);
  for (const [op, word] of [["del", "removed"], ["add", "added"]]) {
    if (whole[op].table) parts.push(`${things(whole[op].table, "table", "tables")} ${word}`);
    if (whole[op].image) parts.push(`${things(whole[op].image, "picture", "pictures")} ${word}`);
  }
  say(changed, "changed"); say(added, "added"); say(removed, "removed");
  return parts.slice(0, 3).join(" · ") + (parts.length > 3 ? ` and ${parts.length - 3} more` : "") + (both.length === 1 && b.tabs.length > 1 && changed + added + removed + Object.values(whole).reduce((k, o) => k + o.table + o.image, 0) ? `, in ${both[0].title}` : "");
}

// How many pages a PDF that Chrome printed has: the count its page tree says (the root's is the largest), or null.
export function pdfPages(buf) {
  let n = 0;
  for (const [d] of buf.toString("latin1").matchAll(/<<[^<>]*\/Type\s*\/Pages\b[^<>]*>>/g)) n = Math.max(n, Number(/\/Count\s+(\d+)/.exec(d)?.[1]) || 0);
  return n || null;
}

// The page each heading of a PDF Chrome printed is on: its links' targets (/Dests: name -> [page object ...]) by the
// page's place in the page tree. {slug: page number from 1}.
export function pdfHeadingPages(buf) {
  const src = buf.toString("latin1"), obj = (n) => new RegExp(`(?:^|\\n)${n} 0 obj\\s*([^]*?)\\nendobj`).exec(src)?.[1] || "";
  const dests = /\/Dests\s+(\d+) 0 R/.exec(src)?.[1], root = /\/Type\s*\/Catalog[^]*?\/Pages\s+(\d+) 0 R/.exec(src)?.[1];
  if (!dests || !root) return {};
  const order = [], walk = (n, depth = 0) => { const d = obj(n); if (depth > 30) return; if (/\/Type\s*\/Pages\b/.test(d)) for (const k of (/\/Kids\s*\[([^\]]*)\]/.exec(d)?.[1] || "").matchAll(/(\d+) 0 R/g)) walk(k[1], depth + 1); else order.push(n); };
  walk(root);
  const out = {};
  for (const m of obj(dests).matchAll(/\/([^\s\[\/]+)\s*\[\s*(\d+) 0 R/g)) { const k = order.indexOf(m[2]); if (k >= 0) out[decodeURIComponent(m[1].replace(/#([0-9A-Fa-f]{2})/g, "%$1"))] = k + 1; }
  return out;
}

// threads(id): the render's comments (lib/comments.mjs), for the Word file's own.
export function openDocs({ store, emit = () => {}, user = "You", browser = null, origin = () => "", site = () => "", hold = async () => [], threads = () => [], docLook = () => null }) {
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };

  function folder(id) {
    const a = store.get(id);
    if (a.type !== "doc") throw new StoreError(400, `${id} is a ${a.type}; this works on docs`);
    return { a, dir: store.rootOf(id) };
  }
  function writable(id) {
    const r = folder(id);
    if (r.a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    try { keepFirst(id, r); } catch (e) { console.error(e); }      // never stops the change
    return r;
  }

  // Tabs deleted lately (removeTab): [{id, title, index, by, at}]
  const goneOf = (v) => (Array.isArray(v) ? v.filter((g) => g && TAB_RE.test(String(g.id))).slice(-5).map((g) => ({ id: String(g.id), title: String(g.title || g.id).slice(0, 200), index: Number.isInteger(g.index) ? g.index : 0, by: { name: String(g.by?.name || "Someone").slice(0, 60), kind: g.by?.kind === "agent" ? "agent" : "person" }, at: String(g.at || "") })) : []);
  function readMeta(id) {
    const { a, dir } = folder(id);
    const m = readJson(path.join(dir, "doc.json"), null) || {};
    let tabs = Array.isArray(m.tabs) ? m.tabs.filter((t) => t && TAB_RE.test(String(t.id))).map((t) => ({ id: String(t.id), title: String(t.title || t.id) })) : [];
    // Tab files nobody listed (an agent wrote doc/notes.md): they show too.
    try {
      for (const f of fs.readdirSync(path.join(dir, "doc"))) {
        const tid = f.replace(/\.md$/, "");
        if (f.endsWith(".md") && TAB_RE.test(tid) && !tabs.some((t) => t.id === tid)) tabs.push({ id: tid, title: tid });
      }
    } catch {}
    if (!tabs.length) tabs = [{ id: "t1", title: "Tab 1" }];
    return { a, dir, meta: { v: 1, title: a.title, tabs, ...(m.fonts ? { fonts: m.fonts } : {}), ...(m.wide === true ? { wide: true } : {}), ...(m.paper === "a4" ? { paper: "a4" } : {}), ...(Number.isInteger(m.made) && m.made > 0 ? { made: m.made } : {}), ...(wordOf(m.word) ? { word: wordOf(m.word) } : {}), ...(goneOf(m.gone).length ? { gone: goneOf(m.gone) } : {}) } };
  }
  // What a Word file brought in that the doc keeps for going back to Word (lib/docx-in.mjs): its headings' numbers ("%1.%2"
  // a level), how many sections it had, and whether it had a header or footer. The file itself is word/original.docx.
  function wordOf(w) {
    if (!w || typeof w !== "object") return null;
    const headNum = Array.isArray(w.headNum) ? w.headNum.slice(0, 9).map((x) => (typeof x === "string" && /^[%\d.\-–() A-Za-z]{1,24}$/.test(x) ? x : null)) : null;
    const out = { ...(headNum?.some(Boolean) ? { headNum } : {}), ...(Number.isInteger(w.sections) && w.sections > 0 && w.sections < 1000 ? { sections: w.sections } : {}), ...(w.headFoot === true ? { headFoot: true } : {}) };
    return Object.keys(out).length ? out : null;
  }
  function setWord(id, w) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const k = wordOf(w);
    if (k) meta.word = k; else delete meta.word;
    writeMeta(id, dir, meta);
    emit({ type: "changed", id, path: "doc.json" });
    return { word: k };
  }
  function writeMeta(id, dir, meta) {
    readToChange(path.join(dir, "doc.json"), null);     // one that isn't JSON is set aside; one that can't be read stops here
    store.noteWrite(id, "doc.json");
    writeAtomic(path.join(dir, "doc.json"), JSON.stringify(meta, null, 2) + "\n");
  }

  // The highest number a tab ever had here. A tab's id is never used again: an open page with words for a deleted tab,
  // or its Undo, would put them in the new one.
  const highest = (meta) => Math.max(meta.made || 0, ...meta.tabs.map((t) => Number(/^t(\d{1,9})$/.exec(t.id)?.[1] || 0)));

  function tabOf(meta, tab) {
    if (tab == null || tab === "") return meta.tabs[0];
    const t = meta.tabs.find((x) => x.id === String(tab)) || meta.tabs.find((x) => x.title.toLowerCase() === String(tab).toLowerCase());
    if (!t) throw new StoreError(404, `no tab ${JSON.stringify(String(tab))}; the tabs are ${meta.tabs.map((x) => `${x.id} (${x.title})`).join(", ")}`);
    return t;
  }
  const mdFile = (dir, tab) => {
    if (!TAB_RE.test(String(tab))) throw new StoreError(400, `${JSON.stringify(tab)} is no tab's id`);
    return path.join(dir, "doc", `${tab}.md`);
  };
  const readMd = (dir, tab) => (readIf(mdFile(dir, tab)) ?? "").toString("utf8");

  // ---------- reading

  function info(id) {
    const { meta, dir } = readMeta(id), by = authorsIn(readIndex(dir));
    return {
      id, title: meta.title, fonts: meta.fonts || null, wide: !!meta.wide, ...(meta.word ? { word: meta.word } : {}),
      // whether a person has written in it: a doc only agents (or files) wrote opens for reading (viewer/doc.js)
      touched: by.some((x) => x.kind === "person"),
      // everyone who wrote in it, the one who wrote it first (get_doc says whose words they are)
      authors: by.map((x) => (x.kind !== "agent" && x.name === person.name ? { ...x, you: true } : x)),
      // tabs deleted lately, newest last, that can come back (restoreTab): {id, title, by, at}
      gone: (meta.gone || []).filter((g) => !meta.tabs.some((t) => t.id === g.id)).map(({ id: tid, title, by, at }) => ({ id: tid, title, by, at })),
      tabs: meta.tabs.map((t) => {
        const md = readMd(dir, t.id);
        const blocks = parseDoc(md);
        return { id: t.id, title: t.title, hash: hashText(md), ...wordCount(blocks), headings: blocks.filter((b) => /^h[1-6]$/.test(b.type)).map((b) => ({ level: Number(b.type[1]), text: readText(b.inl).trim() })) };
      }),
    };
  }

  function readTab(id, tab, { base = null, sent = null } = {}) {
    const { meta, dir } = readMeta(id);
    let t;
    // (A tab that is gone: what had been saved of it is still known, so a page doesn't bring back words that arrived.)
    try { t = tabOf(meta, tab); } catch (e) { if (sent?.length) e.data = { had: hadOf(dir, String(tab), base, sent) }; throw e; }
    const markdown = readMd(dir, t.id);
    return { tab: t.id, title: t.title, markdown, hash: hashText(markdown), tabs: meta.tabs, wide: !!meta.wide, ...(sent?.length ? { had: hadOf(dir, t.id, base, sent) } : {}) };
  }

  // ---------- writing

  function authorOf(body = {}) {
    if (body.as === "agent") return { name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent", kind: "agent" };
    return { ...person };
  }

  // A page opened before Word's Subtitle and Caption were known (last night's) shows {style=subtitle} as words and saves
  // it as \{style=subtitle}: a line that was a styled paragraph here and comes back with the mark escaped at its end
  // keeps its style. (Words someone means as words are in a line that wasn't styled before.)
  const STYLE_END = / ?\{style=(subtitle|caption)\}\s*$/, ESCAPED_END = / \\\{style=(subtitle|caption)\}\s*$/;
  function keepStyles(cur, md) {
    if (!md.includes("\\{style=") || !cur.includes("{style=")) return md;
    const styled = cur.split("\n").filter((l) => STYLE_END.test(l) && !/\\\{style=/.test(l)).map((l) => [l.replace(STYLE_END, "").slice(0, 12), STYLE_END.exec(l)[1]]);
    if (!styled.length) return md;
    return md.split("\n").map((l) => {
      const m = ESCAPED_END.exec(l);
      if (!m) return l;
      const words = l.replace(ESCAPED_END, "");
      return styled.some(([start, kind]) => kind === m[1] && start && words.startsWith(start)) ? `${words} {style=${m[1]}}` : l;
    }).join("\n");
  }
  // was: {md, blocks} the caller already read and parsed (the comments follow from it when it is still what is there).
  function writeTab(id, tab, markdown, { base = null, author = person, client, onLatest = false, apart = false, exact = false, sent = null, was = null, hints = true } = {}) {
    if (typeof markdown !== "string") throw new StoreError(400, "markdown is the tab's text");
    if (markdown.length > MAX_MD) throw new StoreError(413, "a tab holds at most 5 MB of Markdown");
    const { meta, dir } = readMeta(id);
    writable(id);
    const t = exact ? meta.tabs.find((x) => x.id === String(tab)) : tabOf(meta, tab);
    if (!t) throw new StoreError(404, "that tab was deleted");
    const cur = readMd(dir, t.id);
    const curHash = hashText(cur);
    if (base != null && !sameBase(base, readIf(mdFile(dir, t.id)) ?? "")) throw new Conflict({ tab: t.id, markdown: cur, hash: curHash, ...(sent?.length ? { had: hadOf(dir, t.id, base, sent) } : {}) });
    markdown = keepStyles(cur, markdown);
    const hash = hashText(markdown);
    if (markdown === cur) return { tab: t.id, hash, before: contentHash(cur), base: contentHash(cur), unchanged: true };
    store.noteWrite(id, `doc/${t.id}.md`);
    writeAtomic(mdFile(dir, t.id), markdown);
    // What waits on this tab keeps its lines when a save puts lines in or takes them out above them (Accept does its own).
    if (hints) followLines(id, dir, t.id, cur, markdown);
    const version = snapshot(id, dir, author, {}, { apart: onLatest ? apart : author.kind === "agent" || base == null, saved: [[t.id, curHash, hash]], followed: [t.id] });
    store.touch(id);
    store.onDocTab?.(id, t.id, cur, markdown, { agent: author?.kind === "agent", wasBlocks: was?.md === cur ? was.blocks : null });           // comments keep their place (lib/comments.mjs)
    emit({ type: "changed", id, path: `doc/${t.id}.md`, tab: t.id, hash, version, by: author?.kind || null, ...(client ? { client } : {}) });
    return { tab: t.id, hash, before: contentHash(cur), base: contentHash(markdown), version };
  }

  function addTab(id, { title } = {}, author = person) {
    const { meta, dir } = readMeta(id);
    writable(id);
    let n = Math.max(highest(meta), meta.tabs.length) + 1, tid;
    do tid = `t${n++}`; while (meta.tabs.some((t) => t.id === tid) || fs.existsSync(mdFile(dir, tid)));
    const name = String(title || `Tab ${meta.tabs.length + 1}`).replace(/\s+/g, " ").trim().slice(0, 100) || `Tab ${meta.tabs.length + 1}`;
    meta.tabs.push({ id: tid, title: name });
    meta.made = highest(meta);
    store.noteWrite(id, `doc/${tid}.md`);
    writeAtomic(mdFile(dir, tid), "");
    writeMeta(id, dir, meta);
    snapshot(id, dir, author);
    store.touch(id);
    emit({ type: "changed", id, path: "doc.json" });
    return { tab: tid, title: name, tabs: meta.tabs };
  }

  // author: for an agent's, so that just that can be taken back (lib/agent-changes.mjs); so for the fonts and the width.
  function renameTab(id, tab, title, author = person) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const t = tabOf(meta, tab);
    const name = String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
    if (!name) throw new StoreError(400, "title must not be empty");
    store.asks?.(id, "doc", meta, { ...meta, tabs: meta.tabs.map((x) => (x === t ? { ...x, title: name } : x)) });
    t.title = name;
    writeMeta(id, dir, meta);
    store.touch(id);
    emit({ type: "changed", id, path: "doc.json" });
    return { tab: t.id, title: name, tabs: meta.tabs };
  }

  // A Word file that went out, as Word will read it (its own text read back from the file, its tracked changes not taken),
  // kept under its words' mark (lib/docx.mjs wordsMark): when it comes back with words changed in Word without tracking,
  // those changes are told apart from what changed here since (lib/docx-in.mjs back). The last SENT_KEPT are kept.
  const SENT_KEPT = 8;
  const sentDir = (dir) => path.join(dir, "doc", ".sent-history");
  // The file itself is kept (reading it back here doubled an export's time); it is read when one comes back (sentOf).
  const SENT_MAX = 16 * 1024 * 1024;
  // Sent again as it was, nothing is written. The newest by when it was sent (hosted, the files' own times are when they
  // came down here), and a .docx never without its .json: the site leaves it in the bucket until a file comes back.
  function keepSent(id, dir, title, mark, buf, tabs) {
    try {
      if (!buf?.length || buf.length > SENT_MAX) return;
      const d = sentDir(dir), at = (m, kind) => path.join(d, `${m}.${kind}`), info = { title, tabs: (tabs || []).map((t) => t.id) };
      const read = (m) => { try { return JSON.parse(fs.readFileSync(at(m, "json"), "utf8")); } catch { return {}; } };
      const all = (fs.existsSync(d) ? fs.readdirSync(d) : []).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).map((m) => ({ m, info: read(m) })).sort((x, y) => (String(x.info.at) < String(y.info.at) ? 1 : -1));
      const had = all.find((x) => x.m === mark);
      if (had && had === all[0] && had.info.title === title && JSON.stringify(had.info.tabs) === JSON.stringify(info.tabs)) return;
      if (!had) writeAtomic(at(mark, "docx"), buf);
      writeAtomic(at(mark, "json"), JSON.stringify({ ...info, at: now() }));
      for (const { m } of all.filter((x) => x !== had).slice(SENT_KEPT - 1)) { removeFile(at(m, "json")); removeFile(at(m, "docx")); }
    } catch {}
  }
  function sentOf(id, mark, { peek = false } = {}) {
    if (!/^[23]-\d+-[0-9a-f]+$/.test(String(mark || ""))) return null;
    try {
      const dir = sentDir(folder(id).dir), info = JSON.parse(fs.readFileSync(path.join(dir, `${mark}.json`), "utf8"));
      if (info.md != null || peek) return info;
      const d = readDocx(fs.readFileSync(path.join(dir, `${mark}.docx`)), { before: true });
      const plain = (v) => String(v || "").replace(/\s+/g, " ").trim();
      const bs = d.blocks[0]?.type === "h1" && plain(d.blocks[0].inl.map((r) => r.text || "").join("")) === plain(info.title) ? d.blocks.slice(1) : d.blocks;
      return { ...info, md: serializeDoc(bs), foot: d.footMark ?? null, pids: bs.map((b) => b.pid || null) };
    } catch { return null; }
  }

  // A deleted tab is kept aside, words and all (doc/.tabs-history/<tab>.json), with where it stood in the list: Undo brings
  // it back (restoreTab), its comments and suggestions with it, as they hang on its id. The last GONE_KEPT are kept.
  const GONE_KEPT = 5;
  const goneFile = (dir, tab) => path.join(dir, "doc", ".tabs-history", `${tab}.json`);

  // base: the hash of the text it was deleted on, so words typed since aren't lost with it.
  function removeTab(id, tab, author = person, { base = null } = {}) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const t = tabOf(meta, tab);
    if (meta.tabs.length < 2) throw new StoreError(400, "a doc keeps at least one tab");
    const cur = readMd(dir, t.id);
    if (base != null && !sameBase(base, cur)) throw new Conflict({ tab: t.id, markdown: cur, hash: hashText(cur) });
    store.asks?.(id, "doc", meta, { ...meta, tabs: meta.tabs.filter((x) => x !== t) }, base != null ? {} : { files: { [`doc/${t.id}.md`]: { was: cur, is: null } } });
    meta.made = highest(meta);
    const index = meta.tabs.indexOf(t), when = now();
    writeAtomic(goneFile(dir, t.id), JSON.stringify({ tab: t, index, md: cur, at: when }));
    const gone = [...(meta.gone || []).filter((g) => g.id !== t.id), { id: t.id, title: t.title, index, by: { name: author.name, kind: author.kind }, at: when }];
    for (const g of gone.splice(0, Math.max(0, gone.length - GONE_KEPT))) removeFile(goneFile(dir, g.id));
    meta.gone = gone;
    meta.tabs = meta.tabs.filter((x) => x.id !== t.id);
    store.noteWrite(id, `doc/${t.id}.md`);
    writeMeta(id, dir, meta);        // off the list first: one listed without its file is an empty tab
    removeFile(mdFile(dir, t.id));
    const held = readSuggestions(dir).items.filter((s) => s.tab === t.id).length;
    snapshot(id, dir, author, {}, { apart: author.kind === "agent" });
    store.touch(id);
    emit({ type: "changed", id, path: "doc.json" });
    if (held) emit({ type: "changed", id, path: "doc/suggestions.json" });
    return { removed: t.id, title: t.title, ...(held ? { suggestions: held } : {}), tabs: meta.tabs };
  }

  // A deleted tab back where it stood in the list, its words as they were when it went; its comments and suggestions are
  // on it again.
  function restoreTab(id, tab, author = person) {
    const { meta, dir } = readMeta(id);
    writable(id);
    if (meta.tabs.some((t) => t.id === tab)) throw new StoreError(409, "that tab is in the doc already");
    let kept = null;
    try { kept = JSON.parse(fs.readFileSync(goneFile(dir, tab), "utf8")); } catch {}
    if (!kept?.tab) throw new StoreError(404, "that tab can't come back from here any more: restore an earlier version of the doc (Version history)");
    const t = { ...kept.tab, id: tab };
    store.asks?.(id, "doc", meta, { ...meta, tabs: [...meta.tabs, t] }, { files: { [`doc/${tab}.md`]: { was: null, is: kept.md || "" } } });
    writeAtomic(mdFile(dir, tab), kept.md || "");
    store.noteWrite(id, `doc/${tab}.md`);
    meta.tabs.splice(Math.max(0, Math.min(meta.tabs.length, kept.index ?? meta.tabs.length)), 0, t);
    meta.gone = (meta.gone || []).filter((g) => g.id !== tab);
    writeMeta(id, dir, meta);
    removeFile(goneFile(dir, tab));
    const held = readSuggestions(dir).items.filter((s) => s.tab === tab).length;
    snapshot(id, dir, author, {}, { apart: author.kind === "agent" });
    store.touch(id);
    emit({ type: "changed", id, path: "doc.json" });
    if (held) emit({ type: "changed", id, path: "doc/suggestions.json" });
    return { restored: tab, title: t.title, ...(held ? { suggestions: held } : {}), tabs: meta.tabs };
  }

  function setFonts(id, fonts, author = person) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const ok = (v) => ["serif", "sans", "mono"].includes(v) || (typeof v === "string" && /^[\w ,'-]{1,40}$/.test(v));
    const f = { ...(meta.fonts || { headings: "serif", body: "sans" }) };
    for (const k of ["headings", "body"]) if (fonts?.[k] != null) { if (!ok(fonts[k])) throw new StoreError(400, `fonts.${k} is serif, sans, mono or a font name`); f[k] = fonts[k]; }
    store.asks?.(id, "doc", meta, { ...meta, fonts: f });
    meta.fonts = f;
    writeMeta(id, dir, meta);
    emit({ type: "changed", id, path: "doc.json" });
    return { fonts: f };
  }

  // A page as wide as tables, charts and diagrams like it; print and PDF follow.
  function setWide(id, wide, author = person) {
    const { meta, dir } = readMeta(id);
    writable(id);
    if (typeof wide !== "boolean") throw new StoreError(400, "wide is true or false");
    store.asks?.(id, "doc", meta, { ...meta, wide });
    if (wide) meta.wide = true; else delete meta.wide;
    writeMeta(id, dir, meta);
    emit({ type: "changed", id, path: "doc.json" });
    return { wide };
  }

  // The paper it prints and goes to Word on when nobody says (a Word file on A4 brought in keeps A4); else Letter.
  function setPaper(id, paper) {
    const { meta, dir } = readMeta(id);
    writable(id);
    if (paper !== "a4" && paper !== "letter") throw new StoreError(400, "paper is a4 or letter");
    if (paper === "a4") meta.paper = "a4"; else delete meta.paper;
    writeMeta(id, dir, meta);
    emit({ type: "changed", id, path: "doc.json" });
    return { paper };
  }

  // Keep the title in doc.json the same as the artifact's (the artifact page renames through the API).
  function syncTitle(id) {
    try {
      const { meta, dir } = readMeta(id);
      const m = readJson(path.join(dir, "doc.json"), {}) || {};
      if (m.title !== meta.title) writeMeta(id, dir, { ...m, v: 1, title: meta.title, tabs: meta.tabs });
    } catch {}
  }

  // ---------- an agent's targeted edits

  function edit(id, tab, edits, { author = person, suggest = false, client, read = null } = {}) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const t = tabOf(meta, tab);
    const md = readMd(dir, t.id);
    if (!suggest) {
      let next;
      const gone = [];
      try { next = applyEdits(md, edits, { read, gone }); } catch (e) { if (e instanceof EditError) throw new StoreError(400, e.message); throw e; }
      const r = writeTab(id, t.id, next, { author, client, onLatest: true, apart: author.kind === "agent" && edits.some((e) => e && (e.find != null || e.replace_section != null)) });
      if (gone.length && !r.unchanged) store.wroteOver?.(id, gone);
      return { ...r, changed: !r.unchanged };
    }
    // One suggestion per edit, each on the text as it is.
    let found;
    try { found = suggestionsForEdits(md, edits); } catch (e) { if (e instanceof EditError) throw new StoreError(400, e.message); throw e; }
    if (!found.length) return { tab: t.id, suggestions: [], note: "the edits change nothing in the words" };
    keepWritten(id, dir, t.id);
    const sg = readSuggestions(dir, { change: true });
    const at = now();
    const made = found.map((s) => ({ id: rid("s"), tab: t.id, ...s, author, at, replies: [] }));
    sg.items.push(...made);
    writeSuggestions(id, dir, sg);
    return { tab: t.id, suggestions: made.map((s) => ({ id: s.id, kind: s.kind, ...brief(s) })) };
  }

  // ---------- versions

  const histDir = (dir) => path.join(dir, "doc", ".history");
  const saidCache = new Map();          // two versions -> what the later one changed
  const readIndex = (dir) => readVersionIndex(path.join(histDir(dir), "index.json"), histDir(dir));

  function snapshotData(id, dir) {
    const { meta } = readMeta(id);
    const md = {};
    for (const t of meta.tabs) md[t.id] = readMd(dir, t.id);
    return { tabs: meta.tabs, md };
  }

  // Everyone who edited within the version, in order; older versions only have author.
  const withAuthor = (v, author) => {
    const list = Array.isArray(v.authors) && v.authors.length ? v.authors : v.author ? [v.author] : [];
    if (!list.some((a) => a.name === author.name && a.kind === author.kind)) list.push({ name: author.name, kind: author.kind });
    v.authors = list;
  };

  // Everyone in a doc's versions once, in the order they came to it; its first version is never thinned out.
  const authorsIn = (index) => {
    const by = new Map();
    for (const v of index) for (const x of Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author]) if (x?.name && !by.has(`${x.kind} ${x.name}`)) by.set(`${x.kind} ${x.name}`, { name: x.name, kind: x.kind });
    return [...by.values()];
  };

  const byPerson = (v) => (Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author]).some((a) => a && a.kind !== "agent");

  // Right before a change to a doc that keeps no version yet (made before there were versions, or copied in by hand): its
  // words as they are become its first version, so that change can be taken back (lib/versions.mjs keepFirst).
  function keepFirst(id, { a, dir }) {
    if (store.making || fs.existsSync(path.join(histDir(dir), "index.json")) || !needsFirst(a, Date.now()) || readIndex(dir).length) return;
    const data = snapshotData(id, dir);
    if (!Object.values(data.md).some((t) => t.trim())) return;
    const v = firstVersion(a, rid("v", 6));
    writeAtomic(path.join(histDir(dir), `${v.id}.json`), JSON.stringify(data));
    writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify([v], null, 1));
  }

  // Make a version of the doc as it is now, or extend the last one when it began under a minute ago, by
  // anyone; that version then names everyone who wrote. A restore is a version of its own, and so is the write after it.
  function snapshot(id, dir, author, extra = {}, { apart = false, saved = null, followed = [] } = {}) {
    extra = marked(store, extra);
    const index = readIndex(dir);
    const last = index[index.length - 1];
    // (what waits is on the lines of the last version's text: followed to this one's, for the tabs whose save didn't)
    if (last) for (const t of waitsOn(dir)) if (!followed.includes(t)) { const md = readIf(mdFile(dir, t)); if (md != null) followLines(id, dir, t, md.toString("utf8")); }
    const t = now();
    let v;
    if (last && !alone(extra) && !alone(last) && !(apart && byPerson(last)) && within(Date.now(), last.startedAt || last.at, VERSION_MS)) {
      v = last;
      v.at = t;
      withAuthor(v, author);
    } else {
      v = { id: rid("v", 6), at: t, startedAt: t, author: { name: author.name, kind: author.kind }, authors: [{ name: author.name, kind: author.kind }], ...extra };
      index.push(v);
      const gone = thin(index, MAX_VERSIONS);
      whenDone(() => { for (const old of gone) { try { fs.unlinkSync(path.join(histDir(dir), `${old.id}.json`)); } catch {} } });
    }
    if (saved?.length) v.saved = dict(v.saved || {});
    for (const [tab, was, is] of saved || []) {
      const list = (v.saved[tab] ||= []);
      if (list[list.length - 1] !== was) list.push(was);
      list.push(is);
      if (list.length > MAX_SAVED) list.splice(0, list.length - MAX_SAVED);
    }
    fs.mkdirSync(histDir(dir), { recursive: true });
    writeAtomic(path.join(histDir(dir), `${v.id}.json`), JSON.stringify(snapshotData(id, dir)));
    writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
    return v.id;
  }

  // Whether a text a page sent, and got no answer for, was saved after all: the newest of them (hashes) that was this
  // tab's text since base. Null when none was, so a page never has to guess.
  function hadOf(dir, tab, base, sent) {
    const all = readIndex(dir).flatMap((v) => (Array.isArray(v.saved?.[tab]) ? v.saved[tab] : []));
    const since = all.slice(all.lastIndexOf(String(base)) + 1);
    const k = Math.max(-1, ...sent.map((h) => since.lastIndexOf(String(h))));
    return k < 0 ? null : since[k];
  }

  // changes: with what each of the newest ones changed, for the list a person reads.
  function versions(id, { changes = false, ms = SAID_MS } = {}) {
    const { dir } = folder(id);
    const index = readIndex(dir), from = Math.max(0, index.length - SAID), said = new Map();
    if (changes) {
      const read = (v) => readJson(path.join(histDir(dir), `${v.id}.json`), null), key = (k) => [dir, index[k - 1]?.id, index[k - 1]?.at, index[k].id, index[k].at].join("\0");
      // Newest first, until ms is used: the older ones say theirs on a later look (what was worked out is kept).
      const t0 = Date.now();
      let prev = null, at = -1;          // the last one read: the version before the one worked out last
      for (let k = index.length - 1; k >= from; k--) {
        const v = index[k];
        if (v.restoredFrom || v.undoOf) continue;
        if (!saidCache.has(key(k))) {
          if (Date.now() - t0 > ms) continue;
          const b = at === k ? prev : read(v), a = k ? read(index[k - 1]) : null;
          prev = a; at = k - 1;
          if (!b?.tabs || (k && !a?.tabs)) continue;
          if (saidCache.size > 5000) saidCache.clear();
          saidCache.set(key(k), docChanges(a, b));
        }
        said.set(v.id, saidCache.get(key(k)));
      }
    }
    return index.slice().reverse().map(({ saved, ...v }, k) => ({ ...v, current: k === 0, ...(said.get(v.id) ? { changes: said.get(v.id) } : {}) }));
  }

  // A picture another one was written over since a version, or that was deleted: the copy kept of it (store.keptFiles, 30
  // days) as it was then. {"assets/cat.png": key}
  function picturesThen(id, at, md) {
    const out = {}, t = Date.parse(at);
    const named = (p) => Object.values(md || {}).some((x) => typeof x === "string" && x.includes(p));
    for (const f of store.keptFiles(id)) if (f.path.startsWith("assets/") && Date.parse(f.at) > t && named(f.path)) out[f.path] = f.key;      // newest first, so the one right after it stays
    return out;
  }
  // Its file, for the page that shows the version; null when it is the one there now.
  function pictureThen(id, vid, rel) {
    const key = version(id, vid).pictures?.[rel];
    return key ? store.keptFile(id, key).data : null;
  }

  function version(id, vid) {
    const { dir } = folder(id);
    const { saved, ...v } = readIndex(dir).find((x) => x.id === vid) || {};
    if (!v.id) throw new StoreError(404, `no version ${vid}`);
    const data = readJson(path.join(histDir(dir), `${vid}.json`), null);
    if (!Array.isArray(data?.tabs) || !data.md) throw new StoreError(404, `version ${vid} has no saved text`);
    data.tabs = data.tabs.filter((t) => TAB_RE.test(String(t?.id)));
    const index = readIndex(dir);
    const k = index.findIndex((x) => x.id === vid);
    const prev = k > 0 ? readJson(path.join(histDir(dir), `${index[k - 1].id}.json`), null) : null;
    const pictures = k === index.length - 1 ? {} : picturesThen(id, v.at, data.md);
    return { ...v, current: k === index.length - 1, ...(Object.keys(pictures).length ? { pictures } : {}), tabs: data.tabs, md: dict(data.md || {}), previous: prev ? { id: index[k - 1].id, md: prev.md } : null };
  }

  // A name for a version ("handed in"), or none (""): a named version keeps its words, so the edits after it make a
  // version of their own, and thinning the history never takes it out (lib/version-mark.mjs).
  function nameVersion(id, vid, name) {
    const { dir } = folder(id);
    writable(id);
    name = String(name ?? "").replace(/\s+/g, " ").trim();
    if (name.length > 80) throw new StoreError(400, "a version's name is at most 80 characters");
    const index = readIndex(dir), v = index.find((x) => x.id === vid);
    if (!v) throw new StoreError(404, `no version ${vid}`);
    if (name) v.name = name; else delete v.name;
    writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
    emit({ type: "versions", id, version: vid });
    return { id: vid, ...(name ? { name } : {}) };
  }

  // Restoring writes the old text as a new version: nothing is lost.
  function restore(id, vid, author = person) {
    const { dir, meta } = readMeta(id);
    writable(id);
    const v = version(id, vid);
    const was = v.tabs.map((t) => readMd(dir, t.id)), saved = v.tabs.map((t, i) => [t.id, hashText(was[i]), hashText(v.md[t.id] ?? "")]);
    const batch = v.tabs.map((t) => ({ file: mdFile(dir, t.id), data: v.md[t.id] ?? "" }));
    batch.push({ file: path.join(dir, "doc.json"), data: JSON.stringify({ ...meta, made: highest(meta), tabs: v.tabs }, null, 2) + "\n" });
    for (const t of meta.tabs) if (!v.tabs.some((x) => x.id === t.id)) batch.push({ file: mdFile(dir, t.id), data: null });
    for (const t of [...meta.tabs, ...v.tabs]) store.noteWrite(id, `doc/${t.id}.md`);
    store.noteWrite(id, "doc.json");
    // Its pictures as they were then; the ones there now are kept too.
    const pictures = Object.entries(v.pictures || {}).map(([rel, key]) => [rel, store.keptFile(id, key).data]);
    writeAll(batch);
    // (a tab deleted since: from the words it had then)
    const there = v.tabs.map((t, i) => (meta.tabs.some((x) => x.id === t.id) ? was[i] : readJson(goneFile(dir, t.id), null)?.md));
    v.tabs.forEach((t, i) => { if (typeof there[i] === "string") followLines(id, dir, t.id, there[i], v.md[t.id] ?? "", { restored: true }); });
    for (const [rel, data] of pictures) store.writeFile(id, rel, data, { keep: true });
    const nv = snapshot(id, dir, author, { restoredFrom: vid }, { saved, followed: v.tabs.map((t) => t.id) });
    for (const t of v.tabs) store.onDocBack?.(id, t.id, v.md[t.id] ?? "");      // comments back on their words (lib/comments.mjs)
    store.touch(id);
    for (const [rel] of pictures) emit({ type: "changed", id, path: rel });
    emit({ type: "changed", id, path: "doc.json", version: nv });
    for (const t of v.tabs) emit({ type: "changed", id, path: `doc/${t.id}.md`, tab: t.id, hash: hashText(v.md[t.id] ?? ""), version: nv });
    if (v.tabs.map((t) => t.id).join() !== meta.tabs.map((t) => t.id).join()) emit({ type: "changed", id, path: "doc/suggestions.json" });
    return { restored: vid, version: nv, tabs: v.tabs };
  }

  // Put this back: one part of an older version (a paragraph, a list, a table, a picture), named by words in it, in today's
  // doc where it stood, as one change (viewer/doc-put-back.js, the same as the page's). Its picture comes back with it.
  function putBack(id, vid, { tab = null, part = "", author = person } = {}) {
    const { meta, dir } = readMeta(id);
    writable(id);
    const v = version(id, vid), t = tabOf(meta, tab);
    if (!v.tabs.some((x) => x.id === t.id)) throw new StoreError(404, `that version has no tab ${t.id}`);
    const V = parseDoc(v.md[t.id] ?? ""), T = parseDoc(readMd(dir, t.id)), keys = new Set(T.map(blockKey));
    const said = (b) => (b.rows ? b.rows.map((r) => r.map((c) => readText(c)).join(" | ")).join(" / ") : plainOf(b) || b.alt || b.src || b.type).replace(/\s+/g, " ").trim();
    const kind = (b) => (b.rows ? "table" : b.type === "image" ? "picture" : /^h[1-6]$/.test(b.type) ? "heading" : ["bullet", "number", "check"].includes(b.type) ? "list item" : isArt(b) ? b.type : "paragraph");
    const away = V.filter((b) => !keys.has(blockKey(b)) && b.type !== "pending" && b.type !== "toc"), want = String(part || "").replace(/\s+/g, " ").trim().toLowerCase();
    const named = (l) => l.slice(0, 8).map((b) => `${kind(b)} “${said(b).slice(0, 60)}”`).join(", ");
    const fits = (b) => said(b).toLowerCase().includes(want) || kind(b) === want;
    // (asked for a part that is there now: put back already, or never gone)
    const there = want ? V.filter((b) => keys.has(blockKey(b)) && fits(b)) : [];
    if (there.length && !away.some(fits)) throw new StoreError(400, `${named(there)} ${there.length > 1 ? "are" : "is"} in today's doc already`);
    if (!away.length) throw new StoreError(400, "everything in that version is in today's doc already");
    if (!want) throw new StoreError(400, `part: words from the part to put back; not in today's doc: ${named(away)}`);
    const hits = away.filter(fits);
    if (hits.length !== 1) throw new StoreError(400, `${hits.length ? `${hits.length} parts have those words` : "no part of that version not in today's doc has those words"}: ${named(hits.length ? hits : away)}`);
    const plan = putBackPlan(V, T, hits[0]);
    if (!plan) throw new StoreError(400, "that is in today's doc already");
    const over = plan.overAt != null ? T[plan.overAt] : null;
    if (over) T.splice(plan.overAt, 1, ...plan.list); else T.splice(plan.at, 0, ...plan.list);
    for (const b of plan.list) if (b.type === "image" && v.pictures?.[b.src] && !fs.existsSync(path.join(dir, b.src))) { try { store.writeFile(id, b.src, store.keptFile(id, v.pictures[b.src]).data, { keep: true }); emit({ type: "changed", id, path: b.src }); } catch {} }
    const r = writeTab(id, t.id, serializeDoc(T), { author });
    return { ...r, put: kindSaid(plan.list), where: over ? `in place of “${said(over).slice(0, 200)}”, which it became since` : "where it stood" };
  }

  // Files of the doc were written as one change (store.putFiles): its version, and the pages told.
  function wrote(id, rels, author = person, { client } = {}) {
    const { dir, meta } = readMeta(id);
    const version = snapshot(id, dir, author);
    for (const t of meta.tabs) if (rels.includes(`doc/${t.id}.md`)) store.onDocBack?.(id, t.id, readMd(dir, t.id));
    const more = client ? { client } : {};
    if (rels.includes("doc.json")) { emit({ type: "changed", id, path: "doc.json", version, ...more }); emit({ type: "changed", id, path: "doc/suggestions.json" }); }
    for (const t of meta.tabs) if (rels.includes(`doc/${t.id}.md`)) emit({ type: "changed", id, path: `doc/${t.id}.md`, tab: t.id, hash: hashText(readMd(dir, t.id)), version, ...more });
    return version;
  }

  // ---------- suggestions

  const sgFile = (dir) => path.join(dir, "doc", "suggestions.json");
  // change: they are about to be written again, so a file that isn't JSON is set aside first.
  function readSuggestions(dir, { change = false } = {}) {
    const j = change ? readToChange(sgFile(dir), null) : readJson(sgFile(dir), null);
    return { v: 1, items: Array.isArray(j?.items) ? j.items.filter((s) => s && s.id) : [], ...(Array.isArray(j?.done) ? { done: j.done } : {}), ...(Array.isArray(j?.brought) ? { brought: j.brought } : {}), ...(Array.isArray(j?.withdrawn) ? { withdrawn: j.withdrawn.filter((s) => s && s.id) } : {}) };
  }
  // One that was accepted, rejected or taken back. Its page may not have heard that it arrived and send it again: it's
  // known by the page's own id for it (cid), with the words it had.
  const wordsOf = (s) => hashText(JSON.stringify([s.quote || "", s.text || ""]));
  function dropSuggestion(sg, s) {
    sg.items = sg.items.filter((x) => x !== s);
    // (one from a Word file, by what was changed there: the file brought again doesn't offer it again)
    if (s.from) sg.brought = [...(sg.brought || []), s.from].slice(-2000);
    if (s.cid) sg.done = [...(sg.done || []), { id: s.id, cid: s.cid, words: wordsOf(s) }].slice(-200);
  }
  function writeSuggestions(id, dir, sg) {
    store.noteWrite(id, "doc/suggestions.json");
    writeAtomic(sgFile(dir), JSON.stringify(sg, null, 2) + "\n");
    emit({ type: "changed", id, path: "doc/suggestions.json" });
  }

  function suggestions(id, tab) {
    const { dir, meta } = readMeta(id);
    // (Those of a tab that an earlier version put back doesn't have wait in the file: the tab may come back.)
    let items = readSuggestions(dir).items.filter((s) => meta.tabs.some((t) => t.id === s.tab));
    if (tab) { const t = tabOf(meta, tab); items = items.filter((s) => s.tab === t.id); }
    for (const t of new Set(items.map((s) => s.tab))) {
      const md = readMd(dir, t), was = textBefore(dir, t, md);
      if (was != null) through(items.filter((s) => s.tab === t), was, md);
    }
    return { items };
  }

  // A suggestion as the agent reads it: where it is, in words.
  function describeSuggestions(id, tab) {
    const { dir, meta } = readMeta(id);
    const blocksOf = new Map();
    return suggestions(id).items.filter((s) => !tab || s.tab === tab).map((s) => {
      if (!blocksOf.has(s.tab)) {
        const b = parseDoc(readMd(dir, s.tab));
        let h = -1;
        blocksOf.set(s.tab, { b, p: plainsOf(b), under: b.map((x, k) => (/^h[1-6]$/.test(x?.type) ? (h = k) : h)) });
      }
      const { b: blocks, p: plains, under } = blocksOf.get(s.tab);
      const at = placeOf(blocks, s, plains);
      const what = describeSuggestion(s);
      const bi = at?.bi ?? at?.afterBi;
      return { id: s.id, tab: s.tab, tabTitle: meta.tabs.find((t) => t.id === s.tab)?.title, by: s.author?.name, kind: s.author?.kind, at: s.at, what, ...(bi >= 0 && under[bi] >= 0 ? { section: readText(blocks[under[bi]].inl).trim() } : bi >= 0 ? { section: null } : {}), ...(at ? {} : { gone: true, ...(lostLine(s) != null ? { lost: true } : {}) }), replies: (s.replies || []).map((r) => ({ from: r.author?.name, text: r.text })) };
    });
  }

  const clip = (v, n = 2000) => (typeof v === "string" ? v.slice(0, n) : "");

  // The most suggestions a doc holds open (each is looked for in the doc when they are read or one is accepted).
  const MAX_OPEN_SUGGESTIONS = 1000;
  // What a suggestion holds, from what was sent: {kind, ...} (throws when it holds nothing).
  // groups: one change in parts (a line split or joined in a Word file come back: lib/docx-in.mjs back).
  function shapeSuggestion(body, { groups = false } = {}) {
    let s;
    if ((body.kind ?? "text") === "text") {
      if (!body.quote && !body.text) throw new StoreError(400, "a suggestion has quote (the words it removes), text (the words it adds), or both");
      s = { kind: "text", before: clip(body.before, 200), quote: clip(body.quote, 20000), after: clip(body.after, 200), text: clip(body.text, 20000), hint: Number.isInteger(body.hint) ? body.hint : null, blockText: clip(body.blockText, 200), ...(body.block ? { block: true } : {}) };
      // Words in a table's cell.
      if (body.art?.type === "table" && Number.isInteger(body.art.row) && Number.isInteger(body.art.col)) Object.assign(s, { art: { type: "table", row: body.art.row, col: body.art.col }, under: clip(body.under, 200), ...(body.head ? { head: clip(body.head, 200) } : {}), ...(body.was && typeof body.was === "object" ? { was: shapeWas(body.was, clip) } : {}) });
    } else if (body.kind === "del") s = { kind: "del", key: clip(body.key, 20000), blockText: clip(body.blockText, 200), hint: Number.isInteger(body.hint) ? body.hint : null };
    else if (body.kind === "add") s = { kind: "add", after: body.after ? { key: clip(body.after.key, 20000), text: clip(body.after.text, 200), hint: Number.isInteger(body.after.hint) ? body.after.hint : null } : null, markdown: clip(body.markdown, 200000) };
    else if (body.kind === "row" || body.kind === "col") { s = shapeTablePart(body, clip); if (!s) throw new StoreError(400, `a ${body.kind} suggestion has rows or cols, or del`); }
    else if (groups && body.kind === "group" && Array.isArray(body.parts) && body.parts.length > 1 && body.parts.length <= 20 && body.parts.every((p) => p?.kind !== "group")) s = { kind: "group", parts: body.parts.map((p) => shapeSuggestion(p)) };
    else throw new StoreError(400, "kind is text, add or del");
    // From a Word file come back: changed there without tracking; its place here not certain (Accept all leaves it).
    if (body.untracked === true) s.untracked = true;
    if (body.unsure === true) { s.unsure = true; if (typeof body.why === "string" && body.why) s.why = clip(body.why, 300); }
    // A word replaced in Word by two people (one took it out, another put the new one in): who put it in, and when.
    if (s.kind === "text" && body.insBy && typeof body.insBy.name === "string" && body.insBy.name) s.insBy = { name: clip(body.insBy.name, 60), at: typeof body.insBy.at === "string" && !Number.isNaN(Date.parse(body.insBy.at)) ? new Date(Date.parse(body.insBy.at)).toISOString() : null };
    return s;
  }
  const pastTime = (at) => (typeof at === "string" && Date.parse(at) <= Date.now() ? new Date(Date.parse(at)).toISOString() : null);

  // at: when it was made, for one brought in from a Word file's tracked changes (a time past, else now).
  function addSuggestion(id, body = {}, author = person, { at = null } = {}) {
    const { dir, meta } = readMeta(id);
    writable(id);
    const t = tabOf(meta, body.tab);
    let s = shapeSuggestion(body);
    keepWritten(id, dir, t.id);
    // (on a table: with how its place reads now, or it has none later)
    if (ofTable(s)) s = { ...s, ...withPlace(parseDoc(readMd(dir, t.id)), s) };
    const sg = readSuggestions(dir, { change: true });
    if (sg.items.length >= MAX_OPEN_SUGGESTIONS) throw new StoreError(409, `this doc has ${MAX_OPEN_SUGGESTIONS} suggestions open: accept or reject some first`);
    // Sent again, as the answer to the first time got lost: still one suggestion.
    const cid = typeof body.cid === "string" && /^[\w-]{6,40}$/.test(body.cid) ? body.cid : null;
    const had = cid && sg.items.find((x) => x.cid === cid);
    if (had) return updateSuggestion(id, had.id, body, author);
    const was = cid && sg.done?.find((x) => x.cid === cid);
    if (was?.words === wordsOf(s)) return { id: was.id, removed: true };
    if (was) throw new StoreError(409, "it was accepted or rejected before these words reached it");
    const item = { id: rid("s"), ...(cid ? { cid } : {}), tab: t.id, ...s, author, at: pastTime(at) || now(), replies: [] };
    sg.items.push(item);
    writeSuggestions(id, dir, sg);
    return item;
  }

  // A Word file's tracked changes, as suggestions on the tab it came in as: each by who made it in Word, when.
  // In one write, however many (lib/docx-in.mjs brings at most SUGGEST_MAX).
  const broughtOver = (id) => new Set(readSuggestions(folder(id).dir).brought || []);
  function importSuggestions(id, tab, list = [], ids = null) {
    const { dir, meta } = readMeta(id);
    writable(id);
    const t = tabOf(meta, tab);
    keepWritten(id, dir, t.id);
    const sg = readSuggestions(dir, { change: true });
    let n = 0;
    // (the same file brought back twice: what is already waiting isn't made again)
    const key = (s) => JSON.stringify([s.tab, s.kind, s.before, s.quote, s.after, s.text, s.markdown, s.blockText, s.art, s.rows, s.cols, s.del, s.parts, s.author?.name]);
    const had = new Set(sg.items.flatMap((s) => [key(s), ...(s.from ? [s.from] : [])]));
    for (const x of list) {
      try {
        if (x.from && had.has(x.from)) continue;
        const s = shapeSuggestion(x, { groups: true });
        if (had.has(key({ tab: t.id, ...s, author: { name: String(x.author?.name || "Word").slice(0, 60) } }))) continue;
        sg.items.push({ id: rid("s"), tab: t.id, ...s, author: { name: String(x.author?.name || "Word").slice(0, 60), kind: "person" }, at: pastTime(x.at) || now(), replies: [], ...(x.from ? { from: x.from } : {}) });
        ids?.push(sg.items.at(-1).id);
        n++;
      } catch {}
    }
    if (n) writeSuggestions(id, dir, sg);
    return n;
  }

  function changeSuggestion(id, sid, fn) {
    const { dir } = folder(id);
    writable(id);
    const sg = readSuggestions(dir, { change: true });
    const s = sg.items.find((x) => x.id === sid || x.cid === sid);
    if (!s) throw new StoreError(404, `no suggestion ${sid}${sg.withdrawn?.some((x) => x.id === sid) ? ": it was withdrawn" : " is open: it was accepted, rejected or never there"}`);
    const out = fn(s, sg);
    writeSuggestions(id, dir, sg);
    return out;
  }

  const mine = (s, author) => {
    // An email sign-up's older suggestion carries the whole address; its name part is the same person.
    const sameName = s.author?.name === author.name || (s.author?.name?.includes?.("@") && s.author.name.split("@")[0] === author.name);
    return sameName && s.author?.kind === author.kind;
  };
  const brief = (s) => (ofTable(s) ? { what: describeSuggestion(s) } : s.kind === "text" ? { quote: s.quote, text: s.text } : s.kind === "add" ? { markdown: s.markdown } : s.kind === "group" ? { parts: s.parts.map((p) => ({ kind: p.kind, ...brief(p) })) } : { blockText: s.blockText });

  // The person typing on in Suggesting mode: the words grow (only the author's own suggestion). edit: an agent's one edit
  // in its place, made on the tab as it is, as edit() makes one; its card and replies stay.
  function updateSuggestion(id, sid, body = {}, author = person) {
    const was = readSuggestions(folder(id).dir).done?.find((x) => x.id === sid || x.cid === sid);
    if (was && !body.edit && (was.words === wordsOf(body) || (!body.quote && !body.text))) return { id: sid, removed: true };
    if (body.edit || Number.isInteger(body.hint) || typeof body.blockText === "string") for (const t of waitsOn(folder(id).dir)) keepWritten(id, folder(id).dir, t);
    return changeSuggestion(id, sid, (s, sg) => {
      if (!mine(s, author)) throw new StoreError(403, "only its author changes a suggestion");
      if (body.edit) {
        let found;
        try { found = suggestionsForEdits(readMd(folder(id).dir, s.tab), [body.edit]); } catch (e) { if (e instanceof EditError) throw new StoreError(400, e.message); throw e; }
        if (!found.length) throw new StoreError(400, "that edit changes nothing in the words; to take the suggestion back, withdraw it");
        const next = { id: s.id, ...(s.cid ? { cid: s.cid } : {}), tab: s.tab, ...found[0], author: s.author, at: now(), replies: s.replies || [] };
        sg.items[sg.items.indexOf(s)] = next;
        // (an edit of a table can make several: one for each cell, row or column; the others are new ones)
        const more = found.slice(1).map((x) => ({ id: rid("s"), tab: s.tab, ...x, author: s.author, at: next.at, replies: [] }));
        sg.items.push(...more);
        return { id: s.id, kind: next.kind, ...brief(next), ...(more.length ? { more: more.map((x) => ({ id: x.id, kind: x.kind, ...brief(x) })) } : {}) };
      }
      if (s.was && ["before", "quote", "after"].some((k) => typeof body[k] === "string" && body[k] !== s[k])) delete s.was;
      for (const k of ["before", "quote", "after", "text"]) if (typeof body[k] === "string") s[k] = clip(body[k], k === "quote" || k === "text" ? 20000 : 200);
      if (Number.isInteger(body.hint)) { s.hint = body.hint; delete s.line; delete s.lost; delete s.or; delete s.just; delete s.round; }
      if (typeof body.blockText === "string") { s.blockText = clip(body.blockText, 200); delete s.line; delete s.lost; delete s.or; delete s.just; delete s.round; }
      if (s.kind === "text" && !s.quote && !s.text) { dropSuggestion(sg, s); return { id: s.id, removed: true }; }
      s.at = now();
      return s;
    });
  }

  function acceptSuggestion(id, sid, author = person, { over = false } = {}) {
    if (author.kind === "agent") throw new StoreError(403, ONLY_PERSON);
    const { dir } = folder(id);
    writable(id);
    const sg = readSuggestions(dir, { change: true });
    const s = sg.items.find((x) => x.id === sid);
    if (!s) throw new StoreError(404, `no suggestion ${sid}`);
    const md = readMd(dir, s.tab);
    const blocks = parseDoc(md);
    const all = [...sg.items, ...(sg.withdrawn || [])].filter((o) => o.tab === s.tab);
    const saved = textBefore(dir, s.tab, md);
    if (saved != null) through(all, saved, md);
    knowLines(all, blocks);
    // The others in the same line are found before its words change, and say where they are after.
    const plains = plainsOf(blocks);
    const at = s.kind === "text" && !ofTable(s) ? placeOf(blocks, s, plains) : null;
    // (the very words it changes were changed since: only over them when asked so, by the person who saw what is there now)
    const now = over ? null : overWords(blocks, s, plains);
    if (now != null) throw new StoreError(409, `the words this suggestion changes are no longer there: ${now ? `it says “${now.length > 80 ? `${now.slice(0, 80)}…` : now}” there now` : "it is empty there now"}. Accept it with over: true to put it in over those`);
    // (only those whose words are in that line at all are looked for: accepting each of many stays linear)
    const line = at ? plains[at.bi] : "";
    const beside = at ? sg.items.filter((o) => o !== s && o.tab === s.tab && o.kind === "text" && !ofTable(o) && (line.includes((o.before || "").slice(-12) + (o.quote || "")) || line.includes((o.quote || "") + (o.after || "").slice(0, 12)))).map((o) => ({ o, p: placeOf(blocks, o, plains) })).filter(({ p }) => p?.bi === at.bi) : [];
    const was = blocks.map(cloneBlock), lines = blocks.slice();         // (the doc before, for the comments to follow without reading it again)
    try { acceptInto(blocks, s, sg.items.filter((o) => o !== s && o.tab === s.tab)); } catch (e) { if (e instanceof EditError) throw new StoreError(409, e.message); throw e; }
    const r = writeTab(id, s.tab, serializeDoc(blocks), { author, was: { md, blocks: was }, hints: false });
    const by = at ? s.text.length - (at.end - at.start) : 0;
    const order = (x) => sg.items.indexOf(x);
    if (!at || blocks[at.bi] === lines[at.bi]) for (const { o, p } of beside) {
      // Words added at the very same place keep the order they were made in.
      const same = p.start === p.end && p.start === at.start && at.start === at.end;
      const after = same ? order(o) > order(s) : p.start >= at.end;
      if (!after && p.end > at.start) continue;             // the same words in both: each stands for itself
      const d = after ? by : 0;
      if (plainOf(blocks[at.bi]).slice(p.start + d, p.end + d) === (o.quote || "")) Object.assign(o, anchorIn(blocks, at.bi, p.start + d, p.end + d));
    }
    // The others on the tab keep their lines: a line it put in or took out moves the ones after it (Accept all takes
    // them one after another, and each would look for its line where it no longer is). Which line is which is known here.
    const at1 = new Map(blocks.map((b, i) => [b, i]));
    let guess = null;
    settleLines(all, s);
    carryLines(all.filter((o) => o !== s), was, blocks, (i, w) => at1.get(lines[i]) ?? (guess ||= linesTo(was, blocks))(i, w));
    dropSuggestion(sg, s);
    writeSuggestions(id, dir, sg);
    return { accepted: sid, ...r };
  }

  // What waits on a tab keeps its line through a save, whatever it changes (Accept does its own): viewer/doc-edits.js
  // looks for a suggestion's words there and nowhere else. One whose line can't be told any more waits (lib/doc-lines.mjs).
  function followLines(id, dir, tab, cur, next = cur, how) {
    try {
      const sg = readSuggestions(dir, { change: true }), items = [...sg.items, ...(sg.withdrawn || [])].filter((o) => o.tab === tab && !ofTable(o));
      if (!items.length) return;
      const was = JSON.stringify(items), saved = textBefore(dir, tab, cur);
      if (saved != null) through(items, saved, cur);
      if (cur !== next) through(items, cur, next, how);
      if (JSON.stringify(items) !== was) writeSuggestions(id, dir, sg);
    } catch {}
  }
  function through(items, cur, next, how) {
    const before = parseDoc(cur);
    knowLines(items, before);
    carryLines(items, before, parseDoc(next), undefined, how);
  }
  const waitsOn = (dir) => { const sg = readSuggestions(dir); return new Set([...sg.items, ...(sg.withdrawn || [])].map((o) => o.tab)); };
  // Every save makes a version, and what waits is on the lines of the last one. A tab written past the server since (its
  // file changed by hand, or by an agent on the same computer) reads otherwise by now: the text it had in that version,
  // else null.
  function textBefore(dir, tab, md) {
    const last = readIndex(dir).at(-1);
    if (!last || last.saved?.[tab]?.at(-1) === hashText(md)) return null;
    const was = readJson(path.join(histDir(dir), `${last.id}.json`), null)?.md?.[tab];
    return typeof was === "string" && was !== md ? was : null;
  }
  // Before a suggestion is made on such a text: it becomes a version, so the new one is on the lines of the last one too.
  function keepWritten(id, dir, tab) {
    if (textBefore(dir, tab, readMd(dir, tab)) != null) wrote(id, [], { name: "Edited on disk", kind: "file" });
  }

  // An agent takes back its own, and can bring it back; what the person rejects is gone.
  function rejectSuggestion(id, sid, author = person) {
    return changeSuggestion(id, sid, (s, sg) => {
      const agent = author.kind === "agent";
      if (agent && !mine(s, author)) throw new StoreError(403, ONLY_PERSON);
      dropSuggestion(sg, s);
      if (agent) sg.withdrawn = [...(sg.withdrawn || []), s].slice(-MAX_WITHDRAWN);
      return { [agent ? "withdrawn" : "rejected"]: sid };
    });
  }

  // What a Word file had just put here goes again, as if it hadn't come: he makes it a doc of its own instead. (Rejected, it
  // would not be offered when the same file is brought here after all.) {gone: how many}
  function unbringSuggestions(id, ids, author = person) {
    if (author.kind === "agent") throw new StoreError(403, ONLY_PERSON);
    const { dir } = folder(id), away = new Set(Array.isArray(ids) ? ids : []);
    writable(id);
    const sg = readSuggestions(dir, { change: true }), n = sg.items.length;
    sg.items = sg.items.filter((x) => !(x.from && away.has(x.id)));
    if (sg.items.length < n) writeSuggestions(id, dir, sg);
    return { gone: n - sg.items.length };
  }

  function restoreSuggestion(id, sid, author = person) {
    const { dir, meta } = readMeta(id);
    writable(id);
    const sg = readSuggestions(dir, { change: true }), s = sg.withdrawn?.findLast((x) => x.id === sid);
    if (!s || !mine(s, author)) throw new StoreError(404, sg.items.some((x) => x.id === sid) ? `suggestion ${sid} is there: nothing to bring back` : `no suggestion ${sid} that you withdrew`);
    if (!meta.tabs.some((t) => t.id === s.tab)) throw new StoreError(409, "its tab was deleted since");
    sg.withdrawn = sg.withdrawn.filter((x) => x !== s);
    sg.items.push(s);
    if (s.from && sg.brought) sg.brought = sg.brought.filter((x) => x !== s.from);
    writeSuggestions(id, dir, sg);
    return { restored: sid, tab: s.tab };
  }

  function replySuggestion(id, sid, body = {}, author = person) {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) throw new StoreError(400, "text is the reply");
    return changeSuggestion(id, sid, (s) => {
      s.replies = Array.isArray(s.replies) ? s.replies : [];
      s.replies.push({ id: rid("m", 6), author, text: text.slice(0, 20000), at: now() });
      return s;
    });
  }

  // ---------- exports

  function assetsOf(id) {
    const { dir } = folder(id);
    const out = [];
    try {
      for (const f of fs.readdirSync(path.join(dir, "assets"))) {
        if (f.startsWith(".")) continue;
        const st = fs.statSync(path.join(dir, "assets", f));
        if (st.isFile()) out.push({ path: `assets/${f}`, size: st.size, at: st.mtime.toISOString(), video: /\.(mp4|webm|mov|m4v|ogv)$/i.test(f) });
      }
    } catch {}
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }

  // A Markdown file that isn't a doc (a code render): its text read as one, for an export.
  function fromText(id, text) {
    const f = readMarkdown(text, { file: store.get(id).title }), tabs = [{ id: "t1", title: "Tab 1" }];
    return { a: { ...store.get(id), title: f.title }, dir: store.rootOf(id), meta: { v: 1, title: f.title, tabs }, blocks: f.blocks, md: serializeDoc(f.blocks), tabs };
  }

  function blocksFor(id, tab) {
    const { meta, dir, a } = readMeta(id);
    if (tab) { const t = tabOf(meta, tab); return { a, dir, meta, blocks: parseDoc(readMd(dir, t.id)), md: readMd(dir, t.id), tabs: [t] }; }
    if (meta.tabs.length === 1) { const md = readMd(dir, meta.tabs[0].id); return { a, dir, meta, blocks: parseDoc(md), md, tabs: meta.tabs }; }
    // Every tab, each under its title: what is in it goes down a level, and so does the depth of its contents list.
    const each = apartNotes(meta.tabs.map((t) => parseDoc(readMd(dir, t.id)))), heads = meta.tabs.map((t) => parseDoc(`# ${t.title}\n`)[0]);
    const down = (b) => (/^h[1-5]$/.test(b.type) ? { ...b, type: `h${Number(b.type[1]) + 1}` } : b.type === "toc" && b.depth ? { ...b, depth: Math.min(6, b.depth + 1) } : b);
    const blocks = meta.tabs.flatMap((t, i) => [...(heads[i] ? [heads[i]] : []), ...each[i].map(down)]);
    return { a, dir, meta, blocks, md: null, tabs: meta.tabs, each, heads };
  }

  const MIME = dict({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" });
  const MOST_INLINE = 60 << 20;       // the bytes of pictures and videos one .html holds
  function inlineAsset(dir, src, most = MOST_INLINE) {
    if (!/^assets\/[^/]+$/.test(src)) return src;
    try {
      const f = path.join(dir, src);
      const st = fs.statSync(f);
      if (st.size > most) return src;
      return `data:${MIME[path.extname(f).slice(1).toLowerCase()] || "application/octet-stream"};base64,${fs.readFileSync(f).toString("base64")}`;
    } catch { return src; }
  }

  // A design system's font file (/a/<system>/files/project/fonts/x.woff2) as its data, 4 MB at most; else its address.
  function fontInFile(sysId, url) {
    try {
      const m = /^\/a\/([^/]+)\/files\/(project\/fonts\/[^/?#]+)$/.exec(url), root = store.rootOf(sysId), f = m && decodeURIComponent(m[1]) === sysId && path.join(root, decodeURIComponent(m[2]));
      if (!f || !staysIn(root, f) || fs.statSync(f).size > 4 << 20) return url;
      return `data:font/${path.extname(f).slice(1).toLowerCase() || "woff2"};base64,${fs.readFileSync(f).toString("base64")}`;
    } catch { return url; }
  }

  const artPictures = openArtPictures({ browser });
  // What is drawn here, and for the rest what the page sent drawn (doc-sent.mjs): {svgs, pngs}.
  async function drawn(blocks, pictures, opts) {
    const sent = sentPictures(pictures, blocks), own = await artPictures(blocks, opts);
    return { ...own, svgs: new Map([...sent.svgs, ...own.svgs]), pngs: new Map([...sent.pngs, ...own.pngs]) };
  }
  // A doc's diagrams as drawings, for its slides (turn-into.mjs): code -> {svg, w, h}; without a browser, those sent.
  const diagramsOf = async (id, pictures) => (await drawn(info(id).tabs.flatMap((t) => parseDoc(readTab(id, t.id).markdown)).filter((b) => b.type === "diagram"), pictures)).svgs;
  // A picture of the doc's own, as a Word file takes it.
  function ownPicture(dir, src) {
    if (!/^assets\/[^/]+\.(png|jpe?g|gif)$/i.test(src)) return null;
    try {
      const data = fs.readFileSync(path.join(dir, src)), size = data.length <= 20 << 20 && imageSize(data);
      return size?.w && size?.h ? { data, ext: path.extname(src).slice(1).toLowerCase().replace("jpeg", "jpg"), ...size } : null;
    } catch { return null; }
  }
  // What is wrong with a tab's charts and diagrams, for whoever wrote it: what can be seen without drawing them, and,
  // with draw, what Mermaid says and whether a diagram's words can be read on paper. wide: the doc's page is (when it isn't
  // known, only what is too small on a wide one is said).
  async function artProblems(markdown, { draw = false, wide = true } = {}) {
    const arts = parseDoc(markdown).filter(isArt);
    const { errors, svgs } = draw && browser && arts.length ? await artPictures(arts) : { errors: new Map(), svgs: new Map() };
    const drawnArt = arts.map((b) => { const { code = "", width } = b.type === "diagram" ? readArt(b) : {}, said = artProblem(b) || (errors.has(code) ? diagramError(errors.get(code), code).message : svgs.has(code) ? smallPrint(svgs.get(code), width, wide) : null); return said && { block: b.type, name: artName(b), problem: said }; }).filter(Boolean);
    // An equation's LaTeX that isn't understood (viewer/doc-math.js): shown in red on the page, so said here too.
    const eqs = parseDoc(markdown).filter((b) => b.type === "code" && b.lang === "math").map((b) => ({ b, bad: mathProblems(b.text || "") })).filter((x) => x.bad.length);
    return [...drawnArt, ...eqs.map(({ b, bad }) => ({ block: "equation", name: (b.text || "").replace(/\s+/g, " ").slice(0, 60), problem: `not understood: ${bad.join(", ")}` }))];
  }

  // What an export doesn't carry as it is in the doc, [{what, why}]: for who made it, not in the file.
  function leftOfDoc(format, blocks, body) {
    const media = blocks.filter((b) => b.type === "image"), runs = blocks.flatMap((b) => [...(b.inl || []), ...(b.rows || []).flat(2)]).filter((r) => r.atom === "img");
    const own = [...new Set([...media, ...runs].map((b) => b.src).filter((s) => /^assets\//.test(s)))], videos = media.filter((b) => b.video).length;
    const n = (k, one) => `${k} ${one}${k === 1 ? "" : "s"}`;
    if (/^(md|markdown)$/.test(format) && own.length) return [{ what: own.length === 1 ? "1 picture or video" : `${own.length} pictures and videos`, why: "a Markdown file only says where they were" }];
    if (format === "html") { const out = own.filter((s) => body.includes(`src="${s}"`)); return out.length ? [{ what: out.map((s) => s.replace(/^assets\//, "")).join(", "), why: `an HTML file holds ${MOST_INLINE >> 20} MB of pictures and videos, and this is past it` }] : []; }
    return videos && /^(pdf|docx|word)$/.test(format) ? [{ what: n(videos, "video"), why: "it can't play in this kind of file" }] : [];
  }
  // The Word file a doc came in as, with what it brought (heading numbers), for its header, footer and sections to go
  // back as they were.
  function wordFile(dir, meta) {
    let original = null;
    try { original = fs.readFileSync(path.join(dir, "word", "original.docx")); } catch {}
    return original || meta.word ? { original, headNum: meta.word?.headNum || null } : null;
  }
  async function exportDoc(id, format, opt = {}) {
    // (the doc read and parsed once for both)
    const got = opt.text != null ? fromText(id, opt.text) : blocksFor(id, opt.tab);
    const r = await docFile(id, format, { ...opt, got });
    let blocks = got.blocks;
    if (pendingIn(blocks).length) blocks = withoutPending(blocks);
    return { ...r, left: [...(r.left || []), ...leftOfDoc(format, blocks, r.body)] };
  }
  // paper (Word and PDF): "a4" or "letter"; without one, Letter.
  // pages (the print page): {slug: page} for the contents, from a first printing.
  async function docFile(id, format, { tab, pictures, paper = null, pages = null, got: read = null } = {}) {
    const got = read || blocksFor(id, tab);
    const { a, dir } = got;
    let { blocks, md } = got;
    // What is still to come (a placeholder) leaves the doc in no format.
    if (pendingIn(blocks).length) { blocks = withoutPending(blocks); md = serializeDoc(blocks); }
    // One tab of a doc with several: its name is in the file's, so two tabs don't both come out as "Title.pdf".
    const tabName = tab && got.meta.tabs.length > 1 ? ` - ${got.tabs[0].title}` : "";
    const cut = (t, n) => Array.from(t).slice(0, n).join("");   // by characters, so an emoji isn't split
    const base = (cut(a.title, 120 - Math.min(60, Array.from(tabName).length)) + cut(tabName, 60)).replace(/[\\/:*?"<>|]+/g, "_") || "Document";
    // A first # heading that repeats the title is the title: the export shows it once.
    const dup = blocks[0]?.type === "h1" && readText(blocks[0].inl || []).trim() === a.title.trim();
    const first = blocks[0];
    if (dup) blocks = blocks.slice(1);
    // The Markdown export starts with the doc's title, as Word, PDF and HTML do; the tab's own file does not.
    if (format === "md" || format === "markdown") {
      const left = leftOfMarkdown(got.tabs.length > 1 ? got.each : [blocks]);
      if (got.tabs.length > 1) md = serializeDoc(markdownTabs(a.title.trim() || "Document", got.tabs.map((t, i) => ({ title: t.title, blocks: withoutPending(got.each[i]) })), site()));
      else {
        const plain = plainMarkdown(blocks, { origin: site() });
        if (plain.some((b, i) => b !== blocks[i]) || plain.length !== blocks.length) md = serializeDoc(dup ? [first, ...plain] : plain);
        if (!dup) md = `# ${a.title.replace(/\s+/g, " ").trim() || "Document"}\n${md.trim() ? `\n${md}` : ""}`;
      }
      return { body: Buffer.from(md), type: "text/markdown; charset=utf-8", name: `${base}.md`, left };
    }
    // (Not origin(): an address of this computer means nothing to who gets the file.)
    const slugs = headings(blocks);
    const tabAt = new Map((got.heads || []).map((b, i) => [got.tabs[i].id, slugs.find((h) => blocks[h.index] === b)?.slug]).filter(([, s]) => s));
    blocks = outwardLinks(blocks, site(), tabAt);
    if (format === "txt" || format === "text") return { body: Buffer.from(plainText(a.title, blocks)), type: "text/plain; charset=utf-8", name: `${base}.txt` };
    const wide = !!got.meta.wide, svgs = ["html", "print", "pdf"].includes(format) ? (await drawn(blocks, pictures)).svgs : null;
    const left = (has) => undrawnDiagrams(blocks, has, artName);
    // Its design system's faces and colours, and the faces picked in its Style (doc-look.mjs); a font file of the system's own
    // goes into a file that travels.
    let system = null;
    try { system = a.designSystem ? docLook(a.designSystem, a.systemLook) : null; } catch {}
    const theme = paperOf(system), art = svgs ? { pictures: svgs, said: true, theme } : {};
    const looks = (travels) => exportLook({ fonts: got.meta.fonts, look: system, file: travels ? (u) => fontInFile(a.designSystem, u) : undefined });
    let room = MOST_INLINE;
    const held = new Map(), inFile = (s) => { if (!held.has(s)) { const u = inlineAsset(dir, s, room); if (u !== s) room -= u.length * 0.75; held.set(s, u); } return held.get(s); };
    if (format === "html") return { left: left((b) => svgs.has(readArt(b).code)), body: Buffer.from(docPage(a.title, blocks, { assetUrl: inFile, art, wide, math: mathml, head: looks(true).head })), type: "text/html; charset=utf-8", name: `${base}.html` };
    // A wide page is as wide as the paper: charts are drawn for that, so their words keep their size.
    // On paper nobody can open a toggle: what is in a closed one is printed too.
    if (format === "print") return { body: Buffer.from(docPage(a.title, blocks, { assetUrl: (s) => (/^assets\//.test(s) ? `/a/${encodeURIComponent(id)}/files/${s.split("/").map(encodeURIComponent).join("/")}` : s), art: wide ? { ...art, pageWidth: 720 } : art, wide, math: mathml, paper: paper || got.meta.paper || "letter", pages, head: looks(false).head }).replace(/<details(?! open)/g, "<details open")), type: "text/html; charset=utf-8", name: `${base}.html` };
    if (format === "docx" || format === "word") {
      // Word takes PNG, JPEG and GIF: any other picture of the doc's own (an SVG, a WebP) is drawn for it.
      const own = new Map(), runs = blocks.flatMap((b) => [...(b.inl || []), ...(b.rows || []).flat(2)]);
      for (const s of [...blocks.filter((b) => b.type === "image" && !b.video).map((b) => b.src), ...runs.filter((r) => r.atom === "img").map((r) => r.src)]) if (/\.(svg|webp|avif|bmp)$/i.test(s)) { const u = inlineAsset(dir, s); if (u !== s) own.set(s, u); }
      const pics = await drawn(blocks, pictures, { png: true, own, theme });
      // Its comments, on their words, as Word's own comments with their replies, the resolved ones marked done; an open
      // one whose words are gone is said. One brought in from Word goes back under the name of who wrote it there.
      const tabIds = new Set(got.tabs.map((t) => t.id)), placed = [], plains = plainsOf(blocks);
      let lost = 0;
      for (const t of (() => { try { return threads(id) || []; } catch { return []; } })()) {
        if (t.kind === "chat" || !t.anchor?.quote || (t.anchor.tab && !tabIds.has(t.anchor.tab))) continue;
        // On a table: words in one of its cells, or a row, in Word too (from the row's first cell to its last).
        const table = t.anchor.art?.type === "table" ? locateSpan(blocks, t.anchor) : null;
        const at = table ? (table.cell ? { bi: table.bi, cell: table.cell, start: table.cs, end: table.ce } : { bi: table.bi, row: table.row ?? table.start })
          : t.anchor.art?.type === "table" ? null
            : locate(blocks, t.anchor, true, plains) || (() => { const sp = locateSpan(blocks, t.anchor); return sp ? { bi: sp.bi, start: sp.start, end: plainOf(blocks[sp.bi]).length } : null; })();
        const messages = (t.messages || []).filter((m) => String(m.text || "").trim()).map((m) => {
          const w = m.author?.kind !== "agent" && /^([^\n]{1,60}?) \(in Word\): ([\s\S]+)$/.exec(String(m.text));
          return w ? { author: w[1], at: m.at, text: w[2] } : { author: m.author?.name || "Someone", at: m.at, text: String(m.text) };
        });
        if (at && (blocks[at.bi]?.inl || blocks[at.bi]?.type === "table") && messages.length) placed.push({ ...at, done: !!t.resolved, messages }); else if (messages.length && !t.resolved) lost++;
      }
      const leftComments = lost ? [`${lost === 1 ? "A comment" : `${lost} comments`} whose words are no longer in the doc`] : [];
      // Its open suggestions, as Word's own tracked changes (by who suggested them, when): one tab's, where they are.
      const tracked = [];
      let unplaced = 0, tooMuch = 0, rowsCols = 0;
      const open = (() => { try { return readSuggestions(dir).items.filter((x) => tabIds.has(x.tab)); } catch { return []; } })();
      if (open.length && got.tabs.length === 1) {
        let added = 0;            // the words suggested blocks bring, 1 MB at most together (each may hold 200,000): a second
        for (const x of open) {
          if (x.kind === "add" && (added += String(x.markdown || "").length) > 1 << 20) { tooMuch++; continue; }
          const at = x.kind === "group" && !ofTable(x) ? null : placeOf(blocks, x, plains);
          const who = { author: x.author?.name || "Someone", at: x.at, ...(x.insBy?.name ? { insBy: x.insBy } : {}) };
          if (x.kind === "text" && at && (blocks[at.bi]?.inl || at.cell)) tracked.push({ kind: "text", bi: at.bi, start: at.start, end: at.end, text: (at.cell && at.text) || x.text || "", ...(at.cell ? { cell: at.cell } : {}), ...who });
          else if (x.kind === "del" && at?.bi != null && !at.swap) tracked.push({ kind: "del", bi: at.bi, ...who });
          else if (x.kind === "add" && at) tracked.push({ kind: "add", afterBi: at.afterBi, blocks: withoutPending(parseDoc(x.markdown || "")), ...who });
          else if (ofTable(x) && at) rowsCols++;
          else unplaced++;
        }
      } else unplaced = open.length;
      if (tooMuch) leftComments.push(`${tooMuch === 1 ? "A suggestion" : `${tooMuch} suggestions`} that add more than 1 MB of words together, not in the Word file as tracked changes`);
      if (rowsCols) leftComments.push(`${rowsCols === 1 ? "A suggestion" : `${rowsCols} suggestions`} that put a table's row or column in or take one out, not in the Word file as tracked changes: accept or reject ${rowsCols === 1 ? "it" : "them"} here first`);
      if (unplaced) leftComments.push(`${unplaced === 1 ? "A suggestion" : `${unplaced} suggestions`} not in the Word file as a tracked change${got.tabs.length > 1 ? " (a doc of several tabs: export one tab to have them)" : " (its words are no longer in the doc)"}`);
      let mark = null;
      const body = docx(a.title, blocks, { source: id, marked: (m) => { mark = m; }, comments: placed, tracked, paper: paper || got.meta.paper || "letter", look: looks(true).word, word: wordFile(dir, got.meta), art: pics.pngs, image: (s) => ownPicture(dir, s) || (pics.own?.has(s) ? { data: pics.own.get(s).png, ext: "png", w: pics.own.get(s).w, h: pics.own.get(s).h } : null) });
      if (mark) keepSent(id, dir, a.title, mark, body, got.tabs);
      return { left: [...left((b) => pics.pngs.has(b.text)), ...leftComments], body, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", name: `${base}.docx` };
    }
    if (format === "pdf") {
      if (!browser) throw new StoreError(501, "PDF needs Chrome or Chromium where OpenRender runs");
      const url = (pg) => `${origin()}/api/artifacts/${encodeURIComponent(id)}/doc/export?${new URLSearchParams({ format: "print", ...(tab ? { tab } : {}), ...(paper ? { paper } : {}), ...(pg ? { pages: JSON.stringify(pg) } : {}) })}`;
      let pdf = await printPdf(url());
      // A contents list: printed again with the page each heading came on, and once more if that moved one (a number
      // that made a line wrap).
      if (blocks.some((b) => b.type === "toc")) {
        let at = pdfHeadingPages(pdf);
        for (let k = 0; k < 2 && Object.keys(at).length && url(at).length < 30000; k++) {
          const next = await printPdf(url(at)), now = pdfHeadingPages(next);
          pdf = next;
          if (Object.keys(at).every((s) => now[s] === at[s])) break;
          at = now;
        }
      }
      return { body: pdf, type: "application/pdf", name: `${base}.pdf`, pages: pdfPages(pdf) };
    }
    throw new StoreError(400, "format is md, txt, html, docx or pdf");
  }

  async function printPdf(url) {
    const held = await hold();
    return new Promise((resolve, reject) => {
      const BASE = exportsDir();
      fs.mkdirSync(BASE, { recursive: true });
      const dir = fs.mkdtempSync(path.join(BASE, "pdf-"));
      const profile = path.join(dir, "profile");
      const out = path.join(dir, "doc.pdf");
      const args = ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-networking", "--disable-sync", "--use-mock-keychain", "--no-pdf-header-footer", "--print-to-pdf-no-header",
        `--user-data-dir=${profile}`, "--virtual-time-budget=8000", `--print-to-pdf=${out}`, url];
      if (cdpWanted()) {
        cdpCapture(browser, launchArgs(args, held), { url, width: 1280, height: 800, budget: 8000, kind: "pdf", timeout: 60000 })
          .then(resolve, (e) => { logBrowserFailure("doc PDF", e.said, e.message); reject(new StoreError(500, "the browser didn't finish the PDF. Try again.")); })
          .finally(() => sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {})));
        return;
      }
      let p;
      try { p = spawn(browser, launchArgs(args, held), { env: launchEnv(process.env, args), stdio: ["ignore", "ignore", "pipe"] }); } catch (e) { return reject(new StoreError(500, `couldn't start the browser: ${e.message}`)); }
      const since = Date.now();
      let done = false, said = "", how = "";
      const written = () => { try { return fs.statSync(out).size > 0; } catch { return false; } };
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { p.kill("SIGKILL"); } catch {}
        let buf = null;
        if (ok) try { buf = fs.readFileSync(out); } catch {}
        sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
        if (buf && buf.length) resolve(buf);
        else { logBrowserFailure("doc PDF", said, how); reject(new StoreError(500, "the browser didn't finish the PDF. Try again.")); }
      };
      const timer = setTimeout(() => { how = endedHow(null, null, since); finish(written()); }, 60000);
      p.stderr.on("data", (d) => {
        said = (said + d).slice(-4000);
        if (WROTE_FILE.test(said)) setTimeout(() => finish(written()), 100);
      });
      p.on("error", (e) => { how ||= `could not start: ${e.message}`; finish(false); });
      p.on("exit", (code, signal) => { how ||= endedHow(code, signal, since); setTimeout(() => finish(written()), 50); });
    });
  }

  // The text, its version and what goes with them: all of it, or none when the disk refuses any.
  const whole = (fn) => (...a) => asOne(() => fn(...a));
  return {
    person, authorOf, meta: (id) => readMeta(id).meta, info, readTab, pictureThen, writeTab: whole(writeTab), addTab: whole(addTab), renameTab, removeTab: whole(removeTab), restoreTab: whole(restoreTab), sentOf, setFonts, setWide, setPaper, artProblems, syncTitle, edit: whole(edit), wrote,
    versions, version, nameVersion, restore: whole(restore), putBack: whole(putBack), suggestions, describeSuggestions, addSuggestion, importSuggestions, unbringSuggestions, broughtOver, setWord, updateSuggestion, acceptSuggestion: whole(acceptSuggestion),
    rejectSuggestion, restoreSuggestion, replySuggestion, assetsOf, exportDoc, diagramsOf, available: { pdf: !!browser },
    // a page of this server as a PDF, by the browser that makes a doc's (lib/sheets.mjs: a sheet's tab)
    printPdf: (url) => { if (!browser) throw new StoreError(501, "PDF needs Chrome or Chromium where OpenRender runs"); return printPdf(url); },
  };
}
