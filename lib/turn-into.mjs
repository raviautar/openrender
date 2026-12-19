// OpenRender "Turn into": a deck of slides made into a doc or a design, as a new artifact beside the deck.
// The deck stays as it was. No dependencies.
//
//   makeTurnInto({store, docs, varsOf?}) -> {turnInto(id, to, {author}) -> {id, type, title, url}}
//   varsOf(deckId): the CSS variables its slides show with, its design system's on top; the deck's own without it.
//
// Doc: one section per slide, in order, skipped slides left out. The slide's title is a heading (##); its text
// blocks become paragraphs and lists, a table a table, a picture a picture (copied into the doc's assets/), and the
// speaker notes a quote under a bold "Notes" line. Empty layout placeholders are left out.
// Design: one artboard per slide, every slide in order, at the deck's size, four to a row. Each board is the slide's
// own file with theme.css put inside it (and the deck's background), its empty placeholders taken out and its
// pictures copied into the design's assets/, so it stands alone. Boards are Slide-<n>.dc.html, titled
// "Slide <n>: <title>".

import fs from "node:fs";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { parse, bodyOf, kids, attrOf, textOf, decode, SKIP } from "../viewer/board-source.js";
import { themeCss } from "../viewer/slide-layouts.js";
import { serializeDoc, normRuns } from "../viewer/doc-md.js";

const COLS = 4, GAP = 80, ROW_GAP = 120;     // the design's rows: a gap between boards, and room for their names
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "aside", "nav", "figure", "figcaption",
  "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th",
  "img", "video", "iframe", "svg", "hr", "pre", "dl", "dt", "dd", "picture", "canvas", "form"]);
const TITLE_CLS = /(^|\s)t-(display|h1|h2)(\s|$)/;
const HEAD_CLS = /(^|\s)t-(display|h1|h2|h3)(\s|$)/;
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

const isEl = (n) => n && !n.text;
const classOf = (n) => attrOf(n, "class") || "";
const hasMedia = (n) => n.tag === "img" || n.tag === "video" || n.children.some((c) => isEl(c) && hasMedia(c));
const emptyPlaceholder = (n) => (attrOf(n, "data-oa-placeholder") != null || attrOf(n, "data-oa-image") != null) && !textOf(n) && !hasMedia(n);
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// The slide's title: the first heading with words (an h1 or h2, or a display, h1 or h2 text style).
function titleOf(root) {
  let hit = null;
  const walk = (n) => {
    for (const k of kids(n)) {
      if (hit) return;
      if ((k.tag === "h1" || k.tag === "h2" || TITLE_CLS.test(classOf(k))) && textOf(k)) { hit = k; return; }
      walk(k);
    }
  };
  walk(bodyOf(root));
  return hit ? { node: hit, words: textOf(hit).replace(/\s*\n\s*/g, " ") } : null;
}

// ---------- an element's words as doc runs: bold, italic, underline, struck, code and links kept

