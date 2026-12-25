// OpenRender search: the words inside every render, kept in memory and in step with the files. No dependencies.
//
// A render is read into passages, each a piece of words a person sees: a doc's paragraph, a sticky, a heading on an
// artboard, a row of a sheet, a comment. Markup, ids and old versions are never in one; the colours it shows are one
// passage of their own, as words ("Purple, violet, plum"), so "the plum one" finds it (colour-words.mjs).
//
//   passagesOf({type, title, index?}, files) -> [{kind, text, where, at, cells?}]
//       files   {list() -> [path], read(path) -> text | null}: a folder on disk (folderFiles) or any other copy of one
//               (the hosted site's rows)
//       kind    text | comment | chat
//       where   in words, where it sits: "Page 2", "Tab: Plan", "Slide 3 · notes", "Ravi · resolved"
//       at      the page's own hash for that place: #page-p2, #tab=t1, #slide-s4, #item-i9, #comment-c3
//       own     the page's own find doesn't look at these words (a tab's name): the link has no ?find=
//       cells   a sheet's row: [[offset, "B4"], ...], to say which cell the words are in
//   searchPassages(render, passages, q) -> {title, hits, more} | null      one render against the words typed
//   openSearch({store, dataDir}) -> {search(q, opts), changed(evt), warm(), size()}     every render of this server
//
// What a search finds: the renders that hold every word typed, in the title, the type's name or anywhere inside, case
// and accents aside; words in "quotes" as one phrase. Trashed renders are never in it; archived ones are, and say so.
// A hit: {kind, where, text, marks: [[start, end], ...], url}. text is plain words; marks say where the match is.

import fs from "./files.mjs";
import path from "node:path";
import { boardWords, decode } from "../viewer/board-source.js";
import { slideParts } from "../viewer/slide-layouts.js";
import { normalize as normalizeBoard, ordered as boardOrder } from "../viewer/board-ops.js";
import { normalizeDeck } from "../viewer/deck-ops.js";
import { normalize as normalizeMotion, saysOf } from "../viewer/motion-ops.js";
import { plainRefs } from "../viewer/page-refs.js";
import { parseDoc, plainOf, readText } from "../viewer/doc-md.js";
import { normalizeBook, normalizeSheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { parseAddr } from "../viewer/sheet-formula.js";
import { TYPES, TYPE_ALIASES, StoreError, staysIn } from "./store.mjs";
import { parseTokens, sectionsOf, componentsOf, authorPart } from "../viewer/ds-compile.js";
import { colourWords } from "./colour-words.mjs";

const MAX_WORDS = 8;
const MAX_QUERY = 200;
const MAX_RENDER = 2 << 20;        // characters kept per render: past it the rest isn't searched
const MAX_CELLS = 20000;           // a sheet with more cells shows its typed values, not its worked-out ones
const SHEET_MS = 200;              // and so does one whose formulas take longer than this: other requests wait meanwhile
const MAX_DATA_FILE = 2 << 20;     // an uploaded data file bigger than this is left out
const SNIPPET = 150;
const HITS = 3;

// What people call each type, so "dashboard" finds dashboards. A type that isn't here is found by its own name.
const TYPE_WORDS = {
  doc: "doc document", slides: "slides deck presentation", sheet: "sheet spreadsheet", design: "design", data: "dashboard data",
  whiteboard: "whiteboard board", "design-system": "design system", code: "code", motion: "motion animation video",
};
const KIND_WORDS = { html: "web page html", react: "react component", svg: "svg picture", mermaid: "mermaid diagram", part: "3d part model cad" };

// ---------- folding: case and accents aside, and back to where a match was in the words as written

const ASCII = /^[\x00-\x7f]*$/;
const folded = new Map();
const foldChar = (c) => {
  let f = folded.get(c);
  if (f == null) {
    f = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\u0300-\u036f]/g, "");
    if (folded.size < 20000) folded.set(c, f);
  }
  return f;
};
export function fold(text) {
  const s = String(text ?? "");
  if (ASCII.test(s)) return s.toLowerCase();
  let out = "";
  for (const c of s) out += foldChar(c);
  return out;
}
// A folded place -> the place in the text as written. null when they are the same.
function foldMap(text) {
  if (ASCII.test(text)) return null;
  const map = [];
  let i = 0;
  for (const c of text) { for (let k = foldChar(c).length; k > 0; k--) map.push(i); i += c.length; }
  map.push(text.length);
  return map;
}

