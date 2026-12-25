// OpenRender "Turn into": one render made into another type, as a new artifact beside it. The original stays as it was.
// It uses what is there (headings, sections, arrows, tables, charts) and calls no model. No dependencies.
//
//   makeTurnInto({store, docs, sheets, dash}) -> {turnInto(id, to, {author, page, vars, diagrams, mid}) -> {id, type, title, url, left}}
//                                          remake(dashboardId, {author}) the same dashboard, its page written anew from its sheet
//                                          start(dashboardId, sheetId, {author, drop}) an empty dashboard's page, written from a sheet
//   mid: the asker's id for this request, kept as origin.made (lib/http.mjs turnOnce)
//   vars: the CSS variables a deck's slides show with, its design system's on top; the deck's own when left out.
//
// What can be made into what is TARGETS in viewer/turn-into.js. The new one's artifact.json has origin.duplicatedFrom,
// as a copy's has, so its page says "Based on" the original. Nothing goes missing without a word: what has no place in
// the new type is in a slide's notes, or listed at the end of the new one; `left` names both. A doc made by an agent has no
// such list: the agent reads left, and the doc is for someone else.
//
// Doc or whiteboard to slides: turn-deck.mjs. Whiteboard to doc: turn-board.mjs. Sheet to dashboard: turn-sheet.mjs.
// Dashboard to doc or slides: turn-page.mjs, from the page as it reads once its data is in.
//
// Slides to a doc: one section per slide, in order. The slide's title is a heading (##); its text
// blocks become paragraphs and lists, a table a table, a picture a picture (copied into the doc's assets/), a drawing
// (<svg>) a picture of it, and the speaker notes a quote under a bold "Notes" line. Empty layout placeholders are left
// out; skipped slides come after the rest, under "Skipped slides".
// Slides to a design: one artboard per slide, every slide in order, at the deck's size, four to a row. Each board is the
// slide's own file with theme.css put inside it (and the deck's background), its empty placeholders taken out and its
// pictures copied into the design's assets/, so it stands alone. Boards are Slide-<n>.dc.html, titled
// "Slide <n>: <title>". A slide's speaker notes are a sticky under its board, and a skipped slide says so in its title.

import fs from "./files.mjs";
import crypto from "node:crypto";
import path from "node:path";
import { StoreError, unnamed } from "./store.mjs";
import { unwritten } from "./dash-files.mjs";
import { parse, bodyOf, kids, attrOf, textOf, decode, SKIP, textHash } from "../viewer/board-source.js";
import { themeCss } from "../viewer/slide-layouts.js";
import { serializeDoc, parseDoc, normRuns, readText } from "../viewer/doc-md.js";
import { isArt, readArt, chartPicture, undrawn, artAlt, artName, PAPER } from "../viewer/doc-art.js";
import { cantTurn, TITLE_WORD } from "../viewer/turn-into.js";
import { deckOf, leftSlide, ROOM } from "./turn-deck.mjs";
import { boardParts } from "./turn-board.mjs";
import { boardSvg, boardHtml } from "./board-svg.mjs";
import { dashOf, keptAgain, ABOVE_MARK } from "./turn-sheet.mjs";
import { pageParts } from "./turn-page.mjs";
import { readMarkdown } from "./doc-in.mjs";

const COLS = 4, GAP = 80, ROW_GAP = 120;     // the design's rows: a gap between boards, and room for their names
// A slide's speaker notes in a design: a sticky as wide as the board, right under it. Its height is an estimate.
const NOTE_GAP = 24, NOTE_SIZE = 28;
const noteHeight = (t, w) => NOTE_GAP + 48 + Math.ceil(t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(10, (w - 48) / (NOTE_SIZE * 0.5)))), 0) * NOTE_SIZE * 1.45);
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "aside", "nav", "figure", "figcaption",
  "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th",
  "img", "video", "iframe", "svg", "hr", "pre", "dl", "dt", "dd", "picture", "canvas", "form"]);
const TITLE_CLS = /(^|\s)t-(display|h1|h2)(\s|$)/;
const HEAD_CLS = /(^|\s)t-(display|h1|h2|h3)(\s|$)/;
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

const isEl = (n) => n && !n.text;
const classOf = (n) => attrOf(n, "class") || "";
const hasMedia = (n) => n.tag === "img" || n.tag === "video" || n.children.some((c) => isEl(c) && hasMedia(c));
const escText = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
// The marked place of something a PowerPoint file held and OpenRender can't draw (lib/pptx-read.mjs): its words, and the
// numbers of a chart.
const missingWords = (n) => (attrOf(n, "data-oa-missing") != null && !textOf(n) ? String(attrOf(n, "data-oa-placeholder") || "").trim() : "");
const missingRows = (n) => {
  let c; try { c = JSON.parse(attrOf(n, "data-oa-chart") || "null"); } catch {}
  if (!Array.isArray(c?.labels) || !Array.isArray(c.series)) return null;
  const cell = (v) => (v == null || v === "" ? [] : [{ text: String(v) }]), of = c.series.filter((x) => Array.isArray(x?.values));
  return [["", ...of.map((x) => x.name)], ...c.labels.slice(0, 500).map((l, i) => [l, ...of.map((x) => x.values[i])])].map((r) => r.map(cell));
};
const emptyPlaceholder = (n) => (attrOf(n, "data-oa-placeholder") != null || attrOf(n, "data-oa-image") != null) && !textOf(n) && !hasMedia(n);
// (Never in the middle of an emoji: half of one can't go in a file's name.)
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, "").trimEnd() + "…" : s);
// The words of a <pre>, its lines and spaces kept.
const codeOf = (n, s) => n.children.map((c) => (c.text ? (c.raw ? "" : decode(s.slice(c.start, c.end))) : c.tag === "br" ? "\n" : SKIP.has(c.tag) ? "" : codeOf(c, s))).join("");

// The slide's title: the first heading with words (an h1 or h2, or a display, h1 or h2 text style).
function titleOf(root, s) {
  let hit = null;
  const walk = (n) => {
    for (const k of kids(n)) {
      if (hit) return;
      if ((k.tag === "h1" || k.tag === "h2" || TITLE_CLS.test(classOf(k))) && textOf(k)) { hit = k; return; }
      walk(k);
    }
  };
  walk(bodyOf(root));
  return hit ? { node: hit, words: wordsOf(runsOf(hit, s)).replace(/\s+/g, (x) => (x.includes("\n") ? " " : x)) } : null;
}

