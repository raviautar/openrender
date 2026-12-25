// OpenRender: a Word file (.docx) brought in as a doc, read here. No dependencies. (lib/docx.mjs writes them.)
//
// isDocx(buf)                      whether a file is one, by what is in it and not by its name (an old .doc or a locked
//                                  file says yes, to be refused with the reason)
// readDocx(buf, {limits}) -> {title, blocks, pictures: Map(name -> bytes), comments, notes: [sentence], ours}
// openDocxIn({store, docs, comments, limits}).bring(buf, {title, file, author}) -> {id, words, skipped, notes, made}
//
// What comes in: headings (Word's, Google Docs' and LibreOffice's styles, or an outline level), paragraphs with their
// alignment, bulleted and numbered lists with their levels and where a numbered one starts, check lists, quotes, code,
// tables (merged cells as empty ones beside them), bold, italic, underline, struck, colours, highlights, sizes, fonts,
// links (to a heading inside too), pictures in a line of their own or among words, footnotes and endnotes, page breaks
// and lines across, and comments as comments on the words they were on, with their replies. A file OpenRender wrote
// comes back as it was: its callouts, toggles, contents list and its footnotes at the end. What can't come along (the
// header and footer, text boxes, equations, charts, drawings, tracked changes taken as they stand) is named in a
// sentence each, for the quiet line on the doc's page.
//
// A file anyone may have made: the zip and its XML are read within limits (lib/zip.mjs, lib/xml-read.mjs: no DOCTYPE,
// no entities, a budget of nodes and depth), in a time limit, with at most so many pictures; nothing in it is run, a
// part is only ever read by its name in the zip, and a link is kept only when it is a web or mail address.

import path from "node:path";
import { StoreError } from "./store.mjs";
import { contentHash } from "./base.mjs";
import { openZip, ZipTooBig, ZIP_LIMITS } from "./zip.mjs";
import { readXml, xmlBudget, XmlError, kid, kids, within } from "./xml-read.mjs";
import { mediaKind } from "./pptx-read.mjs";
import { pictureSize } from "./picture-size.mjs";
import { serializeDoc, wordCount, headings, COLORS, HIGHLIGHTS, normRuns, scriptText } from "../viewer/doc-md.js";
import { ommlToTex } from "./omml-tex.mjs";
import { safeHref } from "../viewer/links.js";
import { suggestionsFor, ofTable, describeSuggestion, placeOf, surePlace, keyFor, twiceIn } from "../viewer/doc-edits.js";
import { parseDoc, blockKey, plainOf } from "../viewer/doc-md.js";
import { wordSays, pairComments, answersNotIn, goneOf, quoteOf } from "./word-comments.mjs";
import { blockPairs, alike } from "../viewer/doc-merge.js";
import { cellsApart } from "../viewer/doc-table-edits.js";
import { WORDS_PROP, wordsMark, wordsMarkV1 } from "./docx.mjs";

export const DOCX_LIMITS = { ...ZIP_LIMITS, nodes: 8e5, pictures: 500, comments: 2000, ms: 8000 };
const MAX_MD = 5 << 20;          // what a tab holds (lib/docs.mjs)
const OLE = (b) => b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0;

export class DocxError extends Error {}
// The most times one paragraph or cell may change its look (bold, a link, a colour), its pieces once alike ones are joined.
export const RUNS_MAX = 20000;

export function isDocx(buf, limits = {}) {
  if (OLE(buf)) return true;                       // an old .doc or a locked file: refused with the reason
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) return false;
  try { return openZip(buf, { ...ZIP_LIMITS, ...limits }).some((f) => /^\/?word\/document\d*\.xml$/i.test(f.name)); }
  catch (e) { return e instanceof ZipTooBig && buf.includes("word/document"); }
}

// ---------- reading