// The words to look for; words in "quotes" are one, to be found next to each other just like that.
export const wordsOf = (q) => {
  const s = fold(String(q ?? "").slice(0, MAX_QUERY)).replace(/[“”„]/g, '"');
  const out = [];
  for (const m of s.matchAll(/"([^"]*\S[^"]*)"|([^\s"]+)/g)) out.push((m[1] ?? m[2]).replace(/\s+/g, " ").trim());
  return [...new Set(out)].slice(0, MAX_WORDS);
};

// A name close to the words typed, for when nothing has them as typed: each word of four letters or more is one slip
// from a word of the name (a letter wrong, missing, extra or two swapped; two slips from a word of eight or more), or
// that word's singular ("loaves" for "loaf"); a shorter word is in the name as it is. Never a phrase in quotes.
const slips = (a, b, max) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d); low = Math.min(low, d);
    }
    if (low > max) return max + 1;
    prev2 = prev; prev = row;
  }
  return prev[b.length];
};
const stem = (w) => w.replace(/ves$/, "f").replace(/(ches|shes|sses|xes)$/, (m) => m.slice(0, -2)).replace(/ies$/, "y").replace(/s$/, "");
export function nearName(title, want) {
  if (!want.length || want.some((w) => w.includes(" "))) return false;
  const words = fold(title).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return want.every((w) => {
    if (w.length < 4) return fold(title).includes(w);
    const max = w.length >= 8 ? 2 : 1;
    return words.some((t) => t.startsWith(w) || stem(t) === stem(w) || slips(w, t, max) <= max || (t.length > w.length && slips(w, t.slice(0, w.length), max) <= max));
  });
}

const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f\ufffc\s]+/g, " ").trim();
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const enc = encodeURIComponent;

// ---------- reading a render's words

// The words for the colours a render shows (colour-words.mjs), "" for one whose colours are only its text's; and that as
// the passage search looks in. The hosted site keeps the words on the render's card when it is saved (host.mjs cardOf).
export const coloursIn = (a, files) => (a.type === "doc" || a.type === "sheet" || a.type === "data" ? "" : colourWords(files));
export const colourPassage = (text) => (text && typeof text === "string" ? [{ kind: "text", text: text.slice(0, 600), where: "Colours", at: "", own: 1 }] : []);

export function folderFiles(dir) {
  return {
    list() {
      const out = [];
      const walk = (d, pre) => {
        let list;
        try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const e of list) {
          if (e.name.startsWith(".")) continue;        // old versions and half-written files
          if (e.isDirectory()) walk(path.join(d, e.name), `${pre}${e.name}/`);
          else if (e.isFile()) out.push(pre + e.name);
        }
      };
      walk(dir, "");
      return out;
    },
    read(rel, max = Infinity) {
      const f = path.join(dir, rel);
      if (!staysIn(dir, f)) return null;               // a link out of the folder is not the render's
      try { return max !== Infinity && fs.statSync(f).size > max ? null : fs.readFileSync(f, "utf8"); } catch { return null; }
    },
  };
}

// A doc's or a README's words, block by block; a table row by row.
function markdownWords(md) {
  const out = [];
  for (const b of parseDoc(String(md || ""))) {
    if (b.type === "table") for (const r of b.rows) out.push(r.map(readText).join(" · "));
    else if (b.type === "code") out.push(...String(b.text || "").split("\n"));
    else out.push(b.inl ? readText(b.inl) : plainOf(b));
  }
  return out;
}