function runsOf(node, s, extra = {}) {
  const out = [];
  const walk = (n, marks) => {
    for (const c of n.children) {
      if (c.text) { if (!c.raw) out.push({ text: decode(s.slice(c.start, c.end)).replace(/[ \t\r\n\f]+/g, " "), ...marks }); continue; }
      if (SKIP.has(c.tag) || c.tag === "svg") continue;
      if (c.tag === "br") { out.push({ text: "\n", ...marks }); continue; }
      const m = { ...marks };
      if (c.tag === "b" || c.tag === "strong") m.b = true;
      else if (c.tag === "i" || c.tag === "em") m.i = true;
      else if (c.tag === "u") m.u = true;
      else if (c.tag === "s" || c.tag === "strike" || c.tag === "del") m.s = true;
      else if (c.tag === "code") m.code = true;
      else if (c.tag === "a" && attrOf(c, "href")) m.link = attrOf(c, "href");
      walk(c, m);
    }
  };
  walk(node, extra);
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

export function makeTurnInto({ store, docs, varsOf = store.deckVars }) {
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
  function copyAsset(newId, a) {
    const to = path.join(store.rootOf(newId), "assets", a.name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    store.noteWrite(newId, `assets/${a.name}`);
    fs.copyFileSync(a.file, to);
  }

  function readSlides(id) {
    const a = store.get(id);
    if (a.type !== "slides") throw new StoreError(400, `${id} is a ${a.type}; only a deck of slides can be turned into a doc or a design`);
    const { deck, w, h } = store.readDeck(id);
    if (!deck.slides.length) throw new StoreError(400, "the deck has no slides yet");
    const slides = deck.slides.map((s, i) => {
      let text = "";
      try { text = fs.readFileSync(store.slideFile(id, s.file), "utf8"); } catch {}
      return { ...s, n: i + 1, text };
    });
    return { a, deck, w, h, slides, root: store.rootOf(id) };
  }

  // ---------- into a doc

  function slideBlocks(sl, deckRoot, newId) {
    const s = sl.text;
    const root = parse(s);
    const t = titleOf(root);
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
      const rows = [];
      const walkRows = (x) => {
        for (const k of kids(x)) {
          if (k.tag === "tr") rows.push(kids(k).filter((c) => c.tag === "td" || c.tag === "th").map((c) => runsOf(c, s).map((r) => (r.text === "\n" ? { ...r, text: " " } : r))));
          else if (k.tag === "thead" || k.tag === "tbody" || k.tag === "tfoot") walkRows(k);
        }
      };
      walkRows(n);
      if (rows.some((r) => r.some((c) => wordsOf(c)))) push({ type: "table", rows: rows.map((r) => r.map(normRuns)) });
    };
    const walk = (n) => {
      for (const k of kids(n)) {
        if (t && k === t.node) continue;
        if (emptyPlaceholder(k)) continue;
        if (k.tag === "img" || k.tag === "video") { image(k); continue; }
        if (k.tag === "svg" || k.tag === "iframe" || k.tag === "canvas") continue;
        if (k.tag === "table") { table(k); continue; }
        if (k.tag === "ul" || k.tag === "ol") { list(k, 0); continue; }
        if (k.tag === "hr") { push({ type: "divider" }); continue; }
        if (k.tag === "pre") { const code = textOf(k); if (code) push({ type: "code", lang: "", text: code }); continue; }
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

  function intoDoc(src, author) {
    const title = cut(`${src.a.title} (doc)`, 200);
    const made = store.create({ type: "doc", title });
    const blocks = [];
    for (const sl of src.slides) if (!sl.skip) blocks.push(...slideBlocks(sl, src.root, made.id));
    const md = serializeDoc(blocks);
    if (md) docs.writeTab(made.id, null, md, author ? { author } : {});
    return made;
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
        if (c.tag !== "th" && c.tag !== "td" && emptyPlaceholder(c)) { cuts.push([c.start, c.end]); continue; }
        walk(c);
      }
    };
    walk(root);
    for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + s.slice(b);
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

  function intoDesign(src) {
    const title = cut(`${src.a.title} (design)`, 200);
    const made = store.create({ type: "design", title });
    let theme = "";
    try { theme = fs.readFileSync(path.join(src.root, "project", "theme.css"), "utf8"); } catch { theme = themeCss(); }
    const vars = varsOf(src.a.id) || {};
    const ops = src.slides.map((sl, i) => {
      const t = titleOf(parse(sl.text || ""));
      const file = `Slide-${sl.n}.dc.html`;
      const entry = {
        page: "p1", x: (i % COLS) * (src.w + GAP), y: Math.floor(i / COLS) * (src.h + ROW_GAP), w: src.w, h: src.h,
        title: cut(t ? `Slide ${sl.n}: ${t.words}` : `Slide ${sl.n}`, 200),
      };
      return { op: "board.add", file, entry, html: boardOf(sl, src, made.id, theme, vars) };
    });
    store.canvasOps(made.id, ops);
    if (src.a.designSystem) {
      try { store.update(made.id, { designSystem: src.a.designSystem }); } catch {}
    }
    return made;
  }

  function turnInto(id, to, { author } = {}) {
    const kind = String(to || "").trim().toLowerCase();
    if (kind !== "doc" && kind !== "design") throw new StoreError(400, `to is "doc" or "design", not ${JSON.stringify(to ?? null)}`);
    const src = readSlides(id);
    const made = kind === "doc" ? intoDoc(src, author) : intoDesign(src);
    const a = store.get(made.id);
    return { id: a.id, type: a.type, title: a.title, url: `/a/${encodeURIComponent(a.id)}` };
  }

  return { turnInto };
}