const on = (el, name = "w:val") => !!el && !/^(0|false|off|none)$/i.test(el.a[name] ?? "true");
const val = (el, name = "w:val") => (el ? el.a[name] ?? null : null);
const twips = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Signs from the Symbol and Wingdings fonts (Word keeps them as the font's own codes): as the Unicode sign.
const SYMBOL_FONT = { 0x61: "α", 0x62: "β", 0x63: "χ", 0x64: "δ", 0x65: "ε", 0x66: "φ", 0x67: "γ", 0x68: "η", 0x69: "ι", 0x6a: "ϕ", 0x6b: "κ", 0x6c: "λ", 0x6d: "μ", 0x6e: "ν", 0x6f: "ο", 0x70: "π", 0x71: "θ", 0x72: "ρ", 0x73: "σ", 0x74: "τ", 0x75: "υ", 0x76: "ϖ", 0x77: "ω", 0x78: "ξ", 0x79: "ψ", 0x7a: "ζ",
  0x44: "Δ", 0x46: "Φ", 0x47: "Γ", 0x4c: "Λ", 0x50: "Π", 0x51: "Θ", 0x53: "Σ", 0x57: "Ω", 0x58: "Ξ", 0x59: "Ψ", 0xb7: "•", 0xb4: "×", 0xb8: "÷", 0xb1: "±", 0xa3: "≤", 0xb3: "≥", 0xb9: "≠", 0xbb: "≈", 0xae: "→", 0xac: "←", 0xde: "⇒", 0xdb: "⇔", 0xa5: "∞", 0xd6: "√", 0xe5: "∑", 0xf2: "∫", 0xb6: "∂", 0xd1: "∇", 0xb0: "°", 0xce: "∈", 0xc6: "∅", 0xa7: "♣", 0xa8: "♦", 0xa9: "♥", 0xaa: "♠", 0xd7: "·" };
const WINGDINGS = { 0xfc: "✓", 0xfb: "✗", 0xfd: "☒", 0xfe: "☑", 0xa8: "☐", 0x6f: "☐", 0x71: "❑", 0x6c: "●", 0x6e: "■", 0xa7: "▪", 0x9f: "•", 0xd8: "➢", 0xe0: "→", 0xe8: "➔", 0x4a: "☺", 0x4c: "☹", 0x2a: "✉", 0x28: "☎", 0x46: "☞", 0x43: "👍", 0xab: "★", 0x76: "❖", 0x77: "⬥", 0xa1: "○" };
function symbolOf(font, code) {
  const k = code >= 0xf000 ? code - 0xf000 : code;
  if (/^symbol$/i.test(font || "")) return SYMBOL_FONT[k] || null;
  if (/^wingdings/i.test(font || "")) return WINGDINGS[k] || null;
  return code >= 0xf000 ? null : String.fromCodePoint(code);
}
const EMU = 9525;                                 // to a pixel at 96 to the inch
const MONO = /^(consolas|courier( new)?|menlo|monaco|source code pro|roboto mono|liberation mono|dejavu sans mono|lucida console|sf mono|fira (code|mono)|jetbrains mono|cascadia (code|mono)|ubuntu mono|inconsolata)$/i;
const BROWSER_PICTURE = /^(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
// Colours by what a doc calls them (the writer's hex back to its name; another hex stays as it is).
const hexKey = (h) => String(h).replace(/^#/, "").toLowerCase();
const COLOR_BACK = new Map(Object.entries(COLORS).map(([k, v]) => [hexKey(v), k]));
const HIGHLIGHT_BACK = new Map(Object.entries(HIGHLIGHTS).map(([k, v]) => [hexKey(v), k]));
// Word's own highlight colours, by their names.
const WORD_HIGHLIGHT = { yellow: "yellow", green: "green", cyan: "blue", magenta: "pink", blue: "blue", red: "red", darkYellow: "orange", lightGray: "gray", darkGray: "gray", darkBlue: "blue", darkCyan: "blue", darkGreen: "green", darkMagenta: "purple", darkRed: "red" };
const CALLOUT_BACK = { e4f5ea: "tip", efe8fc: "important", fdf0dc: "warning", fdecea: "caution", e8effc: "note" };

// before: read it as it was before its tracked changes (what was taken out still in, what was added not yet), for the
// changes to come in as suggestions on it.
export function readDocx(buf, { limits = {}, before = false } = {}) {
  const L = { ...DOCX_LIMITS, ...limits };
  if (OLE(buf)) throw new DocxError("it is an old Word file (.doc) or a locked one. In Word: File, Save As, Word Document (.docx), without a password, then bring that in");
  const started = Date.now();
  const late = () => { if (Date.now() - started > L.ms) throw new DocxError("reading it took too long"); };
  let entries;
  try { entries = openZip(buf, L); } catch (e) { if (e instanceof ZipTooBig) throw e; throw new DocxError("it isn't a Word file that can be opened (its zip is damaged)"); }
  const byName = new Map(entries.map((f) => [f.name.replace(/^\/+/, "").toLowerCase(), f]));
  const budget = xmlBudget(L.nodes, 120);
  const part = (name) => { const f = byName.get(String(name).replace(/^\/+/, "").toLowerCase()); return f ? f.read() : null; };
  const AGAIN = "Download or copy it again, or open it in Word and save it again, then bring that in";
  const xml = (name) => {
    let d;
    try { d = part(name); } catch { throw new DocxError(`a part of it (${name.split("/").pop()}) is damaged. ${AGAIN}`); }
    if (!d) return null;
    try { return readXml(d, budget); } catch (e) { if (e instanceof XmlError) throw new DocxError(`${name.split("/").pop()}: ${e.message}${/damaged/.test(e.message) ? `. ${AGAIN}` : ""}`); throw e; }
  };
  const rels = (of) => {
    const dir = path.posix.dirname(of), r = xml(path.posix.join(dir, "_rels", path.posix.basename(of) + ".rels")), out = new Map();
    for (const x of r ? kids(r, "Relationship") : []) {
      const t = x.a.Target || "", ext = /external/i.test(x.a.TargetMode || "");
      // (a part is only ever looked up by its name in the zip: one that points out of it finds nothing)
      const inside = t.startsWith("/") ? t.slice(1) : path.posix.join(dir, t);
      out.set(x.a.Id, { type: String(x.a.Type || "").split("/").pop(), target: ext ? t : path.posix.normalize(inside).replace(/^(\.\.\/)+/, ""), external: ext });
    }
    return out;
  };
  // The main part: where the package says it is.
  const root = rels("");
  const main = [...root.values()].find((r) => r.type === "officeDocument")?.target || "word/document.xml";
  const doc = xml(main);
  if (!doc || doc.n !== "w:document") throw new DocxError("it has no Word document inside");
  const docRels = rels(main);
  const relOf = (type) => [...docRels.values()].find((r) => r.type === type)?.target;
  // The doc this file was exported from (lib/docx.mjs puts it in the custom properties), for it to come back onto.
  // (its namespace isn't one the reader knows: names are matched by their local part)
  const source = (() => {
    const c = xml("docProps/custom.xml"), local = (x) => String(x?.n || "").split(":").pop();
    const p = c && c.c.find((x) => local(x) === "property" && x.a.name === "OpenRender doc");
    const v = String(p?.c.find((x) => local(x) === "lpwstr")?.t || "").trim();
    return /^[\w-]{4,64}$/.test(v) ? v : null;
  })();
  // Its words' mark as it went out, and as they are now before its tracked changes: the same unless words were changed
  // in Word without tracking them (lib/docx.mjs wordsMark).
  // The words of its headers and footers, marked: a change there alone shows nowhere in the doc, so it is said (back).
  const footMark = (() => { try { return wordsMark("", [...byName.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).sort().map((n) => part(n).toString("utf8"))); } catch { return null; } })();
  const untracked = (() => {
    if (!source) return false;
    const c = xml("docProps/custom.xml"), local = (x) => String(x?.n || "").split(":").pop();
    const p = c && c.c.find((x) => local(x) === "property" && x.a.name === WORDS_PROP);
    const was = String(p?.c.find((x) => local(x) === "lpwstr")?.t || "").trim();
    const raw = part(main);
    if (!was || !raw) return true;
    if (!/^[23]-/.test(was)) return was !== wordsMarkV1(raw.toString("utf8"));
    const more = [...byName.keys()].filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).sort().map((n) => part(n).toString("utf8"));
    return was !== wordsMark(raw.toString("utf8"), more, was[0] === "3" ? 3 : 2);
  })();
  // The mark it went out with: what went out is kept under it (lib/docs.mjs), for its changes made without tracking.
  const sentMark = (() => {
    const c = xml("docProps/custom.xml"), local = (x) => String(x?.n || "").split(":").pop();
    const p = c && c.c.find((x) => local(x) === "property" && x.a.name === WORDS_PROP);
    const v = String(p?.c.find((x) => local(x) === "lpwstr")?.t || "").trim();
    return /^[23]-\d+-[0-9a-f]+$/.test(v) ? v : null;
  })();
  const core = xml("docProps/core.xml");
  const creator = core ? (kid(core, "dc:creator")?.t || "").trim() : "";
  // who saved it last, and when (Word writes both): who changed words in it without tracking them
  const lastBy = core ? (kid(core, "cp:lastModifiedBy")?.t || "").trim().slice(0, 60) : "";
  const lastAt = core ? (kid(core, "dcterms:modified")?.t || "").trim() : "";
  const ours = creator === "OpenRender";
  const app = (() => { const a = xml("docProps/app.xml"); return a ? (kid(a, "Application")?.t || "") : ""; })();
  const notes = [], said = new Set();
  const say = (s) => { if (!said.has(s)) { said.add(s); notes.push(s); } };
  const counts = { equations: 0, boxes: 0, charts: 0, drawings: 0, objects: 0, tracked: 0, formats: 0, oddPictures: new Set(), lostPictures: new Set(), inside: 0, outside: 0, nested: 0, tooMany: 0 };

  // ---------- styles: a heading's level, a list's numbering, a quote, code, and what a run style makes bold
  const st = xml(relOf("styles") || "word/styles.xml");
  const styles = new Map();
  let defaultFont = null, defaultSize = 22;
  if (st) {
    const d = kid(st, "w:docDefaults", "w:rPrDefault", "w:rPr");
    if (d) { defaultFont = val(kid(d, "w:rFonts"), "w:ascii"); defaultSize = Number(val(kid(d, "w:sz"))) || 22; }
    for (const s of kids(st, "w:style")) {
      const pPr = kid(s, "w:pPr"), rPr = kid(s, "w:rPr");
      styles.set(s.a["w:styleId"], {
        type: s.a["w:type"], name: String(val(kid(s, "w:name")) || "").toLowerCase(), basedOn: val(kid(s, "w:basedOn")),
        outline: val(kid(pPr, "w:outlineLvl")), num: kid(pPr, "w:numPr"), b: rPr ? on(kid(rPr, "w:b")) && !!kid(rPr, "w:b") : false, i: rPr ? on(kid(rPr, "w:i")) && !!kid(rPr, "w:i") : false,
        font: val(kid(rPr, "w:rFonts"), "w:ascii"), size: Number(val(kid(rPr, "w:sz"))) || null, isDefault: on(s, "w:default") && s.a["w:default"] != null,
      });
      if (s.a["w:type"] === "paragraph" && s.a["w:default"] != null && on(s, "w:default")) { const f = val(kid(rPr, "w:rFonts"), "w:ascii"); if (f) defaultFont = f; const z = Number(val(kid(rPr, "w:sz"))); if (z) defaultSize = z; }
    }
  }
  const chain = (id) => { const out = []; for (let s = styles.get(id), k = 0; s && k < 12; s = styles.get(s.basedOn), k++) out.push(s); return out; };
  function styleKind(id) {
    const c = chain(id);
    for (const s of c) {
      const n = s.name;
      if (n === "title") return { kind: "title" };
      if (n === "subtitle") return { kind: "subtitle" };
      let m = /^heading\s*(\d)$/.exec(n);
      if (m) return { kind: "h", level: Math.min(6, Math.max(1, Number(m[1]))) };
      if (s.outline != null && Number(s.outline) < 9) return { kind: "h", level: Math.min(6, Number(s.outline) + 1) };
      if (/^(intense )?quote$|^block ?text$|^quotations?$/.test(n)) return { kind: "quote" };
      if (n === "callout") return { kind: "callout" };
      if (/^(code|html preformatted|source code|preformatted text|code block)$/.test(n)) return { kind: "code" };
      if (n === "footnote text" || n === "endnote text") return { kind: "notetext" };
      if (n === "toc heading" || n === "contents heading") return { kind: "tocheading" };
      if (/^(toc|contents) ?\d$/.test(n)) return { kind: "tocline" };
      if (n === "caption") return { kind: "caption" };
    }
    return null;
  }
  const styleNum = (id) => chain(id).find((s) => s.num)?.num || null;

  // ---------- numbering: a list's kind at each level and where it starts
  const nb = xml(relOf("numbering") || "word/numbering.xml");
  const abstract = new Map(), nums = new Map();
  if (nb) {
    for (const a of kids(nb, "w:abstractNum")) {
      const lv = new Map();
      for (const l of kids(a, "w:lvl")) lv.set(Number(l.a["w:ilvl"]) || 0, { fmt: val(kid(l, "w:numFmt")) || "decimal", start: Number(val(kid(l, "w:start"))) || 1, text: val(kid(l, "w:lvlText")) || "" });
      abstract.set(a.a["w:abstractNumId"], lv);
    }
    for (const n of kids(nb, "w:num")) {
      const over = new Map();
      for (const o of kids(n, "w:lvlOverride")) { const s = val(kid(o, "w:startOverride")); if (s != null) over.set(Number(o.a["w:ilvl"]) || 0, Number(s)); }
      nums.set(n.a["w:numId"], { abs: val(kid(n, "w:abstractNumId")), over });
    }
  }
  function listOf(numId, ilvl) {
    const n = nums.get(String(numId)), lv = n ? abstract.get(n.abs)?.get(ilvl) : null;
    if (!n) return null;
    const bullet = !lv || lv.fmt === "bullet" || lv.fmt === "none";
    return { bullet, start: n.over.get(ilvl) ?? lv?.start ?? 1, abs: n.abs };
  }

  // ---------- pictures: kept under assets/ by a name of their own
  const pictures = new Map(), picByTarget = new Map();
  let refused = 0;
  function picture(rid, rel = docRels) {
    const r = rel.get(rid);
    if (!r) return null;
    if (r.external) { counts.outside++; return null; }
    if (picByTarget.has(r.target)) return picByTarget.get(r.target);
    let data = null;
    try { data = part(r.target); } catch {}      // (damaged: the rest of the file is worth having)
    if (!data) { counts.lostPictures.add(r.target); return null; }
    const ext = (/\.([a-z0-9]+)$/i.exec(r.target)?.[1] || "").toLowerCase(), kind = mediaKind?.(data) || ext;
    if (!BROWSER_PICTURE.test(ext) && !BROWSER_PICTURE.test(String(kind))) { counts.oddPictures.add(ext.toUpperCase() || "an unknown kind"); return null; }
    if (pictures.size >= L.pictures) { refused++; return null; }
    let name = path.posix.basename(r.target).replace(/[^\w.-]+/g, "-").replace(/^[-.]+/, "").slice(-80) || `picture.${ext || "png"}`;
    for (let k = 2; pictures.has(name); k++) name = name.replace(/(-\d+)?(\.[^.]+)?$/, `-${k}$2`);
    pictures.set(name, data);
    const src = `assets/${name}`;
    picByTarget.set(r.target, src);
    return src;
  }

  // ---------- footnotes and endnotes: numbered in the order the text calls on them
  const noteParts = { footnote: null, endnote: null };
  const noteText = new Map();          // "footnote:3" -> paragraphs
  for (const k of ["footnote", "endnote"]) {
    const x = xml(relOf(`${k}s`) || `word/${k}s.xml`);
    if (!x) continue;
    noteParts[k] = rels(relOf(`${k}s`) || `word/${k}s.xml`);
    for (const n of kids(x, `w:${k}`)) if (!/separator|continuation/i.test(n.a["w:type"] || "")) noteText.set(`${k}:${n.a["w:id"]}`, kids(n, "w:p"));
  }
  const fnOrder = new Map();           // "footnote:3" -> "1"
  const fnBlocks = [];

  // ---------- comments: their words, who wrote them, which answer which, and which are done
  const commentsPart = xml(relOf("comments") || "word/comments.xml");
  const commentText = new Map();
  if (commentsPart) {
    const all = kids(commentsPart, "w:comment");
    if (all.length > L.comments) say(`Only the first ${L.comments.toLocaleString("en-US")} of its ${all.length.toLocaleString("en-US")} comments came in.`);
    for (const c of all.slice(0, L.comments)) {
      const paras = kids(c, "w:p");
      const words = paras.map((p) => plainOfPara(p)).join("\n").trim();
      const lastId = paras.length ? paras[paras.length - 1].a["w14:paraId"] || paras[paras.length - 1].a["?w14:paraId"] : null;
      commentText.set(c.a["w:id"], { author: (c.a["w:author"] || "").trim().slice(0, 60), text: words, paraId: lastId, at: c.a["w:date"] || null });
    }
  }
  const ext = xml(relOf("commentsExtended") || "word/commentsExtended.xml");
  const parentOf = new Map(), doneOf = new Map();
  for (const e of ext ? ext.c : []) {
    const id = e.a["w15:paraId"] ?? e.a["?w15:paraId"], parent = e.a["w15:paraIdParent"] ?? e.a["?w15:paraIdParent"], done = e.a["w15:done"] ?? e.a["?w15:done"];
    if (id) { if (parent) parentOf.set(id, parent); doneOf.set(id, done === "1"); }
  }
  // The words of a paragraph as they read, for a comment or a note (its marks left out).
  function plainOfPara(p) {
    let t = "";
    const walk = (n) => {
      for (const c of n.c) {
        if (c.n === "w:t") t += c.t;
        else if (c.n === "w:tab") t += " ";
        else if (c.n === "w:br" || c.n === "w:cr") t += "\n";
        else if (c.n !== "w:del" && c.n !== "w:rPr" && c.n !== "w:pPr" && c.c.length) walk(c);
      }
    };
    walk(p);
    return t;
  }

  // ---------- the text: runs of a paragraph, with what each is
  const bookmarkAt = new Map();        // a bookmark's name -> the index of the block it is in
  const marks = [];                    // comments: {id, block, from, to}
  // One mark a comment, and only for a comment the file has (at most L.comments): a file that starts the same comment
  // in every paragraph, or names ids it hasn't, would else make a comment each (thousands, each a write of them all).
  const markOf = new Map();
  const mark = (id, at) => { if (!commentText.has(id) || markOf.has(id)) return; const m = { id, ...at }; markOf.set(id, m); marks.push(m); };
  function runsOf(p, ctx) {
    const out = [];
    let len = 0;
    const fields = [];                 // complex fields: {instr, link, shown}
    const push = (r) => { if (r.atom) { out.push(r); len += 1; return; } if (!r.text) return; out.push(r); len += r.text.length; };
    const linkNow = () => { for (let k = fields.length - 1; k >= 0; k--) if (fields[k].shown && fields[k].link) return fields[k].link; return null; };
    const hidingInstr = () => fields.some((f) => !f.shown);
    function runProps(rPr, base) {
      const o = { ...base };
      if (!rPr) return o;
      const rs = val(kid(rPr, "w:rStyle"));
      if (rs) for (const s of chain(rs).reverse()) { if (s.b) o.b = true; if (s.i) o.i = true; if (s.font && MONO.test(s.font)) o.code = true; if (/^(strong|bold)$/.test(s.name)) o.b = true; if (/^(emphasis|italic)$/.test(s.name)) o.i = true; if (/code|verbatim|source text/.test(s.name)) o.code = true; }
      for (const [tag, key] of [["w:b", "b"], ["w:i", "i"], ["w:strike", "s"], ["w:dstrike", "s"]]) { const el = kid(rPr, tag); if (el) o[key] = on(el); }
      const u = kid(rPr, "w:u"); if (u) o.u = !/^none$/i.test(val(u) || "single");
      const va = val(kid(rPr, "w:vertAlign")); if (va) o.sup = va === "superscript"; o.sub = va === "subscript";
      const caps = kid(rPr, "w:caps"); if (caps) o.caps = on(caps);
      const col = val(kid(rPr, "w:color"));
      if (col && !/^auto$/i.test(col) && /^[0-9a-f]{6}$/i.test(col)) o.color = col.toLowerCase() === "000000" ? null : COLOR_BACK.get(col.toLowerCase()) || `#${col.toLowerCase()}`;
      const hl = val(kid(rPr, "w:highlight"));
      if (hl && WORD_HIGHLIGHT[hl]) o.bg = WORD_HIGHLIGHT[hl];
      const shd = kid(rPr, "w:shd"), fill = shd?.a["w:fill"];
      if (fill && /^[0-9a-f]{6}$/i.test(fill) && !/^(ffffff|auto)$/i.test(fill)) o.bg = HIGHLIGHT_BACK.get(fill.toLowerCase()) || (fill.toLowerCase() === "f1f2f5" ? o.bg : `#${fill.toLowerCase()}`);
      const sz = Number(val(kid(rPr, "w:sz")));
      if (sz) o.size = sz;
      const f = kid(rPr, "w:rFonts"), font = f?.a["w:ascii"] || f?.a["w:hAnsi"];
      if (font) { if (MONO.test(font)) o.code = true; else o.font = font; }
      if (on(kid(rPr, "w:vanish")) && kid(rPr, "w:vanish")) o.hidden = true;
      return o;
    }
    // A run's marks as a doc keeps them: only what differs from the paragraph around it.
    function finish(o, text) {
      // raised or lowered as the letters for it (mc², H₂O); capitals as Word shows them
      if (o.sup || o.sub) text = scriptText(text, o.sup ? "sup" : "sub");
      if (o.caps) text = text.toUpperCase();
      const r = { text };
      if (o.b && !ctx.boldAll) r.b = true;
      if (o.i) r.i = true;
      if (o.u && !o.link) r.u = true;
      if (o.s) r.s = true;
      if (o.code) r.code = true;
      else {
        if (o.color && !(o.link && /^#(0563c1|2a5bd7|1155cc|0000ff)$/i.test(o.color))) r.color = o.color;
        if (o.bg) r.bg = o.bg;
        if (o.font && o.font !== defaultFont && o.font !== ctx.font && !/^(georgia|arial|calibri|cambria|times new roman|aptos|liberation (sans|serif)|carlito|caladea)$/i.test(o.font)) r.font = o.font;
        else if (o.font && /^georgia$/i.test(o.font) && ours && !ctx.heading) r.font = "serif";
        // (half a point off the paragraph's own: a slip in the Word file nobody sees there, and on paper words jump mid-sentence)
        if (o.size && Math.abs(o.size - (ctx.size || defaultSize)) > 1 && !ctx.heading) r.size = o.size / 2;
      }
      if (o.link) r.link = o.link;
      return r;
    }
    function walk(node, base) {
      for (const c of node.c) {
        late();
        switch (c.n) {
          case "w:pPr": case "w:rPr": case "w:proofErr": case "w:permStart": case "w:permEnd": case "w:lastRenderedPageBreak": break;
          case "w:bookmarkStart": if (c.a["w:name"] && !/^_GoBack$/.test(c.a["w:name"])) bookmarkAt.set(c.a["w:name"], ctx.index); break;
          case "w:commentRangeStart": mark(c.a["w:id"], { block: ctx.index, from: len, to: null, cell: ctx.cell }); break;
          case "w:commentRangeEnd": { const m = markOf.get(c.a["w:id"]); if (m && m.to == null) { if (m.block === ctx.index && m.cell === ctx.cell) m.to = len; else m.to = -1; } break; }
          case "w:hyperlink": {
            const r = c.a["r:id"] ? (ctx.rels || docRels).get(c.a["r:id"]) : null;
            let link = null;
            if (r?.external && safeHref(r.target)) link = r.target;
            else if (c.a["w:anchor"]) link = `#bookmark:${c.a["w:anchor"]}`;
            walk(c, { ...base, link: link || base.link });
            break;
          }
          case "w:del": case "w:moveFrom": counts.tracked++; changes.push({ del: true, author: c.a["w:author"] || "", at: c.a["w:date"] || null, text: within(c, "w:delText").map((x) => x.t).join("").slice(0, 400) }); if (before) walk(c, base); else marksOnly(c); break;
          case "w:ins": case "w:moveTo": counts.tracked++; changes.push({ del: false, author: c.a["w:author"] || "", at: c.a["w:date"] || null, text: within(c, "w:t").map((x) => x.t).join("").slice(0, 400) }); if (!before) walk(c, base); else marksOnly(c); break;
          case "w:smartTag": case "w:customXml": case "w:dir": case "w:bdo": walk(c, base); break;
          case "w:sdt": { const s = kid(c, "w:sdtContent"); if (s) walk(s, base); break; }
          case "mc:AlternateContent": { const pick = kid(c, "mc:Fallback") && !kids(c, "mc:Choice").some((x) => JSON.stringify(x).includes("a:blip")) ? kid(c, "mc:Fallback") : kid(c, "mc:Choice") || kid(c, "mc:Fallback"); if (pick) walk(pick, base); break; }
          case "w:fldSimple": {
            const m = /HYPERLINK\s+"([^"]+)"(?:\s+\\l\s+"([^"]+)")?/i.exec(c.a["w:instr"] || "");
            const link = m ? (m[2] ? `#bookmark:${m[2]}` : safeHref(m[1]) ? m[1] : null) : null;
            walk(c, { ...base, link: link || base.link });
            break;
          }
          // An equation among words: one in the line, written $LaTeX$ (one alone in its line is a block, one()).
          case "m:oMathPara": case "m:oMath": { const tex = ommlToTex(c); if (tex) { push({ ...base, atom: "math", tex }); break; } counts.equations++; const t = within(c, "m:t").map((x) => x.t).join(""); if (t) push({ text: t, i: true }); break; }
          case "w:r": run(c, base); break;
          default: if (c.c.length && !/^(w:pPr|w:sectPr)$/.test(c.n)) walk(c, base);
        }
      }
    }
    // Words left out (added later, or taken out): a comment that starts or ends in them still starts or ends there.
    function marksOnly(node) {
      for (const c of within(node, "w:commentRangeStart")) mark(c.a["w:id"], { block: ctx.index, from: len, to: null, cell: ctx.cell });
      for (const c of within(node, "w:commentRangeEnd")) { const m = markOf.get(c.a["w:id"]); if (m && m.to == null) { if (m.block === ctx.index && m.cell === ctx.cell) m.to = len; else m.to = -1; } }
    }
    function run(r, base) {
      const o = runProps(kid(r, "w:rPr"), base);
      if (o.hidden) return;
      for (const c of r.c) {
        switch (c.n) {
          case "w:fldChar": {
            const t = c.a["w:fldCharType"];
            if (t === "begin") fields.push({ instr: "", link: null, shown: false });
            else if (t === "separate" && fields.length) { const f = fields[fields.length - 1]; f.shown = true; const m = /HYPERLINK\s+"([^"]+)"(?:\s+\\l\s+"([^"]+)")?|HYPERLINK\s+\\l\s+"([^"]+)"/i.exec(f.instr); if (m) f.link = m[3] ? `#bookmark:${m[3]}` : m[2] ? `#bookmark:${m[2]}` : safeHref(m[1]) ? m[1] : null; }
            else if (t === "end") fields.pop();
            break;
          }
          case "w:instrText": if (fields.length) fields[fields.length - 1].instr += c.t; break;
          case "w:delText": if (!before) break;          // (read as it was before the changes: these words are still there)
          // falls through
          case "w:t":
            if (hidingInstr()) break;
            // OpenRender's own footnote marks: a number raised (its notes are at the end, FootnoteText).
            if (ours && o.sup && /^\d{1,4}$/.test(c.t) && !ctx.noteText) { push({ atom: "fn", id: c.t }); break; }
            push(finish({ ...o, link: linkNow() || o.link }, c.t));
            break;
          // A tab stays a tab (opening hours in a column), out to Word as one again.
          case "w:tab": case "w:ptab": if (!hidingInstr()) push(finish({ ...o, link: linkNow() || o.link }, "\t")); break;
          case "w:br": if (c.a["w:type"] === "page") ctx.pageBreak = true; else if (c.a["w:type"] !== "column") push(finish(o, "\n")); break;
          case "w:cr": push(finish(o, "\n")); break;
          case "w:noBreakHyphen": push(finish(o, "-")); break;
          case "w:footnoteReference": case "w:endnoteReference": {
            const k = c.n === "w:footnoteReference" ? "footnote" : "endnote", key = `${k}:${c.a["w:id"]}`;
            if (!noteText.has(key)) break;
            if (!fnOrder.has(key)) fnOrder.set(key, String(fnOrder.size + 1));
            push({ atom: "fn", id: fnOrder.get(key) });
            break;
          }
          case "w:drawing": case "w:pict": case "w:object": case "mc:AlternateContent": drawing(c, o); break;
          // A comment on a point, with no words marked: on the words around it.
          case "w:commentReference": mark(c.a["w:id"], { block: ctx.index, from: len, to: len, cell: ctx.cell }); break;
          case "w:sym": { const ch = parseInt(c.a["w:char"] || "", 16), t = ch ? symbolOf(c.a["w:font"], ch) : null; if (t) push(finish(o, t)); else if (ch) counts.symbols = (counts.symbols || 0) + 1; break; }
        }
      }
    }
    function drawing(c, o) {
      const s = JSON.stringify(c);
      if (c.n === "w:object" && !/v:imagedata|a:blip/.test(s)) { counts.objects++; return; }
      if (s.includes('"c:chart"') || s.includes("/chart\"")) { counts.charts++; return; }
      if (s.includes("dgm:relIds")) { counts.drawings++; return; }
      // A text box: its words come in after the paragraph it stands in.
      if (s.includes("w:txbxContent")) {
        const from = c.n === "mc:AlternateContent" ? kid(c, "mc:Choice") || kid(c, "mc:Fallback") : c;
        const box = within(from, "w:txbxContent")[0];
        if (box) (ctx.boxes ||= []).push(...box.c.filter((x) => x.n === "w:p" || x.n === "w:tbl"));
      }
      const blip = /"n":"a:blip","a":\{[^}]*"r:embed":"([^"]+)"/.exec(s) || /"n":"v:imagedata","a":\{[^}]*"r:id":"([^"]+)"/.exec(s);
      const link = /"n":"a:blip","a":\{[^}]*"r:link":"([^"]+)"/.exec(s);
      if (!blip) { if (link) counts.outside++; else if (!s.includes("w:txbxContent") && !s.includes("v:textbox")) counts.drawings++; return; }
      const src = picture(blip[1], ctx.rels || docRels);
      if (!src) return;
      const alt = (/"n":"wp:docPr","a":\{[^}]*"descr":"((?:[^"\\]|\\.)*)"/.exec(s)?.[1] ?? /"n":"wp:docPr","a":\{[^}]*"title":"((?:[^"\\]|\\.)*)"/.exec(s)?.[1] ?? "");
      const ex = /"n":"wp:extent","a":\{"cx":"(\d+)","cy":"(\d+)"/.exec(s);
      push({ atom: "img", src, alt: JSON.parse(`"${alt}"`).replace(/\s+/g, " ").trim().slice(0, 300), ...(ex ? { w: Math.round(Number(ex[1]) / EMU), h: Math.round(Number(ex[2]) / EMU) } : {}), floating: s.includes('"wp:anchor"') });
    }
    walk(p, {});
    return out;
  }

  const d0 = (src) => pictures.get(String(src).replace(/^assets\//, ""));

  // ---------- the body, block by block
  const body = kid(doc, "w:body");
  if (!body) throw new DocxError("its document has no body");
  const sect = kid(body, "w:sectPr");
  const pg = kid(sect, "w:pgSz"), mar = kid(sect, "w:pgMar");
  const textPx = Math.max(200, ((twips(pg?.a["w:w"]) || 12240) - twips(mar?.a["w:left"] ?? 1440) - twips(mar?.a["w:right"] ?? 1440)) / 15);
  const blocks = [];
  let title = null, tocAt = -1;
  const lastNum = new Map();           // a list (its abstract numbering) -> it is going on
  let listGoing = null;

  function paragraph(p, opt = {}) {
    const boxes = [];
    one(p, opt, boxes);
    for (const x of boxes) (x.n === "w:tbl" ? table(x) : paragraph(x, opt));
  }
  function one(p, { inCell = false } = {}, boxes) {
    const pPr = kid(p, "w:pPr");
    const sid = val(kid(pPr, "w:pStyle")), sk = styleKind(sid) || {};
    const own = chain(sid)[0];
    const ctx = { index: blocks.length, heading: sk.kind === "h" || sk.kind === "title", size: own?.size || null, font: own?.font || null, cell: null, boldAll: false, noteText: sk.kind === "notetext" };
    // Equations alone in their line: equation blocks.
    const maths = kids(p, "m:oMathPara");
    if (maths.length && !inCell && !within(p, "w:t").some((t) => (t.t || "").trim() && !maths.some((m) => within(m, "w:t").includes(t)))) {
      const tex = maths.flatMap((m) => { const os = kids(m, "m:oMath"); return (os.length ? os : [m]).map((x) => ommlToTex(x)); }).filter(Boolean);
      if (tex.length) { for (const t of tex) blocks.push({ type: "code", lang: "math", dollars: true, text: t, indent: 0 }); return; }
    }
    let runs = runsOf(p, ctx);
    boxes.push(...(ctx.boxes || []));
    const plain = runs.map((r) => r.text || "").join("");
    const jc = val(kid(pPr, "w:jc"));
    const align = { center: "center", right: "right", end: "right", both: "justify", distribute: "justify" }[jc] || null;
    const attrs = align ? { align } : {};
    if (ours) { const sp = kid(pPr, "w:spacing"), line = Number(sp?.a["w:line"]); if (line && sp.a["w:lineRule"] === "auto" && line !== 276) { const k = Math.round((line / 240 / 1.15) * 100) / 100; if (k >= 1 && k <= 3) attrs.spacing = k; } }
    const pageBreakBefore = on(kid(pPr, "w:pageBreakBefore")) && !!kid(pPr, "w:pageBreakBefore");
    if (pageBreakBefore && blocks.length) blocks.push({ type: "divider", page: true, indent: 0 });
    const brk = ctx.pageBreak;
    // Empty: a line across (a border under), a page break, or nothing.
    if (!plain.trim() && !runs.some((r) => r.atom)) {
      if (brk) blocks.push({ type: "divider", page: true, indent: 0 });
      else if (kid(pPr, "w:pBdr", "w:bottom")) blocks.push({ type: "divider", indent: 0 });
      return;
    }
    // A picture alone in its line is a picture block.
    const pics = runs.filter((r) => r.atom === "img");
    if (pics.length === 1 && !plain.trim() && runs.length === 1 && !inCell) {
      // Its width on the page, unless it is at its own size (and that fits).
      const r = pics[0], own = r.w ? pictureSize(d0(r.src)) : null;
      const natural = own && Math.abs(own.w - r.w) <= 2 && own.w <= textPx;
      const w = r.w && !natural ? Math.round((Math.min(r.w, textPx) / textPx) * 100) : null;
      blocks.push({ type: "image", src: r.src, alt: r.alt || "", ...(w && w < 97 ? { width: w } : {}), ...(align === "center" || align === "right" ? { float: align } : {}), indent: 0 });
      if (brk) blocks.push({ type: "divider", page: true, indent: 0 });
      return;
    }
    runs = runs.map((r) => (r.atom === "img" ? { atom: "img", src: r.src, alt: r.alt, ...(r.w && r.h ? { dim: `=${r.w}x${r.h}` } : {}) } : r));
    const inl = () => normRuns(runs.filter((r) => r.atom || r.text !== undefined).map(({ sup, sub, ...r }) => r));
    const push = (b) => { blocks.push({ attrs, indent: 0, ...b }); if (brk) blocks.push({ type: "divider", page: true, indent: 0 }); };
    // OpenRender's own contents list: its heading line, then a line per heading that only links to it.
    if (sk.kind === "tocheading") { tocAt = blocks.length; blocks.push({ type: "toc", attrs: {}, indent: 0 }); return; }
    if (sk.kind === "tocline" || (tocAt >= 0 && tocAt === blocks.length - 1 && runs.length && runs.every((r) => r.link?.startsWith("#bookmark:")))) {
      if (tocAt >= 0) {
        tocAt = blocks.length - 1;
        // the levels it lists (TOC \o "1-2"): kept when the doc has deeper headings
        const m = /TOC\s+\\o\s+"1-(\d)"/.exec(within(p, "w:instrText").map((x) => x.t).join(""));
        if (m) blocks[tocAt].tocDepth = Number(m[1]);
      }
      return;
    }
    tocAt = -1;
    if (sk.kind === "title") { if (!title && !inCell) { title = plain.replace(/\s+/g, " ").trim(); return; } return push({ type: "h1", inl: inl() }); }
    if (sk.kind === "h") return push({ type: `h${sk.level}`, inl: inl().map(({ b, ...r }) => r) });
    if (sk.kind === "quote") return push({ type: "quote", inl: inl() });
    // Word's Subtitle and Caption: paragraphs that keep the style (shown as such, and given back in Word)
    if ((sk.kind === "subtitle" || sk.kind === "caption") && !inCell) return push({ type: "p", inl: inl(), attrs: { ...attrs, style: sk.kind } });
    if (sk.kind === "callout") { const fill = kid(pPr, "w:shd")?.a["w:fill"]; return push({ type: "callout", kind: CALLOUT_BACK[String(fill || "").toLowerCase()] || "note", inl: inl() }); }
    if (sk.kind === "code" || (plain.trim() && runs.every((r) => r.atom ? false : r.code || !r.text.trim()))) {
      const text = plain.replace(/\u00a0/g, " ");
      const prev = blocks[blocks.length - 1];
      if (prev?.type === "code" && prev.fromWord && !ours) { prev.text += "\n" + text; return; }
      return push({ type: "code", text, fromWord: true });
    }
    // OpenRender's footnotes at the end: a number raised, then its words.
    if (sk.kind === "notetext" && ours) {
      const n = runs.find((r) => r.text?.trim());
      const m = n && /^\s*(\d+)\s*$/.exec(n.text);
      if (m) { const rest = runs.slice(runs.indexOf(n) + 1); if (rest[0]?.text) rest[0] = { ...rest[0], text: rest[0].text.replace(/^ /, "") }; fnBlocks.push({ type: "footnote", fid: m[1], inl: normRuns(rest.map(({ sup, sub, ...r }) => r)), attrs: {}, indent: 0 }); return; }
    }
    // Lists: the paragraph's own numbering, else its style's.
    const numPr = kid(pPr, "w:numPr") || styleNum(sid);
    const numId = val(kid(numPr, "w:numId")), ilvl = Math.min(8, Number(val(kid(numPr, "w:ilvl"))) || 0);
    const list = numId && numId !== "0" ? listOf(numId, ilvl) : null;
    const box = /^\s*([☐☒☑✓✔]|\[[ xX]\])\s*/.exec(plain);
    if (list || (box && (own?.name === "list paragraph" || ours))) {
      if (box) { let cut = box[0].length; runs = runs.map((r) => { if (!cut || r.atom) return r; const k = Math.min(cut, r.text.length); cut -= k; return { ...r, text: r.text.slice(k) }; }).filter((r) => r.atom || r.text); }
      if (box || list?.bullet && /^[☐☒]/.test(plain)) {
        const checked = /[☒☑✓✔xX]/.test(box?.[1] || "");
        // (the writer greys what is done: that grey is the box's, not the words')
        // (without numbering, its level is its indent: OpenRender's writer steps 360 twips a level)
        const left = twips(kid(pPr, "w:ind")?.a["w:left"] ?? kid(pPr, "w:ind")?.a["w:start"]), level = list ? ilvl : Math.max(0, Math.min(8, Math.round((left - 360) / 360)));
        return push({ type: "check", checked, inl: checked && ours ? normRuns(inl().map(({ color, ...r }) => (color === "#6b7280" ? r : { ...r, color }))) : inl(), indent: level });
      }
      if (list.bullet) { listGoing = null; return push({ type: "bullet", inl: inl(), indent: ilvl }); }
      const key = `${list.abs}:${numId}`, going = lastNum.get(key);
      const b = { type: "number", inl: inl(), indent: ilvl };
      if (ilvl === 0 && going == null && list.start !== 1) b.start = list.start;
      lastNum.set(key, true);
      return push(b);
    }
    // OpenRender's toggles: "▸ " and the summary in bold.
    if (ours && /^▸ /.test(plain)) { let cut = 2; runs = runs.map((r) => { if (!cut || r.atom) return r; const k = Math.min(cut, r.text.length); cut -= k; return { ...r, text: r.text.slice(k) }; }).filter((r) => r.atom || r.text); return push({ type: "toggle", inl: inl().map(({ b, ...r }) => r) }); }
    const ind = twips(kid(pPr, "w:ind")?.a["w:left"] ?? kid(pPr, "w:ind")?.a["w:start"]);
    return push({ type: "p", inl: inl(), indent: ours && ind >= 360 ? Math.min(6, Math.round(ind / 360)) : 0 });
  }

  // A table: its rows of cells, a cell's paragraphs one after another in it; merged cells as empty ones beside them.
  let tables = 0;
  function table(tbl) {
    const rows = [], from = changes.length, nth = tables++;
    let header = false, aligns = [];
    const trs = kids(tbl, "w:tr");
    for (const [ri, tr] of trs.entries()) {
      late();
      if (ri === 0) header = !!kid(tr, "w:trPr", "w:tblHeader") && on(kid(tr, "w:trPr", "w:tblHeader"));
      const row = [];
      for (const tc of [...kids(tr, "w:tc"), ...kids(tr, "w:sdt").flatMap((s) => kids(kid(s, "w:sdtContent"), "w:tc"))]) {
        const tcPr = kid(tc, "w:tcPr"), span = Math.max(1, Math.min(50, Number(val(kid(tcPr, "w:gridSpan"))) || 1));
        const vm = kid(tcPr, "w:vMerge"), cont = vm && val(vm) !== "restart";
        const cell = [];
        if (!cont) {
          for (const x of tc.c) {
            if (x.n === "w:tbl") { counts.nested++; for (const row of kids(x, "w:tr")) { const words = within(row, "w:t").map((t) => t.t).join(" ").trim(); if (words) cell.push({ text: (cell.length ? "\n" : "") + words }); } continue; }
            if (x.n !== "w:p") continue;
            const ctx = { index: blocks.length, cell: `${ri}:${row.length}`, boldAll: false, heading: false };
            const pPr = kid(x, "w:pPr");
            const rs = runsOf(x, ctx).map(({ sup, sub, ...r }) => (r.atom === "img" ? { atom: "img", src: r.src, alt: r.alt, ...(r.w && r.h ? { dim: `=${r.w}x${r.h}` } : {}) } : r));
            if (!rs.length) continue;
            const numPr = kid(pPr, "w:numPr"), lead = numPr ? (listOf(val(kid(numPr, "w:numId")), 0)?.bullet === false ? "1. " : "• ") : "";
            if (cell.length) cell.push({ text: "\n" });
            if (lead) cell.push({ text: lead });
            cell.push(...rs);
            if (ri === 1 && row.length >= aligns.length) aligns[row.length] = { center: "center", right: "right", end: "right" }[val(kid(pPr, "w:jc"))] || "";
          }
        }
        row.push(normRuns(cell));
        for (let k = 1; k < span; k++) row.push([]);
      }
      rows.push(row);
    }
    if (!rows.length) return void tables--;
    for (const c of changes.slice(from)) c.table = nth;
    // A header row in bold all through: the bold is the header's.
    if (header || (rows.length > 1 && rows[0].every((c) => c.every((r) => r.atom || r.b || !r.text?.trim())) && rows[0].some((c) => c.length))) { header = true; rows[0] = rows[0].map((c) => c.map(({ b, ...r }) => r)); }
    const w = Math.max(...rows.map((r) => r.length));
    const bd = kid(tbl, "w:tblPr", "w:tblBorders");
    const nil = (side) => /^(nil|none)$/.test(val(kid(bd, `w:${side}`)) || "");
    const borders = !bd ? "all" : ["top", "left", "bottom", "right", "insideH", "insideV"].every(nil) ? "none" : nil("insideV") && nil("left") && nil("right") ? "rows" : "all";
    blocks.push({ type: "table", rows: rows.map((r) => Array.from({ length: w }, (_, k) => r[k] || [])), aligns: Array.from({ length: w }, (_, k) => aligns[k] || ""), header, borders, width: "", indent: 0 });
  }

  let sections = 0;
  const changes = [];            // each tracked change: {del, author, at, text, table: which table it is in}
  function walkBody(node) {
    for (const c of node.c) {
      late();
      if (c.n === "w:p") {
        const at = blocks.length;
        paragraph(c);
        // (its id, as Word keeps it: which of two lines that read the same it is, when it comes back)
        const pid = c.a["w14:paraId"];
        if (pid && blocks.length > at && /^[0-9A-Fa-f]{8}$/.test(pid)) blocks[at].pid = pid.toUpperCase();
        // The end of a section of the Word file (its page size and turn, its header and footer): where it was is kept.
        if (kid(kid(c, "w:pPr"), "w:sectPr") && node === body) blocks.push({ type: "divider", page: true, section: ++sections, indent: 0 });
      } else if (c.n === "w:tbl") table(c);
      else if (c.n === "w:sdt") {
        const gal = JSON.stringify(kid(c, "w:sdtPr") || {});
        if (/Table of Contents/i.test(gal)) { blocks.push({ type: "toc", attrs: {}, indent: 0 }); continue; }
        const s = kid(c, "w:sdtContent"); if (s) walkBody(s);
      } else if (c.n === "w:customXml") walkBody(c);
      else if (c.n === "w:altChunk") counts.inside++;
      else if (c.n === "w:ins" || c.n === "w:moveTo") { counts.tracked++; if (!before) walkBody(c); }
      else if (c.n === "w:del" || c.n === "w:moveFrom") { counts.tracked++; if (before) walkBody(c); }
      else if (c.n === "mc:AlternateContent") { const pick = kid(c, "mc:Choice") || kid(c, "mc:Fallback"); if (pick) walkBody(pick); }
    }
  }
  walkBody(body);

  // Footnotes and endnotes as the text called on them, after it.
  for (const [key, n] of fnOrder) {
    const k = key.split(":")[0], paras = noteText.get(key) || [];
    const runs = [];
    for (const p of paras) {
      const ctx = { index: blocks.length, cell: "note", rels: noteParts[k] };
      const rs = runsOf(p, ctx).filter((r) => !r.atom).map(({ sup, sub, ...r }) => r);
      if (runs.length && rs.length) runs.push({ text: "\n" });
      runs.push(...rs);
    }
    if (runs[0]?.text) runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, "") };
    fnBlocks.push({ type: "footnote", fid: n, inl: normRuns(runs.filter((r) => r.text)), attrs: {}, indent: 0 });
  }
  // (OpenRender's own: the line across before its notes is the writer's.)
  if (ours && fnBlocks.length && blocks[blocks.length - 1]?.type === "divider" && !blocks[blocks.length - 1].page) blocks.pop();
  // A mark with no note to it is the number it showed.
  const have = new Set(fnBlocks.map((b) => b.fid));
  const unmarked = (runs) => (runs || []).map((r) => (r.atom === "fn" && !have.has(r.id) ? { text: r.id } : r));
  for (const b of blocks) { if (b.inl) b.inl = unmarked(b.inl); if (b.rows) b.rows = b.rows.map((row) => row.map(unmarked)); }
  blocks.push(...fnBlocks);

  // Links to a bookmark: to the heading it is in, else only words.
  const hs = headings(blocks), slugAt = new Map(hs.map((h) => [h.index, h.slug]));
  const fix = (runs) => (runs || []).map((r) => {
    if (!r.link?.startsWith("#bookmark:")) return r;
    const at = bookmarkAt.get(r.link.slice(10)), s = at != null ? slugAt.get(at) ?? slugAt.get(at + 1) : null;
    const { link, ...rest } = r;
    return s ? { ...rest, link: `#${s}` } : rest;
  });
  // OpenRender's code blocks' languages (a bookmark _oaLang_<name>), and its contents' depth when it lists fewer levels
  // than the doc has
  for (const [name, at] of bookmarkAt) {
    const m = /^_oaLang_(.+)$/.exec(name);
    if (m && blocks[at]?.type === "code" && !blocks[at].lang) blocks[at].lang = m[1].replace(/_([0-9a-f]+)_/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  }
  const deepest = Math.max(0, ...blocks.filter((b) => /^h[1-6]$/.test(b.type)).map((b) => Number(b.type[1])));
  for (const b of blocks) if (b.type === "toc") { if (b.tocDepth && b.tocDepth < deepest) b.depth = b.tocDepth; delete b.tocDepth; }
  for (const b of blocks) { if (b.inl) b.inl = normRuns(fix(b.inl)); if (b.rows) b.rows = b.rows.map((row) => row.map((c) => normRuns(fix(c)))); delete b.fromWord; }
  // One line whose look changes more than RUNS_MAX times (120,000 bold and plain pieces fit under the node budget): its
  // Markdown and the words compared for tracked changes would hold the server up, so the file is refused as too big.
  for (const b of blocks) if ((b.inl?.length || 0) > RUNS_MAX || b.rows?.some((row) => row.some((c) => c.length > RUNS_MAX))) {
    throw new DocxError(`it has more in it than fits here: a paragraph whose look changes more than ${RUNS_MAX.toLocaleString("en-US")} times`);
  }

  // Comments: on the words between where each starts and ends, with a little text either side to find them by.
  const comments = [];
  const textOfBlock = (b) => (b?.inl || []).map((r) => (r.atom ? "" : r.text)).join("");
  for (const m of marks) {
    const c = commentText.get(m.id);
    if (!c || !c.text) continue;
    const b = blocks[m.block];
    let t = b && !m.cell ? textOfBlock(b) : null;
    if (t == null && b?.rows && m.cell) { const [ri, ci] = m.cell.split(":").map(Number); t = (b.rows[ri]?.[ci] || []).map((r) => (r.atom ? "" : r.text)).join(""); }
    if (t == null) t = "";
    const to = m.to == null || m.to < 0 ? t.length : m.to;
    let quote = t.slice(m.from, to);
    let from = m.from;
    if (!quote.trim()) { quote = t.trim().slice(0, 200); from = t.indexOf(quote); }
    // (on words taken out since: kept without words, so what was said under it still finds the doc's own comment)
    if (!quote.trim()) { quote = ""; from = 0; }
    comments.push({ id: m.id, quote, before: t.slice(Math.max(0, from - 40), from), after: t.slice(from + quote.length, from + quote.length + 40), author: c.author, text: c.text, paraId: c.paraId, at: c.at, replies: [], resolved: doneOf.get(c.paraId) === true });
  }
  // Replies: a comment whose paragraph answers another's goes under it.
  const byPara = new Map(comments.map((c) => [c.paraId, c]));
  for (const [id, c] of commentText) {
    const parent = c.paraId && parentOf.get(c.paraId);
    if (!parent || !byPara.has(parent) || !c.text) continue;
    byPara.get(parent).replies.push({ author: c.author, text: c.text, at: c.at });
    const i = comments.findIndex((x) => x.id === id);
    if (i >= 0) comments.splice(i, 1);
  }

  // What didn't come along, a sentence each.
  // (A footer that only numbers the pages, as OpenRender's own Word file has, loses nothing: a doc's PDF and Word file
  // number their pages anyway.)
  const words = (x) => (!x ? "" : x.n === "w:t" ? x.t || "" : (x.c || []).map(words).join(""));
  const heads = [...docRels.values()].filter((r) => r.type === "header" || r.type === "footer");
  const onlyNumbers = heads.length && heads.every((r) => { const x = xml(r.target); return !!x && !/[^\d\s]/.test(words(x)); });
  const headFoot = (kids(sect, "w:headerReference").length || kids(sect, "w:footerReference").length || heads.length) && !onlyNumbers;
  counts.formats = within(body, "w:rPrChange").length + within(body, "w:pPrChange").length;
  if (counts.equations) say(`${counts.equations === 1 ? "An equation" : `${counts.equations} equations`} OpenRender couldn't read came in as plain words.`);
  if (counts.symbols) say(`${counts.symbols === 1 ? "A sign" : `${counts.symbols} signs`} from a symbol font with no letter like it ${counts.symbols === 1 ? "was" : "were"} left out.`);
  if (counts.boxes) say(`${counts.boxes === 1 ? "A text box" : `${counts.boxes} text boxes`} didn't come in.`);
  if (counts.charts) say(`${counts.charts === 1 ? "A chart" : `${counts.charts} charts`} didn't come in: in Word, copy ${counts.charts === 1 ? "it" : "them"} as a picture first.`);
  if (counts.drawings) say(`${counts.drawings === 1 ? "A shape or drawing" : `${counts.drawings} shapes and drawings`} didn't come in.`);
  if (counts.objects) say(`${counts.objects === 1 ? "An embedded file" : `${counts.objects} embedded files`} didn't come in.`);
  if (counts.oddPictures.size) say(`Pictures in a format a browser can't show (${[...counts.oddPictures].join(", ")}) didn't come in.`);
  if (counts.lostPictures.size) say(`${counts.lostPictures.size === 1 ? "A picture is" : `${counts.lostPictures.size} pictures are`} missing from the file or damaged in it, so ${counts.lostPictures.size === 1 ? "it" : "they"} didn't come in.`);
  if (counts.inside) say(`${counts.inside === 1 ? "A part of it that is a whole file of its own (a web page, say)" : `${counts.inside} parts of it that are whole files of their own (web pages, say)`} didn't come in: open it in Word, save it, and bring that in.`);
  if (counts.outside) say(`${counts.outside === 1 ? "A picture" : `${counts.outside} pictures`} linked from outside the file didn't come in.`);
  if (counts.nested) say("A table inside a table came in as its words in the cell.");
  if (refused) say(`Only the first ${L.pictures.toLocaleString("en-US")} pictures came in; ${refused.toLocaleString("en-US")} more didn't.`);
  const dropped = [...commentText.values()].filter((c) => c.text).length - comments.length - comments.reduce((n, c) => n + c.replies.length, 0);
  if (dropped > 0) say(`${dropped === 1 ? "A comment" : `${dropped} comments`} on words that aren't in the doc didn't come in.`);
  if (!title && core) { const t = (kid(core, "dc:title")?.t || "").replace(/\s+/g, " ").trim(); if (t) title = t; }
  // A4 (210 mm wide, 11906 twips), as Word in most of the world: the doc keeps it for its print and its Word file.
  const paper = Math.abs((twips(pg?.a["w:w"]) || 0) - 11906) < 60 ? "a4" : null;
  // Numbered headings (1, 1.1 from a list on the heading styles): the number's form for each level, "%1.%2" and so on.
  const headNum = [];
  for (const [sid, sty] of styles) {
    const k = sty.type === "paragraph" ? styleKind(sid) : null;
    const np = k?.kind === "h" ? styleNum(sid) : null;
    if (!np) continue;
    const n = nums.get(String(val(kid(np, "w:numId")))), lv = n && abstract.get(n.abs)?.get(Number(val(kid(np, "w:ilvl"))) || 0);
    if (lv && lv.fmt === "decimal" && /%\d/.test(lv.text)) headNum[k.level - 1] = lv.text;
  }
  const landscape = within(body, "w:pgSz").some((x) => x.a["w:orient"] === "landscape");
  return { source, untracked, sentMark, footMark, lastBy, lastAt, title, blocks, pictures, comments, notes, ours, app, paper, counts, changes, sections, headFoot, landscape, headNum: headNum.length ? Array.from(headNum, (x) => x || null) : null };
}

// ---------- in

// The most tracked changes a Word file brings in as suggestions.
export const SUGGEST_MAX = 300;
const BESIDE = 40;             // lines looked at each way beside a reworded one, for one taken out that it reads like

// The changes that reword a line with words of the one beside it that she took out (by the lines of what they were made
// against; the two may be one change): [the rewording, the taking out, its line, the other's, whether it now reads more
// like that other one].
export function besides(list, base) {
  const partsOf = (x) => (x.kind === "group" ? x.parts || [] : [x]), words = (bi) => (base[bi] ? plainOf(base[bi]) : ""), split = (t) => String(t || "").toLowerCase().match(/\p{N}+(?:[.,:/]\p{N}+)+|[\p{L}\p{N}]+/gu) || [], gone = new Map(), out = [];
  for (const x of list) for (const p of partsOf(x)) if (p.kind === "del" && !ofTable(p) && Number.isInteger(p.hint) && base[p.hint]) gone.set(p.hint, x);
  // (of two lines that read the same, either may be the one that is said to be out)
  const first = new Map(); for (const g of gone.keys()) if (!first.has(words(g))) first.set(words(g), g);
  const goneAt = (l) => (gone.has(l) ? l : base[l] && words(l) ? first.get(words(l)) : null);
  if (gone.size) for (const x of list) for (const p of partsOf(x)) {
    if (p.kind !== "text" || ofTable(p) || !p.text || !base[p.hint]) continue;
    const own = words(p.hint), at = own.indexOf(`${p.before || ""}${p.quote || ""}`), i = Math.max(0, at) + (p.before || "").length, mine = own.slice(0, i) + p.text + own.slice(i + (p.quote || "").length), has = new Set(split(own)), news = split(p.text).filter((w) => !has.has(w));
    const far = alike(mine, own), seen = new Set();
    // (some lines each way: what she took out further off is no neighbour of this one)
    for (const step of [-1, 1]) for (let l = p.hint + step, k = 0, t; k < BESIDE && (t = goneAt(l)) != null; l += step, k++) {
      if (seen.has(t)) continue;
      seen.add(t);
      const other = words(t), its = new Set(split(other)); let n = 0;
      while (n < i + p.text.length && mine[n] === other[n]) n++;
      const reads = n >= i + Math.max(5, Math.min(p.text.length, 6)) || alike(mine, other) > far;      // ("The" alone says nothing)
      if (reads || n >= i + Math.min(2, p.text.length) || (news.length && news.filter((w) => its.has(w)).length * 2 >= news.length)) out.push([x, gone.get(t), p.hint, t, reads]);
    }
  }
  return out;
}

// limits: what a file may unpack to and how long reading it may take, less on the hosted site.
export function openDocxIn({ store, docs, comments = null, limits = {} }) {
  function read(buf) {
    try { return readDocx(buf, { limits }); } catch (e) {
      if (e instanceof DocxError) throw new StoreError(400, `Can't read this file: ${e.message}`);
      if (e instanceof ZipTooBig) throw new StoreError(400, `Can't import this file: ${e.message}`);
      throw e;
    }
  }
  // A Word file's words for a doc that is open, where the page puts them (at the caret or at the end, one Undo): its
  // pictures go into that doc's assets under names none of its pictures has. Its comments stay behind (how many is said).
  function into(id, buf) {
    store.get(id);
    const d = read(buf);
    const has = (name) => { try { store.readFile(id, `assets/${name}`); return true; } catch { return false; } };
    const named = new Map(), used = new Set();
    for (const [name] of d.pictures) {
      let n = name;
      for (let k = 2; has(n) || used.has(n); k++) n = name.replace(/(\.[^.]+)?$/, (x) => `-${k}${x}`);
      used.add(n);
      named.set(`assets/${name}`, `assets/${n}`);
    }
    const blocks = JSON.parse(JSON.stringify(d.blocks), (k, v) => (k === "src" && named.has(v) ? named.get(v) : v));
    const markdown = serializeDoc(blocks);
    if (markdown.length > MAX_MD) throw new StoreError(413, "Can't put this file in: its text is more than a doc holds (5 MB)");
    for (const [name, data] of d.pictures) store.writeFile(id, named.get(`assets/${name}`), data, { more: true });
    const notes = [...d.notes];
    if (d.headFoot) notes.push("Its header and footer stay in the Word file: a doc has none.");
    if (d.counts.tracked) notes.push("Its tracked changes came in as they stand: what was added is in, what was taken out isn't.");
    return { markdown, words: wordCount(blocks).words, comments: d.comments.filter((c) => c.quote).length, notes };
  }
  // Tracked changes: the text as it was before them (m0), and each change a suggestion on it by who made it in Word
  // (at most SUGGEST_MAX: more than that come in as they stand, said, so a file of many small changes can't hold the
  // server up; each step is linear in the file).
  function tracked(buf, d, titled, md) {
    let md0 = md, sgs = [], comments0 = null, tableChanges = 0, tooMany = 0, pids0 = titled(d.blocks).map((b) => b.pid || null);
    if (d.counts.tracked && d.counts.tracked <= SUGGEST_MAX) {
      try {
        const b0 = readDocx(buf, { limits, before: true });
        // A table's tracked changes are suggestions cell by cell, row by row, or one for the table where they only make
        // it together (doc-table-edits.js). One that can't be told apart at all (its header or look changed too): its
        // tracked changes come in as they stand, the table as it is after them, said.
        const tablesAfter = d.blocks.filter((b) => b.type === "table"), tablesBefore = b0.blocks.filter((b) => b.type === "table");
        if (tablesAfter.length === tablesBefore.length) {
          let k = 0;
          b0.blocks = b0.blocks.map((b) => {
            if (b.type !== "table") return b;
            const t = tablesAfter[k++];
            if (JSON.stringify(t.rows) === JSON.stringify(b.rows) || cellsApart([b], 0, b, t)) return b;
            tableChanges++;
            return t;
          });
        }
        const m0 = serializeDoc(titled(b0.blocks));
        pids0 = titled(b0.blocks).map((b) => b.pid || null);
        let list = m0 !== md ? suggestionsFor(m0, md, { cells: true, apart: true }) : [];
        // (one change may make many: a <w:del> around many paragraphs; past SUGGEST_MAX they come in as they stand)
        if (list.length > SUGGEST_MAX) { tooMany = list.length; list = []; }
        // Who made each: the changes and the suggestions are both in the order of the words, so each suggestion takes the
        // next changes whose words are in it (a word replaced is two, taken out and put in), else the next one. In a table
        // they are not (its cells come first, then its rows and columns): there it takes the first of that table's own
        // that is in it; a table that is one suggestion takes them all, by all who made them.
        const a0 = parseDoc(m0), left = new Set(d.changes), isTable = (bi) => a0[bi]?.type === "table";
        const whose = (x) => {
          const parts = x.kind === "group" ? x.parts : [x], whole = x.kind === "group" ? parts.find((p) => p.kind === "del" && isTable(p.hint)) : null;
          const nth = whole || ofTable(x) ? a0.slice(0, (whole || x).hint).filter((b) => b.type === "table").length : undefined;
          const words = parts.flatMap((p) => [p.quote, p.text, p.markdown, p.blockText, ofTable(p) ? describeSuggestion(p) : ""]).filter(Boolean).join(" ").slice(0, 20000);
          const has = (c) => words.includes(c.text.trim()), own = [...left].filter((c) => c.table === nth);
          const at = nth == null ? 0 : Math.max(0, own.findIndex((c) => c.text.trim() && has(c)));
          let k = at;
          if (whole) k = own.length; else while (k < own.length && k < at + 4 && has(own[k])) k++;
          const took = own.slice(at, Math.max(k, at + 1)), first = took[0] || d.changes[d.changes.length - 1] || {};
          for (const c of took) left.delete(c);
          const by = [...new Set(took.map((c) => c.author).filter(Boolean))];
          // (a word replaced: taken out by one, put in by another, each half goes back out to Word under its own name)
          const put = x.kind === "text" && x.quote && x.text ? took.find((c) => !c.del && c.author) : null, out = took.find((c) => c.del && c.author);
          const two = put && out && (put.author !== out.author || put.at !== out.at);
          return { author: x.kind === "group" && by.length ? by.join(", ") : two ? out.author : first.author, at: two ? out.at : first.at, ...(two ? { ins: { name: put.author.slice(0, 60), at: put.at } } : {}) };
        };
        sgs = list.map((x) => { const c = whose(x); return { ...x, author: { name: (c.author || "Word").slice(0, 60), kind: "person" }, at: c.at, ...(c.ins ? { insBy: c.ins } : {}) }; });
        if (sgs.length) { md0 = m0; comments0 = b0.comments; for (const [n, data] of b0.pictures) if (!d.pictures.has(n)) d.pictures.set(n, data); }
        else pids0 = titled(d.blocks).map((b) => b.pid || null);
      } catch { sgs = []; md0 = md; pids0 = titled(d.blocks).map((b) => b.pid || null); }
    }
    return { md0, sgs, comments0, tableChanges, tooMany, pids0 };
  }
  // The doc a file was exported from (its custom properties say), when that doc is here and can be written.
  // (One with words changed in Word without tracking them comes back too when what went out is kept here (lib/docs.mjs
  // keepSent): those changes are told apart from what changed here since. Else, they would be lost without a word, so it
  // comes in as a new doc to compare, as any Word file does.)
  function sourceOf(buf) {
    let id = null, d = null;
    try { d = read(buf); id = d.source; } catch { return null; }
    try {
      const a = id && store.get(id);
      if (!a || a.type !== "doc" || a.readOnly) return null;
      return !d.untracked || docs.sentOf?.(id, d.sentMark, { peek: true }) ? id : null;
    } catch { return null; }
  }
  // A Word file of this doc, come back (sent out, changed in Word): its tracked changes become suggestions on the doc, by
  // who made them, and its comments that aren't the doc's own already become comments here. Nothing else in the doc
  // changes; the person accepts or rejects each. The words of the doc are matched as they are now, so what changed on
  // either side since it went out stays.
  // list: suggestions made on base (their hints its blocks), put on here's blocks; unsure (with why) where it can't be told.
  // (lined: the parts whose own line here is known that way, beyond doubt)
  const lined = new WeakSet();
  const turned = new WeakSet();       // rewordings that make a line into what another one was (back, below)
  // also: what went out, where base is the file as it came (two lines that read the same there count too).
  // ids: the paragraph ids of base's lines (as they came) and of what went out ({base, went, wentBlocks}), or null.
  function onLines(list, base, here, adds, also = null, ids = null) {
    // (lines that read the same are told by their words, whatever kind of line: a list item she adds reads like a paragraph)
    const map = new Map(blockPairs(base, here)), words = (b) => (b ? plainOf(b) : ""), key = (b) => words(b).replace(/\s+/g, " ").trim() || blockKey(b);
    const count = (bs, k) => bs.reduce((n, b) => n + (key(b) === k), 0);
    const short = (t) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > 40 ? `${t.slice(0, 39)}…` : t; };
    const after = (bs, k) => bs.flatMap((b, i) => (key(b) === k ? [i ? `after “${short(words(bs[i - 1]))}”` : "at the top"] : []));
    // (paired: lines here that were there when it went; also lines she took out without tracking, which the file as it came
    // hasn't, seen in what went out)
    const alsoHere = also ? new Map(blockPairs(also, here).map(([w, j]) => [j, w])) : null, alsoBase = also ? new Map(blockPairs(also, base).map(([w, b]) => [b, w])) : null;
    const paired = new Set([...map.values(), ...(alsoHere ? alsoHere.keys() : [])]), isText = (b) => !!b && b.inl != null;
    // A line here that is another line of what went out than hers (hers he took out, and one that reads much like it took
    // its place in the pairing): not hers.
    for (const [bi, j] of map) if (alsoHere && alsoHere.has(j) && alsoBase.has(bi) && alsoHere.get(j) !== alsoBase.get(bi)) map.delete(bi);
    // A short line ("TBD") paired across another that kept its place: one of the two moved, and a short line is too often
    // somewhere else as well to be sure it is the one.
    const crossed = (bi, j) => words(base[bi]).trim().length < 9 && [...map].some(([b2, j2]) => b2 !== bi && (b2 < bi) !== (j2 < j));
    // (adds: what she adds, by its words: one of hers on a line that reads the same can't be told from it once it is in)
    const put = (p, top) => {
      // (one on a table is found by its row and column, or it waits: viewer/doc-table-edits.js)
      if (ofTable(p)) return;
      const bi = p.kind === "add" ? p.after?.hint : p.hint;
      if (!Number.isInteger(bi) || !base[bi]) return;
      const k = key(base[bi]);
      let j = map.get(bi);
      // (and a line here that came since, or changed past pairing, that reads much like it: "TBD" he wrote, beside the
      // "TBD" he made "Ask TBD")
      const near = here.some((b, jj) => jj !== j && !paired.has(jj) && isText(b) && alike(words(base[bi]), words(b)) >= 0.6) ? 2 : 0;
      let twins = Math.max(count(base, k), j != null ? count(here, key(here[j])) : 0, count(here, k), near, also ? count(also, k) : 0, j != null && crossed(bi, j) ? 2 : 0);
      // Two lines that read the same, and her line has its id from when it went out: the id says which line of what went
      // out it is, if it is there once with those words, and that line is the one here if the lines that read so went out
      // and are here as many, each paired in order. Else (the id and the words point at different lines, an id twice, none,
      // or one Word made new) it waits as before.
      if (twins > 1 && ids && !near && !adds.has(k) && !(j != null && crossed(bi, j))) {
        const P = ids.base[bi], ws = P ? ids.went.flatMap((x, i) => (x === P ? [i] : [])) : [];
        if (P && ids.base.filter((x) => x === P).length === 1 && ws.length === 1 && key(ids.wentBlocks[ws[0]]) === k) {
          const tw = ids.wentBlocks.flatMap((b, i) => (key(b) === k ? [i] : [])), th = tw.map((w) => ids.wentHere.get(w));
          const inOrder = th.every((h, i) => h != null && key(here[h]) === k && (i === 0 || h > th[i - 1]));
          // (and none of them paired across a line that kept its place: one moved, and which one can't be told from his)
          const tset = new Set(tw), across = inOrder && [...ids.wentHere].some(([w2, h2]) => !tset.has(w2) && tw.some((w, i) => (w2 < w) !== (h2 < th[i])));
          if (inOrder && !across && tw.length === count(here, k)) { j = ids.wentHere.get(ws[0]); twins = 1; }
        }
      }
      // Her line's id names another line here than its words paired it with (two lines alike but for a figure, one of
      // them changed here since): it waits.
      let held = false;
      if (ids && j != null && twins <= 1) {
        const P = ids.base[bi], ws = P ? ids.went.flatMap((x, i) => (x === P ? [i] : [])) : [];
        const jid = P && ws.length === 1 && ids.base.filter((x) => x === P).length === 1 && key(ids.wentBlocks[ws[0]]) === k ? ids.wentHere.get(ws[0]) : null;
        if (jid != null && jid !== j) { top.unsure = true; top.why = `It is on “${short(words(base[bi]))}”, and a line here reads much like it. Which one it is can't be told: look before you take it.`; held = true; }
      }
      // (a line taken out right beside a line that reads like one she adds: which of them went can't be told either)
      const besideAdd = p.kind === "del" && !top.move && [bi - 1, bi + 1].some((t) => base[t] && adds.has(key(base[t])));
      // The line she moved: where it went out from, as it is here (once, unchanged), else the whole move waits.
      if (top.move && p.kind === "del" && (j == null || key(here[j]) !== k)) { top.unsure = true; top.why = `She moved “${short(words(base[bi]))}”, and it changed here since it went out (or isn't here). Look before you take it.`; }
      if (besideAdd && twins <= 1 && !adds.has(k)) { top.unsure = true; top.why = `A line she adds reads like “${short(words(base[bi - 1] && adds.has(key(base[bi - 1])) ? base[bi - 1] : base[bi + 1]))}”, beside this one. Which line went can't be told: look before you take it.`; }
      const reads = p.kind !== "add" && adds.has(k) && !(top.move && p.kind === "del");
      if (twins > 1 || reads) {
        top.unsure = true;
        const at = after(here, k);
        top.why = twins > 1 ? `${twins === 2 ? "Two" : twins} lines read “${short(words(base[bi]))}”${at.length > 1 ? `: ${at.join(" and ")}` : ""}. Which one it is can't be told: look before you take it.` : `A line she adds reads “${short(words(base[bi]))}” too. Which one it is can't be told: look before you take it.`;
      }
      // A line she puts in goes before the line that came after the one she put it under, where lines came between those
      // two here since (that line may be one that reads like hers, another than she meant), or where hers is gone.
      if (p.kind === "add") {
        const jn = base[bi + 1] ? map.get(bi + 1) : null;
        const goes = top.kind === "group" && top.parts.some((q) => q.kind === "del" && q.key === p.after?.key);
        const between = jn != null && j != null && jn > j + 1 && here.slice(j + 1, jn).every((_, k) => !paired.has(j + 1 + k));
        if (!goes && jn != null && (j == null || between)) {
          const b = here[jn - 1];
          p.after = b ? { key: keyFor(b), text: words(b).slice(0, 200), hint: jn - 1 } : null;
          lined.add(p);
          return;
        }
      }
      // Her change to a line that isn't here any more (he took it out, or changed it past knowing): it waits, saying so, and
      // never goes onto another line that has its words.
      if (j == null && p.kind !== "add" && words(base[bi]).trim()) { top.unsure = true; top.why = `The line it is on isn't in the doc any more: “${short(words(base[bi]))}”. Look before you take it.`; }
      if (j == null) return;
      if (p.kind === "add") p.after = { ...p.after, hint: j }; else p.hint = j;
      if (twins <= 1 && !held && !reads) lined.add(p);
    };
    // She took a line out and reworded the one beside it into much what it said (besides, below): it may as well be the other
    // way round ("Tuesday open nine to five" out and "Wednesday closed" now open nine to five, or Tuesday made Wednesday and
    // the closed one out). The text is the same, but where he changed one of the two since, his words would go into a line
    // he never meant ("Wednesday open nine to six"): both wait.
    const same = (bi) => map.has(bi) && key(here[map.get(bi)]) === key(base[bi]);
    for (const [x, y, own, t, reads] of besides(list, base)) if (!same(own) || (reads && !same(t))) for (const z of [x, y]) {
      z.unsure = true;
      z.why ||= `She took out “${short(words(base[t]))}” and reworded “${short(words(base[own]))}” into much the same, or the other way round, and one of the two changed here since. Look at both before you take them.`;
    }
    // (the same for a line she made into what another one was, wherever that one stood)
    for (const x of list) for (const p of x.kind === "group" ? x.parts || [] : [x]) if (turned.has(p) && base[p.hint] && !same(p.hint)) {
      x.unsure = true;
      x.why ||= `She put another line where “${short(words(base[p.hint]))}” was, and that one changed here since. Look before you take it.`;
    }
    for (const x of list) for (const p of x.kind === "group" ? x.parts || [] : [x]) put(p, x);
  }
  function back(id, buf, { author } = {}) {
    const d = read(buf), tab = docs.meta(id).tabs?.[0]?.id || "t1";
    const title = store.get(id).title, text = (v) => String(v || "").replace(/\s+/g, " ").trim();
    const titled = (bs) => (bs[0]?.type === "h1" && text(bs[0].inl.map((r) => r.text || "").join("")) === text(title) ? bs.slice(1) : bs);
    const md = serializeDoc(titled(d.blocks));
    // Words changed in Word without tracking: against what went out (kept under the file's mark), so what changed here
    // since isn't taken for hers. Not kept: nothing comes onto the doc (the file comes in as a new doc, said).
    const sent = d.untracked ? docs.sentOf?.(id, d.sentMark) : null;
    if (d.untracked && !sent) return { id, back: false, untracked: true, suggestions: 0, comments: 0 };
    const { sgs: tracked0, md0, comments0, tableChanges, tooMany, pids0 } = tracked(buf, d, titled, md);
    const by = { name: d.lastBy || "Word", kind: "person" };
    let loose = sent ? suggestionsFor(sent.md, md0, { cells: true, apart: true }) : [], cut = false;
    if (loose.length > SUGGEST_MAX) { loose = []; cut = true; }
    // A line split or joined in Word is one change: its words out of one line and the line they make (or the line that
    // goes), together, so taking one half alone can't lose or double the words.
    const halves = [];
    for (const x of loose) {
      const p = halves[halves.length - 1], head = p?.kind === "group" ? p.parts[0] : p;
      const split = head?.kind === "text" && !head.art && x.kind === "add" && x.after?.text === head.blockText;
      const join = head?.kind === "text" && !head.art && x.kind === "del" && x.hint === head.hint + 1 && head.text && x.blockText && head.text.includes(x.blockText.slice(0, 40));
      if (split || join) halves[halves.length - 1] = { kind: "group", parts: [...(p.kind === "group" ? p.parts : [p]), x] };
      else halves.push(x);
    }
    loose = halves;
    // A whole line she moved (taken out at one place, the same line put in at another; cut and pasted, Word's own move, or
    // without tracking): one change, both halves taken or left together, never the line in both places.
    // (The line may come among other lines she puts in, a section moved whole, or beside a line she adds or changes: the
    // lines she takes out that the lines she puts in hold join that change.)
    const moves = (list) => {
      const out = [...list], keysIn = (a) => (a.kind === "add" && a.markdown ? parseDoc(a.markdown).map(keyFor) : []);
      for (const y of list) {
        const parts = y.kind === "group" ? y.parts || [] : [y], keys = parts.flatMap(keysIn);
        if (!keys.length || !out.includes(y)) continue;
        const dels = [];
        for (const k of keys) { const x = out.find((d) => d !== y && d.kind === "del" && d.key === k && !dels.includes(d)); if (x) dels.push(x); }
        if (!dels.length) continue;
        const g = { ...(y.kind === "group" ? y : {}), kind: "group", move: true, parts: [...dels, ...parts], ...(y.author || dels[0].author ? { author: y.author || dels[0].author, at: y.at || dels[0].at } : {}) };
        out.splice(out.indexOf(y), 1, g);
        for (const x of dels) out.splice(out.indexOf(x), 1);
      }
      return out;
    };
    const came = [...moves(loose).map((x) => ({ ...x, untracked: true, author: by, at: d.lastAt })), ...moves(tracked0)];
    // Each is known by what was changed in the file, so the same file brought again, or sent again with more in it, doesn't
    // offer what waits here already (however its place moved) or was accepted or rejected here: accepted twice, a word she
    // put in stood twice.
    const nth = new Map(), over = docs.broughtOver?.(id) || new Set();
    for (const x of came) {
      const k = JSON.stringify([d.sentMark, x], (name, v) => (name === "hint" || name === "at" ? undefined : v)), n = nth.get(k) || 0;
      nth.set(k, n + 1);
      x.from = contentHash(`${k}${n}`);
    }
    const sgs = came.filter((x) => !over.has(x.from)), decided = came.length - sgs.length;
    // Changes that belong together: if one of them waits, so do the others, so Accept all never leaves a line twice, or
    // takes it out and leaves what she made of it. A line one takes out (or rewords) that another puts in, or puts in much
    // alike; and lines taken out and put in between the same two lines that stay. By the lines as the comparison gave them,
    // so before each is put on its line here. (A line is told by its first 200 characters, which is what blockText has.)
    const up = new Map(sgs.map((x) => [x, x])), top = (x) => { while (up.get(x) !== x) x = up.get(x); return x; }, tie = (a, b) => up.set(top(a), top(b)), pairs = [];      // (pairs: a rewording and the line taken out beside it)
    {
      const said = (t) => String(t || "").slice(0, 200).replace(/\s+/g, " ").trim(), partsOf = (x) => (x.kind === "group" ? x.parts || [] : [x]).filter((p) => !ofTable(p));
      const went = [], put = [], becomes = [];
      for (const x of sgs) for (const p of partsOf(x)) {
        if (p.kind === "add" && p.markdown) for (const b of parseDoc(p.markdown)) { const t = said(plainOf(b)); if (t) put.push([t, x]); }
        else if (p.kind !== "add" && said(p.blockText)) {
          went.push([said(p.blockText), x]);
          // (a line reworded into what another was: two lines that changed places and read much alike come so)
          // (blockText is the line's first 200 characters: what she changed may run past them, and what stays after it is cut)
          const key = p.kind === "text" ? `${p.before || ""}${p.quote || ""}` : "", b = p.blockText;
          let at = key ? b.indexOf(key) : p.kind === "text" && p.text && p.after && b.startsWith(p.after) ? 0 : -1;
          for (let k = 0; at < 0 && key && b.length >= 200 && k <= b.length - 8; k++) if (key.startsWith(b.slice(k))) at = k;
          const i = at + (p.before || "").length;
          if (at >= 0 && i <= b.length) becomes.push([said(b.slice(0, i) + (p.text || "") + b.slice(i + (p.quote || "").length)), x, b.length >= 200, said(b), p]);
        }
      }
      const same = new Map();
      for (const [t, x] of went) same.set(t, [...(same.get(t) || []), x]);
      for (const [t, x, , , p] of [...put, ...becomes]) for (const y of same.get(t) || []) { tie(x, y); if (p && y !== x) turned.add(p); }
      for (const [t, x, cut] of becomes) if (cut && t.length >= 40 && t.length < 200) for (const [k, l] of same) if (k.length > t.length && k.startsWith(t)) for (const y of l) tie(x, y);
      // (moved there and reworded: it reads much like a line she took out, or put another in place of, and clearly more so
      // than like what it was)
      if (went.length * becomes.length <= 20000) for (const [t, x, , own, p] of becomes) for (const [n, y] of went) if (y !== x) { const k = alike(t, n); if (k >= 0.6 && k > alike(t, own) + 0.1) { tie(x, y); turned.add(p); } }
      if (went.length * put.length <= 20000) for (const [t, x] of went) for (const [n, y] of put) if (top(x) !== top(y) && alike(t, n) >= 0.6) tie(x, y);
      for (const u of [false, true]) for (const [x, y, , , reads] of besides(sgs.filter((x) => !!x.untracked === u), u && sent ? parseDoc(sent.md) : parseDoc(md0))) { pairs.push([x, y]); if (reads) tie(x, y); }
      for (const u of [false, true]) {
        const mine = sgs.filter((x) => !!x.untracked === u), gone = new Set(mine.flatMap((x) => partsOf(x).filter((p) => p.kind === "del" && Number.isInteger(p.hint)).map((p) => p.hint))), gap = new Map();
        const join = (i, x) => { while (i >= 0 && gone.has(i)) i--; if (gap.has(i)) tie(gap.get(i), x); else gap.set(i, x); };
        for (const x of mine) for (const p of partsOf(x)) if (p.kind === "del" && Number.isInteger(p.hint)) join(p.hint - 1, x); else if (p.kind === "add") join(Number.isInteger(p.after?.hint) ? p.after.hint : -1, x);
      }
    }
    // Each on the tab whose words it is on (a doc of several tabs goes out as one file, or one tab of it), else the first.
    const tabs = (docs.meta(id).tabs || []).map((t) => { try { return { id: t.id, md: docs.readTab(id, t.id).markdown }; } catch { return { id: t.id, md: "" }; } });
    // (on a table: the tab that has its row and column)
    const tabOf = new Map(), where = (x) => { if (!ofTable(x)) return byWords(x); if (!tabOf.has(x)) tabOf.set(x, tabs.find((t) => placeOf(blocksOf.get(t.id), x))?.id || byWords(x)); return tabOf.get(x); };
    const byWords = (x) => (tabs.find((t) => (x.blockText && t.md.includes(x.blockText)) || (x.quote && t.md.includes(`${x.before || ""}${x.quote}${x.after || ""}`)))?.id || tab);
    const onTab = (c) => (tabs.find((t) => c.quote && t.md.includes(`${c.before || ""}${c.quote}${c.after || ""}`))?.id || tabs.find((t) => c.quote && t.md.includes(c.quote))?.id || tab);
    // One whose place in the doc as it is now isn't certain (its words changed here since it went out): shown with what is
    // there now and what came, never taken by Accept all.
    const blocksOf = new Map(tabs.map((t) => [t.id, parseDoc(t.md)]));
    // Each to its own line in the doc as it is now, by the lines themselves (what went out paired with what is here: lines
    // he moved, added or took out since, or changed), not by the first line that has its words. Where two lines read the
    // same (in what went out or here), or one she adds reads like one that is there, which one she meant can't be told:
    // it waits apart, saying which lines it could be.
    if (tabs.length === 1) {
      const here = blocksOf.get(tabs[0].id) || [];
      const adds = new Set(sgs.flatMap((x) => [x, ...(x.parts || [])]).filter((p) => p.kind === "add").flatMap((p) => parseDoc(p.markdown || "").map((b) => plainOf(b).replace(/\s+/g, " ").trim() || blockKey(b))));
      const went = sent ? parseDoc(sent.md) : null;
      onLines(sgs.filter((x) => x.untracked), went || parseDoc(md0), here, adds);
      // (the paragraph ids of what came and of what went out, line for line, where both are known)
      const kept = pids0.some(Boolean) ? sent || docs.sentOf?.(id, d.sentMark) : null, base0 = parseDoc(md0);
      const wentBlocks = kept?.pids ? parseDoc(kept.md) : null;
      const ids = wentBlocks && wentBlocks.length === kept.pids.length && base0.length === pids0.length ? { base: pids0, went: kept.pids, wentBlocks, wentHere: new Map(blockPairs(wentBlocks, here)) } : null;
      onLines(sgs.filter((x) => !x.untracked), base0, here, adds, went, ids);
    }
    // (words whose own line is known, there once, are sure, also where he changed the words beside them since)
    const onItsLine = (blocks, p) => {
      if (p.kind !== "text" || p.art || !lined.has(p) || !p.quote) return false;
      const at = placeOf(blocks, p), t = at && blocks[at.bi] ? plainOf(blocks[at.bi]) : "";
      return !!at && !at.moved && at.bi === p.hint && t.indexOf(p.quote) === t.lastIndexOf(p.quote);
    };
    // (its own line known, and its words not in it any more: the same words in another line, "Rent 1.250 a month" that goes on,
    // aren't hers)
    const elsewhere = (blocks, p) => p.kind === "text" && !ofTable(p) && !p.art && lined.has(p) && !!p.quote && placeOf(blocks, p)?.bi !== p.hint;
    const sure = (blocks, x) => (x.kind === "group" ? (x.parts || []).every((p) => sure(blocks, p)) : !elsewhere(blocks, x) && (surePlace(blocks, x) || onItsLine(blocks, x)));
    for (const x of sgs) for (const p of x.kind === "group" ? x.parts || [] : [x]) {
      const bs = blocksOf.get(where(x)) || [];
      if (!elsewhere(bs, p) || !bs[p.hint]) continue;
      const now = plainOf(bs[p.hint]).replace(/\s+/g, " ").trim();
      x.unsure = true;
      x.why ||= `The line it is on reads “${now.length > 60 ? `${now.slice(0, 59)}…` : now}” now: what she changed in it isn't there any more. Look before you take it.`;
    }
    // Words that stand twice in their line (as it went out, or now): it waits, saying where they stand, whatever else
    // says it is sure (he may have changed the one she changed, and hers would land on the other).
    for (const x of sgs) for (const p of x.kind === "group" ? x.parts || [] : [x]) {
      const t = twiceIn(blocksOf.get(where(x)) || [], p);
      if (!t) continue;
      const q = String(p.quote).trim();
      x.unsure = true;
      x.why ||= `“${q.length > 40 ? `${q.slice(0, 39)}…` : q}” stands ${t.n === 2 ? "twice" : `${t.n} times`} in its line: ${t.places.join(" and ")}. Which one is meant can't be told: look before you take it.`;
      break;
    }
    for (const x of sgs) if (!x.unsure && (!sure(blocksOf.get(where(x)) || [], x) || (ofTable(x) && tabs.filter((t) => placeOf(blocksOf.get(t.id), x)).length > 1))) x.unsure = true;
    // (and what belongs together, above, waits together)
    // (and where her new words for a line wait, so does the line she took out beside it, whichever of the two she meant)
    for (const round of [1, 2]) {
      if (round === 2) for (const [x, y] of pairs) if (x.unsure && !y.unsure) { y.unsure = true; y.why ||= `The line beside it waits as well, and which of the two she took out can't be told: ${x.why || "look at both before you take them."}`; }
      const waits = new Map();
      for (const x of sgs) if (x.unsure && !waits.has(top(x))) waits.set(top(x), x);
      for (const x of sgs) {
        const w = waits.get(top(x));
        if (!w || x.unsure) continue;
        x.unsure = true;
        x.why ||= `It goes with another change of hers that waits (a line taken out there and put in here): ${w.why || "look at both before you take them."}`;
      }
    }
    // (what it made, by id: a page that makes it a doc of its own instead takes these back, viewer/import-many.js notOnto)
    let made = 0;
    const sgIds = [];
    for (const [t, list] of Map.groupBy(sgs, where)) made += docs.importSuggestions(id, t, list, sgIds);
    // Its comments: the ones the doc had when it went out come back too, and are left, with what was said under them in
    // Word (a reply, done); a new one is the person's, who wrote it in Word leading its words (as when a Word file is
    // brought in).
    // (which is which: lib/word-comments.mjs, by its place and when it was written. One deleted here since stays away,
    // unless there is an answer under it that never was here: that one would be lost without it.)
    const now = comments?.list(id).threads || [];
    const all = comments0 || d.comments, said = wordSays;
    const here = pairComments(all, now, { here: () => [...blocksOf.values()].flat(), file: () => [...d.blocks, ...(md0 !== md ? parseDoc(md0) : [])] });
    const more = new Map([...here].map(([c, t]) => [c, answersNotIn(c, t)]));
    const gone = goneOf(all.flatMap((c) => (here.has(c) ? more.get(c).map((r) => [r, quoteOf(here.get(c).anchor)]) : [c, ...c.replies].map((x) => [x, c.quote]))), comments?.goneOf?.(id) || []);
    const news = all.filter((c) => !here.has(c) && [c, ...c.replies].some((x) => !gone.has(x)));
    const fresh = news.filter((c) => c.quote), wordless = news.filter((c) => !c.quote);
    const as = author ? { as: author.kind, name: author.name } : {};
    const list = fresh.map((c) => ({ body: { anchor: { tab: onTab(c), quote: c.quote, before: c.before, after: c.after }, text: said(c), ...as }, at: c.at, replies: [...c.replies.map((r) => ({ body: { text: said(r), ...as }, at: r.at })), ...(c.resolved ? [{ body: { text: "(Marked as resolved in Word)", ...as } }] : [])] }));
    const madeThreads = list.length && comments?.createMany ? comments.createMany(id, list) : [], threads = madeThreads.length;
    let replies = 0, resolved = 0;
    for (const [c, t] of here) {
      if (!comments?.reply) break;
      for (const r of more.get(c)) if (!gone.has(r)) { try { comments.reply(id, t.id, { text: said(r), ...as }, { at: r.at }); replies++; } catch {} }
      if (c.resolved && !t.resolved && !t.messages.some((m) => /\(Marked as resolved in Word\)/.test(m.text))) { try { comments.reply(id, t.id, { text: "(Marked as resolved in Word)", ...as }); resolved++; } catch {} }
    }
    const who = [...new Set(sgs.map((x) => x.author.name))];
    const notes = [];
    if (tableChanges) notes.push(`Tracked changes inside ${tableChanges === 1 ? "a table" : `${tableChanges} tables`} aren't suggestions: change those by hand.`);
    if (tooMany || d.counts.tracked > SUGGEST_MAX) notes.push(`Its ${(tooMany || d.counts.tracked).toLocaleString("en-US")} tracked changes are more than come back as suggestions (${SUGGEST_MAX}): none came.`);
    for (const c of wordless.slice(0, 5)) notes.push(`A comment on words taken out in Word, not made here: “${said(c).slice(0, 300)}”.`);
    if (sent && cut) notes.push("Words were changed in Word without tracking them in more places than come back as suggestions: compare it side by side (import it as a new doc) before you go on.");
    const footChanged = sent && sent.foot != null && d.footMark != null && sent.foot !== d.footMark;
    if (footChanged) notes.push("Words in its header or footer were changed in Word: a doc has none, so they aren't here; the Word file has them.");
    else if (sent && d.untracked && !cut && !loose.length) notes.push("It was changed in Word in a way that doesn't show in the doc's words (its look, or a field such as a contents list): nothing else came.");
    if (decided) notes.push(`${decided === 1 ? "One change in it was" : `${decided.toLocaleString("en-US")} changes in it were`} accepted or rejected here before, so ${decided === 1 ? "it isn't" : "they aren't"} offered again. To see ${decided === 1 ? "it" : "them"}, bring the file in as a new doc.`);
    // (brought back before: what it has is waiting on the doc already, said so, not made again or made a new doc)
    const already = !made && !threads && !replies && !resolved && (sgs.length > 0 || (all.length > 0 && !decided));
    const untracked = sgs.filter((x) => x.untracked).length, unsure = sgs.filter((x) => x.unsure).length;
    return { id, back: true, suggestions: made, comments: threads, replies, resolved, by: who, notes, skipped: [], made: [], sgIds, threads: madeThreads.map((t) => t.id), ...(untracked ? { untracked } : {}), ...(unsure ? { unsure } : {}), ...(already ? { already } : {}), ...(decided ? { decided } : {}) };
  }
  function bring(buf, { title = null, file = null, author } = {}) {
    const d = read(buf);
    const text = (v) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, 200) : null);
    // Word names a file after its first words, and many are "Document1": the file's own name says more then.
    const own = text(d.title) && !/^(document\d*|untitled.*|doc\d*)$/i.test(d.title) ? text(d.title) : null;
    let blocks = d.blocks;
    // Else its first heading, as a Markdown file's (lib/doc-in.mjs), else the file's name.
    const first = blocks[0]?.type === "h1" ? text(blocks[0].inl.map((r) => r.text || "").join("")) : null;
    const called = text(title) || own || first || text(file) || "Imported doc";
    // A first heading that is the title goes: the page shows the title above it.
    const titled = (bs) => (bs[0]?.type === "h1" && text(bs[0].inl.map((r) => r.text || "").join("")) === called ? bs.slice(1) : bs);
    blocks = titled(blocks);
    const md = serializeDoc(blocks);
    // Tracked changes: the doc is the text as it was before them, and each change a suggestion on it, by who made it.
    const { md0, sgs, comments0, tableChanges, tooMany } = tracked(buf, d, titled, md);
    if (md.length > MAX_MD) throw new StoreError(413, "Can't import this file: its text is more than a doc holds (5 MB)");
    const a = store.create({ type: "doc", title: called });
    let made = 0;
    try {
      for (const [name, data] of d.pictures) store.writeFile(a.id, `assets/${name}`, data, { more: true });
      const w = md0.trim() ? docs.writeTab(a.id, null, md0, author ? { author } : {}) : null;
      const tab = w?.tab || null;
      if (d.paper) docs.setPaper?.(a.id, d.paper);
      // The Word file itself, kept with the doc: what a doc can't show (its header and footer, its sections' page sizes and
      // landscape pages) goes back from it, untouched, into the doc's Word file (lib/docx.mjs).
      store.writeFile(a.id, "word/original.docx", buf, { more: true });
      if (d.headNum || d.sections || d.headFoot) docs.setWord?.(a.id, { headNum: d.headNum, sections: d.sections, headFoot: !!d.headFoot });
      if (tab && sgs.length) docs.importSuggestions?.(a.id, tab, sgs);
      // Its comments, as the person's own: who wrote them in Word leads the words.
      // (on the words as they were before the tracked changes, when those are what the doc holds; all in one write)
      if (comments && tab) {
        const said = (x) => (x.author ? `${x.author} (in Word): ${x.text}` : x.text).slice(0, 4000);
        const list = (comments0 || d.comments).filter((c) => c.quote).map((c) => ({ body: { anchor: { tab, quote: c.quote, before: c.before, after: c.after }, text: said(c) }, at: c.at, replies: c.replies.map((r) => ({ body: { text: said(r) }, at: r.at })), resolved: c.resolved }));
        made = comments.createMany ? comments.createMany(a.id, list).length : 0;
      }
    } catch (e) {
      try { store.unmake(a.id); } catch {}
      throw e;
    }
    // Said once: what is kept for Word, and how its tracked changes came in.
    const notes = [...d.notes], kept = [];
    if (d.headFoot) kept.push("its header and footer");
    if (d.landscape || d.sections) kept.push(d.landscape ? "its landscape pages and page sizes (the section breaks show where)" : "its sections' page sizes (the section breaks show where)");
    if (kept.length) notes.push(`Kept with the doc and given back when you export it as Word: ${kept.join(", ")}.`);
    if (sgs.length && tableChanges) notes.push(`Tracked changes inside ${tableChanges === 1 ? "a table" : `${tableChanges} tables`} came in as they stand: a suggestion here changes words, not a table's cells.`);
    if (tooMany && d.counts.tracked <= SUGGEST_MAX) notes.push(`Its tracked changes would be ${tooMany.toLocaleString("en-US")} suggestions, more than come in (${SUGGEST_MAX}): they came in as they stand, what was added is in, what was taken out isn't.`);
    else if (d.counts.tracked > SUGGEST_MAX) notes.push(`Its ${d.counts.tracked.toLocaleString("en-US")} tracked changes are more than come in as suggestions (${SUGGEST_MAX}): they came in as they stand, what was added in and what was taken out not.`);
    else if (sgs.length) {
      const who = [...new Set(sgs.map((x) => x.author.name))].slice(0, 4);
      notes.push(`Its tracked changes came in as ${sgs.length === 1 ? "a suggestion" : `${sgs.length} suggestions`} by ${who.join(", ")}: accept or reject them here.`);
    } else if (d.counts.tracked) notes.push("Its tracked changes came in as they stand: what was added is in, what was taken out isn't.");
    if (d.counts.formats) notes.push(`${d.counts.formats === 1 ? "A change of formatting" : `${d.counts.formats} changes of formatting`} tracked in Word came in as ${d.counts.formats === 1 ? "it stands" : "they stand"}: a suggestion here holds words, not formatting.`);
    return { id: a.id, words: wordCount(blocks).words, comments: made, skipped: [], notes, made: [a.id] };
  }
  return { bring, into, back, sourceOf };
}