const READERS = {
  design(a, files, add) {
    const index = a.index || (files.read("project/canvas.json") != null ? "project/canvas.json" : "canvas.json");
    const c = json(files.read(index));
    if (!isObj(c)) return;
    const dir = index.includes("/") ? index.slice(0, index.lastIndexOf("/") + 1) : "";
    const pages = (Array.isArray(c.pages) ? c.pages : []).filter(isObj), first = pages[0]?.id;
    const place = (x) => { const p = pages.find((y) => y.id === (x.page ?? first)) || pages[0]; return { name: pages.length > 1 ? p?.name : "", at: p ? `#page-${p.id}` : "" }; };
    if (pages.length > 1) for (const p of pages) add(p.name, "Page name", `#page-${p.id}`, { own: 1 });
    const kinds = { sticky: "sticky", title1: "title", rect: "rectangle", oval: "ellipse" };
    for (const n of Object.values(c.notes || {})) {
      if (!isObj(n) || typeof n.text !== "string") continue;
      const p = place(n);
      add(n.text, [p.name, kinds[n.kind || "sticky"] || "note"], p.at, (n.kind || "sticky") === "sticky" ? { aside: 1 } : {});
    }
    for (const [file, b] of Object.entries(c.boards || {})) {
      if (!isObj(b)) continue;
      const name = b.title || file.replace(/\.dc\.html$/, ""), p = place(b), at = `#artboard-${file}`;
      add(name, [p.name, "artboard"], at);
      const html = files.read(dir + file);
      if (html) for (const w of boardWords(html)) add(w.words, [p.name, name], at);
    }
  },

  whiteboard(a, files, add) {
    const b = normalizeBoard(json(files.read("whiteboard.json")) || {});
    const many = b.pages.length > 1, name = (id) => b.pages.find((p) => p.id === id)?.name;
    if (many) for (const p of b.pages) add(p.name, "Page name", `#page-${p.id}`, { own: 1 });
    const said = { sticky: "sticky", section: "section", connector: "connector", table: "table", text: "text", shape: "shape" };
    for (const id of boardOrder(b)) {
      const it = b.items[id];
      const where = [many ? name(it.page ?? b.pages[0].id) : "", said[it.kind] || it.kind], at = `#item-${id}`;
      for (const t of [it.text, it.title, it.label]) if (typeof t === "string") add(plainRefs(t, name), where, at);
      if (it.kind === "table" && Array.isArray(it.rows)) for (const r of it.rows) if (Array.isArray(r)) add(r.map((x) => plainRefs(String(x ?? ""), name)).join(" · "), where, at);
    }
  },

  doc(a, files, add) {
    const tabs = json(files.read("doc.json"))?.tabs;
    const list = Array.isArray(tabs) && tabs.length ? tabs.filter((t) => isObj(t) && /^[\w-]+$/.test(t.id || "")) : [{ id: "t1" }];
    for (const t of list) {
      const at = `#tab=${enc(t.id)}`, where = list.length > 1 ? t.title : "";
      if (list.length > 1) add(t.title, "Tab name", at, { own: 1 });
      for (const w of markdownWords(files.read(`doc/${t.id}.md`))) add(w, where, at);
    }
  },

  slides(a, files, add) {
    const deck = normalizeDeck(json(files.read("project/deck.json")) || {});
    deck.slides.forEach((s, i) => {
      const at = `#slide-${s.id}`;
      for (const p of slideParts(files.read(`project/${s.file}`) || "")) add(p.words, `Slide ${i + 1}`, at, s.skip ? { aside: 1 } : {});
      add(s.notes, [`Slide ${i + 1}`, "notes"], at, { aside: 1 });
    });
  },

  sheet(a, files, add) {
    const book = normalizeBook(json(files.read("project/sheet.json")));
    const sheets = {};
    let cells = 0;
    for (const s of book.sheets) {
      sheets[s.id] = normalizeSheet(json(files.read(`project/sheets/${s.id}.json`)), { own: true });
      cells += Object.keys(sheets[s.id].cells).length;
    }
    let engine = null;
    if (cells <= MAX_CELLS) try { engine = createEngine({ book, sheets }, { until: Date.now() + SHEET_MS }); } catch {}
    for (const s of book.sheets) {
      if (s.hidden) continue;                // the page opens on sheets that show
      const at = `#sheet=${enc(s.id)}`, rows = new Map();
      if (book.sheets.length > 1) add(s.name, "Tab name", at, { own: 1 });
      for (const [name, cell] of Object.entries(sheets[s.id].cells)) {
        const p = parseAddr(name);
        if (!p) continue;
        let t = cell?.v;
        if (engine) try { t = engine.show(s.id, p.r, p.c).text; } catch {}
        t = clean(typeof t === "boolean" ? "" : t);
        if (t) rows.get(p.r)?.push([p.c, name, t]) ?? rows.set(p.r, [[p.c, name, t]]);
      }
      for (const [, row] of [...rows].sort((x, y) => x[0] - y[0])) {
        let text = "";
        const at_ = [];
        for (const [, name, t] of row.sort((x, y) => x[0] - y[0])) { if (text) text += " · "; at_.push([text.length, name]); text += t; }
        add(text, book.sheets.length > 1 ? s.name : "", at, { cells: at_ });
      }
      for (const c of sheets[s.id].charts || []) add(c.title, [book.sheets.length > 1 ? s.name : "", "chart"], at, { own: 1 });
    }
  },

  // The page's words, its sources, and the rows behind them: what's drawn from data is in no file as words. The rows under
  // data/users/ are each reader's own: in nobody's search.
  data(a, files, add) {
    const all = files.list();
    for (const f of all) if (/^project\/files\/[^/]+\.html$/.test(f)) for (const w of boardWords(files.read(f) || "")) add(w.words, "", "");
    for (const f of all) {
      if (/^project\/rows\//.test(f) && !/^project\/rows\/(data\/)?users\//.test(f)) { add(valuesOf(json(files.read(f))), "Saved rows", "", { aside: 1 }); continue; }
      if (!/^project\/datasets\/[^/]+\.json$/.test(f)) continue;
      const d = json(files.read(f));
      if (!isObj(d)) continue;
      const name = clean(d.title) || f.slice(17, -5);
      add([d.title, d.description].filter((x) => typeof x === "string").join(": "), "Source", "");
      const blob = /^\/_blob\/([0-9a-f]{32})$/.exec(d.source?.url || "");
      if (!blob) continue;
      const text = files.read(`project/blobs/${blob[1]}`, MAX_DATA_FILE);
      if (text == null || text.includes("\u0000")) continue;
      const rows = json(text);
      if (Array.isArray(rows)) for (const r of rows) add(valuesOf(r), ["Source", name], "");
      else if (!rows) for (const line of text.split("\n")) add(line.replace(/[,\t;]+/g, " · "), ["Source", name], "");
    }
  },

  "design-system"(a, files, add) {
    const texts = {};
    for (const f of files.list()) if (f.startsWith("project/") && /\.(mdx?|json|html|js)$/.test(f) && !/^project\/(api|archived)\//.test(f)) texts[f.slice(8)] = files.read(f, MAX_DATA_FILE) ?? "";
    for (const w of markdownWords(authorPart(texts["README.md"] || ""))) add(w, "Overview", "#readme");
    for (const s of sectionsOf(texts)) for (const w of markdownWords(texts[s.path])) add(w, s.title, `#${s.id}`);
    const t = parseTokens(texts["tokens.json"] || "{}");
    const tokens = (list, where, at) => { for (const x of list || []) add([x.name, x.usage].filter(Boolean).join(": "), where, at); };
    tokens(t.colors, "Colours", "#colors");
    for (const g of t.type.groups || []) tokens(g.styles, "Typography", "#type");
    tokens(t.spacing, "Spacing", "#spacing"); tokens(t.radius, "Corner radius", "#radius"); tokens(t.shadow?.tokens, "Shadows", "#shadow");
    for (const f of t.others || []) tokens(f.tokens, f.title || f.key, `#o-${f.key}`);
    for (const c of componentsOf(texts, json(texts["design-system.json"]) || {}).components) {
      add(c.name, "Components", "#components");
      for (const w of markdownWords(c.readme)) add(w, ["Components", c.name], "#components", { own: 1 });
    }
  },

  // An animation's words: its texts scene by scene, and its captions.
  motion(a, files, add) {
    const m = normalizeMotion(json(files.read("project/motion.json")));
    m.scenes.forEach((s, i) => {
      const where = s.name || `Scene ${i + 1}`, at = `#scene-${s.id}`;
      if (s.name) add(s.name, "Scene name", at, { own: 1 });
      for (const e of s.elements) if (e.type === "text" && !e.hidden) add(saysOf(e), where, at);
    });
    for (const e of [...(m.under || []), ...(m.over || [])]) if (e.type === "text" && !e.hidden) add(saysOf(e), "", "");
    for (const c of m.captions) add(c.text, "caption", c.scene ? `#scene-${c.scene}` : "", { aside: 1 });
  },

  // A web page, a React component, an SVG, a diagram or a code file (lib/code-files.mjs): a page's and a picture's
  // words, else the text line by line, as its Code view shows it.
  code(a, files, add) {
    const c = json(files.read("project/code.json")) || {};
    const file = typeof c.file === "string" && /^[\w.-]+$/.test(c.file) ? c.file : null;
    // A picture inside the code (data:...) is no words, and would leave no room for them.
    const text = (file ? files.read(`project/${file}`) : null)?.replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]+/g, "data:").slice(0, MAX_RENDER);
    if (!text) return;
    if (c.kind === "html") for (const w of boardWords(text)) add(w.words, "", "");
    else if (c.kind === "svg") for (const m of text.matchAll(/<(text|tspan|title|desc)\b[^<>]*>([^<]+)/g)) add(decode(m[2]), "", "");
    else text.split("\n").forEach((line, i) => add(c.kind === "react" ? line.replace(/<\/?[A-Za-z][^<>]*>/g, " ") : line, `Line ${i + 1}`, "", { aside: 1 }));
  },
};