// ---------- an element's words as doc runs: bold, italic, underline, struck, code and links kept

// A raised number (a note's mark, a power) as raised digits, so it is no digit of the number before it: 12³, not 123.
const UP = { ...Object.fromEntries([..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((c, i) => [i, c])), "+": "⁺", "-": "⁻", "−": "⁻", "(": "⁽", ")": "⁾" };
const raise = (t) => t.replace(/[\d+−()-]/g, (c) => UP[c]);
const isRaised = (n, s) => (n.tag === "sup" || /(^|;)\s*vertical-align\s*:\s*super\b/i.test(attrOf(n, "style") || "")) && /^[\s,+−()-]*\d[\d\s,+−()-]*$/.test(textOf(n, s));

function runsOf(node, s, extra = {}) {
  const out = [];
  const walk = (n, marks, up) => {
    for (const c of n.children) {
      if (c.text) { if (!c.raw) { const t = decode(s.slice(c.start, c.end)).replace(/[ \t\r\n\f]+/g, " "); out.push({ text: up ? raise(t) : t, ...marks }); } continue; }
      if (SKIP.has(c.tag) || c.tag === "svg") continue;
      if (c.tag === "br") { out.push({ text: "\n", ...marks }); continue; }
      const m = { ...marks };
      if (c.tag === "b" || c.tag === "strong") m.b = true;
      else if (c.tag === "i" || c.tag === "em") m.i = true;
      else if (c.tag === "u") m.u = true;
      else if (c.tag === "s" || c.tag === "strike" || c.tag === "del") m.s = true;
      else if (c.tag === "code") m.code = true;
      else if (c.tag === "a" && attrOf(c, "href")) m.link = attrOf(c, "href");
      walk(c, m, up || isRaised(c, s));
    }
  };
  walk(node, extra, false);
  // Spaces as a browser shows them: one between words, none at the ends or around a line break.
  let prevSpace = true;
  for (const r of out) {
    if (r.text === "\n") { prevSpace = true; continue; }
    if (prevSpace) r.text = r.text.replace(/^ /, "");
    if (r.text) prevSpace = r.text.endsWith(" ");
  }
  for (let i = out.length - 1; i >= 0; i--) {
    const r = out[i];
    if (r.text === "\n") { const p = out[i - 1]; if (p && p.text !== "\n") p.text = p.text.replace(/ $/, ""); continue; }
    if (i === out.length - 1 || out[i + 1]?.text === "\n") r.text = r.text.replace(/ $/, "");
  }
  while (out.length && (out[0].text === "\n" || !out[0].text)) out.shift();
  while (out.length && (out[out.length - 1].text === "\n" || !out[out.length - 1].text)) out.pop();
  return normRuns(out.filter((r) => r.text));
}
const wordsOf = (runs) => runs.map((r) => r.text).join("").trim();
const hasBlockKids = (n) => n.children.some((c) => isEl(c) && BLOCK.has(c.tag) && !SKIP.has(c.tag));

// A drawing taken out of a slide: it stands alone as a file, so the deck's colours are written into it.
function aloneSvg(text, vars) {
  let s = text.replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (m, k, d) => vars[k] || (d || "").trim() || "currentColor");
  if (!/\sxmlns=/.test(s.slice(0, s.indexOf(">")))) s = s.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

// What has no place in the new doc, at its end, when a person made it: they see no other word of it.
export const leftBlocks = (left, from, author) => (left.length && author?.kind !== "agent" ? [
  { type: "divider", indent: 0 },
  { type: "h3", indent: 0, inl: [{ text: "Not in this doc" }] },
  { type: "p", indent: 0, inl: [{ text: `Still in ${from}:` }] },
  ...left.map((t) => ({ type: "bullet", indent: 0, inl: [{ text: t[0].toUpperCase() + t.slice(1) }] })),
] : []);

export function makeTurnInto({ store, docs, sheets = null, dash = null }) {
  // A picture the slide names, as a file in the deck: ../assets/x (the deck's assets/) or assets/x beside the slides.
  function assetOf(deckRoot, src) {
    const clean = String(src || "").trim().split(/[?#]/)[0];
    let m = /^\.\.\/assets\/([^/]+)$/.exec(clean);
    const cands = [];
    if (m) cands.push(path.join(deckRoot, "assets", m[1]));
    else if ((m = /^(?:\.\/)?assets\/([^/]+)$/.exec(clean))) cands.push(path.join(deckRoot, "project", "assets", m[1]), path.join(deckRoot, "assets", m[1]));
    if (!m || !ASSET_NAME.test(m[1])) return null;
    const file = cands.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
    return file ? { file, name: m[1] } : null;
  }
  function putAsset(newId, name, data) {
    const to = path.join(store.rootOf(newId), "assets", name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    store.noteWrite(newId, `assets/${name}`);
    fs.writeFileSync(to, data);
    return `assets/${name}`;
  }
  // The new artifact, beside the original and naming it (store.create), filled by fill(new). One that can't be filled
  // doesn't stay behind half made.
  let asked = null;
  // named: the new one's own title, which tells it from the original as it is.
  function make(type, src, fill, named = null) {
    // ("Plan (doc)" made from "Plan (slides)", not "Plan (slides) (doc)")
    const name = src.title.replace(new RegExp(` \\((${Object.values(TITLE_WORD).join("|")})\\)$`), "");
    const title = named || `${cut(name, 180)} (${TITLE_WORD[type]})`;
    const made = store.create({ type, title, origin: { duplicatedFrom: src.id, title: src.title, ...(asked ? { made: asked } : {}) }, ...(src.folder ? { folder: src.folder } : {}) });
    try { return { made, left: fill(made) || [] }; } catch (e) {
      try { store.unmake(made.id); } catch {}
      throw e;
    }
  }

  function copyAsset(newId, a) {
    const to = path.join(store.rootOf(newId), "assets", a.name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (path.resolve(a.file) === path.resolve(to)) return;
    store.noteWrite(newId, `assets/${a.name}`);
    fs.copyFileSync(a.file, to);
  }

  function readSlides(id) {
    const a = store.get(id);
    const { deck, w, h } = store.readDeck(id);
    if (!deck.slides.length) throw new StoreError(400, "The deck has no slides yet. Add one first.");
    const slides = deck.slides.map((s, i) => {
      let text = "";
      try { text = fs.readFileSync(store.slideFile(id, s.file), "utf8"); } catch {}
      return { ...s, n: i + 1, text };
    });
    return { a, deck, w, h, slides, root: store.rootOf(id) };
  }

  // ---------- into a doc

  function slideBlocks(sl, deckRoot, newId, { vars, left }) {
    const s = sl.text;
    const root = parse(s);
    const t = titleOf(root, s);
    let drawings = 0;
    const blocks = [{ type: "h2", indent: 0, inl: [{ text: t ? t.words : `Slide ${sl.n}` }] }];
    const push = (b) => blocks.push({ indent: 0, ...b });
    const image = (n) => {
      const src = attrOf(n, "src") || "";
      if (!src) return;
      const asset = assetOf(deckRoot, src);
      if (asset) copyAsset(newId, asset);
      const video = n.tag === "video";
      push({ type: "image", src: asset ? `assets/${asset.name}` : src, alt: video ? "video" : attrOf(n, "alt") || "", video });
    };
    const list = (n, indent) => {
      const type = n.tag === "ol" ? "number" : "bullet";
      for (const li of kids(n)) {
        if (emptyPlaceholder(li)) continue;
        const nested = kids(li).filter((k) => k.tag === "ul" || k.tag === "ol");
        const inl = runsOf({ children: li.children.filter((c) => !nested.includes(c)) }, s);
        if (wordsOf(inl)) blocks.push({ type, indent, inl });
        for (const x of nested) list(x, indent + 1);
      }
    };
    const table = (n) => {
      const rows = [], held = [];      // held: how many rows more a cell of an earlier one takes in this column
      const span = (c, k) => Math.min(100, Math.max(1, Math.floor(Number(attrOf(c, k))) || 1));
      const walkRows = (x) => {
        for (const k of kids(x)) {
          if (k.tag === "tr") {
            // A cell over several columns or rows has its words in the first and leaves the others empty, so every value
            // stays under its own heading.
            const row = [], free = () => { while (held[row.length] > 0) { held[row.length]--; row.push([]); } };
            for (const c of kids(k).filter((y) => y.tag === "td" || y.tag === "th")) {
              free();
              const down = span(c, "rowspan") - 1, wide = span(c, "colspan");
              for (let i = 0; i < wide; i++) { held[row.length] = down; row.push(i ? [] : runsOf(c, s).map((r) => (r.text === "\n" ? { ...r, text: " " } : r))); }
            }
            free();
            rows.push(row);
          }
          else if (k.tag === "thead" || k.tag === "tbody" || k.tag === "tfoot") walkRows(k);
        }
      };
      walkRows(n);
      if (rows.some((r) => r.some((c) => wordsOf(c)))) push({ type: "table", rows: rows.map((r) => r.map(normRuns)) });
    };
    const walk = (n) => {
      for (const k of kids(n)) {
        if (t && k === t.node) continue;
        if (missingWords(k)) {
          push({ type: "p", inl: [{ text: missingWords(k), i: true }] });
          const rows = missingRows(k);
          if (rows?.length > 1 && rows[0].length > 1) push({ type: "table", rows });
          continue;
        }
        if (emptyPlaceholder(k)) continue;
        if (k.tag === "img" || k.tag === "video") { image(k); continue; }
        if (k.tag === "svg") {
          const label = attrOf(k, "aria-label") || (k.children.find((c) => isEl(c) && c.tag === "title") ? textOf(k.children.find((c) => isEl(c) && c.tag === "title")) : "") || `Drawing on slide ${sl.n}`;
          push({ type: "image", src: putAsset(newId, `slide-${sl.n}-drawing-${++drawings}.svg`, aloneSvg(s.slice(k.start, k.end), vars)), alt: label });
          continue;
        }
        if (k.tag === "iframe" || k.tag === "canvas") { left.push(`${k.tag === "iframe" ? `an embedded page${attrOf(k, "src") ? ` (${attrOf(k, "src")})` : ""}` : "something a script draws"} on slide ${sl.n}${t ? `, “${cut(t.words, 80)}”` : ""}`); continue; }
        if (k.tag === "table") { table(k); continue; }
        if (k.tag === "ul" || k.tag === "ol") { list(k, 0); continue; }
        if (k.tag === "hr") { push({ type: "divider" }); continue; }
        if (k.tag === "pre") { const code = codeOf(k, s).replace(/\r\n?/g, "\n").replace(/^\n+/, "").trimEnd(); if (code) push({ type: "code", lang: "", text: code }); continue; }
        if (hasBlockKids(k)) { walk(k); continue; }
        const inl = runsOf(k, s);
        if (!wordsOf(inl)) continue;
        if (/(^|\s)oa-bullet(\s|$)/.test(classOf(k)) || k.tag === "li") push({ type: "bullet", inl });
        else if (k.tag === "blockquote") push({ type: "quote", inl });
        else if (/^h[1-6]$/.test(k.tag) || HEAD_CLS.test(classOf(k))) push({ type: "h3", inl: inl.map((r) => (r.text === "\n" ? { ...r, text: " " } : r)) });
        else push({ type: "p", inl });
      }
    };
    walk(bodyOf(root));
    const notes = String(sl.notes || "").trim();
    if (notes) {
      push({ type: "p", inl: [{ text: "Notes", b: true }] });
      for (const para of notes.split(/\n\s*\n/)) {
        const words = para.trim();
        if (words) push({ type: "quote", inl: [{ text: words }] });
      }
    }
    return blocks;
  }

  const asAuthor = (author) => (author ? { author } : {});

  function slidesToDoc(id, author, _page, vars = store.deckVars(id)) {
    const src = readSlides(id);
    let theme = "";
    try { theme = fs.readFileSync(path.join(src.root, "project", "theme.css"), "utf8"); } catch { theme = themeCss(); }
    const look = { ...Object.fromEntries([...theme.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()])), ...(vars || {}) };
    return make("doc", src.a, (made) => {
      const blocks = [], left = [];
      const ctx = { vars: look, left };
      for (const sl of src.slides) if (!sl.skip) blocks.push(...slideBlocks(sl, src.root, made.id, ctx));
      const skipped = src.slides.filter((sl) => sl.skip);
      if (skipped.length) {
        blocks.push({ type: "divider", indent: 0 }, { type: "h2", indent: 0, inl: [{ text: "Skipped slides" }] });
        for (const sl of skipped) blocks.push(...slideBlocks(sl, src.root, made.id, ctx).map((b, i) => (i ? b : { ...b, type: "h3" })));
      }
      blocks.push(...leftBlocks(left, "the slides", author));
      const md = serializeDoc(blocks);
      if (md) docs.writeTab(made.id, null, md, asAuthor(author));
      return left;
    });
  }

  // ---------- doc to slides

  // A chart is drawn here; a diagram was drawn before by the server's browser (docs.mjs diagramsOf), and is a file of the
  // deck's. One that can't be drawn is its table or its code.
  // write: false only works out what the slides would be (a deck seeing its doc changed): no file is written.
  function artOnSlides(made, blocks, diagrams, left, { write = true } = {}) {
    const own = (b) => ({ indent: b.indent || 0 });
    let over = "";                       // the heading above: a chart of the same name doesn't say it again
    return blocks.flatMap((b) => {
      if (/^h\d$/.test(b.type)) over = readText(b.inl).trim().toLowerCase();
      if (b.type === "pending") { left.push(`a part not written yet${b.intent ? `, “${cut(b.intent, 80)}”` : ""}`); return []; }
      if (!isArt(b)) return [b];
      const a = readArt(b), caption = a.caption ? [{ type: "p", ...own(b), inl: [{ text: a.caption }] }] : [];
      if (b.type === "chart") {
        const p = chartPicture({ ...a, title: a.title.toLowerCase() === over ? "" : a.title }, { w: a.rows.length > 14 ? 760 : 560, theme: { ...PAPER, bg: "transparent" } });
        const table = !a.big && a.rows.length ? a.rows.map((r) => r.join(", ")).join("\n") : "";
        if (p) return [{ type: "svg", art: true, ...own(b), svg: p.svg, w: p.w, h: p.h, alt: artAlt(b), note: [table, undrawn(a)].filter(Boolean).join("\n\n") }, ...caption];
        if (table) return [...(a.title ? [{ type: "p", ...own(b), inl: [{ text: a.title, b: true }] }] : []), { type: "table", ...own(b), rows: a.rows.map((r) => r.map((c) => (c ? [{ text: c }] : []))) }, ...caption];
        left.push(`a chart with nothing to draw${a.title ? `, “${cut(a.title, 60)}”` : ""}`);
        return caption;
      }
      const p = diagrams?.get(a.code);
      if (!p?.svg) {
        if (!a.code.trim()) return caption;
        left.push(`the drawing of a diagram, “${cut(artName(b), 60)}”: the slide has its code`);
        return [{ type: "code", ...own(b), text: a.code }, ...caption];
      }
      const name = `diagram-${crypto.createHash("sha256").update(a.code).digest("hex").slice(0, 10)}.svg`;
      return [{ type: "drawing", art: true, ...own(b), src: `../${write ? putAsset(made.id, name, p.svg) : `assets/${name}`}`, w: p.w, h: p.h, alt: artAlt(b), note: a.code }, ...caption];
    });
  }

  function docToSlides(id, author, _page, _vars, diagrams) {
    const a = store.get(id), root = store.rootOf(id);
    const parts = docs.info(id).tabs.map((t) => ({ title: t.title, blocks: parseDoc(docs.readTab(id, t.id).markdown) }));
    if (!parts.some((p) => p.blocks.length)) throw new StoreError(400, "The doc is empty. Write something first.");
    return make("slides", a, (made) => {
      const left = [], drawn = parts.map((p) => ({ ...p, blocks: artOnSlides(made, p.blocks, diagrams, left) }));
      let slideOps = [];
      const out = writeDeck(made, a, { title: a.title, parts: drawn, root, kept: "the doc", left, points: true, got: (ops) => { slideOps = ops; } });
      keepFollow(made.id, id, slideOps, diagrams);
      return out;
    });
  }

  // ---------- a doc's deck sees its doc change
  //
  // The deck keeps, in its .from-doc.json (hidden: no version, no file of the deck's), what it was made from:
  //   {doc, hash: the doc's text then, docAt: the doc's updatedAt then (unchanged: nothing to work out, and the hosted
  //    site doesn't even load the doc), drawn: {<diagram file>: {w, h}}, seen?: a hash said already,
  //    slides: [{key, file, gen: what the doc made of it, made: the slide's file as it was written}]}
  // key: the slide's title and how many slides of that title came before it. When the doc's text is another, its deck is
  // worked out again, without writing anything: a slide whose doc part changed (gen differs) is taken in only while its
  // file is still as it was written (made); one somebody worked on is never written over. A part the doc doesn't have any
  // more leaves its slide alone. The deck's page says so once (viewer/deck-follow.js) and applies the ops itself, so
  // its undo takes them back.
  const FOLLOW = ".from-doc.json";
  const short = (t) => crypto.createHash("sha256").update(String(t)).digest("hex").slice(0, 16);
  const docText = (docId) => docs.info(docId).tabs.map((t) => `${t.title}\n${docs.readTab(docId, t.id).markdown}`).join("\n\f\n");
  const titleOfSlide = (html) => {
    const m = /<(h1|h2)\b[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(String(html || "").slice(Math.max(0, String(html || "").search(/<body[\s>]/i))));
    return m ? decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 200) : "";
  };
  const keyed = (ops) => {
    const n = new Map();
    return ops.filter((o) => o.op === "slide.add").map((o) => {
      const title = titleOfSlide(o.html), k = n.get(title) || 0;
      n.set(title, k + 1);
      return { key: `${title}#${k}`, title, op: o, gen: short(`${o.html}\n${o.notes || ""}`) };
    });
  };
  const fileText = (deckId, file) => { try { return fs.readFileSync(path.join(store.rootOf(deckId), "project", file), "utf8"); } catch { return null; } };
  const readFollow = (deckId) => { try { return JSON.parse(fs.readFileSync(path.join(store.rootOf(deckId), FOLLOW), "utf8")); } catch { return null; } };
  function writeFollow(deckId, f) {
    store.noteWrite(deckId, FOLLOW);
    fs.writeFileSync(path.join(store.rootOf(deckId), FOLLOW), JSON.stringify(f));
  }
  function keepFollow(deckId, docId, ops, diagrams) {
    try {
      const slides = store.readDeck(deckId).deck.slides, list = keyed(ops);
      const drawn = {};
      for (const [code, p] of diagrams || []) if (p?.svg) drawn[`diagram-${crypto.createHash("sha256").update(code).digest("hex").slice(0, 10)}.svg`] = { w: p.w, h: p.h };
      writeFollow(deckId, { doc: docId, hash: short(docText(docId)), docAt: store.get(docId).updatedAt || null, drawn, slides: list.map((x, i) => ({ key: x.key, file: slides[i]?.file || null, gen: x.gen, made: slides[i] ? short(fileText(deckId, slides[i].file) ?? "") : null })) });
    } catch (e) { console.error("turn into: what the deck was made from", e.message); }
  }
  // The deck as its doc would make it now: the drawings it has already, the pictures by the names they would have.
  function slidesNow(deckId, docId, { diagrams = null, write = false } = {}) {
    const d = store.get(docId), root = store.rootOf(docId), f = readFollow(deckId) || {};
    const parts = docs.info(docId).tabs.map((t) => ({ title: t.title, blocks: parseDoc(docs.readTab(docId, t.id).markdown) }));
    const have = new Map(diagrams || []);
    for (const b of parts.flatMap((p) => p.blocks)) {
      if (b.type !== "diagram") continue;
      const code = readArt(b).code, name = `diagram-${crypto.createHash("sha256").update(code).digest("hex").slice(0, 10)}.svg`;
      if (have.has(code) || !f.drawn?.[name]) continue;
      let svg = null;
      try { svg = fs.readFileSync(path.join(store.rootOf(deckId), "assets", name), "utf8"); } catch {}
      if (svg) have.set(code, { svg, ...f.drawn[name] });
    }
    const left = [], drawn = parts.map((p) => ({ ...p, blocks: artOnSlides({ id: deckId }, p.blocks, have, left, { write }) }));
    const asset = (src) => {
      const hit = assetOf(root, src) || (/^assets\//.test(src) ? assetOf(root, `../${src}`) : null);
      if (!hit) return null;
      if (write) copyAsset(deckId, hit);
      return `../assets/${hit.name}`;
    };
    return { title: d.title, list: keyed(deckOf({ title: d.title, parts: drawn, asset, kept: "the doc", points: true }).ops) };
  }
  // What changed in the doc since the deck was made, for its page: null when it follows no doc (or a copy of one that
  // did), or nothing is new; else {doc: {id, title, url}, hash, changed: [{slide, title, worked}], added: [{title}],
  // gone: [{slide, title}]}.
  function docChanges(deckId) {
    const f = readFollow(deckId), deck = store.get(deckId);
    if (!f?.doc || deck.origin?.duplicatedFrom !== f.doc) return null;
    let doc;
    try { doc = store.get(f.doc); } catch { return null; }
    if (f.docAt && doc.updatedAt === f.docAt) return null;
    const hash = short(docText(f.doc));
    if (hash === f.hash || hash === f.seen) return null;
    const { list } = slidesNow(deckId, f.doc);
    const slides = store.readDeck(deckId).deck.slides, byFile = new Map(slides.map((s) => [s.file, s]));
    const was = new Map((f.slides || []).map((x) => [x.key, x])), now = new Set(list.map((x) => x.key));
    const changed = [], added = [], gone = [];
    for (const x of list) {
      const o = was.get(x.key);
      if (!o) { added.push({ title: x.title || "A new slide" }); continue; }
      if (o.gen === x.gen) continue;
      const s = byFile.get(o.file);
      changed.push({ slide: s?.id ?? null, title: x.title, worked: !s || short(fileText(deckId, s.file) ?? "") !== o.made });
    }
    for (const [k, o] of was) if (!now.has(k)) { const s = byFile.get(o.file); if (s) gone.push({ slide: s.id, title: k.replace(/#\d+$/, "") }); }
    if (!changed.length && !added.length && !gone.length) return null;
    return { doc: { id: doc.id, title: doc.title, url: `/a/${encodeURIComponent(doc.id)}` }, hash, changed, added, gone };
  }
  // The ops that take the doc's changes in, slide by slide, for the page to apply: a changed slide nobody worked on gets
  // its new file (on the base it has now, so an edit made meanwhile refuses it) and, while nobody typed in its notes, its
  // new notes; a new part is a new slide after the one before it. Pictures and drawings it needs are put in the deck.
  function planDocChanges(deckId, { diagrams = null } = {}) {
    const f = readFollow(deckId);
    const c = docChanges(deckId);
    if (!c) return { ops: [], ...(f ? {} : { none: true }) };
    const { list } = slidesNow(deckId, f.doc, { diagrams, write: true });
    const slides = store.readDeck(deckId).deck.slides, byFile = new Map(slides.map((s) => [s.file, s]));
    const was = new Map((f.slides || []).map((x) => [x.key, x]));
    const ops = [], kept = [], next = [];
    let after = null;
    for (const x of list) {
      const o = was.get(x.key), s = o && byFile.get(o.file);
      if (!o) {
        // (deckOf names sections by their words; a new slide goes in the section of the one before it)
        const id = "d" + crypto.randomBytes(5).toString("hex"), { section: _named, ...op } = x.op;
        const near = after && slides.find((y) => y.id === after);
        ops.push({ ...op, id, ...(after ? { after } : { index: 0 }), ...(near?.section ? { section: near.section } : {}) });
        next.push({ key: x.key, id, gen: x.gen });
        after = id;
        continue;
      }
      if (s) after = s.id;
      if (o.gen === x.gen) { next.push(o); continue; }
      const text = s ? fileText(deckId, s.file) : null;
      if (!s || text == null || short(text) !== o.made) { kept.push(x.title); next.push({ ...o, gen: x.gen }); continue; }
      ops.push({ op: "slide.html", slide: s.id, html: x.op.html, base: textHash(text) });
      const typed = s.notesFrom ? s.notesFrom.made !== (s.notes || "") : false;
      if (!typed && (s.notesFrom || !s.notes)) ops.push({ op: "slide.update", slide: s.id, notes: x.op.notes ?? null, notesFrom: x.op.notesFrom ?? null });
      next.push({ ...o, gen: x.gen, taken: true });
    }
    for (const [k, o] of was) if (!list.some((x) => x.key === k)) next.push(o);
    writeFollow(deckId, { ...f, plan: { hash: c.hash, next } });
    return { ops, kept, gone: c.gone.map((x) => x.title), hash: c.hash };
  }
  // After the page applied a plan (or said no to it): the deck follows the doc as it is now. The slides taken in count
  // as written as they are now.
  // dismissed: the person said no (its ×): said once, it isn't said again for the doc as it is.
  function followDone(deckId, { hash, dismissed = false } = {}) {
    const f = readFollow(deckId);
    if (!f || typeof hash !== "string") return { ok: false };
    const { plan, ...rest } = f, next = plan?.hash === hash ? plan.next : null;
    // (the doc as it is now only when that is what was said or taken in: a change since is said again)
    let docAt = null;
    try { if (short(docText(f.doc)) === hash) docAt = store.get(f.doc).updatedAt || null; } catch {}
    if (dismissed || !next) { writeFollow(deckId, { ...rest, seen: hash, docAt }); return { ok: true }; }
    const slides = store.readDeck(deckId).deck.slides, byId = new Map(slides.map((s) => [s.id, s]));
    const list = next.filter((x) => x && typeof x.key === "string").map((x) => {
      const file = x.file ?? byId.get(x.id)?.file ?? null;
      const made = x.taken || x.id ? (file ? short(fileText(deckId, file) ?? "") : null) : x.made;
      return { key: x.key, file, gen: String(x.gen || ""), made };
    });
    const { seen: _seen, ...keep } = rest;
    writeFollow(deckId, { ...keep, hash, docAt, slides: list });
    return { ok: true };
  }

  // The slides of some blocks, with the pictures they name copied into the new deck.
  // points: a doc's deck, its words cut to points with the whole text in the notes.
  // got(ops): the slides deckOf made, before anything else is added (a doc's deck keeps what it was made from).
  function writeDeck(made, a, { title, parts, root, kept, left: more = [], points = false, got = null }) {
    const asset = (src) => {
      const hit = assetOf(root, src) || (/^assets\//.test(src) ? assetOf(root, `../${src}`) : null);
      if (!hit) return null;
      copyAsset(made.id, hit);
      return `../assets/${hit.name}`;
    };
    const { ops, left, noted, accent } = deckOf({ title, parts, asset, kept, points });
    got?.(ops.slice());
    // A doc with colours of its own: the deck's accent is the one most of its coloured words are in.
    if (accent) {
      let theme = null;
      try { theme = fs.readFileSync(path.join(store.rootOf(made.id), "project", "theme.css"), "utf8"); } catch {}
      if (theme && /--accent:\s*[^;]+;/.test(theme)) store.writeFile(made.id, "project/theme.css", theme.replace(/--accent:\s*[^;]+;/, `--accent: ${accent};`));
    }
    const gone = [...more, ...left], all = [...gone, ...noted];
    if (gone.length) ops.push(leftSlide(all, kept));
    // The deck's sections, in the order their slides come.
    const names = [...new Set(ops.map((o) => o.section).filter(Boolean))];
    const list = names.length > 1 ? names.map((name, i) => ({ op: "section.add", id: `s${i + 1}`, name })) : [];
    const go = [...list, ...ops.map(({ section, ...o }) => (list.length && section ? { ...o, section: `s${names.indexOf(section) + 1}` } : o))];
    for (let i = 0; i < go.length; i += 400) store.deckOps(made.id, go.slice(i, i + 400));
    return all;
  }

  // ---------- whiteboard to a doc or slides

  const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif" };
  const INLINE = 3 * 1024 * 1024;       // a picture inside a drawing's file, at most

  function fromBoard(to) {
    return (id, author) => {
      const a = store.get(id), root = store.rootOf(id);
      const { board } = store.readBoard(id);
      if (!Object.keys(board.items).length) throw new StoreError(400, "The whiteboard is empty. Put something on it first.");
      return make(to, a, (made) => {
        const left = [];
        let n = 0;
        // A picture on the board, inside a drawing: a file has to hold it itself.
        const within = (src) => {
          const hit = assetOf(root, src), mime = hit && MIME[hit.name.split(".").pop().toLowerCase()];
          if (mime && fs.statSync(hit.file).size <= INLINE) return `data:${mime};base64,${fs.readFileSync(hit.file).toString("base64")}`;
          left.push(hit ? "a picture too large to go inside a drawing" : "a picture from another site, inside a drawing");
          return null;
        };
        const copied = (src) => { const hit = assetOf(root, src); if (hit) { copyAsset(made.id, hit); return `assets/${hit.name}`; } return /^https?:\/\//i.test(src || "") ? src : null; };
        const draw = {
          svg(ids, alt) {
            const d = boardSvg(board, ids, { src: within, ground: "#ffffff" });
            return d ? { type: "image", indent: 0, src: putAsset(made.id, `drawing-${++n}.svg`, d.svg), alt: `Drawing: ${cut(String(alt).replace(/\s+/g, " "), 120)}` } : null;
          },
          html(ids, { note }) {
            const d = boardHtml(board, ids, { src: (s) => { const c = copied(s); return c && !/^https?:/i.test(c) ? `../${c}` : c; }, w: ROOM.w, h: ROOM.h - 74 });
            return d ? { type: "html", html: d.html, h: d.h, smallest: d.smallest, note, tall: true } : null;
          },
          src: copied,
        };
        const read = boardParts(board, { title: a.title, to, draw });
        left.push(...read.left);
        if (to === "slides") return writeDeck(made, a, { title: a.title, parts: read.parts, root: store.rootOf(made.id), kept: "the whiteboard", left });
        const blocks = [...read.parts.flatMap((p) => p.blocks), ...leftBlocks(left, "the whiteboard", author)];
        docs.writeTab(made.id, null, serializeDoc(blocks), asAuthor(author));
        return left;
      });
    };
  }

  // ---------- sheet to a dashboard

  function readSheet(id, { called = null, taken = [] } = {}) {
    const a = store.get(id), { model, engine } = sheets.live(id);
    const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    const d = dashOf({ id, title: called || a.title, model, engine, today, taken });
    if (!Object.keys(d.datasets).length) throw new StoreError(400, "The sheet is empty. Fill in some cells first.");
    return { a, d };
  }
  const pageWrites = (to, d) => {
    for (const f of d.files) d.datasets[f.id].source = { kind: "file", ...dash.upload(to, f.name, Buffer.from(f.text)), format: "csv" };
    return [
      { op: "set", path: "dash/params", data: d.params }, ...Object.entries(d.datasets).map(([k, data]) => ({ op: "set", path: `datasets/${k}`, data })),
      { op: "set", path: "files/parts.js", data: { text: d.parts } }, { op: "set", path: "files/index.html", data: { text: d.page } },
    ];
  };
  function sheetToData(id, author) {
    const { a, d } = readSheet(id);
    return make("data", a, (made) => {
      dash.write(made.id, pageWrites(made.id, d), asAuthor(author));
      return d.left;
    });
  }

  // A dashboard made from a sheet before its totals were left out (dash.mjs oldSheet), made again in its place: the page
  // and the sources that read the sheet. Other sources, the look, the name and saved rows stay, and what was there is the
  // version before. Only when a person asks for it.
  function remake(id, { author } = {}) {
    const now = dash.read(id);
    if (!now.old) throw new StoreError(409, "this dashboard's numbers are made the new way already");
    if (now.old.gone) throw new StoreError(404, "the sheet it was made from is gone, so it can't be made again");
    // made before 22 Dec: only how it counts changes (parts.js's kept(), and reading on past empty rows between groups);
    // the page, with whatever someone changed in it, stays
    if (now.old.recount) {
      const parts = keptAgain(now.files["parts.js"]), writes = parts ? [{ op: "set", path: "files/parts.js", data: { text: parts } }] : [];
      // (one made since 22 Dec reads as it did)
      if (!String(now.files["parts.js"] || "").includes(ABOVE_MARK)) for (const [k, x] of Object.entries(now.datasets)) if (x?.source?.kind === "sheet" && x.source.until === "gap") writes.push({ op: "set", path: `datasets/${k}`, data: { ...x, source: { ...x.source, until: "gaps" } } });
      const r = dash.write(id, writes, { ...asAuthor(author), extra: { remade: now.old.sheet } });
      return { ...r, before: now.version, left: [] };
    }
    const { d } = readSheet(now.old.sheet), kept = new Set(Object.keys(d.datasets));
    const stale = Object.entries(now.datasets).filter(([k, x]) => !kept.has(k) && x?.source?.kind === "sheet" && x.source.artifact === now.old.sheet);
    const r = dash.write(id, [...pageWrites(id, d), ...stale.map(([k]) => ({ op: "delete", path: `datasets/${k}` }))], { ...asAuthor(author), extra: { remade: now.old.sheet } });
    return { ...r, before: now.version, left: d.left };
  }

  // A dashboard nobody has drawn on yet, drawn from a sheet in its own place: what turning the sheet into a dashboard makes.
  // Its sources stay, but for the file the sheet was made from (drop): the page would have the same rows twice.
  function start(id, sheet, { author, drop = null } = {}) {
    const now = dash.read(id), a = store.get(id);
    if (!unwritten(now) || Object.keys(now.params || {}).length) throw new StoreError(409, "This dashboard has a page already. Turn the sheet into a dashboard of its own instead.");
    if (store.get(sheet).type !== "sheet") throw new StoreError(400, `${sheet} is not a sheet`);
    const free = unnamed("data", a.title), gone = drop && now.datasets[drop]?.source?.kind === "file" ? drop : null;
    const { a: from, d } = readSheet(sheet, { called: free ? null : a.title, taken: Object.keys(now.datasets).filter((k) => k !== gone) });
    const r = dash.write(id, [...pageWrites(id, d), ...(gone && !d.datasets[gone] ? [{ op: "delete", path: `datasets/${gone}` }] : [])], asAuthor(author));
    return { ...r, left: d.left, sheet: from.title, ...(free ? { was: a.title, called: `${cut(from.title, 180)} (${TITLE_WORD.data})` } : {}) };
  }

  // ---------- dashboard to a doc or slides, from what its page shows (turn-page.mjs openPageTake reads it first)

  function fromPage(to) {
    return (id, author, page) => {
      const a = store.get(id);
      if (!page?.parts?.some((p) => p.blocks?.length)) throw new StoreError(400, "The dashboard shows nothing yet");
      return make(to, a, (made) => {
        let n = 0;
        const ext = (buf) => (buf.length > 12 && buf[0] === 0x89 ? "png" : buf[0] === 0xff ? "jpg" : buf.subarray(0, 4).toString() === "GIF8" ? "gif" : buf.subarray(8, 12).toString() === "WEBP" ? "webp" : /^\s*(<\?xml|<svg|<!--)/.test(buf.subarray(0, 200).toString("utf8")) ? "svg" : null);
        const keep = (buf) => { const e = ext(buf); return e && e !== "svg" ? putAsset(made.id, `picture-${++n}.${e}`, buf) : null; };
        const r = pageParts(page, {
          title: a.title, to,
          svgFile: (svg) => putAsset(made.id, `chart-${++n}.svg`, svg),
          picture: (src) => {
            const d = /^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(src), b = /(?:^|\/)_blob\/([0-9a-f]{32})\b/.exec(src);
            if (d) return keep(Buffer.from(d[1], "base64"));
            if (b) { const f = dash.blobFile(id, b[1]); return f ? keep(fs.readFileSync(f)) : null; }
            return /^https:\/\//i.test(src) ? src : null;
          },
        });
        if (to === "slides") return writeDeck(made, a, { title: r.title, parts: [{ title: null, blocks: r.blocks }], root: store.rootOf(made.id), kept: "the dashboard", left: r.left });
        docs.writeTab(made.id, null, serializeDoc([...r.blocks, ...leftBlocks(r.left, "the dashboard", author)]), asAuthor(author));
        return r.left;
      });
    };
  }

  // ---------- into a design

  function boardOf(sl, src, newId, theme, vars) {
    let s = sl.text || "<!doctype html><html><head><meta charset=\"utf-8\"><script src=\"./support.js\"></script></head><body class=\"slide\"></body></html>";
    // Empty placeholders out (a table's empty cells stay, without their grey words).
    const root = parse(s);
    const cuts = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (!isEl(c)) continue;
        if (missingWords(c)) { const at = s.lastIndexOf("</", c.end); if (at > c.start) cuts.push([at, at, escText(missingWords(c))]); continue; }
        if (c.tag !== "th" && c.tag !== "td" && emptyPlaceholder(c)) { cuts.push([c.start, c.end]); continue; }
        walk(c);
      }
    };
    walk(root);
    for (const [a, b, words = ""] of cuts.sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + words + s.slice(b);
    // Pictures: copied into the design's assets/, named from the board as ../assets/<name>.
    s = s.replace(/(["'(]\s*)((?:\.\.\/|\.\/)?assets\/[^"')\s]+)/g, (m, lead, p) => {
      const asset = assetOf(src.root, p);
      if (!asset) return m;
      copyAsset(newId, asset);
      return `${lead}../assets/${asset.name}`;
    });
    // The theme inside the board, with the deck's background.
    const own = Object.entries(vars || {}).filter(([, v]) => v != null && v !== "").map(([k, v]) => `  --${k}: ${v};`).join("\n");
    const style = `<style data-oa-theme>\n${theme.trim()}\n${own ? `:root {\n${own}\n}\n` : ""}[data-oa-placeholder]:empty::before { content: none; }\n</style>`;
    const link = /<link\b[^>]*\bhref\s*=\s*["']?(?:\.\/)?theme\.css["']?[^>]*>/i;
    if (link.test(s)) s = s.replace(link, () => style);
    else if (/<\/head>/i.test(s)) s = s.replace(/<\/head>/i, () => `${style}\n</head>`);
    else s = style + "\n" + s;
    if (!/support\.js/.test(s)) s = s.replace(/<\/head>/i, () => `<script src="./support.js"></script>\n</head>`);
    return s;
  }

  function slidesToDesign(id, _author, _page, vars = store.deckVars(id)) {
    const src = readSlides(id);
    return make("design", src.a, (made) => { fillDesign(made, src, vars || {}); return []; });
  }
  function fillDesign(made, src, vars) {
    let theme = "";
    try { theme = fs.readFileSync(path.join(src.root, "project", "theme.css"), "utf8"); } catch { theme = themeCss(); }
    const notes = src.slides.map((sl) => String(sl.notes || "").trim());
    const high = notes.map((t) => (t ? noteHeight(t, src.w) : 0));
    const tops = [];      // where each row starts: under the one above and its notes
    src.slides.forEach((sl, i) => { const r = Math.floor(i / COLS); if (i % COLS === 0) tops.push(r ? tops[r - 1] + src.h + ROW_GAP + (Math.max(...high.slice((r - 1) * COLS, r * COLS)) || 0) : 0); });
    const ops = src.slides.flatMap((sl, i) => {
      const t = titleOf(parse(sl.text || ""), sl.text || "");
      const file = `Slide-${sl.n}.dc.html`;
      const entry = {
        page: "p1", x: (i % COLS) * (src.w + GAP), y: tops[Math.floor(i / COLS)], w: src.w, h: src.h,
        title: cut(`Slide ${sl.n}${sl.skip ? " (skipped)" : ""}${t ? `: ${t.words}` : ""}`, 200),
      };
      return [{ op: "board.add", file, entry, html: boardOf(sl, src, made.id, theme, vars) },
        ...(notes[i] ? [{ op: "note.add", note: { page: "p1", x: entry.x, y: entry.y + src.h + NOTE_GAP, w: src.w, text: notes[i], size: NOTE_SIZE, fill: "yellow" } }] : [])];
    });
    store.canvasOps(made.id, ops);
    if (src.a.designSystem) {
      try { store.update(made.id, { designSystem: src.a.designSystem }); } catch {}
    }
  }

  // A Markdown file as a doc: its text as it is, its heading the doc's title (lib/doc-in.mjs), which stands on its page and in
  // its Word file: with nothing added, unless the file's render is called the same. page: {markdown}, read by who asks.
  function markdownToDoc(id, author, page) {
    const a = store.get(id), f = readMarkdown(page.markdown, { file: a.title });
    return make("doc", { ...a, title: f.title }, (made) => {
      const md = serializeDoc(f.blocks);
      if (md.trim()) docs.writeTab(made.id, null, md, author ? { author } : {});
      return f.beside.length ? [{ what: `${f.beside.length === 1 ? "a picture" : `${f.beside.length} pictures`} the file names (${f.beside.slice(0, 5).join(", ")})`, why: "a Markdown file doesn't hold its pictures: add them to the doc" }] : [];
    }, f.title === a.title ? null : cut(f.title, 180));
  }

  const MAKERS = {
    slides: { doc: slidesToDoc, design: slidesToDesign },
    doc: { slides: docToSlides },
    code: { doc: markdownToDoc },
    whiteboard: { doc: fromBoard("doc"), slides: fromBoard("slides") },
    sheet: { data: sheetToData },
    data: { doc: fromPage("doc"), slides: fromPage("slides") },
  };

  // All at once, with no waiting in between: what it writes is one new artifact (agent-changes.mjs asNew).
  function turnInto(id, to, { author, page = null, vars, diagrams = null, mid = null } = {}) {
    const a = store.get(id);
    const kind = String(to || "").trim().toLowerCase();
    const no = cantTurn(a.type, kind, page?.markdown != null ? { language: "markdown" } : a);
    if (no) throw new StoreError(400, no);
    asked = mid;
    const { made, left } = MAKERS[a.type][kind](id, author, page, vars, diagrams);
    const n = store.get(made.id);
    return { id: n.id, type: n.type, title: n.title, url: `/a/${encodeURIComponent(n.id)}`, left };
  }

  return { turnInto, remake, start, docChanges, planDocChanges, followDone };
}