// A saved row's own values, as words.
function valuesOf(v) {
  const out = [];
  const walk = (x, n) => {
    if (typeof x === "string" || typeof x === "number") out.push(String(x));
    else if (x && typeof x === "object" && n < 4) for (const y of Object.values(x)) walk(y, n + 1);
  };
  walk(v, 0);
  return out.join(" · ");
}

const joined = (where) => (Array.isArray(where) ? where : [where]).map(clean).filter(Boolean).join(" · ");

export function passagesOf(a, files) {
  const out = [];
  let size = 0;
  const add = (text, where, at, more) => {
    // A sheet's row keeps its spaces as they are: its cells are told by their place in it.
    const t = more?.cells ? text : clean(text);
    if (!t || size > MAX_RENDER) return;
    size += t.length;
    out.push({ kind: "text", text: t, where: joined(where), at: at || "", ...more });
  };
  READERS[a.type]?.(a, files, add);
  // What its agent said it would show when it made it ("the allotment club's app"): the words the person asked with are
  // often there and nowhere on it. After its own words, and not for show.
  add(json(files.read("artifact.json"))?.about, "What it is about", "", { own: 1, aside: 1 });
  // the colours it shows, the most used first (no grey, white or black)
  out.push(...colourPassage(coloursIn(a, files)));
  // Copies: a piece cut from a file's text can keep the whole file in memory, its pictures too.
  return JSON.parse(JSON.stringify(out));
}

export function commentPassages(text) {
  const out = [];
  for (const t of json(text)?.threads || []) {
    if (!isObj(t) || !t.id || !Array.isArray(t.messages)) continue;
    const chat = t.kind === "chat";
    for (const m of t.messages) {
      const words = clean(m?.text);
      if (words) out.push({ kind: chat ? "chat" : "comment", text: words, where: joined([m.author?.name, t.resolved ? "resolved" : ""]), at: chat ? "#chat" : `#comment-${t.id}` });
    }
  }
  return out;
}

// ---------- matching

const foldOf = (p) => (p.f ??= fold(p.text));

// The words around the first match, and where the matches are in them.
export function snippetOf(text, want, phrase) {
  const f = fold(text), map = foldMap(text), back = (i) => (map ? map[i] : i);
  const spans = [];
  // A word that starts a word somewhere in it is marked only where it does: "day" in "Kite day", not in "Friday".
  const starts = (i) => i === 0 || !/[\p{L}\p{N}]/u.test(f[i - 1]);
  for (const w of phrase && f.includes(phrase) ? [phrase] : want) {
    const at = [];
    for (let i = f.indexOf(w); i >= 0 && at.length < 200; i = f.indexOf(w, i + w.length)) at.push(i);
    const own = at.filter(starts);
    for (const i of (own.length ? own : at)) if (spans.length < 200) spans.push([back(i), back(i + w.length)]);
  }
  spans.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const first = spans[0] || [0, 0];
  let from = 0, to = text.length;
  // Some 40 characters before the first match, also in a short passage and near the end of a long one: a card shows two
  // lines of it, and a match at the end of a doc's first paragraph was cut off there.
  if (text.length > SNIPPET || first[0] > 60) {
    from = Math.max(0, first[0] - 40);
    if (from > 0) { const sp = text.indexOf(" ", from); if (sp >= 0 && sp < first[0]) from = sp + 1; }
    to = Math.min(text.length, Math.max(from + SNIPPET, first[1]));
    if (to < text.length) { const sp = text.lastIndexOf(" ", to); if (sp > first[1]) to = sp; }
    // Never half of a pair (an emoji).
    if (/[\udc00-\udfff]/.test(text[from] || "")) from++;
    if (/[\udc00-\udfff]/.test(text[to] || "")) to++;
  }
  const pre = from > 0 ? "…" : "";
  const marks = [];
  for (const [s, e] of spans) {
    if (s < from || s >= to) continue;
    const x = [s - from + pre.length, Math.min(e, to) - from + pre.length], last = marks[marks.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]); else marks.push(x);
  }
  return { text: pre + text.slice(from, to) + (to < text.length ? "…" : ""), marks, at: first[0], match: text.slice(first[0], first[1]) };
}

// The page opens at the match: the place's own hash, and ?find= with the words as written for what the page finds
// there itself (viewer/artifact.js). A whiteboard's item and a comment open on their own.
// many: the words are in more than one place, so a few of the words around them (near) say which.
function urlOf(render, p, s, many) {
  const base = `/a/${enc(render.id)}`;
  if (p.kind !== "text" || p.own || p.at.startsWith("#item-") || !s.match) return base + p.at;
  const near = !p.cell && many ? `&near=${enc(p.text.slice(Math.max(0, s.at - 12), s.at + s.match.length + 24).trim())}` : "";
  return `${base}?find=${enc(s.match)}${p.cell ? `&cell=${enc(p.cell)}` : ""}${near}${p.at}`;
}

// One render against the words typed: null when it doesn't hold them all.
export function searchPassages(a, passages, q) {
  const want = wordsOf(q);
  if (!want.length) return null;
  const phrase = want.join(" ");
  const title = fold(a.title), type = fold(`${TYPE_WORDS[a.type] || a.type} ${KIND_WORDS[a.kind] || ""}`);
  const inTitle = want.map((w) => title.includes(w));
  const missing = new Set(want.filter((w, i) => !inTitle[i] && !type.includes(w)));
  const found = [];
  passages.forEach((p, i) => {
    const f = foldOf(p);
    let n = 0;
    for (const w of want) if (f.includes(w)) { n++; missing.delete(w); }
    if (n) found.push({ p, i, score: (want.length > 1 && f.includes(phrase) ? want.length + 1 : n) });
  });
  if (missing.size) return null;
  found.sort((x, y) => y.score - x.score || x.i - y.i);
  // The name repeated inside (a doc's first heading) says nothing the title doesn't.
  const told = inTitle.every(Boolean) ? found.filter((x) => x.p.kind !== "text" || foldOf(x.p) !== title) : found;
  // Passages with the same words (a button on ten artboards) show once.
  const seen = new Set(), picked = [];
  for (const x of told) {
    if (picked.length >= HITS) break;
    const key = `${x.p.kind}:${foldOf(x.p)}`;
    if (!seen.has(key)) { seen.add(key); picked.push(x); }
  }
  // A comment is never crowded out by the text around it.
  if (!picked.some((x) => x.p.kind !== "text")) { const c = told.find((x) => x.p.kind !== "text"); if (c) picked.splice(HITS - 1, 1, c); }
  const hits = picked.map(({ p }) => {
    const s = snippetOf(p.text, want, phrase);
    const cell = p.cells ? p.cells.filter(([o]) => o <= s.at).pop()?.[1] : null;
    return { kind: p.kind, where: joined([p.where, cell]), text: s.text, marks: s.marks, url: urlOf(a, { ...p, cell }, s, found.length > 1) };
  });
  const t = inTitle.some(Boolean) ? snippetOf(a.title, want, phrase) : null;
  return {
    titleMarks: t && a.title.length <= SNIPPET ? t.marks : [],
    rank: title === phrase ? 4 : title.startsWith(phrase) ? 3 : inTitle.every(Boolean) ? 2 : found.length ? 1 : 0,
    hits, more: Math.max(0, told.length - hits.length),
  };
}

// Whether a render is called what was typed, so that it comes before whatever was made on that day: all the words, each
// from the start of one of the name's ("friday menu": "Friday menu for May"); the day alone is the whole name ("Friday"),
// since "friday" is first of all the day.
export function namedSo(name, q) {
  const title = fold(name || ""), want = wordsOf(q);
  if (want.length === 1) return title.trim() === want[0];
  return want.length > 0 && want.every((w) => { for (let i = title.indexOf(w); i >= 0; i = title.indexOf(w, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(title[i - 1])) return true; return false; });
}

// type= as a person or an agent writes it: "Docs, dashboard" -> ["doc", "data"]. A type there isn't is said, since
// nothing found would be read as nothing there.
export function typesOf(text) {
  return String(text || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).map((t) => {
    const found = [t, t.replace(/s$/, "")].map((x) => (TYPES.includes(x) ? x : TYPE_ALIASES[x])).find(Boolean);
    if (!found) throw new StoreError(400, `unknown type ${JSON.stringify(t)}; one of ${TYPES.join(", ")}`);
    return found;
  });
}

// ---------- every render of this server

// A day in the words ("tuesday", "yesterday", "on monday", "what did I do on friday", "today"), a week ("last week":
// Monday to Sunday before this one; "this week": from Monday; "2 weeks ago", "three weeks ago": that many weeks before
// this one, Monday to Sunday), or a month ("this month": from the 1st; "last month"; "november", "in nov": that month, the
// last one there was, so this month's own name is this month so far): -> {from, to (ms, midnight to midnight), key
// ("2026-12-22", as lib/activity.mjs keeps days), keys (every day's), said ("Tuesday, Dec 22", "last week", "2 weeks
// ago", "November", "December 2025" for one of another year), rest (the other words)}, or null; two of them is null
// too. A day's name is the last one before today: on a Tuesday, "tuesday" is a week ago.
// offset: the person's clock as Date.getTimezoneOffset gives it (minutes behind UTC), where this computer's clock
// isn't theirs (the hosted site runs in UTC); without it, this computer's own days.
const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// (without an object's own words: a search for "constructor" is no month)
const DAY_SHORT = { __proto__: null, sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_SHORT = { __proto__: null, jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const WEEKS_BACK = { __proto__: null, a: 1, one: 1, two: 2, three: 3, four: 4, 1: 1, 2: 2, 3: 3, 4: 4 };
const DAY_FILLER = new Set(["on", "in", "last", "this", "edited", "changed", "opened", "made", "what", "did", "i", "do", "work", "worked", "which", "renders", "the"]);
export function dayIn(q, now = new Date(), offset = null) {
  const words = fold(String(q || "")).split(/[^a-z0-9]+/).filter(Boolean);
  // A day as {y, m, d} on the person's clock, and the moment its midnight is.
  const shift = offset == null ? null : -Number(offset) * 60000;
  const dayOf = (t) => { if (shift == null) { const x = new Date(t); return { y: x.getFullYear(), m: x.getMonth(), d: x.getDate(), w: x.getDay() }; } const x = new Date(+t + shift); return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), w: x.getUTCDay() }; };
  const midnight = (y, m, d) => (shift == null ? +new Date(y, m, d) : Date.UTC(y, m, d) - shift);
  const today = dayOf(now);
  const sinceMonday = (today.w + 6) % 7;
  // Days from a day of the calendar to today (whole days, so a change of clocks doesn't count).
  const daysBack = (y, m, d) => Math.round((Date.UTC(today.y, today.m, today.d) - Date.UTC(y, m, d)) / 86400000);
  const found = [], used = new Set();       // found: {back (days before today it starts), span (days), said}
  const take = (at, x) => { found.push(x); for (const i of at) used.add(i); };
  words.forEach((w, i) => {
    const before = words[i - 1];
    if (w === "week" && (before === "last" || before === "this")) {
      return take([i - 1, i], before === "last" ? { back: sinceMonday + 7, span: 7, said: "last week" } : { back: sinceMonday, span: sinceMonday + 1, said: "this week" });
    }
    if (w === "ago" && (before === "week" || before === "weeks") && WEEKS_BACK[words[i - 2]] != null) {
      const n = WEEKS_BACK[words[i - 2]];
      return take([i - 2, i - 1, i], { back: sinceMonday + 7 * n, span: 7, said: n === 1 ? "last week" : `${n} weeks ago` });
    }
    if (w === "month" && (before === "last" || before === "this")) {
      const y = before === "last" && today.m === 0 ? today.y - 1 : today.y, m = before === "last" ? (today.m + 11) % 12 : today.m;
      const back = daysBack(y, m, 1);
      return take([i - 1, i], { back, span: Math.min(back + 1, daysBack(y, m, 1) - daysBack(y, m + 1, 1)), said: `${before} month` });
    }
    const month = MONTH_NAMES.indexOf(w) >= 0 ? MONTH_NAMES.indexOf(w) : MONTH_SHORT[w];
    if (month != null) {
      const y = month > today.m ? today.y - 1 : today.y, back = daysBack(y, month, 1);
      const name = MONTH_NAMES[month][0].toUpperCase() + MONTH_NAMES[month].slice(1);
      return take([i], { back, span: Math.min(back + 1, back - daysBack(y, month + 1, 1)), said: y === today.y ? name : `${name} ${y}` });
    }
    const k = DAY_NAMES.indexOf(w) >= 0 ? DAY_NAMES.indexOf(w) : DAY_SHORT[w];
    const back = w === "today" ? 0 : w === "yesterday" ? 1 : k != null ? (today.w - k + 7) % 7 || 7 : null;
    if (back != null) take([i], { back, span: 1, said: back === 0 ? "today" : back === 1 ? "yesterday" : new Date(Date.UTC(today.y, today.m, today.d - back)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }) });
  });
  if (found.length !== 1) return null;
  const { back, span, said } = found[0];
  const from = midnight(today.y, today.m, today.d - back), to = midnight(today.y, today.m, today.d - back + span);
  const keyOf = (n) => { const x = new Date(Date.UTC(today.y, today.m, today.d - n)); return x.toISOString().slice(0, 10); };
  const keys = Array.from({ length: span }, (_, i) => keyOf(back - i));
  const rest = words.filter((w, i) => !used.has(i) && !DAY_FILLER.has(w));
  return { from, to, key: keys[0], keys, said, rest: rest.join(" ") };
}

export function openSearch({ store, dataDir }) {
  const index = new Map();      // id -> {key, text, talk}: passages of what's inside, and of its comments
  let list = null, listed = 0;

  // What a page or an agent changed (every event the server sends): that render is read again at the next search.
  function changed(evt) {
    if (!evt) return;
    if (evt.type === "timer" || evt.type === "thumb") return;
    list = null;
    const e = evt.id && index.get(evt.id);
    if (!e) return;
    if (evt.type === "deleted") index.delete(evt.id);
    else if (evt.type === "comments" || evt.path === "comments.json") e.talk = null;
    else if (evt.path !== "artifact.json") e.key = null;
  }

  // The renders as the home page lists them. Read again after any event, and every couple of seconds besides, for a
  // folder changed on disk that no watcher told of.
  function renders() {
    if (!list || Date.now() - listed > 2000) { list = store.list(); listed = Date.now(); }
    return list;
  }

  function readText(a) {
    let dir;
    try { dir = store.rootOf(a.id); } catch { return []; }
    try { return passagesOf({ ...a, index: store.get(a.id).index }, folderFiles(dir)); } catch (e) { console.error(`search: ${a.id}:`, e.message); return []; }
  }
  function readTalk(a) {
    const f = a.readOnly ? path.join(dataDir, "overlay", a.id, "comments.json") : path.join(store.artifactsDir, a.id, "comments.json");
    try { return commentPassages(fs.readFileSync(f, "utf8")); } catch { return []; }
  }

  // Reads what changed, letting other requests in between.
  async function ready(items) {
    let t = Date.now();
    for (const a of items) {
      let e = index.get(a.id);
      const key = a.updatedAt || "-";
      if (!e) index.set(a.id, e = { key: null, text: [], talk: null });
      if (e.key !== key) { e.key = key; e.text = readText(a); }
      if (!e.talk) e.talk = readTalk(a);
      if (Date.now() - t > 25) { await new Promise((r) => setImmediate(r)); t = Date.now(); }
    }
    const live = new Set(items.map((a) => a.id));
    for (const id of index.keys()) if (!live.has(id)) index.delete(id);
  }

  // The first words of a render, without comments, names of its parts and what isn't for show (aside: speaker notes,
  // skipped slides, stickies on a design, saved rows, code), for the page that shows it (lib/page-head.mjs). Read once and kept, as for a search. A sheet that nobody searched yet is worked out first for
  // itself, in a moment: until then it has none.
  // (Not a big one: 40,000 rows took seconds in which the page that had just asked for it got nothing.)
  function bigSheet(id) {
    try { const d = path.join(store.rootOf(id), "project/sheets"); return fs.readdirSync(d).reduce((n, f) => n + fs.statSync(path.join(d, f)).size, 0) > 2e6; } catch { return false; }
  }
  function firstWords(id, n = 12) {
    let a;
    try { a = store.get(id); } catch { return []; }
    let e = index.get(id);
    const key = a.updatedAt || "-";
    if (!e || e.key !== key) {
      if (!e) index.set(id, e = { key: null, text: [], talk: null });
      const read = () => { e.text = readText(a); e.key = key; };
      if (a.type === "sheet" && bigSheet(id)) return [];
      if (a.type === "sheet") { setImmediate(() => { if (e.key !== key) read(); }); return []; }
      read();
    }
    return e.text.filter((p) => p.kind === "text" && !p.own && !p.aside).slice(0, n).map((p) => p.text);
  }

  // opts: {types: [type], folder, archived: true | false, pinned, mine (not a read-only one), since (ms: changed after),
  // limit}. {q, total, all (matches before the filters), results: [{id, type, title, ..., titleMarks,
  // hits, more}]}: names first, then what's inside, each newest first.
  async function search(q, { types = null, folder = null, archived = null, pinned = false, mine = false, since = 0, limit = 50 } = {}) {
    q = clean(String(q ?? "").slice(0, MAX_QUERY));
    const asked = q;
    let want = wordsOf(q);
    if (!want.length) return { q, total: 0, all: 0, results: [] };
    const list = renders();
    const keeps = (a) => (!types?.length || types.includes(a.type)) && (!folder || a.folder === folder) && (archived == null || !!a.archivedAt === archived)
      && (!pinned || a.pinned) && (!mine || !a.readOnly) && (!since || Date.parse(a.updatedAt) >= since);
    // "what did I do on tuesday": the renders made, changed or opened that day, the last first; then any that has the
    // word itself ("Tuesday stand-up")
    // ("rye on tuesday": the words, in what was made, changed or opened that day)
    const day = dayIn(q);
    let dayHits = null, inDay = null;
    if (day) {
      const on = (t) => { const x = Date.parse(t || ""); return x >= day.from && x < day.to; };
      const opened = (id) => { try { const days = JSON.parse(fs.readFileSync(path.join(dataDir, "activity", `${id}.json`), "utf8")).days; return day.keys.some((k) => days?.[k]); } catch { return false; } };
      dayHits = list.filter((a) => keeps(a) && (on(a.updatedAt) || on(a.createdAt) || on(a.openedAt) || (dataDir && opened(a.id))));
      if (wordsOf(day.rest).length) { inDay = new Set(dayHits.map((a) => a.id)); dayHits = null; q = day.rest; want = wordsOf(q); }
    }
    await ready(list);
    let out = [];
    let all = 0;
    const scan = () => {
      out = []; all = 0;
      for (const a of list) {
        const e = index.get(a.id);
        if (!e) continue;              // deleted while the rest were read
        const r = searchPassages(a, e.talk?.length ? e.text.concat(e.talk) : e.text, q);
        if (r) { all++; if (keeps(a) && (!inDay || inDay.has(a.id))) out.push({ a, r }); }
      }
    };
    scan();
    // "saturday delivery" with nothing from Saturday: the day word was likely just a word, so the words as typed, anywhere.
    if (inDay && !out.length) {
      const was = [inDay, q, want, all];
      inDay = null; q = asked; want = wordsOf(q); scan();
      if (!out.length) [inDay, q, want, all] = was;
    }
    // "monday delivery" with something of Monday that has "delivery": first any named so ("Monday delivery plan" from
    // weeks ago), after them any other that has all the words as typed
    let named = 0;
    if (inDay && out.length) {
      for (const x of out) if (namedSo(x.a.title, asked)) { named++; x.r = { ...x.r, rank: x.r.rank + 100 }; }
      const had = new Set(out.map((x) => x.a.id));
      for (const a of list) {
        const e = index.get(a.id);
        if (!e || had.has(a.id) || !keeps(a)) continue;
        const r = searchPassages(a, e.talk?.length ? e.text.concat(e.talk) : e.text, asked);
        if (r) { const so = namedSo(a.title, asked); all++; if (so) named++; out.push({ a, r: { ...r, rank: r.rank + (so ? 100 : -100) } }); }
      }
    }
    // Nothing with the words as typed: names a slip away ("sordough", "croisant", "loaves" for "loaf"), said as near.
    if (!out.length && !dayHits && !inDay) for (const a of list) if (keeps(a) && nearName(a.title, want)) out.push({ a, r: { rank: 0, near: true, titleMarks: [], hits: [], more: 0 } });
    if (dayHits) {
      // ("friday": a render called Friday, then that day's, then any other with the word in it)
      const then = new Set(dayHits.map((a) => a.id)), words = out.sort((x, y) => y.r.rank - x.r.rank), so = words.filter((x) => namedSo(x.a.title, asked)), first = new Set(so.map((x) => x.a.id));
      const both = [...so.map(({ a, r }) => ({ a, r: then.has(a.id) ? { ...r, day: day.said } : r })), ...dayHits.filter((a) => !first.has(a.id)).map((a) => ({ a, r: { rank: 0, day: day.said, titleMarks: [], hits: [], more: 0 } })), ...words.filter((x) => !then.has(x.a.id) && !first.has(x.a.id))];
      // (nothing of that time, but the word itself somewhere, as "april" in a sheet's months: no day said, a word like any other)
      return { q: asked, total: both.length, all: all + dayHits.length, ...(dayHits.length || !both.length ? { day: day.said } : {}), ...(so.length ? { named: so.length } : {}), results: both.slice(0, Math.max(1, limit)).map(({ a: { preview, thumbnail, origin, source, ...a }, r: { rank, ...r } }) => ({ ...a, ...r })) };
    }
    const top = out.sort((x, y) => y.r.rank - x.r.rank).slice(0, Math.max(1, limit));   // list() is newest first, and sort keeps that
    return {
      q: asked, total: out.length, all, ...(inDay ? { day: day.said, ...(named ? { named } : {}) } : {}),
      results: top.map(({ a: { preview, thumbnail, origin, source, ...a }, r: { rank, ...r } }) => ({ ...a, ...r })),
    };
  }

  // Read everything once, a moment after the home page is first shown, so the first search doesn't wait for it.
  let warmed = false;
  function warm(ms = 1500) {
    if (warmed) return;
    warmed = true;
    setTimeout(() => { try { ready(renders()).catch(() => {}); } catch {} }, ms).unref();
  }

  return { search, changed, warm, firstWords, size: () => index.size };
}
