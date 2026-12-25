// OpenRender doc editor: a block editor of our own on one contenteditable element.
//
// The model is a list of blocks (viewer/doc-md.js); each block is one element (.blk) with its words in a .tx
// element. Typing inside a block is left to the browser and read back into that block alone; everything that
// changes the shape (Return, Backspace at a block's start, Tab, Markdown shortcuts, pasting, the menus) is done on
// the model and only the blocks it touched are drawn again. So a long doc types without lag, and blocks an agent
// changes are swapped in without touching the one the caret is in.
//
// Offsets are plain offsets inside a block's words (an inline atom counts as one). Comments and suggestions are
// decorations: marks over words and inserted words that are not part of the model (doc-side.js makes them).

import { outsideLink, linkOf } from "./link-drop.js";
import {
  parseDoc, serializeDoc, parseInline, serializeInline, plainRuns, bareUrl, urlHref, plainOf, normRuns, ATOM, TEXT_TYPES, LIST_TYPES, sumRow, sumCols,
  headings, tocOf, readText, prettyDate, cssColor, cssFont, COLORS, HIGHLIGHTS, escHtml, blockKey, docHtml, wordCount, picHtml, pushRun, notesIn, noteNumbers, calloutName, looksLikeMarkdown, plainBlocks, scriptText,
} from "./doc-md.js";
import { sliceRuns, spliceRuns, textOver, marksAt, hasMark, markRuns, concatRuns, mapOffset } from "./doc-edits.js";
import { cloneBlock } from "./doc-merge.js";
import { createHistory } from "./doc-history.js";
import { withoutPending } from "./doc-pending.js";
import { icon, glide, say } from "./ui.js";
import { later, whenIn } from "./later.js";
import { safeHref, runsScript } from "./links.js";
import { isMedia, wordsBeside } from "./doc-pictures.js";
import { isArt, freshArt } from "./doc-art.js";
import { drawArt } from "./doc-art-view.js";
import { columnShares } from "./doc-columns.js";

// Equations are drawn by doc-math.js, loaded the first time a doc shows one.
let MATH = null, mathLoad = null;
const MATHS = later("./doc-math.js", { rare: true }), loadMath = () => (mathLoad ||= whenIn(MATHS).then((m) => (MATH = m)));

let seq = 1;
export const newId = () => "b" + (seq++).toString(36);
export function withIds(blocks) { for (const b of blocks) if (!b.id) b.id = newId(); return blocks; }
const isText = (b) => b && TEXT_TYPES.includes(b.type);
export const onMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || "");
const CHEV = '<svg class="i" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const INFO = '<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/></svg>';
// Each kind of callout has its own mark, as in GitHub's alerts: note an i, tip a bulb, important a speech bubble,
// warning a triangle, caution an octagon.
const svg16 = (d) => `<svg class="i" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const CALLOUT_ICONS = {
  note: INFO,
  tip: svg16('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>'),
  important: svg16('<path d="M4.5 5.5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h0a1 1 0 0 1-1-1z"/><path d="M12 7.8v4.2M12 14.3v.2"/>'),
  warning: svg16('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 16.8v.2"/>'),
  caution: svg16('<path d="M8.3 3.5h7.4l5.3 5.3v7.4l-5.3 5.3H8.3L3 16.2V8.8z"/><path d="M12 8v5M12 15.8v.2"/>'),
};
const TICK = '<svg class="i" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
export const PLACEHOLDER = { p: "", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6", bullet: "List", number: "List", check: "To-do", toggle: "Toggle", quote: "Quote", callout: "Type a note", footnote: "Footnote" };
// What a kind of line is called, said when a line becomes one.
const KIND_WORDS = { ...PLACEHOLDER, p: "Normal text", bullet: "Bulleted list", number: "Numbered list", check: "Checklist", toggle: "Toggle list", callout: "Callout", code: "Code block", divider: "Divider" };
const LANGS = ["auto", "bash", "c", "cpp", "css", "go", "html", "java", "javascript", "json", "kotlin", "markdown", "python", "ruby", "rust", "sql", "swift", "typescript", "yaml"];

export function createEditor(root, opts = {}) {
  const E = {
    root, blocks: [], els: new Map(), decos: new Map(), ghosts: [], folded: new Set(),
    readOnly: !!opts.readOnly, hist: createHistory(), lastSel: null, composing: false,
  };
  root.classList.add("doc-blocks");
  root.spellcheck = true;
  root.setAttribute("aria-label", "The doc's text");
  // A box to write in, or, where it can only be read, a document that Tab and F6 still reach.
  function setRole() {
    const write = !E.readOnly, put = (k, v) => (v == null ? root.removeAttribute(k) : root.setAttribute(k, v));
    root.contentEditable = String(write);
    put("role", write ? "textbox" : "document");
    put("aria-multiline", write ? "true" : null);
    put("aria-description", write ? "F6 leaves the text" : null);
    put("tabindex", write ? null : "0");
  }
  setRole();
  const assetUrl = opts.assetUrl || ((s) => s);
  // A block by its id, and where it is: where it was last time, checked, else the list is read again (a find per call
  // over a doc of 70,000 lines, once per line drawn, held a reopened doc for most of a minute).
  let at = new Map(), atOf = null;
  const indexOf = (id) => {
    const i = at.get(id), list = E.blocks;
    if (i != null && atOf === list && list[i]?.id === id) return i;
    at = new Map(); atOf = list;
    for (let k = 0; k < list.length; k++) if (!at.has(list[k].id)) at.set(list[k].id, k);      // (the first, as find gave)
    return at.get(id) ?? -1;
  };
  const byId = (id) => { const i = indexOf(id); return i < 0 ? null : E.blocks[i]; };
  const dirty = (b) => { b.raw = null; b.dirty = true; };
  // After a command (a paste, a style, a new block) its result is where the next Undo step starts, so words typed
  // next undo on their own and the command undoes as a step of its own.
  // While suggesting, the doc itself never changes: whatever would change it asks here first (every command the bars and
  // menus call, through api below) and says so instead. Words typed and deleted go to onSuggestInput.
  const held = (what) => { if (E.readOnly || !opts.suggesting?.()) return false; opts.onToast?.(`Switch to Editing to ${what}`); return true; };
  // Opening a toggle to read it isn't a change either: while reading or suggesting it opens on this page only (the doc
  // saves which toggles are open).
  const here = new Map();
  const viewing = () => E.readOnly || !!opts.suggesting?.();
  const isOpen = (b) => here.get(b.id) ?? !!b.open;
  const UNDO = "undo (reject a suggestion to take it back)";
  const changed = (what = "edit") => { dropUncited(what); sortNotes(what); if (what !== "type" && what !== "history" && !E.hist.typing) E.hist.settle(snapshot()); opts.onChange?.(what); };
  // The footnotes cited in the text. A footnote whose last mark in the text was just deleted (here, by a person) goes with
  // it, in the same step, so Undo brings both back and a new footnote doesn't come in as a second "1". One that was
  // never cited (an agent's end note) stays.
  const citedNow = () => new Set(E.blocks.flatMap((b) => notesIn(b).map((r) => r.id)));
  function dropUncited(what) {
    const now = citedNow(), was = E.fnCited;
    E.fnCited = now;
    if (!was || what === "history" || E.readOnly || opts.suggesting?.()) return;
    const gone = new Set([...was].filter((f) => !now.has(f)));
    if (!gone.size) return;
    const drop = E.blocks.filter((b) => b.type === "footnote" && gone.has(b.fid));
    if (!drop.length) return;
    E.blocks = E.blocks.filter((b) => !drop.includes(b));
    if (!E.blocks.length) E.blocks = withIds([{ type: "p", inl: [], indent: 0, attrs: {} }]);
    reconcile();
  }

  // The notes listed in number order, as in Google Docs and Word, also after text with a note mark is moved above
  // another (the numbers in the text follow by themselves). A note no mark cites (an agent's end note) stays where it is.
  function sortNotes(what) {
    if (what === "type" || what === "history" || E.readOnly || opts.suggesting?.()) return;
    const num = noteNumbers(E.blocks), at = [], notes = [];
    E.blocks.forEach((b, i) => { if (b.type === "footnote" && num.has(b.fid)) { at.push(i); notes.push(b); } });
    const sorted = [...notes].sort((x, y) => num.get(x.fid) - num.get(y.fid));
    if (sorted.every((b, i) => b === notes[i])) return;
    at.forEach((i, k) => { E.blocks[i] = sorted[k]; });
    reconcile();
  }

  // ---------- drawing

  function runHtml(r, text) {
    if (r.atom) {
      const data = escHtml(JSON.stringify(r));
      if (r.atom === "fn") return `<sup class="atom fnref" contenteditable="false" data-atom="${data}"><span class="sr-only">Footnote </span>${escHtml(E.fnNum?.get(r.id) ?? r.id)}</sup>`;
      if (r.atom === "date") return `<span class="atom date" contenteditable="false" data-atom="${data}">${escHtml(prettyDate(r.value))}</span>`;
      // An equation in the line: drawn once doc-math.js is there (its LaTeX meanwhile); a click opens it to change.
      if (r.atom === "math") { if (!MATH) loadMath().then(drawMath); return `<span class="atom mathin" contenteditable="false" data-atom="${data}" title="${escHtml(r.tex)}">${MATH ? MATH.mathml(r.tex, { display: false }) : escHtml(r.tex)}</span>`; }
      if (r.atom === "select") return `<span class="atom sel" contenteditable="false" data-atom="${data}">${escHtml(r.options[r.selected] ?? "") || "&nbsp;"}<span class="caret">▾</span></span>`;
      // A picture in the words: no .atom, so a click on it opens no card.
      if (r.atom === "img") { const h = picHtml(r, assetUrl, `data-atom="${data}" contenteditable="false" draggable="false" class="pic-in"`); return safeHref(r.link) ? `<a href="${escHtml(r.link)}" data-href="${escHtml(r.link)}">${h}</a>` : h; }
      return "";
    }
    let h = escHtml(text).replace(/\n/g, "<br>");
    // An address inside bold, italic or struck words isn't a link in the words (one would split the style on save),
    // but it shows and opens as one, as GitHub shows it (data-bare: the link card only opens or copies it).
    if (!r.link && !r.code && (r.b || r.i || r.s || r.u) && /https?:\/\/|www\./i.test(text)) {
      h = "";
      let last = 0;
      for (const m of text.matchAll(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<>]+)/gi)) {
        const url = bareUrl(m[2]);
        if (!url) continue;
        const at = m.index + m[1].length;
        h += escHtml(text.slice(last, at)).replace(/\n/g, "<br>") + `<a href="${escHtml(urlHref(url))}" data-href="${escHtml(urlHref(url))}" data-bare="1">${escHtml(url)}</a>`;
        last = at + url.length;
      }
      h += escHtml(text.slice(last)).replace(/\n/g, "<br>");
    }
    if (r.code) h = `<code>${h}</code>`;
    if (r.u) h = `<u>${h}</u>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.i) h = `<i>${h}</i>`;
    if (r.b) h = `<b>${h}</b>`;
    const st = [], data = [];
    if (r.color) { st.push(`color:${COLORS[r.color] ? `var(--doc-c-${r.color})` : cssColor(r.color)}`); data.push(`data-c="${escHtml(r.color)}"`); }
    if (r.bg) { st.push(`background:${HIGHLIGHTS[r.bg] ? `var(--doc-h-${r.bg})` : cssColor(r.bg, true)}`); data.push(`data-bg="${escHtml(r.bg)}"`); }
    if (r.font) { st.push(`font-family:${cssFont(r.font)}`); data.push(`data-font="${escHtml(r.font)}"`); }
    if (r.size) { st.push(`font-size:${Number(r.size)}pt`); data.push(`data-size="${Number(r.size)}"`); }
    if (data.length) h = `<span ${data.join(" ")} style="${escHtml(st.join(";"))}">${h}</span>`;
    if (r.link && safeHref(r.link)) h = `<a href="${escHtml(r.link)}" data-href="${escHtml(r.link)}"${r.tip ? ` title="${escHtml(r.tip)}" data-lt="${escHtml(r.tip)}"` : ""}${r.ref ? ` data-ref="${escHtml(r.ref)}"` : ""}>${h}</a>`;
    else if (r.link) h = `<span data-off="${escHtml(r.link)}"${r.tip ? ` data-lt="${escHtml(r.tip)}"` : ""} title="${escHtml(r.link.slice(0, 200))}">${h}</span>`;   // kept, not a link here
    if (r.md) h = `<span data-md="1">${h}</span>`;     // words kept exactly as they were written (doc-md.js)
    return h;
  }

  // Runs with decorations: marks [{start, end, cls, data}] wrap words; inserts [{at, text, cls, data}] show words
  // that are not in the model.
  function inlineHtml(runs, deco) {
    // Shorter marks sit inside longer ones, so a comment on a word inside a commented sentence opens from that word.
    const marks = (deco?.marks || []).slice().sort((a, b) => (a.end - a.start) - (b.end - b.start)), inserts = (deco?.inserts || []).slice().sort((a, b) => a.at - b.at);
    const len = plainRuns(runs).length;
    const cuts = new Set([0, len]);
    for (const m of marks) { cuts.add(Math.max(0, Math.min(len, m.start))); cuts.add(Math.max(0, Math.min(len, m.end))); }
    for (const it of inserts) cuts.add(Math.max(0, Math.min(len, it.at)));
    let out = "", pos = 0, ii = 0;
    const emitInserts = (at) => {
      while (ii < inserts.length && Math.min(len, inserts[ii].at) <= at) {
        const it = inserts[ii++];
        out += `<ins class="sg ${it.cls || ""}" ${attrs(it.data)}>${escHtml(it.text)}</ins>`;
      }
    };
    for (const r of runs) {
      const n = r.atom ? 1 : r.text.length;
      let a = pos;
      while (a < pos + n) {
        emitInserts(a);
        let b = pos + n;
        for (const c of cuts) if (c > a && c < b) b = c;
        let h = runHtml(r, r.atom ? "" : r.text.slice(a - pos, b - pos));
        for (const m of marks) if (m.start <= a && m.end >= b && m.end > m.start) h = `<span class="dm ${m.cls || ""}" role="${/^cm\b/.test(m.cls) ? "mark" : "deletion"}" ${attrs(m.data)}>${h}</span>`;
        out += h;
        a = b;
      }
      pos += n;
    }
    emitInserts(len);
    if (!out || /(<br>|\n)$/.test(out) || /<\/ins>$/.test(out) && !len) out += "<br>";
    return out;
  }
  // The controls in front of a line are called after its words: a to-do's box, the arrow of a toggle and of a heading.
  const lineWords = (b) => plainOf(b).split(ATOM).join(" ").replace(/\s+/g, " ").trim().slice(0, 120);
  function nameControl(el, b) {
    const c = el.querySelector(":scope > .ck, :scope > .tg, :scope > .hfold"), w = c && lineWords(b);
    if (c) c.setAttribute("aria-label", b.type === "check" ? w || "To-do" : b.type === "toggle" ? w || "Toggle" : `Section ${w}`.trim());
  }
  // A cell's name: its column and its row, as the table itself calls them, and that it is empty.
  function cellName(b, r, c) {
    const said = (x, y) => plainRuns(b.rows[x]?.[y] || []).split(ATOM).join(" ").trim().slice(0, 60), col = b.header !== false && said(0, c);
    const name = b.header === false ? `Row ${r + 1}, column ${c + 1}` : !r ? `Name of column ${c + 1}` : `${col || `Column ${c + 1}`}, ${(c && said(r, 0)) || `row ${r}`}`;
    return said(r, c) ? name : `${name}, empty`;
  }
  // only: the cell being written in; its words are in the names of others when it is in the first row or column.
  function nameCells(el, b, only = null) {
    const one = only && only[0] && only[1] ? txOf(el, only) : null;
    for (const x of one ? [one] : el.querySelectorAll(".cell")) x.setAttribute("aria-label", cellName(b, Number(x.dataset.r), Number(x.dataset.c)));
  }
  const attrs = (d) => Object.entries(d || {}).map(([k, v]) => `data-${k}="${escHtml(v)}"`).join(" ");

  // A table wider than the page fades at the side that has more, so it reads as something to scroll.
  const tblHint = (w) => {
    if (!w?.classList?.contains("tbl-wrap")) return;
    const over = w.scrollWidth - w.clientWidth;
    w.classList.toggle("more-r", over > 2 && w.scrollLeft < over - 2);
    w.classList.toggle("more-l", over > 2 && w.scrollLeft > 2);
  };
  const tblRO = typeof ResizeObserver === "function" ? new ResizeObserver((es) => { for (const e of es) tblHint(e.target.closest?.(".tbl-wrap")); }) : null;
  root.addEventListener("scroll", (e) => tblHint(e.target), true);

  // An equation as MathML, or a quiet line while doc-math.js loads (then every one is drawn).
  function mathView(b) {
    if (!MATH) { loadMath().then(drawMath); return `<span class="math-wait">${escHtml(b.text || "")}</span>`; }
    if (!(b.text || "").trim()) return `<span class="math-empty">Type an equation in LaTeX, like E = mc^2</span>`;
    const bad = MATH.problems(b.text);
    return MATH.mathml(b.text, { display: true }) + (bad.length && !E.readOnly && !E.still ? `<span class="math-bad">Not understood: ${escHtml(bad.slice(0, 3).join(", "))}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}. Shown as typed, in red.</span>` : "");
  }
  function drawMath() {
    for (const b of E.blocks) if (b.type === "code" && b.lang === "math") { const v = E.els.get(b.id)?.querySelector(":scope > .math-view"); if (v) v.innerHTML = mathView(b); }
    for (const el of root.querySelectorAll(".atom.mathin")) { try { el.innerHTML = MATH.mathml(JSON.parse(el.dataset.atom).tex, { display: false }); } catch {} }
  }

  function renderBlock(b) {
    const el = document.createElement("div");
    el.className = "blk";
    el.dataset.bid = b.id;
    el.dataset.type = b.type;
    const ind = b.indent || 0;
    if (ind) el.style.setProperty("--ind", ind);
    const a = b.attrs || {};
    if (a.style && b.type === "p") el.dataset.style = a.style;  // Word's Subtitle or Caption (doc.css)
    const deco = E.decos.get(b.id);
    if (deco?.blockCls) el.classList.add(...deco.blockCls.split(" "));
    const txStyle = [a.align ? `text-align:${a.align}` : "", a.spacing ? `line-height:${(1.55 * a.spacing).toFixed(2)}` : ""].filter(Boolean).join(";");
    const tx = (cls = "") => `<div class="tx ${cls}"${txStyle ? ` style="${txStyle}"` : ""} data-ph="${escHtml(PLACEHOLDER[b.type] || "")}">${inlineHtml(b.inl || [], deco)}</div>`;
    const ce = 'contenteditable="false"', stop = E.readOnly ? ' tabindex="0"' : "";        // (while writing, keys of their own do these)
    switch (b.type) {
      case "p": case "quote": el.innerHTML = tx(); break;
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
        el.innerHTML = `<span class="hfold" ${ce} role="button"${stop} aria-expanded="${!E.folded.has(b.id)}" title="Fold">${CHEV}</span>${tx()}<span class="hlink" ${ce} aria-hidden="true" title="Copy link">${icon("link", 14)}</span>`;
        if (E.folded.has(b.id)) el.classList.add("folded");
        break;
      case "bullet": el.innerHTML = `<span class="mk bul" ${ce}></span>${tx()}`; el.dataset.lvl = ind % 3; break;
      case "number": el.innerHTML = `<span class="mk num" ${ce}></span>${tx()}`; break;
      case "check":
        el.innerHTML = `<span class="mk ck" ${ce} role="checkbox" aria-checked="${!!b.checked}"${E.readOnly ? ' aria-disabled="true"' : ""}>${b.checked ? TICK : ""}</span>${tx()}`;
        if (b.checked) el.classList.add("done");
        break;
      case "toggle":
        el.innerHTML = `<span class="mk tg" ${ce} role="button"${stop} aria-expanded="${isOpen(b)}">${CHEV}</span>${tx()}`;
        if (isOpen(b)) el.classList.add("open");
        break;
      case "callout": el.innerHTML = `<span class="mk co" ${ce}>${CALLOUT_ICONS[b.kind] || INFO}</span>${tx()}`; el.dataset.kind = b.kind || "note"; el.setAttribute("role", "note"); el.setAttribute("aria-label", calloutName(b.kind)); break;
      case "footnote": {
        // Its number takes you back to where it is cited; one cited nowhere has a dash, not a number another one has.
        const n = E.fnNum?.get(b.fid);
        el.innerHTML = `<span class="mk fn${n ? "" : " uncited"}" ${ce} role="link" tabindex="-1" title="${n ? "Back to where it is cited" : "Not cited in the text"}" aria-label="${n ? `Footnote ${n}: back to where it is cited` : "A footnote not cited in the text"}">${n ? escHtml(n) : "–"}</span>${tx()}`;
        break;
      }
      case "code": {
        if (b.lang === "math") {
          // An equation: drawn, with its LaTeX under it while the caret is in it (doc.css; doc.js marks .math-on).
          el.classList.add("math");
          if (E.readOnly || E.still) el.classList.add("math-ro");
          el.innerHTML = `<div class="code-head" ${ce}><span class="code-lang math-label">Equation · LaTeX</span><button type="button" class="code-copy" tabindex="${E.readOnly ? 0 : -1}" aria-label="Copy the LaTeX" title="Copy">${icon("copy", 14)}</button></div><div class="math-view" ${ce}>${mathView(b)}</div><pre class="tx" spellcheck="false" aria-label="The equation's LaTeX">${escHtml(b.text || "").replace(/\n/g, "<br>")}${!b.text || b.text.endsWith("\n") ? "<br>" : ""}</pre>`;
          break;
        }
        // No language named reads as plain text (nothing in the doc colours code), not as "auto".
        const lang = b.lang || "Plain text";
        el.innerHTML = `<div class="code-head" ${ce}><button type="button" class="code-lang" tabindex="-1">${escHtml(lang)}</button><button type="button" class="code-copy" tabindex="${E.readOnly ? 0 : -1}" aria-label="Copy code" title="Copy">${icon("copy", 14)}</button></div><pre class="tx" spellcheck="false">${escHtml(b.text || "").replace(/\n/g, "<br>")}${!b.text || b.text.endsWith("\n") ? "<br>" : ""}</pre>`;
        break;
      }
      case "divider": el.contentEditable = "false"; el.innerHTML = b.page ? `<hr class="pagebreak"><span class="pb-label">${b.section ? "New section in Word (its pages and header come back there)" : "New page"}</span>` : "<hr>"; break;
      case "pending":
        // A part still to come. Other code finds it by .doc-pending and data-intent. (Reading only, doc.css hides the x.)
        el.contentEditable = "false";
        el.classList.add("doc-pending");
        el.dataset.intent = b.intent || "";
        el.innerHTML = `<div class="pd-box"><div class="pd-words"><span class="pd-label">Still to come</span>${b.intent ? `<span class="pd-intent">${escHtml(b.intent)}</span>` : ""}</div>`
          + `<button type="button" class="pd-x" aria-label="Still to come${b.intent ? `: ${escHtml(b.intent)}` : ""}. Remove this placeholder" title="Remove this placeholder">${icon("x", 14)}</button></div>`;
        break;
      case "toc": {
        el.contentEditable = "false";
        // A heading 1 that opens the doc is its title: the contents list what comes under it, as the outline does.
        const hs = tocOf(headings(E.blocks), b).filter((h) => !(h.index === 0 && h.level === 1));
        el.innerHTML = `<nav class="toc" aria-label="Contents">${hs.length ? hs.map((h) => `<a href="#${escHtml(h.slug)}" class="l${h.level}" data-slug="${escHtml(h.slug)}">${escHtml(h.text || "Untitled")}</a>`).join("") : '<span class="toc-empty">Headings you add show up here.</span>'}</nav>`;
        break;
      }
      case "image": {
        el.contentEditable = "false";
        const src = escHtml(assetUrl(b.src));
        // Set left or right, the picture floats and the words after it run beside it (doc.css).
        if (b.float && !b.video) { el.classList.add("float-" + b.float); el.style.setProperty("--w", (b.width || 50) + "%"); }
        // A comment on the picture, or a suggestion: a mark at its corner, as on a chart (doc-art-view.js).
        const marks = b.video ? "" : (deco?.marks || []).map((m) => `<button type="button" tabindex="-1" class="dm ${escHtml(m.cls || "")} art-mark" ${Object.entries(m.data || {}).map(([k, v]) => `data-${k}="${escHtml(v)}"`).join(" ")} aria-label="${m.data?.thread ? "Open the comment" : "Open the suggestion"}">${icon(m.data?.thread ? "comment" : "edit", 13)}</button>`).join("");
        el.innerHTML = `<figure${marks ? ` class="marked"${b.width && !b.float ? ` style="--pw:${b.width}%"` : ""}` : ""}>${b.video ? `<video src="${src}" controls preload="metadata"></video>` : `<img src="${src}" alt="${escHtml(b.alt || "")}"${b.alt ? "" : ' aria-label="Picture without a description"'} draggable="false"${b.width && !b.float ? ` class="sized" style="width:${b.width}%"` : ""}>`}${marks ? `<div class="art-marks">${marks}</div>` : ""}</figure>`;
        // An image that can't load shows a quiet box in its place, with its description.
        el.querySelector("figure > img")?.addEventListener("error", (e) => {
          const fig = e.target.parentElement;
          if (!fig || fig.classList.contains("broken")) return;
          fig.classList.add("broken");
          fig.insertAdjacentHTML("beforeend", `<div class="img-broken">${icon("image", 18)}<span>Image couldn't load${b.alt ? ` · <span class="alt">${escHtml(b.alt)}</span>` : ""}</span></div>`);
        });
        break;
      }
      case "table": {
        el.contentEditable = "false";
        if (b.width === "full") el.classList.add("full");
        const n = Math.max(1, ...b.rows.map((r) => r.length));
        // A row a comment is on: marked like commented words; a click in it opens the comment.
        const rowMark = new Map((deco?.marks || []).filter((m) => Number.isInteger(m.row)).map((m) => [m.row, m]));
        // Words a comment is on in a cell: marked as in a paragraph.
        const inCell = (m, r, c) => m.cell && m.cell[0] === r && m.cell[1] === c;
        const cellMarks = (r, c) => { const marks = (deco?.marks || []).filter((m) => inCell(m, r, c)), inserts = (deco?.inserts || []).filter((m) => inCell(m, r, c)); return marks.length || inserts.length ? { marks, inserts } : null; };
        // Suggested on the table: a column struck, rows and columns put in (shown, not typed in; a click opens the card).
        const colDel = new Map((deco?.cols || []).map((m) => [m.col, m])), colsIn = deco?.colsIn || [], rowsIn = deco?.rowsIn || [];
        const sgAttrs = (m) => Object.entries(m.data || {}).map(([k, v]) => `data-${k}="${escHtml(v)}"`).join(" ");
        const newCols = (ri, after, tag) => colsIn.filter((m) => m.after === after).map((m) => m.cols.map((cells) => `<${tag} class="sg-colin ${escHtml(m.cls)}" ${sgAttrs(m)} title="${escHtml(m.label || "Suggested")}"><div class="tx">${inlineHtml(cells[ri] || [])}</div></${tag}>`).join("")).join("");
        const newRows = (after) => rowsIn.filter((m) => m.after === after).map((m) => m.rows.map((cells) => `<tr class="sg-rowin ${escHtml(m.cls)}" ${sgAttrs(m)} title="${escHtml(m.label || "Suggested")}">${newCols(-1, -1, "td")}${Array.from({ length: n }, (_, ci) => `<td><div class="tx">${inlineHtml(cells[ci] || [])}</div></td>${newCols(-1, ci, "td")}`).join("")}</tr>`).join("")).join("");
        // A column of amounts (every cell under the header a number, with a unit or a % at most) lines up on the right.
        const NUM = /^[-+−(]?[€$£¥]?\s?\d[\d.,\s]*\s?(%|€|\$|£|euros?|eur|usd|dollars?|pounds?|gbp|k|m|bn|x)?\)?$/i;
        const numCols = Array.from({ length: n }, (_, ci) => { const body = b.rows.slice(b.header === false ? 0 : 1).map((r) => plainRuns(r[ci] || []).trim()).filter(Boolean); return body.length > 0 && body.every((t) => NUM.test(t)); });
        // A total row (the table's menu): its added-up cells follow the cells above them, and aren't typed in.
        if (b.total) sumRow(b);
        const sums = new Set(sumCols(b)), totalAt = b.total && b.rows.length > 1 ? b.rows.length - 1 : -1;
        const rows = newRows(-1) + b.rows.map((row, ri) => `<tr${rowMark.has(ri) ? ` class="dm ${escHtml(rowMark.get(ri).cls || "")}${ri === totalAt ? " total" : ""}" ${Object.entries(rowMark.get(ri).data || {}).map(([k, v]) => `data-${k}="${escHtml(v)}"`).join(" ")}` : ri === totalAt ? ' class="total"' : ""}>${newCols(ri, -1, ri === 0 && b.header !== false ? "th" : "td")}${Array.from({ length: n }, (_, ci) => {
          const head = ri === 0 && b.header !== false, sum = ri === totalAt && sums.has(ci), edit = !E.readOnly && !sum, gone = colDel.get(ci);
          const al = (b.aligns?.[ci] ? ` style="text-align:${b.aligns[ci]}"` : "") + ((numCols[ci] || sum) && !b.aligns?.[ci] || gone ? ` class="${numCols[ci] || sum ? "num" : ""}${gone ? ` dm ${escHtml(gone.cls)}` : ""}"${gone ? ` ${sgAttrs(gone)}` : ""}` : "");
          return `<${head ? 'th scope="col"' : "td"}${al}><div class="tx cell${sum ? " sum" : ""}" contenteditable="${edit}"${edit ? ' role="textbox" aria-multiline="true"' : ""}${sum ? ' title="The total of the column: it follows its cells"' : ""} data-r="${ri}" data-c="${ci}">${inlineHtml(row[ci] || [], cellMarks(ri, ci))}</div></${head ? "th" : "td"}>${newCols(ri, ci, head ? "th" : "td")}`;
        }).join("")}</tr>${newRows(ri)}`).join("");
        el.innerHTML = `<div class="tbl-wrap"><table class="borders-${b.borders || "all"}${b.header === false ? " no-head" : ""}">${colsHtml(b, n)}<tbody>${rows}</tbody></table></div>`
          + (E.readOnly ? "" : `<button type="button" class="tbl-add col" tabindex="-1" aria-label="Add a column" title="Add a column">${icon("plus", 12)}</button><button type="button" class="tbl-add row" tabindex="-1" aria-label="Add a row" title="Add a row">${icon("plus", 12)}</button>`);
        if (!E.readOnly) nameCells(el, b);
        { const w = el.querySelector(".tbl-wrap"); tblRO?.observe(w); tblRO?.observe(w.firstChild); }
        break;
      }
      case "chart": case "diagram": drawArt(el, b, { deco, readOnly: E.readOnly, still: E.still || !opts.art }); break;
      default: el.innerHTML = tx();
    }
    const t = el.querySelector(":scope > .tx");
    // What a screen reader says of it: the blocks are plain elements, with no heading or list around them.
    if (/^h[1-6]$/.test(b.type)) { t.setAttribute("role", "heading"); t.setAttribute("aria-level", b.type[1]); }
    else if (LIST_TYPES.includes(b.type)) { el.setAttribute("role", "listitem"); el.setAttribute("aria-level", String(ind + 1)); }
    nameControl(el, b);
    if (t) t.classList.toggle("empty", !plainOf(b).length && !deco?.inserts?.length);
    el._sig = sigOf(b);
    return el;
  }

  const fnSig = (b) => (b.type === "footnote" ? E.fnNum?.get(b.fid) : notesIn(b).map((r) => E.fnNum?.get(r.id)).join(","));
  const sigOf = (b) => `${blockKey(b)}|${isOpen(b) ? 1 : 0}|${JSON.stringify(E.decos.get(b.id) || null)}|${b.type === "toc" ? JSON.stringify(headings(E.blocks)) : ""}|${fnSig(b) || ""}|${E.folded.has(b.id) ? 1 : 0}`;

  // Draw a block again; a caret inside it stays at the same offset. own: the caller keeps the caret itself (reading the
  // selection lays the page out, once per block when many are drawn).
  function draw(b, { own = false } = {}) {
    const old = E.els.get(b.id);
    const gs = own ? null : getSelection();
    const had = !own && old && gs.rangeCount && old.contains(gs.anchorNode) ? getSel() : null;
    const el = renderBlock(b);
    if (old && old.parentNode === root) old.replaceWith(el);
    E.els.set(b.id, el);
    if (had && byId(had.a.bid) && byId(had.f.bid)) setSel(had.a, had.f);
    opts.onDrawn?.();
    return el;
  }

  // Footnote numbers in reading order, and the numbers of numbered lists.
  function numberAll() {
    E.fnNum = noteNumbers(E.blocks);
    E.numLabels = new Map();          // a numbered item's label by block id, for blocks drawn outside the page too
    const count = [], prevType = [], parens = [];      // parens: a list numbered 1) 2) (from a Markdown file)
    for (const b of E.blocks) {
      const lvl = b.indent || 0;
      // A paragraph under an item (indented) doesn't end the list above it; anything else does.
      if (b.type === "p" && !b.loose && lvl > 0 && count.length >= lvl && LIST_TYPES.includes(prevType[lvl - 1])) { count.length = lvl; prevType.length = lvl; continue; }
      if (!LIST_TYPES.includes(b.type) && b.type !== "toggle") { count.length = 0; prevType.length = 0; continue; }
      count.length = lvl + 1; prevType.length = lvl + 1;
      if (b.type === "number") {
        if (prevType[lvl] !== "number") { count[lvl] = (b.start ?? 1) - 1; parens[lvl] = !!b.paren; }
        count[lvl] = (count[lvl] || 0) + 1;
        const label = parens[lvl] ? numLabel(count[lvl], lvl).replace(/\.$/, ")") : numLabel(count[lvl], lvl);
        E.numLabels.set(b.id, label);
        const mk = E.els.get(b.id)?.querySelector(":scope > .mk.num");
        if (mk && mk.textContent !== label) mk.textContent = label;
      }
      prevType[lvl] = b.type;
    }
  }
  const numLabel = (n, lvl) => (lvl % 3 === 1 ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : lvl % 3 === 2 ? roman(n) : String(n)) + ".";
  function roman(n) {
    const r = [["m", 1000], ["cm", 900], ["d", 500], ["cd", 400], ["c", 100], ["xc", 90], ["l", 50], ["xl", 40], ["x", 10], ["ix", 9], ["v", 5], ["iv", 4], ["i", 1]];
    let s = "";
    for (const [k, v] of r) while (n >= v) { s += k; n -= v; }
    return s;
  }

  // Folded sections and closed toggles hide the blocks under them.
  function applyVisibility() {
    let foldLevel = 0, toggleAt = -1;
    for (const b of E.blocks) {
      const el = E.els.get(b.id);
      if (!el) continue;
      let hide = false;
      const h = /^h[1-6]$/.test(b.type) ? Number(b.type[1]) : 0;
      if (h && foldLevel && h <= foldLevel) foldLevel = 0;
      if (foldLevel) hide = true;
      if (toggleAt >= 0 && (b.indent || 0) > toggleAt) hide = true;
      else if (toggleAt >= 0) toggleAt = -1;
      el.classList.toggle("hidden", hide);
      // (Hidden only by a folded heading: printed all the same, as in Google Docs and Word. A closed toggle stays closed.)
      el.classList.toggle("by-fold", hide && !(toggleAt >= 0 && (b.indent || 0) > toggleAt));
      if (!hide && h && E.folded.has(b.id)) foldLevel = h;
      // (A closed toggle under a folded heading still holds what is in it closed: on paper too.)
      if (b.type === "toggle" && !isOpen(b) && toggleAt < 0) toggleAt = b.indent || 0;
    }
  }

  function renderAll() {
    root.textContent = "";
    E.els.clear();
    numberAll();
    for (const b of E.blocks) { const el = renderBlock(b); E.els.set(b.id, el); root.append(el); }
    numberAll();
    placeGhosts();
    applyVisibility();
    emptyState();
    longDoc();
  }

  // A long doc (a whole web page or a book pasted in): the browser lays out only the lines near the view (doc.css,
  // .long), so opening it or pasting it holds the page for about half as long. A shorter one is drawn whole as before.
  const LONG_DOC = 1500;
  function longDoc() { root.classList.toggle("long", E.blocks.length > LONG_DOC); }

  // Keep elements of blocks that did not change (and the caret in them); draw the others; put them in order.
  function reconcile() {
    withIds(E.blocks);
    numberAll();
    const keep = new Set();
    let prev = null;
    for (const b of E.blocks) {
      let el = E.els.get(b.id);
      if (!el || el._sig !== sigOf(b)) {
        const n = renderBlock(b);
        if (el && el.parentNode === root) el.replaceWith(n);
        el = n;
        E.els.set(b.id, el);
      }
      keep.add(el);
      const want = prev ? prev.nextSibling : root.firstChild;
      if (want !== el) root.insertBefore(el, want);
      prev = el;
    }
    for (const el of [...root.children]) if (!keep.has(el) && !el.classList.contains("ghost")) el.remove();
    for (const [id, el] of E.els) if (!keep.has(el)) E.els.delete(id);
    numberAll();
    placeGhosts();
    applyVisibility();
    emptyState();
    longDoc();
    opts.onDrawn?.();
  }

  function emptyState() {
    const empty = E.blocks.length === 1 && E.blocks[0].type === "p" && !plainOf(E.blocks[0]).length;
    root.classList.toggle("is-empty", empty);
  }

  function placeGhosts() {
    for (const g of root.querySelectorAll(":scope > .ghost")) g.remove();
    for (const g of E.ghosts) {
      const el = document.createElement("div");
      el.className = "ghost " + (g.cls || "");
      el.contentEditable = "false";
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", g.label || "Suggested");
      for (const [k, v] of Object.entries(g.data || {})) el.dataset[k] = v;
      el.innerHTML = g.html;
      // In list order: after the ghosts already placed under the same block.
      let after = g.afterId ? E.els.get(g.afterId) : null;
      if (!after && root.firstElementChild?.classList.contains("ghost")) after = root.firstElementChild;
      while (after?.nextElementSibling?.classList.contains("ghost")) after = after.nextElementSibling;
      if (after) after.after(el);
      else root.prepend(el);
    }
  }

  // ---------- reading what the browser typed

  function lastBrOf(tx) {
    let n = tx.lastChild;
    while (n && n.nodeType === 1 && !n.matches("br, [data-atom], ins.sg") && n.lastChild) n = n.lastChild;
    return n && n.nodeName === "BR" ? n : null;
  }

  function readRuns(tx) {
    const out = [];
    const last = lastBrOf(tx);
    const walk = (node, m) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { const t = c.data.replace(/​/g, ""); if (t) pushRun(out, { ...m, text: t }); continue; }
        if (c.nodeType !== 1) continue;
        if (c.matches("ins.sg")) continue;
        if (c.dataset.atom) { try { out.push(JSON.parse(c.dataset.atom)); } catch {} continue; }
        if (c.nodeName === "BR") { if (c !== last) pushRun(out, { ...m, text: "\n" }); continue; }
        const k = { ...m };
        switch (c.nodeName) {
          case "B": case "STRONG": k.b = true; break;
          case "I": case "EM": k.i = true; break;
          case "U": k.u = true; break;
          case "S": case "STRIKE": k.s = true; break;
          case "DEL": if (!c.classList.contains("sg")) k.s = true; break;
          case "CODE": k.code = true; break;
          // A bare address drawn as a link (data-bare) stays plain words in the saved doc.
          case "A": if (!c.dataset.bare && (c.dataset.href || c.getAttribute("href"))) { k.link = c.dataset.href || c.getAttribute("href"); if (c.dataset.lt) k.tip = c.dataset.lt; if (c.dataset.ref) k.ref = c.dataset.ref; } break;
          case "DIV": case "P": if (out.length && c.previousSibling) pushRun(out, { ...m, text: "\n" }); break;
        }
        if (c.dataset.off) { k.link = c.dataset.off; if (c.dataset.lt) k.tip = c.dataset.lt; }
        if (c.dataset.md) k.md = true;
        if (c.dataset.c) k.color = c.dataset.c;
        if (c.dataset.bg) k.bg = c.dataset.bg;
        if (c.dataset.font) k.font = c.dataset.font;
        if (c.dataset.size) k.size = Number(c.dataset.size);
        walk(c, k);
      }
    };
    walk(tx, {});
    return normRuns(out);
  }
  // How many plain characters a node holds (ins.sg holds none, an atom one).
  function plainLen(n) {
    if (n.nodeType === 3) return n.data.replace(/​/g, "").length;
    if (n.nodeType !== 1 && n.nodeType !== 11) return 0;
    if (n.nodeType === 1) {
      if (n.matches("ins.sg")) return 0;
      if (n.dataset.atom) return 1;
      if (n.nodeName === "BR") return 1;
    }
    let s = 0;
    for (const c of n.childNodes) s += plainLen(c);
    return s;
  }

  function txOf(el, cell) {
    if (cell) return el.querySelector(`.cell[data-r="${cell[0]}"][data-c="${cell[1]}"]`);
    return el.querySelector(":scope > .tx");
  }

  function offsetIn(tx, node, offset) {
    const r = document.createRange();
    r.setStart(tx, 0);
    try { r.setEnd(node, offset); } catch { return 0; }
    const n = plainLen(r.cloneContents());
    const total = plainLen(tx) - (lastBrOf(tx) ? 1 : 0);
    return Math.max(0, Math.min(n, total));
  }

  // past: the suggested words the point comes after (see pointOf). Suggested words take no room in off, so the same off
  // is both before and after them.
  function pointIn(tx, off, ins = null, insOff = 0, past = null) {
    if (ins) {
      const el = tx.querySelector(`ins.sg[data-sg="${CSS.escape(ins)}"]`);
      if (el) {
        if (!el.firstChild) el.append(document.createTextNode(""));
        const t = el.firstChild;
        return { node: t, offset: Math.min(insOff, t.data.length) };
      }
    }
    if (past?.length) {
      const el = [...tx.querySelectorAll("ins.sg")].filter((x) => past.includes(x.dataset.sg)).pop();
      const r = el && document.createRange();
      if (r) { r.setStart(tx, 0); r.setEndBefore(el); }
      if (r && plainLen(r.cloneContents()) === off) return { node: el.parentNode, offset: [...el.parentNode.childNodes].indexOf(el) + 1 };
    }
    const last = lastBrOf(tx);
    let left = off;
    let found = null;
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (found) return;
        if (c.nodeType === 3) {
          const len = c.data.length;
          if (left <= len) { found = { node: c, offset: left }; return; }
          left -= len;
          continue;
        }
        if (c.nodeType !== 1) continue;
        if (c.matches("ins.sg")) continue;
        const idx = [...node.childNodes].indexOf(c);
        if (c.dataset.atom || c.nodeName === "BR") {
          if (c === last) { found = { node, offset: idx }; return; }
          if (left === 0) { found = { node, offset: idx }; return; }
          left -= 1;
          continue;
        }
        walk(c);
      }
    };
    walk(tx);
    if (found) return found;
    if (last) return { node: last.parentNode, offset: [...last.parentNode.childNodes].indexOf(last) };
    return { node: tx, offset: tx.childNodes.length };
  }

  // Whether a point in a block without words of its own comes after something in it.
  function pastStart(blk, node, offset) {
    if (node === blk) return offset > 0;
    const r = document.createRange();
    r.setStart(blk, 0);
    try { r.setEnd(node, offset); } catch { return false; }
    return !!r.toString().trim();
  }

  function pointOf(node, offset) {
    if (!node || !root.contains(node)) return null;
    if (node === root) {
      const kids = [...root.children].filter((c) => c.dataset.bid);
      const child = root.childNodes[offset];
      let blk = child && child.nodeType === 1 && child.dataset.bid ? child : null;
      if (!blk) {
        const before = root.childNodes[offset - 1];
        if (before && before.dataset?.bid) { const b = byId(before.dataset.bid); return b ? { bid: b.id, off: plainOf(b).length } : null; }
        blk = kids[kids.length - 1];
      }
      return blk ? { bid: blk.dataset.bid, off: 0 } : null;
    }
    const el = node.nodeType === 1 ? node : node.parentElement;
    const blk = el.closest(".blk");
    if (!blk || blk.parentNode !== root) return null;
    const b = byId(blk.dataset.bid);
    if (!b) return null;
    const cellEl = el.closest(".cell");
    const cell = cellEl ? [Number(cellEl.dataset.r), Number(cellEl.dataset.c)] : null;
    const tx = cellEl || blk.querySelector(":scope > .tx");
    // (A chart, a diagram or a table outside its cells has no words to stand in: 1 is after it, so a selection up to its
    // start leaves it alone.)
    if (!tx) return { bid: b.id, off: (isArt(b) || b.type === "table") && pastStart(blk, node, offset) ? 1 : 0, cell: null };
    if (!tx.contains(node) && node !== tx) {
      // In the block's chrome: before the words, or after them when the point is after the words.
      const after = tx.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING;
      return { bid: b.id, off: after ? plainLen(tx) - (lastBrOf(tx) ? 1 : 0) : 0, cell };
    }
    const insEl = el.closest("ins.sg");
    const p = { bid: b.id, off: offsetIn(tx, node, offset), cell };
    if (insEl && tx.contains(insEl)) {
      p.ins = insEl.dataset.sg;
      const r = document.createRange();
      r.setStart(insEl, 0);
      try { r.setEnd(node, offset); p.insOff = r.toString().length; } catch { p.insOff = 0; }
    }
    // The suggested words before the point: at the same off, they tell a caret after them from one before them.
    if (tx.querySelector("ins.sg")) {
      const r = document.createRange();
      r.setStart(tx, 0);
      try { r.setEnd(node, offset); } catch {}
      p.past = [...r.cloneContents().querySelectorAll("ins.sg")].map((x) => x.dataset.sg).filter((x) => x !== p.ins);
    }
    return p;
  }

  function getSel() {
    const s = getSelection();
    if (!s || !s.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (!root.contains(r.commonAncestorContainer) && r.commonAncestorContainer !== root) return null;
    let a = pointOf(r.startContainer, r.startOffset), f = pointOf(r.endContainer, r.endOffset);
    if (!a || !f) return null;
    const ia = indexOf(a.bid), ifi = indexOf(f.bid);
    if (ia > ifi || (ia === ifi && a.off > f.off && !a.cell)) [a, f] = [f, a];
    return { a, f, collapsed: r.collapsed, ia, if: ifi };
  }

  function setSel(a, f = a) {
    const ea = E.els.get(a.bid), ef = E.els.get(f.bid);
    if (!ea || !ef) return;
    const ta = txOf(ea, a.cell), tf = txOf(ef, f.cell);
    if (!ta || !tf) {
      // A block without words (a divider, a picture): select it whole.
      const s = getSelection();
      const r = document.createRange();
      r.selectNode(ea);
      s.removeAllRanges(); s.addRange(r);
      return;
    }
    const pa = pointIn(ta, a.off, a.ins, a.insOff, a.past), pf = f === a ? pa : pointIn(tf, f.off, f.ins, f.insOff, f.past);
    const s = getSelection();
    try { s.setBaseAndExtent(pa.node, pa.offset, pf.node, pf.offset); } catch {}
    E.lastSel = { a, f };
  }
  // The caret never sits in a hidden block: a fold or closed toggle around where it lands opens.
  const caret = (bid, off, cell = null) => { if (E.els.get(bid)?.classList.contains("hidden")) reveal(indexOf(bid)); setSel({ bid, off, cell }); };

  function caretRect() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    const r = s.getRangeAt(0).cloneRange();
    let rect = r.getClientRects()[0] || r.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height && !rect.top)) {
      const el = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement);
      rect = el.getBoundingClientRect();
    }
    return rect;
  }

  // ---------- history

  const snapshot = () => E.hist.capture(withIds(E.blocks), E.lastSel);
  let histTimer = null;
  // Called before a change. Typing is grouped into one undo step per pause.
  function remember(now = false) {
    if (E.readOnly) return;
    E.hist.begin(snapshot, getSel());
    clearTimeout(histTimer);
    if (now) E.hist.settle(snapshot()); else histTimer = setTimeout(() => E.hist.settle(snapshot()), 800);
  }
  // Typing still open as one Undo step ends here: what comes next (a paragraph taken from the doc beside) is a step of its own.
  function sealTyping() { if (E.readOnly || !E.hist.typing) return; clearTimeout(histTimer); E.hist.settle(snapshot()); }
  // A change that is not the person's to undo (an agent's words, a toggle opened to show what is in it).
  function aside(fn) { const was = snapshot(); fn(); E.hist.absorb(was, snapshot()); }
  function step(which) {
    if (E.composing || E.readOnly) return false;
    // Something done on the page since the last step here (a tab deleted) is undone first.
    if (which === "undo" && opts.undoFirst?.()) return true;
    clearTimeout(histTimer);
    const now = snapshot(), live = new Map(now.blocks.map((b, i) => [b, E.blocks[i]]));
    const to = E.hist[which](now);
    if (E.hist.stayed) opts.onToast?.("Some of your words stay: someone moved them or changed their lines.");
    if (!to) return false;
    // Blocks it leaves alone stay as they are, with their own Markdown.
    E.blocks = to.blocks.map((b) => live.get(b) || cloneBlock(b));
    if (!E.blocks.length) E.blocks.push({ type: "p", inl: [], indent: 0, attrs: {} });
    reconcile();
    if (to.sel && byId(to.sel.a.bid)) setSel(to.sel.a, to.sel.f && byId(to.sel.f.bid) ? to.sel.f : to.sel.a);
    to.done(snapshot());
    changed("history");
    say(which === "undo" ? "Undone" : "Redone");
    return true;
  }
  const undo = () => step("undo");
  const redo = () => step("redo");

  // ---------- changing the model

  function textOf(b) { return plainOf(b); }

  function replaceBlocks(i, n, list) {
    withIds(list);
    E.blocks.splice(i, n, ...list);
  }

  function setBlockType(b, type, extra = {}) {
    if (!isText(b) && type !== "code") return;
    if (type === "code") {
      Object.assign(b, { type: "code", text: readText(b.inl), lang: "" });
      delete b.inl;
    } else {
      // A ticked item made a checklist again (a mixed selection, the style menu) keeps its tick.
      if (type === "check") b.checked = "checked" in extra ? !!extra.checked : b.type === "check" && !!b.checked; else delete b.checked;
      b.type = type;
      if (type === "toggle") b.open = true; else delete b.open;
      here.delete(b.id);
      if (type === "callout") b.kind = extra.kind || b.kind || "note"; else delete b.kind;
      if (/^h[1-6]$/.test(type)) b.indent = 0;
    }
    dirty(b);
  }

  function enter(sel) {
    const b = byId(sel.a.bid);
    const i = indexOf(b.id);
    const off = sel.a.off;
    if (sel.a.cell) {
      // Return in a cell goes to the cell below (a new row at the end). Return again in that new row, still empty,
      // leaves the table: the row goes and the caret goes to the line under it (a new one when the table ends the doc).
      const [r, c] = sel.a.cell, end = rowsEnd(b);
      if (E.addedRow?.bid === b.id && E.addedRow.r === r && r === end - 1 && b.rows[r].every((x) => !plainRuns(x).length)) {
        E.addedRow = null;
        b.rows.splice(r, 1); dirty(b); draw(b);
        let nx = E.blocks[i + 1];
        // (A line with words under the table stays as it is: the caret gets a new empty line before it, so what is
        // typed next doesn't join that line.)
        if (!nx || !isText(nx) || nx.type !== "p" || textOf(nx).length) { nx = { type: "p", inl: [], indent: b.indent || 0, attrs: {} }; replaceBlocks(i + 1, 0, [nx]); reconcile(); }
        caret(nx.id, 0);
        return;
      }
      // (a new row is written from its first cell: the next item starts with its name)
      if (r + 1 >= end) {
        // (with a total row, the new row goes above it: what is added up stays last)
        const at = end;
        sealTyping(); remember(true);
        b.rows.splice(at, 0, b.rows[0].map(() => [])); dirty(b); draw(b); E.addedRow = { bid: b.id, r: at }; say(`Row added, ${b.rows.length} rows`); caret(b.id, 0, [at, 0]); return;
      }
      caret(b.id, 0, [r + 1, c]);
      return;
    }
    if (b.type === "code") {
      const t = b.text || "";
      if (off >= t.length && /\n[ \t]*$/.test(t)) {
        // Return on an empty last line leaves the code block (an indented one too: its indent goes with it).
        b.text = t.replace(/\n[ \t]*$/, ""); dirty(b); draw(b);
        const p = { type: "p", inl: [], indent: b.indent || 0, attrs: {} };
        replaceBlocks(i + 1, 0, [p]); reconcile(); caret(p.id, 0);
        return;
      }
      const line = t.slice(0, off).split("\n").pop();
      const lead = (/^\s*/.exec(line) || [""])[0];
      b.text = t.slice(0, off) + "\n" + lead + t.slice(off);
      dirty(b); draw(b); caret(b.id, off + 1 + lead.length);
      return;
    }
    if (!isText(b)) {
      const p = { type: "p", inl: [], indent: 0, attrs: {} };
      replaceBlocks(i + 1, 0, [p]); reconcile(); caret(p.id, 0);
      return;
    }
    const len = textOf(b).length;
    // Return on an empty list item ends the list (or moves it out a level).
    if ((LIST_TYPES.includes(b.type) || b.type === "toggle" || b.type === "quote" || b.type === "callout") && !len) {
      if ((b.indent || 0) > 0 && b.type !== "quote" && b.type !== "callout") b.indent--;
      else setBlockType(b, "p");
      dirty(b); draw(b); numberAll(); applyVisibility(); caret(b.id, 0);
      return;
    }
    // Return at the end of a closed toggle: a new toggle after it and what it hides, not one that takes its children.
    // (Under a folded heading the new line goes right under it and the fold opens: see caret().)
    if (len && off >= len && b.type === "toggle" && !isOpen(b)) {
      const nb = { type: "toggle", inl: [], indent: b.indent || 0, attrs: {}, open: true };
      replaceBlocks(span(i), 0, [nb]); reconcile(); caret(nb.id, 0);
      return;
    }
    if (b.type === "toggle" && isOpen(b) && off >= len) {
      const kid = { type: "p", inl: [], indent: (b.indent || 0) + 1, attrs: {} };
      replaceBlocks(i + 1, 0, [kid]); reconcile(); caret(kid.id, 0);
      return;
    }
    const right = sliceRuns(b.inl, off), left = sliceRuns(b.inl, 0, off);
    // A quote goes on in the next line like a list does; Return on its empty last line ends it.
    let nt = LIST_TYPES.includes(b.type) || b.type === "toggle" || b.type === "quote" ? b.type : "p";
    if (/^h[1-6]$/.test(b.type) && off === 0 && len) {
      // Return at the start of a heading opens a line above it.
      const p = { type: "p", inl: [], indent: 0, attrs: {} };
      replaceBlocks(i, 0, [p]); reconcile();
      // Right after a folded section the new line belongs to it: the fold opens so it can be seen.
      if (E.els.get(p.id)?.classList.contains("hidden")) reveal(indexOf(p.id));
      caret(b.id, 0);
      return;
    }
    if (off === 0 && len) {
      // Return at the start of a line opens an empty one above it; the line keeps its words, its tick and whatever
      // is pinned to it (a comment).
      const p = { type: nt, inl: [], indent: b.indent || 0, attrs: {} };
      if (nt === "check") p.checked = false;
      if (nt === "toggle") p.open = true;
      // A numbered list counting from 5 still counts from 5.
      if (b.start != null) { p.start = b.start; delete b.start; }
      replaceBlocks(i, 0, [p]); reconcile(); numberAll();
      if (E.els.get(p.id)?.classList.contains("hidden")) reveal(indexOf(p.id));
      caret(b.id, 0);
      return;
    }
    // Return inside a heading: both halves stay a heading (at its end the next line is text).
    if (/^h[1-6]$/.test(b.type) && off < len && !E.folded.has(b.id)) nt = b.type;
    b.inl = left; dirty(b);
    const nb = { type: nt, inl: right, indent: b.indent || 0, attrs: { ...(b.attrs?.align ? { align: b.attrs.align } : {}) } };
    if (nt === "check") nb.checked = false;
    if (nt === "toggle") nb.open = true;
    draw(b);
    // Splitting a closed toggle: what it hides stays with the first half.
    replaceBlocks(b.type === "toggle" && !isOpen(b) ? span(i) : i + 1, 0, [nb]);
    reconcile();
    caret(nb.id, 0);
  }

  function backspaceAtStart(b) {
    const i = indexOf(b.id);
    // A heading under a line of words joins it, as in Google Docs and Word (its words take that line's kind); at the
    // top, or under a table or a picture, it becomes normal text first.
    let up = i - 1;
    while (up >= 0 && E.els.get(E.blocks[up].id)?.classList.contains("hidden")) up--;
    const joins = /^h[1-6]$/.test(b.type) && E.blocks[up] && isText(E.blocks[up]) && E.blocks[up].type !== "toggle";
    if (b.type !== "p" && !joins) {
      if (b.type === "code") {
        if (!(b.text || "").length) { Object.assign(b, { type: "p", inl: [], attrs: {} }); delete b.text; delete b.lang; dirty(b); draw(b); caret(b.id, 0); return; }
        // At the start of code with words in it: an empty line above goes; otherwise nothing joins the code to the
        // line above (the browser would pull the first line out of the block and drop its header).
        let j = i - 1;
        while (j >= 0 && E.els.get(E.blocks[j].id)?.classList.contains("hidden")) j--;
        const prev = E.blocks[j];
        if (prev && isText(prev) && prev.type !== "toggle" && !textOf(prev).length) { E.blocks.splice(j, 1); reconcile(); caret(b.id, 0); }
        return;
      }
      setBlockType(b, "p");
      draw(b); numberAll(); applyVisibility(); caret(b.id, 0);
      return;
    }
    if ((b.indent || 0) > 0) { b.indent--; dirty(b); draw(b); caret(b.id, 0); return; }
    // Merge into the block above.
    let j = i - 1;
    while (j >= 0 && E.els.get(E.blocks[j].id)?.classList.contains("hidden")) j--;
    if (j < 0) return;
    const prev = E.blocks[j];
    if (isText(prev)) {
      const at = textOf(prev).length;
      prev.inl = concatRuns(prev.inl, b.inl);
      dirty(prev);
      E.blocks.splice(i, 1);
      reconcile();
      caret(prev.id, at);
    } else if (prev.type === "code") {
      const at = (prev.text || "").length;
      prev.text = (prev.text || "") + readText(b.inl);
      dirty(prev);
      E.blocks.splice(i, 1);
      reconcile();
      caret(prev.id, at);
    } else if (prev.type === "table") {
      // An empty line under a table goes; a line with words stays as it is and the caret goes up into the last cell,
      // as in Google Docs and Word (the key did nothing).
      if (!textOf(b).length) { E.blocks.splice(i, 1); reconcile(); }
      const r = prev.rows.length - 1, c = prev.rows[r].length - 1;
      caret(prev.id, plainRuns(prev.rows[r][c]).length, [r, c]);
    } else if (isArt(prev)) {
      // A chart or a diagram is picked first, so one press too many doesn't take it away (an empty line under it goes).
      const nx = E.blocks[i + 1];
      if (!textOf(b).length && nx && (isText(nx) || nx.type === "code")) { E.blocks.splice(i, 1); reconcile(); }
      setSel({ bid: prev.id, off: 0 });
    } else if (prev.type === "image" && !textOf(b).length) {
      // An empty line under a picture goes, not the picture: the caret moves up to the words above it. The last line
      // of the doc (or one before another picture or a table) stays: it's the only place to type after the picture.
      const nx = E.blocks[i + 1];
      const gone = nx && (isText(nx) || nx.type === "code");
      if (gone) { E.blocks.splice(i, 1); reconcile(); }
      let k = j - 1;
      while (k >= 0 && !(isText(E.blocks[k]) && !E.els.get(E.blocks[k].id)?.classList.contains("hidden"))) k--;
      if (k >= 0) caret(E.blocks[k].id, textOf(E.blocks[k]).length);
      else if (gone) caret(nx.id, 0);
    } else {
      // A divider, a picture, a table of contents: removed.
      E.blocks.splice(j, 1);
      reconcile();
      caret(b.id, 0);
    }
  }

  function deleteAtEnd(b) {
    const i = indexOf(b.id);
    const next = E.blocks[i + 1];
    if (!next) return;
    // What a fold or closed toggle hides isn't pulled in or deleted unseen.
    if (E.els.get(next.id)?.classList.contains("hidden")) return;
    if (isText(next) && isText(b)) {
      const at = textOf(b).length;
      b.inl = concatRuns(b.inl, next.inl);
      dirty(b);
      E.blocks.splice(i + 1, 1);
      reconcile();
      caret(b.id, at);
    } else if (isArt(next)) {
      if (isText(b) && !textOf(b).length) { E.blocks.splice(i, 1); reconcile(); }
      setSel({ bid: next.id, off: 0 });
    } else if (!isText(next) && next.type !== "code" && next.type !== "table") {
      E.blocks.splice(i + 1, 1);
      reconcile();
      caret(b.id, textOf(b).length);
    } else if (next.type === "code" && isText(b) && !textOf(b).length) {
      // An empty line above code goes; the code stays as it is.
      E.blocks.splice(i, 1);
      reconcile();
      caret(next.id, 0);
    }
  }

  // Delete what is selected across blocks; the caret ends where the selection started.
  // A triple click (or a drag to the start of the next line) selects up to the very start of the next block. What
  // goes over it (typing, paste, cut) takes the words up to the end of the last visible line before it, so the next
  // block keeps its words and its type, and a folded section in between isn't swept away. whole: the selection starts
  // at a line's start, so whole lines are taken (n of them, from ia).
  function trimSel(sel) {
    if (sel.a.bid === sel.f.bid || sel.a.cell || sel.f.cell || sel.f.off !== 0) return null;
    // Only a line with words starts "at 0": a picture, a rule or a table at the end is part of what is selected.
    const F = byId(sel.f.bid);
    if (!F || !(isText(F) || F.type === "code" || isArt(F))) return null;
    const ia = indexOf(sel.a.bid), ifi = indexOf(sel.f.bid);
    if (ifi <= ia) return null;
    let j = ifi - 1;
    while (j > ia && E.els.get(E.blocks[j].id)?.classList.contains("hidden")) j--;
    const P = E.blocks[j];
    if (!P || !(isText(P) || P.type === "code")) return null;
    return { ia, n: j + 1 - ia, whole: sel.a.off === 0, sel: { ...sel, f: { bid: P.id, off: P.type === "code" ? (P.text || "").length : textOf(P).length } } };
  }

  function deleteSelection(sel) {
    const { a, f } = sel;
    if (a.cell || f.cell) {
      if (a.bid === f.bid && a.cell && f.cell && a.cell[0] === f.cell[0] && a.cell[1] === f.cell[1]) {
        const b = byId(a.bid);
        const [r, c] = a.cell;
        b.rows[r][c] = spliceRuns(b.rows[r][c], Math.min(a.off, f.off), Math.max(a.off, f.off), "");
        dirty(b); draw(b); caret(b.id, Math.min(a.off, f.off), a.cell);
        return true;
      }
      if (a.bid === f.bid && a.cell && f.cell) {
        // Across cells of one table: the words in them go and the cells stay, as in Google Docs (a row goes from the
        // table's menu). A total row follows its cells and keeps its sums.
        const b = byId(a.bid), last = b.total && b.rows.length > 1 ? b.rows.length - 1 : -1;
        const r0 = Math.min(a.cell[0], f.cell[0]), r1 = Math.max(a.cell[0], f.cell[0]), c0 = Math.min(a.cell[1], f.cell[1]), c1 = Math.max(a.cell[1], f.cell[1]);
        for (let r = r0; r <= r1; r++) if (r !== last) for (let c = c0; c <= c1; c++) b.rows[r][c] = [];
        dirty(b); draw(b); caret(b.id, 0, [r0, c0]);
        return true;
      }
      return false;
    }
    const ia = indexOf(a.bid);
    const ifi = indexOf(f.bid);
    const A = E.blocks[ia];
    if (ifi > ia && f.off === 0 && !f.cell && (isArt(E.blocks[ifi]) || E.blocks[ifi].type === "table") && (isText(A) || A.type === "code")) {
      // Up to the start of a chart, a diagram or a table (Shift+Right at the end of the line above): it stays, and the
      // words before the selection end there, as in Google Docs and Word.
      E.blocks.splice(ia + 1, ifi - ia - 1);
      if (isText(A)) A.inl = sliceRuns(A.inl, 0, a.off); else A.text = (A.text || "").slice(0, a.off);
      dirty(A); reconcile(); caret(A.id, a.off);
      return true;
    }
    const F = E.blocks[ifi];
    if (ia === ifi) {
      if (A.type === "code") A.text = (A.text || "").slice(0, a.off) + (A.text || "").slice(f.off);
      else if (isText(A)) A.inl = spliceRuns(A.inl, a.off, f.off, "");
      dirty(A); draw(A); caret(A.id, a.off);
      return true;
    }
    if (isText(A) && F.type === "code" && f.off < (F.text || "").length) {
      // Down into code: what is left of it stays code.
      A.inl = sliceRuns(A.inl, 0, a.off); F.text = F.text.slice(f.off);
      dirty(A); dirty(F);
      E.blocks.splice(ia + 1, ifi - ia - 1);
    } else if (isText(A)) {
      const tail = isText(F) ? sliceRuns(F.inl, f.off) : [];
      A.inl = concatRuns(sliceRuns(A.inl, 0, a.off), tail);
      dirty(A);
      E.blocks.splice(ia + 1, ifi - ia);
    } else if (A.type === "code") {
      A.text = (A.text || "").slice(0, a.off) + (F.type === "code" ? (F.text || "").slice(f.off) : isText(F) ? readText(sliceRuns(F.inl, f.off)) : "");
      dirty(A);
      E.blocks.splice(ia + 1, ifi - ia);
    } else {
      E.blocks.splice(ia, ifi - ia + (isText(F) && f.off >= textOf(F).length ? 1 : 0));
      if (!E.blocks.length) E.blocks.push({ type: "p", inl: [], indent: 0, attrs: {} });
      withIds(E.blocks);
      reconcile();
      const at = E.blocks[Math.min(ia, E.blocks.length - 1)];
      caret(at.id, 0);
      return true;
    }
    reconcile();
    caret(A.id, a.off);
    return true;
  }

  // runs: the text with its style, when that isn't what typing at the place gives it.
  function insertTextAt(sel, text, runs = text) {
    const b = byId(sel.a.bid);
    if (sel.a.cell) {
      const [r, c] = sel.a.cell;
      b.rows[r][c] = spliceRuns(b.rows[r][c], sel.a.off, sel.f.cell ? sel.f.off : sel.a.off, runs);
      dirty(b); draw(b); caret(b.id, sel.a.off + text.length, sel.a.cell);
      return;
    }
    if (b.type === "code") { b.text = (b.text || "").slice(0, sel.a.off) + text + (b.text || "").slice(sel.a.off); dirty(b); draw(b); caret(b.id, sel.a.off + text.length); return; }
    if (!isText(b)) return;
    b.inl = spliceRuns(b.inl, sel.a.off, sel.a.bid === sel.f.bid ? sel.f.off : sel.a.off, runs);
    dirty(b); draw(b); caret(b.id, sel.a.off + text.length);
  }

  // ---------- Markdown as you type

  const SHORTCUTS = [
    [/^#\s$/, "h1"], [/^##\s$/, "h2"], [/^###\s$/, "h3"], [/^####\s$/, "h4"], [/^#####\s$/, "h5"], [/^######\s$/, "h6"], [/^[-*+]\s$/, "bullet"], [/^1[.)]\s$/, "number"],
    [/^\[\s?\]\s$/, "check"], [/^\[x\]\s$/i, "check", { checked: true }], [/^>\s$/, "quote"], [/^```$/, "code"], [/^---$/, "divider"],
    [/^>>\s$/, "toggle"], [/^!\s$/, "callout"],
  ];
  // The block a --- or ``` just made the caret land in. A writer types Return after them out of Markdown habit, and
  // that Return is already done: it doesn't add an empty line under the rule or start the code with one.
  let fresh = null;
  // The code block ``` just made: a language's name typed as its first line, then Return, is its language (```ts).
  let fenced = null;
  const FENCE_LANGS = new Set("js ts jsx tsx javascript typescript mjs py python rb ruby go golang rust rs java c cpp c++ cs csharp php sh bash zsh shell console sql json jsonc yaml yml toml html css scss less md markdown xml svg swift kotlin kt r lua perl dart diff text txt plaintext mermaid math latex tex graphql dockerfile makefile ini csv vue svelte elixir haskell scala clojure powershell ps1 objc".split(" "));
  function shortcut(b, off) {
    if (!isText(b) || b.type === "footnote") return false;
    const before = textOf(b).slice(0, off);
    for (const [re, type, extra] of SHORTCUTS) {
      if (!re.test(before)) continue;
      // A list line takes another list's mark too: "[ ] " or "- [ ] " typed in a to-do (minutes, from habit) is absorbed
      if (b.type !== "p" && !(LIST_TYPES.includes(b.type) && LIST_TYPES.includes(type))) return false;
      const rest = sliceRuns(b.inl, off);
      const i = indexOf(b.id);
      // A step of its own, after the typing: one Undo right after gives the typed "1. " back as words, as in Google Docs and Word.
      sealTyping(); remember(true);
      if (type === "divider") {
        b.type = "divider"; delete b.inl; dirty(b);
        const p = { type: "p", inl: rest, indent: 0, attrs: {} };
        replaceBlocks(i + 1, 0, [p]); reconcile(); caret(p.id, 0);
        if (!rest.length) fresh = p.id;
      } else if (type === "code") {
        Object.assign(b, { type: "code", text: readText(rest), lang: "" }); delete b.inl; dirty(b);
        draw(b); reconcile(); caret(b.id, 0);
        if (!b.text) fresh = fenced = b.id;
      } else {
        b.inl = rest;
        setBlockType(b, type, extra || {});
        draw(b); numberAll(); applyVisibility(); caret(b.id, 0);
      }
      changed("shape");
      say(KIND_WORDS[type]);
      return true;
    }
    return false;
  }

  // Inline Markdown as you type: the closing mark of **bold**, *italic* or _italic_, `code` or ~~struck~~ turns the
  // words between into that style. One Undo gives the characters back.
  const INLINE = [
    [/\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 2, "b"], [/__([^_\s](?:[^_]*[^_\s])?)__$/, 2, "b"], [/~~([^~\s](?:[^~]*[^~\s])?)~~$/, 2, "s"],
    [/`([^`]+)`$/, 1, "code"], [/(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 1, "i"], [/(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, 1, "i"],
  ];
  function inlineShortcut(b, off) {
    if (!isText(b) || !b.inl) return false;
    const before = textOf(b).slice(0, off);
    for (const [re, n, k] of INLINE) {
      const m = re.exec(before);
      if (!m || m[1].includes(ATOM) || m[1].includes("\n")) continue;
      const end = off, start = end - m[1].length - 2 * n;
      if (hasMark(b.inl, start, end, "code")) return false;
      remember(true);
      let runs = spliceRuns(b.inl, end - n, end, "");
      runs = spliceRuns(runs, start, start + n, "");
      b.inl = markRuns(runs, start, start + m[1].length, k, true);
      dirty(b); draw(b); caret(b.id, start + m[1].length);
      remember(true);
      // The words typed next are plain again.
      E.pending = { bid: b.id, off: start + m[1].length, marks: { [k]: null } };
      return true;
    }
    return false;
  }

  // A straight quote typed into words becomes a curly one, as in Google Docs and Word: an opening one at the line's
  // start or after a space or a bracket, a closing one (and an apostrophe: it’s) after anything else. Not in code. ⌘Z
  // right after gives the straight one back, as there.
  function smartQuote(b, off) {
    if (!isText(b) || !b.inl) return false;
    const t = textOf(b), q = t[off - 1];
    if ((q !== '"' && q !== "'") || hasMark(b.inl, off - 1, off, "code")) return false;
    const prev = t[off - 2] || "", open = !prev || /[\s([{\u2014\u2013\u201c\u2018-]/.test(prev);
    remember(true);
    b.inl = spliceRuns(b.inl, off - 1, off, q === '"' ? (open ? "\u201c" : "\u201d") : (open ? "\u2018" : "\u2019"));
    dirty(b); draw(b); caret(b.id, off);
    remember(true);
    return true;
  }

  // As a word ends, what Google Docs and Word change as you type: -- to a dash (word -- word, word--word), (c) to ©,
  // (r) ®, (tm) ™, 1/2 ½, 1/4 ¼, 3/4 ¾, -> →. Each stands on its own (not 11/2). Not in code. ⌘Z right after gives
  // the typed letters back, as there.
  const SUBS = [["(tm)", "\u2122"], ["(c)", "\u00a9"], ["(r)", "\u00ae"], ["1/2", "\u00bd"], ["1/4", "\u00bc"], ["3/4", "\u00be"], ["->", "\u2192"], ["--", "\u2014"]];
  function substitute(b, end) {
    if (!isText(b) || !b.inl) return false;
    const t = textOf(b).slice(0, end);
    const joined = /[\p{L}\p{N}]--([\p{L}\p{N}]+)$/u.exec(t);          // word--word: the dash between them
    for (const [k, v] of SUBS) {
      const tail = k === "--" && joined ? joined[1].length : 0, start = end - tail - k.length;
      if (t.slice(start, end - tail).toLowerCase() !== k) continue;
      if (!tail && start > 0 && !/\s/.test(t[start - 1])) continue;
      if (k === "--" && !tail && start === 0) continue;          // (a line's own -- is the start of a rule: ---)
      if (hasMark(b.inl, start, end, "code")) return false;
      remember(true);
      b.inl = spliceRuns(b.inl, start, start + k.length, v);
      dirty(b); draw(b); caret(b.id, end + 1 - k.length + v.length);
      remember(true);
      return true;
    }
    return false;
  }

  // A web address typed into the words becomes a link when the space or Return after it is typed (www. ones too).
  // One Undo takes the link back and leaves the words.
  function autoLink(b, end, caretAt) {
    if (!isText(b) || !b.inl) return false;
    const m = /(?:^|[\s(\[])((?:https?:\/\/|www\.)[^\s<>]+)$/i.exec(textOf(b).slice(0, end));
    if (!m) return false;
    const url = bareUrl(m[1]);
    if (!url || url.includes(ATOM)) return false;
    const start = end - m[1].length, stop = start + url.length;
    let pos = 0;
    for (const r of b.inl) {
      const n = r.atom ? 1 : r.text.length;
      // (Not in code, an existing link, or styled words: a link inside bold or italic would split them on save.)
      if (pos < stop && pos + n > start && (r.link || r.code || r.b || r.i || r.s || r.u)) return false;
      pos += n;
    }
    remember(true);
    b.inl = markRuns(b.inl, start, stop, "link", urlHref(url));
    dirty(b); draw(b); caret(b.id, caretAt);
    remember(true);
    return true;
  }

  // ---------- events

  root.addEventListener("beforeinput", (e) => {
    if (E.readOnly) { e.preventDefault(); return; }
    const t = e.inputType;
    if (t === "historyUndo") { e.preventDefault(); api.undo(); return; }
    if (t === "historyRedo") { e.preventDefault(); api.redo(); return; }
    if (t.startsWith("format")) { e.preventDefault(); return; }
    const sel = getSel();
    if (!sel) { e.preventDefault(); return; }
    // While an input method composes, the browser writes the letters; compositionend turns them into a suggestion.
    // (Only the letters: a line split or words pasted in the middle of it aren't left to the browser.)
    if (opts.suggesting?.() && (E.composing || e.isComposing || /Composition/.test(t)) && /^(insert(Text|ReplacementText|CompositionText|FromComposition|DictationResult)|delete.*)$/.test(t)) return;
    // Words dragged with the mouse: moved where they are let go (with Option held, copied there), one Undo, as in
    // Google Docs and Word. The browser's own halves (take out, put in) aren't left to it: dropWords does both.
    if (t === "deleteByDrag") { e.preventDefault(); if (drag) drag.move = true; return; }
    if (t === "insertFromDrop") { e.preventDefault(); if (!held("move words")) dropWords(e); return; }
    if (opts.suggesting?.()) { opts.onSuggestInput?.(e, suggestSel(e, sel), api); return; }
    const multi = sel.a.bid !== sel.f.bid;
    // A triple click (or a drag to the start of the next line) ends the selection at the very start of the next block.
    // Typing replaces the words up to the end of the line before, and deleting whole paragraphs takes them out; the
    // next block (a heading, a list item) stays as it is instead of joining the typed words.
    let cut = sel;
    const tr = multi && /^(insert|delete)/.test(t) && t !== "insertFromPaste" ? trimSel(sel) : null;
    if (tr) {
      if (t.startsWith("delete")) {
        if (tr.whole) {
          e.preventDefault();
          remember(true);
          E.blocks.splice(tr.ia, tr.n);
          reconcile();
          caret(sel.f.bid, 0);
          changed("shape");
          return;
        }
        // Deleting from the middle of a line to the start of the next joins the two, as it always did.
      } else if (t === "insertParagraph" && tr.whole) {
        // Return over whole lines empties them and leaves the caret there, like a fresh line.
        e.preventDefault();
        remember(true);
        deleteSelection(tr.sel);
        changed("shape");
        return;
      } else cut = tr.sel;
    }
    if (multi || (sel.a.cell && sel.f.cell && (sel.a.cell[0] !== sel.f.cell[0] || sel.a.cell[1] !== sel.f.cell[1]))) {
      if (/^(insert|delete)/.test(t) && t !== "insertFromPaste") {
        e.preventDefault();
        // Words typed, dictated or put in by a spell checker, which gives them in dataTransfer.
        const says = /^insert(Text|ReplacementText|DictationResult|FromYank)$/.test(t), text = says ? e.data ?? e.dataTransfer?.getData("text/plain") : "";
        if (says && !text) return;
        // Typing over a selection is one step with the words typed after it: one Undo brings the selected words back.
        remember(!says);
        // In the style of the first of those words (their link only from inside it).
        const over = byId(cut.a.bid), runs = says && multi && isText(over) ? textOver(over.inl, cut.a.off, textOf(over).length, text) : text;
        if (runs[0]?.link && !marksAt(over.inl, cut.a.off).link) delete runs[0].link;
        deleteSelection(cut);
        const s2 = getSel();
        if (says) { if (s2) insertTextAt(s2, text, runs); }
        else if (t === "insertParagraph" && s2) enter(s2);
        changed();
      }
      return;
    }
    const b = byId(sel.a.bid);
    if (!b) return;
    switch (t) {
      case "insertParagraph":
        e.preventDefault();
        if (fresh === b.id && sel.collapsed && sel.a.off === 0 && !(b.type === "code" ? b.text : textOf(b))) { fresh = null; return; }
        fresh = null;
        if (fenced === b.id && b.type === "code" && !b.lang && sel.collapsed && sel.a.off === (b.text || "").length && FENCE_LANGS.has((b.text || "").trim().toLowerCase())) {
          fenced = null;
          remember(true);
          b.lang = b.text.trim(); b.text = ""; dirty(b); draw(b); caret(b.id, 0);
          changed();
          say(`Code in ${b.lang}`);
          return;
        }
        if (fenced !== b.id || (b.text || "").includes("\n")) fenced = null;
        if (sel.collapsed && !sel.a.cell && b.type !== "code") autoLink(b, sel.a.off, sel.a.off);
        remember(true);
        if (!sel.collapsed) deleteSelection(sel);
        enter(getSel() || sel);
        changed("shape");
        return;
      case "insertLineBreak":
        e.preventDefault();
        remember(true);
        if (b.type === "code") enter(sel);
        else insertTextAt(sel, "\n");
        changed();
        return;
      case "deleteContentBackward":
      case "deleteWordBackward":
      case "deleteSoftLineBackward":
      case "deleteHardLineBackward":
        if (sel.collapsed && sel.a.off === 0 && !sel.a.cell) {
          e.preventDefault(); remember(true); backspaceAtStart(b); changed("shape");
        } else if (sel.collapsed && t === "deleteContentBackward" && isText(b) && b.inl && textOf(b)[sel.a.off - 1] === ATOM) {
          e.preventDefault(); remember(true); b.inl = spliceRuns(b.inl, sel.a.off - 1, sel.a.off, ""); dirty(b); draw(b); caret(b.id, sel.a.off - 1); changed();
        } else remember();
        return;
      case "deleteContentForward":
      case "deleteWordForward":
      // (⌘Fn⌫ and ⌃K at a line's end: the line under it joins, as Fn⌫ does, not by the browser around the model)
      case "deleteSoftLineForward":
      case "deleteHardLineForward":
        if (sel.collapsed && !sel.a.cell && b.type !== "code" && isText(b) && sel.a.off >= textOf(b).length) {
          e.preventDefault(); remember(true); deleteAtEnd(b); changed("shape");
        } else remember();
        return;
      case "insertFromPaste": return;
      default:
        remember();
    }
  });

  // What an input changes while suggesting. An autocorrect or a spell checker's pick leaves the caret after the word and
  // says which word goes in its target range. A triple click selects up to the start of the next line: it is its line.
  function suggestSel(e, sel) {
    const r = /^insert(Text|ReplacementText|DictationResult)$/.test(e.inputType) ? e.getTargetRanges?.()[0] : null;
    if (r && !(r.startContainer === r.endContainer && r.startOffset === r.endOffset)) {
      const a = pointOf(r.startContainer, r.startOffset), f = pointOf(r.endContainer, r.endOffset);
      if (a && f) sel = { ...sel, a, f, collapsed: false };
    }
    const tr = trimSel(sel)?.sel;
    return tr && tr.a.bid === tr.f.bid && tr.f.off > tr.a.off ? { ...tr, f: { ...tr.f, past: true } } : sel;
  }

  root.addEventListener("compositionstart", () => { E.composing = true; E.compStart = getSel(); });
  // The point at a character count into a line's words as drawn (suggested words included). At the seam of two text
  // nodes it is the end of the first, or the start of the second when `next` (the start of words being replaced, so
  // a suggested word right there is the one changed). A point in an atom (a date, a footnote number) is before it,
  // or after it from its end.
  function drawnAt(tx, n, next = false) {
    const w = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
    let hit = null, last = null;
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (n < t.data.length || (n === t.data.length && !next)) { hit = { node: t, offset: n }; break; }
      n -= t.data.length; last = t;
    }
    if (!hit) hit = last ? { node: last, offset: last.data.length } : { node: tx, offset: tx.childNodes.length };
    const atom = hit.node.parentElement?.closest("[data-atom]");
    if (atom && tx.contains(atom)) {
      const i = [...atom.parentNode.childNodes].indexOf(atom);
      return { node: atom.parentNode, offset: hit.offset > 0 && hit.offset >= hit.node.data.length ? i + 1 : i };
    }
    return hit;
  }
  root.addEventListener("compositionend", (e) => {
    E.composing = false;
    // While suggesting, what an input method composed (an accent, a phone keyboard's word, CJK) becomes a suggestion
    // like typed letters: the line is drawn again from the doc and only what the composing changed goes in. An
    // Android keyboard composes the whole word the caret touches ("hello" becomes "hellox" for one x), so the line
    // before and after is compared: taking e.data whole would write the word a second time.
    if (opts.suggesting?.() && opts.onSuggestCompose && (E.compStart || getSel())) {
      const at = E.compStart || getSel(), b = byId(at.a.bid);
      const el = b && E.els.get(b.id), tx = el && txOf(el, at.a.cell);
      const now = tx ? tx.textContent : null;
      // How many letters stand after the caret: the composing left those alone.
      let tail = null;
      const gs = getSelection();
      if (tx && gs.rangeCount && tx.contains(gs.anchorNode)) {
        const r = document.createRange();
        r.setStart(tx, 0); r.setEnd(gs.getRangeAt(0).endContainer, gs.getRangeAt(0).endOffset);
        tail = now.length - r.toString().length;
      }
      E.compStart = null;
      // Words selected over several lines: the browser joined those lines, so all of them are drawn again from the doc.
      if (at.a.bid !== at.f.bid) {
        for (const x of E.blocks.slice(indexOf(at.a.bid), indexOf(at.f.bid) + 1)) draw(x);
        reconcile();
        setSel(at.a, at.f);
        if (e.data) opts.onSuggestCompose(suggestSel(e, at), e.data);
        return;
      }
      if (b) { draw(b); setSel(at.a, at.f); }
      // Compared with the line as the doc has it now (drawn again), so a suggestion that came in meanwhile isn't
      // mistaken for what was typed.
      const tx2 = b && txOf(E.els.get(b.id), at.a.cell), before = tx2 ? tx2.textContent : null;
      if (b && tx2 && now != null) {
        const max = Math.min(before.length, now.length);
        // The same letters twice in a row ("l" typed into "hello") fit in more than one place: the caret says which.
        let p = 0, s = 0;
        const same = () => before[before.length - 1 - s] === now[now.length - 1 - s];
        while (s < Math.min(max, tail ?? 0) && same()) s++;
        while (p < max - s && before[p] === now[p]) p++;
        while (s < max - p && same()) s++;
        const end = before.length - s, text = now.slice(p, now.length - s);
        if (end === p && !text) return;
        const pa = drawnAt(tx2, p, end > p), pf = drawnAt(tx2, end);
        try { getSelection().setBaseAndExtent(pa.node, pa.offset, pf.node, pf.offset); } catch {}
        const sel = getSel();
        if (sel) {
          if (text) opts.onSuggestCompose(sel, text);
          else opts.onSuggestInput?.({ inputType: "deleteContentBackward", preventDefault() {} }, sel, api);
          // The caret goes back where the keyboard had it: after the whole word, not after the letter corrected in it.
          const tx3 = tail != null && tail < s && txOf(E.els.get(b.id), at.a.cell);
          if (tx3) { const c = drawnAt(tx3, tx3.textContent.length - tail); try { getSelection().setBaseAndExtent(c.node, c.offset, c.node, c.offset); } catch {} }
          return;
        }
      }
      if (e.data) opts.onSuggestCompose(getSel() || at, e.data);
      return;
    }
    remember();          // the pause that ends a step may have come while composing
    onInput({ inputType: "insertCompositionText" });
  });
  // What waited for the composing to end: an agent's words to merge in, and the line's new marks (late). Drawing the
  // line again would break it off.
  const composed = () => { const late = E.late; E.late = false; opts.onComposed?.(late); };
  root.addEventListener("compositionend", composed);
  root.addEventListener("focusout", () => setTimeout(() => { if (E.composing && !root.contains(document.activeElement)) { E.composing = false; composed(); } }, 0));
  root.addEventListener("input", (e) => { if (!E.composing) onInput(e); });

  function onInput(e) {
    if (E.readOnly) return;
    const sel = getSel();
    if (!sel) return;
    const b = byId(sel.a.bid);
    // Whatever the browser wrote without asking isn't in the doc: the line is shown as it is.
    if (opts.suggesting?.()) { if (b) draw(b); opts.onSuggestTyped?.(sel, api); return; }
    if (!b) return;
    const el = E.els.get(b.id);
    if (sel.a.cell) {
      const [r, c] = sel.a.cell;
      const tx = txOf(el, sel.a.cell);
      b.rows[r][c] = readRuns(tx);
      nameCells(el, b, sel.a.cell);
      // (a total row follows at once: its added-up cells drawn again, the caret where it is)
      // (a column that stops being all amounts loses its total, and that cell can be typed in again; one that becomes so gains one)
      if (b.total && b.rows.length > 1) {
        const changedSums = sumRow(b), sums = new Set(sumCols(b)), lr = b.rows.length - 1;
        b.rows[lr].forEach((cell, sc) => {
          const t = txOf(el, [lr, sc]);
          if (!t || t === tx) return;
          const on = sums.has(sc);
          if (changedSums || t.classList.contains("sum") !== on) t.innerHTML = inlineHtml(cell || []);
          if (t.classList.contains("sum") === on) return;
          t.classList.toggle("sum", on); t.contentEditable = String(!E.readOnly && !on);
          if (on) t.title = "The total of the column: it follows its cells"; else t.removeAttribute("title");
        });
      }
    } else if (b.type === "code") {
      b.text = readRuns(el.querySelector(":scope > .tx")).map((r) => r.text || "").join("");
      if (b.lang === "math") { const v = el.querySelector(":scope > .math-view"); if (v) v.innerHTML = mathView(b); }
    } else if (isText(b)) {
      const tx = el.querySelector(":scope > .tx");
      b.inl = readRuns(tx);
      const n = e.inputType === "insertText" && e.data ? e.data.length : 0;
      if (n && applyPending(b, sel.a.off - n, sel.a.off)) { dirty(b); draw(b); caret(b.id, sel.a.off); }
      else if (n === 1 && /\s/.test(e.data) && endsStyle(b, sel.a.off)) { dirty(b); draw(b); caret(b.id, sel.a.off); }
      tx.classList.toggle("empty", !textOf(b).length);
      if (!tx.lastChild || tx.lastChild.nodeName !== "BR" && /\n$/.test(textOf(b))) tx.append(document.createElement("br"));
    } else return;
    dirty(b);
    nameControl(el, b);
    el._sig = sigOf(b);
    if (e.inputType === "insertText" && !sel.a.cell && shortcut(b, sel.a.off)) return;
    if (e.inputType === "insertText" && /[*_`~]$/.test(e.data || "") && !sel.a.cell && inlineShortcut(b, sel.a.off)) { changed("type"); return; }
    if (e.inputType === "insertText" && e.data === " " && !sel.a.cell && autoLink(b, sel.a.off - 1, sel.a.off)) { changed("type"); return; }
    if (e.inputType === "insertText" && e.data === " " && !sel.a.cell && substitute(b, sel.a.off - 1)) { changed("type"); return; }
    if (e.inputType === "insertText" && (e.data === '"' || e.data === "'") && !sel.a.cell && smartQuote(b, sel.a.off)) { changed("type"); return; }
    emptyState();
    if (e.inputType === "insertText" && e.data === "/" && isText(b)) {
      const before = textOf(b).slice(0, sel.a.off - 1);
      if (!before || /\s$/.test(before)) opts.onSlash?.({ bid: b.id, off: sel.a.off });
    }
    changed("type");
    opts.onTyped?.(getSel() || sel, e);
  }

  root.addEventListener("keydown", (e) => {
    // "``` " typed from the habit of "# " and "- ": the code block came on the third `, and its space isn't code.
    if (e.key === " " && !e.metaKey && !e.ctrlKey && !e.altKey && fresh && fresh === fenced && !E.readOnly) {
      const s0 = getSel(), fb = byId(fresh);
      if (s0?.collapsed && s0.a.bid === fresh && fb?.type === "code" && !fb.text) { e.preventDefault(); return; }
    }
    if (e.key !== "Enter") fresh = null;
    if (E.readOnly) { if (!opts.onReadingKey?.(e)) readingKey(e); return; }
    if (e.target.closest?.(".pd-x") && pendingKey(e)) return;
    if (opts.onKey?.(e)) return;
    // On a Mac only Cmd: Ctrl+A, E, B, F, K, Y, H and D are the system's text keys (line start and end, a letter back and
    // on, delete to the end, put back), as in every Mac app and Google Docs.
    const mod = onMac() ? e.metaKey : e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    // While suggesting, only typing and deleting make suggestions: the shortcuts that would change the doc as it is
    // (undo, bold, lists, headings, indent, ticking) say so instead of doing it.
    if (opts.suggesting?.()) {
      const what = mod && !e.altKey && (k === "z" || k === "y") ? UNDO
        : mod && !e.shiftKey && !e.altKey && /^[biue]$/.test(k) || mod && e.shiftKey && k === "x" ? "change the style"
        : mod && e.shiftKey && /^Digit[789]$/.test(e.code) || mod && e.altKey && /^Digit[0-6]$/.test(e.code) ? "change the kind of line"
        : mod && k === "enter" && byId(getSel()?.a.bid)?.type === "check" ? "tick it"
        : e.key === "Tab" && !getSel()?.a.cell ? "indent" : null;
      if (what) { e.preventDefault(); opts.onToast?.(`Switch to Editing to ${what}`); return; }
    }
    if (mod && !e.altKey && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && !e.altKey && k === "y") { e.preventDefault(); redo(); return; }
    if (mod && !e.shiftKey && !e.altKey && k === "b") { e.preventDefault(); toggleMark("b"); return; }
    if (mod && !e.shiftKey && !e.altKey && k === "i") { e.preventDefault(); toggleMark("i"); return; }
    if (mod && !e.shiftKey && !e.altKey && k === "u") { e.preventDefault(); toggleMark("u"); return; }
    if (mod && e.shiftKey && k === "x") { e.preventDefault(); toggleMark("s"); return; }
    if (mod && !e.shiftKey && k === "e") { e.preventDefault(); toggleMark("code"); return; }
    if (mod && e.shiftKey && (e.code === "Digit8" || k === "8" || k === "*")) { e.preventDefault(); toggleList("bullet"); return; }
    if (mod && e.shiftKey && (e.code === "Digit7" || k === "7" || k === "&")) { e.preventDefault(); toggleList("number"); return; }
    if (mod && e.shiftKey && (e.code === "Digit9" || k === "9" || k === "(")) { e.preventDefault(); toggleList("check"); return; }
    if (mod && e.altKey && /^Digit[0-6]$/.test(e.code)) { e.preventDefault(); setType(e.code === "Digit0" ? "p" : "h" + e.code[5]); return; }
    if (mod && k === "enter") {
      const s = getSel();
      const b = s && byId(s.a.bid);
      if (b?.type === "check") { e.preventDefault(); toggleCheck(b); return; }
      if (b?.type === "toggle") { e.preventDefault(); setOpen(b, !isOpen(b)); return; }
    }
    // Cmd+Down and Cmd+Up in a table's cell: the doc's end and start, as elsewhere in the doc (a cell kept them to itself).
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && getSel()?.a.cell) {
      e.preventDefault();
      if (e.key === "ArrowDown") { if (opts.suggesting?.()) { const l = E.blocks[E.blocks.length - 1]; if (isText(l)) caret(l.id, textOf(l).length); } else toEnd(); }
      else { const f = E.blocks.find((x) => isText(x) || x.type === "code"); if (f) caret(f.id, 0); }
      (getSel() && E.els.get(getSel().a.bid))?.scrollIntoView({ block: "nearest" });
      return;
    }
    // Ctrl+Shift+Up or Down: the line or block one place up or down; in a table, the row. (Cmd+Shift+Up and Down are
    // the Mac's keys to select to the doc's start and end, as in Google Docs and Word: they stay the browser's.)
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.shiftKey && e.ctrlKey && !e.metaKey && !e.altKey) {
      const s = getSel();
      if (s) {
        e.preventDefault();
        if (held("move it")) return;
        moveBy(s.a.bid, e.key === "ArrowUp" ? -1 : 1, s.a.cell || null);
        return;
      }
    }
    // Up and Down in a table go to the cell above or below (the browser goes to the next cell in the row), and out of
    // the table from its first or last row.
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing && e.keyCode !== 229) {
      const s = getSel();
      // The column a run of Up and Down keeps, as anywhere else in the doc: where it started, through a shorter cell.
      const keep = s?.collapsed && vgoal && samePoint(vgoal.at, s.a) ? vgoal : null;
      if (s?.collapsed && s.a.cell) {
        const b = byId(s.a.bid), [r, c] = s.a.cell, up = e.key === "ArrowUp";
        const el = txOf(E.els.get(b.id), [r, c]), cr = caretRect(), box = el?.getBoundingClientRect();
        const want = keep ? keep.off : s.a.off, wx = keep ? keep.x : cr?.left;
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
        // Only from the cell's first line going up, or its last line going down.
        if (cr && box && (up ? cr.top - box.top < lh * 0.9 : box.bottom - cr.bottom < lh * 0.9)) {
          const nr = r + (up ? -1 : 1);
          if (nr >= 0 && nr < b.rows.length) {
            e.preventDefault();
            const to = txOf(E.els.get(b.id), [nr, c]);
            goTo(b.id, atX(to, wx, !up) ?? Math.min(want, plainRuns(b.rows[nr][c]).length), [nr, c], want, wx);
            return;
          }
          const i = indexOf(b.id);
          let j = i + (up ? -1 : 1);
          while (j >= 0 && j < E.blocks.length && E.els.get(E.blocks[j].id)?.classList.contains("hidden")) j += up ? -1 : 1;
          const x = E.blocks[j];
          // Down out of a table that ends the doc: a line to write on after it.
          if (!x && !up && !E.readOnly && !opts.suggesting?.()) { e.preventDefault(); toEnd(); return; }
          if (x && (isText(x) || x.type === "code")) {
            e.preventDefault();
            const len = x.type === "code" ? (x.text || "").length : textOf(x).length, to = E.els.get(x.id)?.querySelector(":scope > .tx");
            goTo(x.id, atX(to, wx, !up) ?? (up ? len : Math.min(want, len)), null, want, wx);
            return;
          }
        }
      } else if (s?.collapsed && e.key === "ArrowUp" && !s.a.cell) {
        // Up from the first line under a table goes to the first cell of its last row.
        const i = indexOf(s.a.bid);
        let j = i - 1;
        while (j >= 0 && E.els.get(E.blocks[j].id)?.classList.contains("hidden")) j--;
        const t = E.blocks[j], el = E.els.get(s.a.bid)?.querySelector(".tx"), cr = caretRect();
        if (t?.type === "table" && el && cr && cr.top - el.getBoundingClientRect().top < (parseFloat(getComputedStyle(el).lineHeight) || 20) * 0.9) {
          e.preventDefault();
          // The cell under the caret's x in the last row, and the place in it under that x.
          const lr = t.rows.length - 1, tel = E.els.get(t.id), want = keep ? keep.off : s.a.off, wx = keep ? keep.x : cr.left;
          const c = Math.max(0, t.rows[lr].findIndex((_, k) => { const bx = txOf(tel, [lr, k])?.closest("td, th")?.getBoundingClientRect(); return bx && wx >= bx.left && wx < bx.right; }));
          goTo(t.id, atX(txOf(tel, [lr, c]), wx, false) ?? Math.min(want, plainRuns(t.rows[lr][c]).length), [lr, c], want, wx);
          return;
        }
      }
      // Down from the last line of a code block that ends the doc: a line to write on after it, as after a table (a
      // caret in the code could leave it only by Return on an empty line or a click under it).
      if (s?.collapsed && !s.a.cell && e.key === "ArrowDown" && !E.readOnly && !opts.suggesting?.()) {
        const b = byId(s.a.bid);
        if (b?.type === "code" && !seenFrom(indexOf(b.id), 1) && !(b.text || "").slice(s.a.off).includes("\n")) { e.preventDefault(); toEnd(); return; }
      }
      // Up from a line's first row or Down from its last, to a placeholder: its x takes the focus (see pendingKey).
      if (s?.collapsed && !s.a.cell) {
        const up = e.key === "ArrowUp", x = seenFrom(indexOf(s.a.bid), up ? -1 : 1);
        const el = x?.type === "pending" && E.els.get(s.a.bid)?.querySelector(".tx"), cr = el && caretRect(), box = el && el.getBoundingClientRect();
        if (cr && (up ? cr.top - box.top : box.bottom - cr.bottom) < (parseFloat(getComputedStyle(el).lineHeight) || 20) * 0.9) { e.preventDefault(); removeButton(x)?.focus(); return; }
      }
    }
    if (e.key === "Tab") {
      const s = getSel();
      if (!s) return;
      e.preventDefault();
      const b = byId(s.a.bid);
      if (s.a.cell) return tabCell(b, s.a.cell, e.shiftKey);
      if (b.type === "code") { if (!e.shiftKey) { remember(true); insertTextAt(s, "  "); changed(); } return; }
      indent(e.shiftKey ? -1 : 1);
    }
  });

  // In a doc that can only be read, Return and Space open and fold what Tab has come to; the focus stays on it.
  function readingKey(e) {
    const t = e.target, what = t.matches?.(".hfold") ? ".hfold" : t.matches?.(".mk.tg") ? ".mk.tg" : null;
    if (!what || (e.key !== "Enter" && e.key !== " ") || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const id = t.closest(".blk").dataset.bid;
    t.click();
    E.els.get(id)?.querySelector(what)?.focus();
  }

  // A run of Up and Down keeps the column it started at (vgoal: that place, as letters and as x, and where the run is
  // now); any other move ends the run, since the caret is then somewhere else.
  let vgoal = null;
  const samePoint = (p, q) => p.bid === q.bid && p.off === q.off && String(p.cell || "") === String(q.cell || "");
  function goTo(bid, off, cell, want, x) { caret(bid, off, cell); vgoal = { off: want, x, at: { bid, off, cell } }; }
  // The place in tx under x, on its first line (top) or its last, as the browser finds it; null without one.
  function atX(tx, x, top) {
    if (!tx || x == null) return null;
    // (in the middle of that line, past the padding: at the padding's edge the browser finds the start)
    const box = tx.getBoundingClientRect(), cs = getComputedStyle(tx), lh = parseFloat(cs.lineHeight) || 20;
    const y = top ? box.top + (parseFloat(cs.paddingTop) || 0) + lh / 2 : box.bottom - (parseFloat(cs.paddingBottom) || 0) - lh / 2;
    const pos = document.caretPositionFromPoint?.(x, y) || document.caretRangeFromPoint?.(x, y);
    const node = pos && (pos.offsetNode || pos.startContainer), o = pos && (pos.offset ?? pos.startOffset);
    return node && tx.contains(node) ? offsetIn(tx, node, o) : null;
  }

  // The next block that shows, from block i (dir: 1 down, -1 up).
  function seenFrom(i, dir) {
    do i += dir; while (E.blocks[i] && E.els.get(E.blocks[i].id)?.classList.contains("hidden"));
    return E.blocks[i] || null;
  }
  const removeButton = (b) => E.els.get(b.id)?.querySelector(".pd-x");
  // Keys on a placeholder's x: Return and Space press it, Backspace and Delete take the placeholder away too, the arrows
  // go on to the line above or below, and Tab goes to the next control as anywhere on the page. True when it is dealt
  // with; the shortcuts (undo) work as in the words.
  function pendingKey(e) {
    const b = byId(e.target.closest(".blk")?.dataset.bid);
    if (!b || e.metaKey || e.ctrlKey) return false;
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); dropPending(b, true); return true; }
    const dir = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return true;
    e.preventDefault();
    let x = seenFrom(indexOf(b.id), dir);
    while (x && x.type !== "pending" && x.type !== "table" && x.type !== "code" && !isText(x)) x = seenFrom(indexOf(x.id), dir);
    if (!x) return true;
    if (x.type === "pending") { removeButton(x)?.focus(); return true; }
    root.focus({ preventScroll: true });
    if (x.type === "table") caret(x.id, 0, [dir < 0 ? x.rows.length - 1 : 0, 0]);
    else caret(x.id, dir > 0 ? 0 : (x.type === "code" ? x.text || "" : textOf(x)).length);
    return true;
  }
  // Takes a placeholder away, as one Undo step. With the mouse or a finger the caret stays where it is (and a phone's
  // keyboard stays down); from the keyboard (keys) it goes on to what comes next.
  function dropPending(b, keys) {
    if (E.readOnly || held("remove it")) return;
    const i = indexOf(b.id);
    if (keys) {
      root.focus({ preventScroll: true });
      removeBlock(b.id);
      if (E.blocks[i]?.type === "pending") removeButton(E.blocks[i])?.focus();
      return;
    }
    remember(true);
    E.blocks.splice(i, 1);
    if (!E.blocks.length) E.blocks.push({ type: "p", inl: [], indent: 0, attrs: {} });
    reconcile();
    changed("shape");
  }

  // Where a table's rows of its own end: before its total row, when it has one.
  function rowsEnd(b) { return b.total && b.rows.length > 1 ? b.rows.length - 1 : b.rows.length; }
  function tabCell(b, [r, c], back) {
    const n = b.rows[0].length, end = rowsEnd(b);
    let nr = r, nc = c + (back ? -1 : 1);
    if (nc >= n) { nc = 0; nr++; }
    if (nc < 0) { nc = n - 1; nr--; }
    if (nr < 0) return;
    // Tab on from the last cell of the rows: a new row, above the total row when there is one.
    // (a step of its own: Undo right after takes the new row away, not the words typed in the row before it)
    if (!back && nr >= end && (r < end || nr >= b.rows.length)) { if (held("add rows or columns")) return; sealTyping(); tableAct(b.id, "rowAdd", [end - 1, n - 1]); nr = end; nc = 0; }
    const el = E.els.get(b.id);
    const cell = txOf(el, [nr, nc]);
    const s = getSelection(), rg = document.createRange();
    rg.selectNodeContents(cell);
    if (cell.lastChild?.nodeName === "BR") rg.setEndBefore(cell.lastChild);
    s.removeAllRanges(); s.addRange(rg);
  }

  // Clicks on the chrome: a check box, a toggle, a fold, a heading's link, the code block's buttons, a table's +.
  root.addEventListener("mousedown", (e) => {
    fresh = null;
    const t = e.target;
    if (t.closest(".atom, .mk.ck, .mk.tg, .hfold, .hlink, .code-head button, .tbl-add, .toc a, .pd-x")) e.preventDefault();
    // A press on a drawn equation: the caret goes to the end of its LaTeX, which then shows.
    const mv = !E.readOnly && t.closest(".blk.math > .math-view");
    if (mv) { e.preventDefault(); const mb = byId(mv.parentElement.dataset.bid); if (mb) caret(mb.id, (mb.text || "").length); }
  });
  root.addEventListener("click", (e) => {
    const t = e.target;
    const blk = t.closest(".blk");
    const b = blk && byId(blk.dataset.bid);
    if (!b) return;
    if (t.closest(".mk.ck") && !E.readOnly) { if (opts.suggesting?.()) { opts.onToast?.("Switch to Editing to tick it"); return; } toggleCheck(b); return; }
    if (t.closest(".mk.tg")) { setOpen(b, !isOpen(b)); return; }
    if (t.closest(".hfold")) { fold(b); return; }
    if (t.closest(".pd-x")) { dropPending(b, e.detail === 0); return; }
    if (t.closest(".hlink")) { opts.onHeadingLink?.(b); return; }
    if (t.closest(".code-copy")) { opts.onCopyCode?.(b.text || ""); return; }
    // While suggesting, what only changes a block's shape (a code language, a table's size, a date or a choice) waits
    // for Editing: a suggestion carries words, not these.
    const shape = !E.readOnly && opts.suggesting?.() && (t.closest(".code-lang") ? "change the code language" : t.closest(".tbl-add") ? "add rows or columns" : t.closest(".atom:not(.fnref)") ? "change it" : "");
    if (shape) { opts.onToast?.(`Switch to Editing to ${shape}`); return; }
    if (t.closest(".code-lang") && !E.readOnly) { opts.onCodeLang?.(t.closest(".code-lang"), b, LANGS, (lang) => { if (held("change the code language")) return; remember(true); b.lang = lang === "auto" ? "" : lang; dirty(b); draw(b); changed(); }); return; }
    if (t.closest(".tbl-add") && !E.readOnly) { tableAct(b.id, t.closest(".tbl-add").classList.contains("col") ? "colAdd" : "rowAdd"); return; }
    const a = t.closest(".toc a");
    if (a) { e.preventDefault(); opts.onJump?.(a.dataset.slug); return; }
    const atom = t.closest(".atom");
    if (atom && !E.readOnly) { opts.onAtom?.(atom, b, JSON.parse(atom.dataset.atom), (next) => replaceAtom(b, atom, next)); return; }
    // A link: cmd-click, or any click when reading, opens it; a plain click while writing shows where it goes.
    const link = t.closest("a[data-href]");
    if (link) {
      if (e.metaKey || e.ctrlKey || E.readOnly) { e.preventDefault(); opts.openLink?.(link.dataset.href); return; }
      if (getSelection().isCollapsed) opts.onLink?.(link, link.dataset.href);
    }
  });

  // A table's column widths, from its words alone (not from how the browser happened to lay it out), so they are the
  // same after a reload: each column as wide as its longest cell up to about 36 letters, never narrower than its
  // longest word. A table whose words can't fit sizes itself and scrolls, as before.
  // While the caret is in the table they hold still; they are worked out again when it leaves.
  const heldCols = new Map();          // table block id -> the widths it shows ("" when it sizes itself)
  // (the page's width in letters of a cell, about 7.6 px each: some 84 on a computer, 45 on a phone)
  // (read once a task: each table drawn read the page's width afresh, a layout of the whole doc each time, so a web page
  // pasted with 2,000 tables held the page for minutes)
  let chNow = null;
  const pageCh = () => {
    if (chNow == null) { chNow = Math.max(30, Math.min(140, (root.clientWidth || 640) / 7.6)); queueMicrotask(() => { chNow = null; }); }
    return chNow;
  };
  function colWidths(b, n) {
    const w = columnShares(Array.from({ length: n }, (_, c) => b.rows.map((row) => plainRuns(row[c] || []))), pageCh());
    return w ? w.map((x) => x.toFixed(2) + "%").join(" ") : "";
  }
  function colsHtml(b, n) {
    const inIt = !E.still && E.lastSel?.a.bid === b.id && E.lastSel.a.cell && heldCols.has(b.id);
    const ws = inIt ? heldCols.get(b.id) : colWidths(b, n);
    if (!E.still) heldCols.set(b.id, ws);
    return ws ? `<colgroup>${ws.split(" ").map((w) => `<col style="width:${w}">`).join("")}</colgroup>` : "";
  }
  // The caret has left a table: its widths follow its words again.
  let tableAt = null;
  function leftTable(s) {
    const now = s?.a.cell ? s.a.bid : null;
    if (now === tableAt) return;
    const was = tableAt; tableAt = now;
    const b = was && byId(was);
    if (!b || b.type !== "table" || !E.els.get(b.id)) return;
    if (colWidths(b, Math.max(1, ...b.rows.map((r) => r.length))) !== heldCols.get(b.id)) draw(b);
  }

  // The page got narrower or wider while it is open (a phone turned, a window made small): the tables are measured for it
  // again, as on a page opened that way, else their figures break in two. The one he writes in holds still until he leaves.
  let wideAt = 0, widthDue = 0;
  const widthRO = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    const w = root.clientWidth;
    if (!w || w === wideAt) return;
    const was = wideAt; wideAt = w;
    if (!was) return;
    clearTimeout(widthDue);
    widthDue = setTimeout(() => {
      chNow = null;
      const inIt = E.lastSel?.a.cell ? E.lastSel.a.bid : null;
      for (const b of E.blocks) if (b.type === "table" && b.id !== inIt && E.els.get(b.id) && colWidths(b, Math.max(1, ...b.rows.map((r) => r.length))) !== heldCols.get(b.id)) draw(b);
    }, 120);
  }) : null;
  widthRO?.observe(root);

  function replaceAtom(b, atomEl, next) {
    if (held("change it")) return;
    const tx = atomEl.closest(".tx");
    const r = document.createRange();
    r.setStart(tx, 0); r.setEndBefore(atomEl);
    const off = plainLen(r.cloneContents());
    const cell = atomEl.closest(".cell");
    remember(true);
    if (cell) {
      const [ri, ci] = [Number(cell.dataset.r), Number(cell.dataset.c)];
      b.rows[ri][ci] = spliceRuns(b.rows[ri][ci], off, off + 1, next ? [next] : []);
    } else b.inl = spliceRuns(b.inl, off, off + 1, next ? [next] : []);
    dirty(b); draw(b); changed();
  }

  function toggleCheck(b) { remember(true); b.checked = !b.checked; dirty(b); draw(b); changed(); say(b.checked ? "Done" : "Not done"); }
  function setOpen(b, open) {
    say(open ? "Open" : "Closed");
    if (viewing()) { here.set(b.id, open); draw(b); applyVisibility(); return; }
    here.delete(b.id);
    aside(() => { b.open = open; dirty(b); });
    draw(b); applyVisibility(); changed("toggle");
  }
  function fold(b) {
    if (E.folded.has(b.id)) E.folded.delete(b.id); else E.folded.add(b.id);
    draw(b); applyVisibility();
    const n = span(indexOf(b.id)) - indexOf(b.id) - 1;
    say(E.folded.has(b.id) ? `Folded, ${n} part${n === 1 ? "" : "s"} hidden` : "Unfolded");
  }

  // ---------- commands on the selection

  // The blocks the selection touches, with the stretch of each.
  function ranges(sel = getSel() || restoreSel()) {
    if (!sel) return [];
    const out = [];
    const ia = indexOf(sel.a.bid), ifi = indexOf(sel.f.bid);
    for (let i = ia; i <= ifi; i++) {
      const b = E.blocks[i];
      const len = b.type === "code" ? (b.text || "").length : textOf(b).length;
      out.push({ b, start: i === ia ? sel.a.off : 0, end: i === ifi ? sel.f.off : len, cell: i === ia ? sel.a.cell : null });
    }
    return out;
  }
  function restoreSel() {
    if (!E.lastSel || !byId(E.lastSel.a.bid)) return null;
    setSel(E.lastSel.a, E.lastSel.f);
    return getSel();
  }

  function toggleMark(k, value = true) {
    const sel = getSel() || restoreSel();
    if (!sel) return;
    if (sel.collapsed) { pendMark(sel, k, value); return; }
    const rs = ranges(sel).filter((x) => isText(x.b) || x.cell);
    const all = rs.every(({ b, start, end, cell }) => end <= start || hasMark(cell ? b.rows[cell[0]][cell[1]] : b.inl, start, end, k));
    setMark(k, all ? null : value, sel);
  }
  // With no words selected, a mark is turned on (or off) for the words typed next at the caret, as in any writing
  // app: it holds while the caret stays where typing leaves it.
  function pendMark(sel, k, value) {
    const b = byId(sel.a.bid);
    if (sel.a.cell || !isText(b)) { opts.onToast?.("Select some words first"); return; }
    const off = sel.a.off, same = E.pending && E.pending.bid === b.id && E.pending.off === off;
    const marks = same ? E.pending.marks : {};
    const now = k in marks ? marks[k] != null : off > 0 && hasMark(b.inl, off - 1, off, k);
    E.pending = { bid: b.id, off, marks: { ...marks, [k]: now ? null : value } };
    refocus(sel);
    opts.onPending?.(E.pending);
  }
  // A space typed at the end of bold (italic, underlined, struck) words, where the words after aren't: the style ends
  // there, the space and the words typed next are plain ("Ada Brook" made bold, End, " and Lars"). Cmd+B at the caret
  // first keeps it going (applyPending).
  function endsStyle(b, off) {
    const ks = ["b", "i", "u", "s"].filter((k) => off >= 2 && hasMark(b.inl, off - 2, off - 1, k) && !(off < textOf(b).length && hasMark(b.inl, off, off + 1, k)));
    if (!ks.length) return false;
    for (const k of ks) b.inl = markRuns(b.inl, off - 1, off, k, null);
    E.pending = { bid: b.id, off, marks: Object.fromEntries(ks.map((k) => [k, null])) };
    return true;
  }
  // Typed words take the marks set for them at the caret.
  function applyPending(b, from, to) {
    const p = E.pending;
    if (!p || p.bid !== b.id || p.off !== from || to <= from) return false;
    for (const [k, v] of Object.entries(p.marks)) b.inl = markRuns(b.inl, from, to, k, v);
    p.off = to;
    return true;
  }
  function setMark(k, v, sel = getSel() || restoreSel()) {
    if (k === "link" && v && !safeHref(v)) return;
    if (!sel || sel.collapsed) return;
    remember(true);
    for (const { b, start, end, cell } of ranges(sel)) {
      if (end <= start) continue;
      if (cell) b.rows[cell[0]][cell[1]] = markRuns(b.rows[cell[0]][cell[1]], start, end, k, v);
      else if (isText(b)) b.inl = markRuns(b.inl, start, end, k, v);
      else continue;
      dirty(b); draw(b);
    }
    refocus(sel);
    changed();
  }
  // After a command from a bar or a card, typing goes on in the doc.
  function refocus(sel) {
    if (E.readOnly) return;
    if (document.activeElement !== root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
    if (sel) setSel(sel.a, sel.f);
  }

  // What the selection has: for the text bar.
  function state() {
    const sel = getSel() || (E.lastSel && { a: E.lastSel.a, f: E.lastSel.f, collapsed: false });
    if (!sel) return null;
    const rs = ranges(sel);
    const first = rs[0]?.b;
    const runs = (x) => (x.cell ? x.b.rows[x.cell[0]][x.cell[1]] : x.b.inl);
    const has = (k) => rs.length > 0 && rs.every((x) => (isText(x.b) || x.cell) && (x.end > x.start ? hasMark(runs(x), x.start, x.end, k) : !!marksAt(runs(x) || [], x.start)[k]));
    const m = first && (isText(first) || rs[0].cell) ? marksAt(runs(rs[0]) || [], rs[0].start + (rs[0].end > rs[0].start ? 1 : 0), false) : {};
    return {
      type: first?.type, align: first?.attrs?.align || "left", spacing: first?.attrs?.spacing || 1,
      b: has("b"), i: has("i"), u: has("u"), s: has("s"), code: has("code"), link: m.link || null,
      color: m.color || null, bg: m.bg || null, font: m.font || null, size: m.size || null,
      inTable: !!rs[0]?.cell, inCode: first?.type === "code",
    };
  }

  function selectedBlocks() {
    const sel = getSel() || restoreSel();
    if (!sel) return [];
    const ia = indexOf(sel.a.bid), ifi = indexOf(sel.f.bid);
    return E.blocks.slice(ia, ifi + 1);
  }

  function setType(type, extra = {}) {
    const sel = getSel() || restoreSel();
    remember(true);
    // Over several lines: all of them become the type, unless every one already is it (then they all go back to text).
    let list = selectedBlocks().filter(isText);
    // The caret in one item of a list, another kind of list asked for (⇧⌘7, 8, 9 or the buttons): the whole list at
    // that level changes, as in Google Docs, its deeper items as they were. Taking the list off stays with the item.
    const one = list.length === 1 && list[0];
    if (!extra.force && one && LIST_TYPES.includes(one.type) && LIST_TYPES.includes(type) && one.type !== type) {
      // (the list: the items of its kind at that level, with deeper items of any kind between them)
      const lvl = one.indent || 0, i = indexOf(one.id), inList = (x) => x && LIST_TYPES.includes(x.type) && ((x.indent || 0) > lvl || ((x.indent || 0) === lvl && x.type === one.type));
      let a = i, z = i;
      while (inList(E.blocks[a - 1])) a--;
      while (inList(E.blocks[z + 1])) z++;
      list = E.blocks.slice(a, z + 1).filter((x) => (x.indent || 0) === lvl);
    }
    const off = !extra.force && list.length && list.every((b) => b.type === type);
    for (const b of list) {
      if (off) { if (type !== "p") setBlockType(b, "p"); }
      else if (b.type !== type || extra.force) setBlockType(b, type, extra);
      draw(b);
    }
    numberAll(); applyVisibility();
    refocus(sel);
    changed("shape");
    if (list.length) say(KIND_WORDS[list[0].type]);
  }
  const toggleList = (type) => setType(type);

  function setAttr(k, v) {
    const sel = getSel() || restoreSel();
    remember(true);
    for (const b of selectedBlocks()) {
      // In a table the alignment is the column's.
      if (b.type === "table" && k === "align" && sel?.a.cell) {
        const c0 = Math.min(sel.a.cell[1], sel.f.cell?.[1] ?? sel.a.cell[1]), c1 = Math.max(sel.a.cell[1], sel.f.cell?.[1] ?? sel.a.cell[1]);
        b.aligns = Array.from({ length: b.rows[0].length }, (_, c) => (c >= c0 && c <= c1 ? (v && v !== "left" ? v : "") : b.aligns?.[c] || ""));
        dirty(b); draw(b);
        continue;
      }
      if (!isText(b)) continue;
      b.attrs = { ...(b.attrs || {}) };
      if (v == null || (k === "align" && v === "left") || (k === "spacing" && Number(v) === 1)) delete b.attrs[k]; else b.attrs[k] = v;
      dirty(b); draw(b);
    }
    refocus(sel);
    changed();
  }

  function indent(d) {
    const sel = getSel() || restoreSel();
    remember(true);
    for (const b of selectedBlocks()) {
      if (!isText(b) || /^h[1-6]$/.test(b.type)) continue;
      const i = indexOf(b.id);
      const prev = E.blocks[i - 1];
      let max = prev ? (prev.indent || 0) + 1 : 0;
      // A list item goes in a level only under a list item or a toggle: Markdown has no nested item without one above
      // it, so it would come back flat after a reload. Elsewhere it stays at the level of the toggle it sits in.
      if (LIST_TYPES.includes(b.type) && prev && !LIST_TYPES.includes(prev.type) && prev.type !== "toggle") {
        let k = i - 1, low = Infinity;
        for (; k >= 0; k--) {
          const x = E.blocks[k], xi = x.indent || 0;
          if ((x.type === "toggle" || LIST_TYPES.includes(x.type)) && xi < low) break;
          low = Math.min(low, xi);
          if (!xi) { k = -1; break; }
        }
        max = k >= 0 ? (E.blocks[k].indent || 0) + 1 : 0;
      }
      let next = Math.max(0, Math.min(8, Math.min(max, (b.indent || 0) + d)));
      // Tab never moves a line out, Shift+Tab never in.
      next = d > 0 ? Math.max(next, b.indent || 0) : Math.min(next, b.indent || 0);
      if (next === (b.indent || 0)) continue;
      // Shift+Tab on a list item takes the items under it along, so none is left two levels deeper than the item
      // above it (Markdown has no such list: it came back a level up after a reload).
      if (d < 0 && LIST_TYPES.includes(b.type)) {
        const was = b.indent || 0, sel0 = new Set(selectedBlocks().map((x) => x.id));
        for (let j = i + 1; j < E.blocks.length && (E.blocks[j].indent || 0) > was; j++) {
          const x = E.blocks[j];
          // (Selected lines the loop moves itself are left to it; a picture or code under the item comes along.)
          if (sel0.has(x.id) && isText(x) && !/^h[1-6]$/.test(x.type)) continue;
          x.indent = Math.max(0, (x.indent || 0) - (was - next)); dirty(x); draw(x);
        }
      }
      b.indent = next;
      dirty(b); draw(b);
    }
    numberAll(); applyVisibility();
    if (sel) setSel(sel.a, sel.f);
    changed("shape");
    const b = sel && byId(sel.a.bid);
    if (isText(b) && !/^h/.test(b.type)) say(b.indent ? `Level ${b.indent + 1}` : "Level 1");
  }

  // Put new blocks at the caret: in place of an empty paragraph, or after the caret's block (split at the caret).
  function insertBlocks(list, { caretIn = 0 } = {}) {
    const sel = getSel() || restoreSel();
    if (!E.readOnly && document.activeElement !== root) root.focus({ preventScroll: true });
    withIds(list);
    remember(true);
    const { at } = putIn(list, sel);
    const target = list[Math.min(caretIn, list.length - 1)];
    if (target.type === "table") caret(target.id, 0, [0, 0]);
    else if (isText(target) || target.type === "code") caret(target.id, target.type === "code" ? 0 : textOf(target).length);
    else { const nx = E.blocks[at + list.length]; if (nx) caret(nx.id, 0); }
    changed("shape");
    return list;
  }
  // -> {at: where they went in, right: the rest of a line that was split there}
  function putIn(list, sel) {
    let at, right = null;
    // (the notes stay at the end: what is put in at the end of the doc, or in a note, goes in before them)
    const notesFrom = (k) => { while (k > 0 && E.blocks[k - 1].type === "footnote") k--; return k; };
    if (!sel) { at = notesFrom(E.blocks.length); E.blocks.splice(at, 0, ...list); }
    else {
      const b = byId(sel.a.bid);
      const i = indexOf(b.id);
      if (b.type === "footnote") at = notesFrom(i);
      else if (sel.a.cell) at = i + 1;
      else if (b.type === "p" && !textOf(b).length) { E.blocks.splice(i, 1); at = i; }
      else if (isText(b) && sel.a.off > 0 && sel.a.off < textOf(b).length) {
        right = { type: b.type === "p" || LIST_TYPES.includes(b.type) ? b.type : "p", inl: sliceRuns(b.inl, sel.a.off), indent: b.indent || 0, attrs: {} };
        b.inl = sliceRuns(b.inl, 0, sel.a.off); dirty(b);
        withIds([right]);
        E.blocks.splice(i + 1, 0, right);
        at = i + 1;
      } else if (isText(b) && sel.a.off === 0 && textOf(b).length) at = i;
      else at = i + 1;
      E.blocks.splice(at, 0, ...list);
    }
    // Something to type in after a block without words (at the end, or before another picture, rule or table), so the
    // caret has a line to go to and the next picture dropped goes after this one.
    const last = list[list.length - 1], after = E.blocks[at + list.length];
    if (!isText(last) && last.type !== "code" && (!after || !isText(after) && after.type !== "code")) {
      const p = { type: "p", inl: [], indent: 0, attrs: {} };
      withIds([p]);
      E.blocks.splice(at + list.length, 0, p);
    }
    reconcile();
    return { at, right };
  }
  // A place in the words as it is now (what is on its way goes in there), and whether he is still there: he went on typing,
  // or into another line or another box, while it was on its way.
  function placeNow(at) {
    const i = indexOf(at.bid);
    return { ...at, words: wordsOf(at), text: textOf(byId(at.bid)), above: E.blocks.slice(0, i).map((b) => b.id) };
  }
  const wordsOf = (p) => { const b = byId(p.bid); return b ? JSON.stringify(p.cell ? b.rows?.[p.cell[0]]?.[p.cell[1]] : b.inl) + (isText(b) ? "" : b.type) : null; };
  function leftIt(place) {
    const el = document.activeElement, s = getSel();
    if (el && !root.contains(el) && el.matches?.("input, textarea, [contenteditable]")) return true;
    return wordsOf(place) !== place.words || (!!s && (s.a.bid !== place.bid || s.a.off !== place.off || String(s.a.cell) !== String(place.cell)));
  }
  // New blocks at a place he left: his caret stays in his own words, also when they are what the place's line is split into.
  function insertAt(list, place) {
    const shown = root.contains(document.activeElement) && getSel(), keep = shown || E.lastSel, b = byId(place.bid);
    withIds(list);
    sealTyping(); remember(true);
    let to = b && { ...place };
    // (words typed before it in its line move it along)
    if (b && isText(b) && !place.cell) { const was = place.text, now = textOf(b); if (now.slice(0, place.off) !== was.slice(0, place.off)) to.off = Math.max(0, now.length - was.length + place.off); }
    if (!b) { const up = [...place.above].reverse().map(byId).find(Boolean); to = up ? { bid: up.id, off: isText(up) ? textOf(up).length : 0 } : E.blocks[0] && { bid: E.blocks[0].id, off: 0 }; }
    const { at, right } = putIn(list, to && { a: to });
    const kept = (p) => (!byId(p.bid) ? { bid: (E.blocks[at + list.length] || list.at(-1)).id, off: 0 } : right && p.bid === to.bid && !p.cell && p.off > to.off ? { ...p, bid: right.id, off: p.off - to.off } : p);
    if (keep) { const a = kept(keep.a), f = kept(keep.f); if (shown) setSel(a, f); else E.lastSel = { a, f }; }
    changed("shape");
  }

  // The caret at the end of the doc, as a click on the page under its last line puts it: at the end of the last line of
  // words, or on a new empty line after a table, picture, rule or code that ends it (a reopened doc has none there).
  function toEnd() {
    if (E.readOnly) return;
    if (document.activeElement !== root) root.focus({ preventScroll: true });
    let last = E.blocks[E.blocks.length - 1];
    while (last && E.els.get(last.id)?.classList.contains("hidden")) last = E.blocks[indexOf(last.id) - 1];
    if (last && isText(last) && last.type !== "code") { caret(last.id, textOf(last).length); return; }
    if (opts.suggesting?.()) { const l = E.blocks[E.blocks.length - 1]; if (l) caret(l.id, l.type === "code" ? (l.text || "").length : 0); return; }
    remember(true);
    const p = { type: "p", inl: [], indent: 0, attrs: {} };
    withIds([p]);
    E.blocks.push(p);
    reconcile();
    caret(p.id, 0);
    changed("shape");
  }

  function insertInline(runs) {
    runs = normRuns(runs);
    const sel = getSel() || restoreSel();
    if (!sel) return;
    if (!E.readOnly && document.activeElement !== root) root.focus({ preventScroll: true });
    const b = byId(sel.a.bid);
    remember(true);
    if (sel.a.cell) {
      const [r, c] = sel.a.cell;
      b.rows[r][c] = spliceRuns(b.rows[r][c], sel.a.off, sel.a.off, runs);
      dirty(b); draw(b); caret(b.id, sel.a.off + plainRuns(runs).length, sel.a.cell);
    } else if (isText(b)) {
      b.inl = spliceRuns(b.inl, sel.a.off, sel.a.bid === sel.f.bid ? sel.f.off : sel.a.off, runs);
      dirty(b); draw(b); caret(b.id, sel.a.off + plainRuns(runs).length);
    } else return;
    numberAll();
    reconcile();
    changed();
  }

  // ---------- clipboard

  function fragment(sel) {
    const out = [];
    for (const { b, start, end, cell } of ranges(sel)) {
      if (cell) { out.push({ type: "p", inl: sliceRuns(b.rows[cell[0]][cell[1]], start, end), indent: 0, attrs: {} }); continue; }
      if (isText(b)) out.push({ ...cloneBlock(b), inl: sliceRuns(b.inl, start, end), raw: null });
      else if (b.type === "code") out.push({ ...cloneBlock(b), text: (b.text || "").slice(start, end), raw: null });
      else out.push({ ...cloneBlock(b), raw: null });
    }
    const base = Math.min(...out.map((b) => b.indent || 0));
    for (const b of out) b.indent = (b.indent || 0) - base;
    return out;
  }

  // The selection as Markdown, as a copy gives it (for Ask agent).
  function selMarkdown(sel = getSel()) {
    if (!sel || sel.collapsed) return "";
    const s = trimSel(sel)?.sel || sel, frag = withoutPending(fragment(s));
    if (!frag.length) return "";
    const single = frag.length === 1 && (frag[0].type === "p" || (s.a.bid === s.f.bid && isText(frag[0])));
    return (single ? serializeInline(frag[0].inl || []) : serializeDoc(frag)).trim();
  }

  root.addEventListener("copy", (e) => onCopy(e, false));
  root.addEventListener("cut", (e) => onCopy(e, true));
  function onCopy(e, cut) {
    const sel = getSel();
    if (!sel || sel.collapsed) return;
    // Cutting while suggesting copies only: taking words out is a suggestion made with Delete.
    if (cut && opts.suggesting?.()) { cut = false; opts.onToast?.("Copied. Press Delete to suggest taking it out."); }
    const tr = trimSel(sel);
    // A triple-clicked line copies as that line, without an empty start of the line after it.
    let frag = fragment(tr?.sel || sel);
    // A placeholder stays behind; on its own it copies as it is written.
    const rest = withoutPending(frag);
    if (rest.length < frag.length) frag = rest.some((b) => !isText(b) || textOf(b).length) ? rest : frag.filter((b) => b.type === "pending");
    const single = frag.length === 1 && frag[0].type === "p" || (frag.length === 1 && (tr?.sel || sel).a.bid === (tr?.sel || sel).f.bid && isText(frag[0]));
    const md = single ? serializeInline(frag[0].inl || []) : serializeDoc(frag).trimEnd();
    e.clipboardData.setData("text/plain", md);
    const html = docHtml(frag, { assetUrl, art: { as: "words" } });
    if (html) e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("application/x-oa-doc", serializeDoc(frag));
    e.preventDefault();
    if (cut && !E.readOnly) {
      remember(true);
      // Cutting whole lines takes the lines out, as Backspace does.
      if (tr?.whole) { E.blocks.splice(tr.ia, tr.n); reconcile(); caret(sel.f.bid, 0); changed("shape"); }
      else { deleteSelection(tr?.sel || sel); changed(); }
    }
  }

  // ⌘⇧V (and Word's ⌘⌥⇧V): paste without the look, the words exactly as written (no Markdown read into them).
  let bareAt = 0;
  root.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key || "").toLowerCase() === "v") bareAt = Date.now(); }, true);
  root.addEventListener("paste", (e) => {
    if (E.readOnly) return;
    e.preventDefault();
    const bare = Date.now() - bareAt < 1500;
    bareAt = 0;
    const cd = e.clipboardData;
    const sel = getSel();
    if (!sel) return;
    if (opts.suggesting?.()) {
      // Words on one line (no Markdown read into them) become a suggestion, as typed ones do; more than that says so.
      const words = cd.getData("text/plain").replace(/\r?\n$/, "");
      if (words && !/[\r\n]/.test(words) && opts.onSuggestInput) { opts.onSuggestInput({ inputType: "insertFromPaste", data: words, preventDefault() {} }, suggestSel({ inputType: "insertFromPaste" }, sel), api); return; }
      opts.onToast?.("Switch to Editing to paste more than a line"); return;
    }
    const files = [...(cd.files || [])].filter(isMedia);
    if (files.length && opts.uploadFile && !wordsBeside(cd)) { insertMediaAll(files); return; }
    const b = byId(sel.a.bid);
    const plain = cd.getData("text/plain");
    // A web address alone into a table's cell: a link there too (over words picked in the cell, it links them).
    const url0 = plain.trim();
    if (sel.a.cell && /^https?:\/\/[^\s<>"]+$/i.test(url0) && sel.a.bid === sel.f.bid && String(sel.a.cell) === String(sel.f.cell)) {
      if (!sel.collapsed) { setMark("link", url0, sel); setSel(sel.f); } else insertInline([{ text: url0, link: url0 }]);
      return;
    }
    // A grid (cells copied from a sheet or a table, or a web page's table) into a table's cell: a cell each, from that
    // cell on, with rows and columns put in where it runs past the table, as one Undo step.
    if (sel.a.cell && b.type === "table") {
      const grid = gridOf(cd.getData("text/html"), plain);
      if (grid) { pasteGrid(b, sel, grid); return; }
    }
    if (sel.a.cell || b.type === "code") {
      remember(true);
      if (!sel.collapsed) deleteSelection(trimSel(sel)?.sel || sel);
      insertTextAt(getSel() || sel, sel.a.cell ? plain.replace(/\n+/g, " ") : plain);
      changed();
      return;
    }
    // A web address: over selected words it links them; on its own it goes in as a link.
    const url = plain.trim();
    if (/^https?:\/\/[^\s<>"]+$/i.test(url) && isText(b) && sel.a.bid === sel.f.bid && !cd.getData("application/x-oa-doc")) {
      if (!sel.collapsed) { setMark("link", url, sel); setSel(sel.f); }
      else insertInline([{ text: url, link: url }]);
      return;
    }
    let md = bare ? plainBlocks(plain) : cd.getData("application/x-oa-doc"), away = 0;
    const html = md ? "" : cd.getData("text/html") || "", text = md || html || plain;
    const go = (sel) => {
      if (!md && html && !/^\s*$/.test(html)) {
        md = htmlToMarkdown(html);
        // Pictures on a web page (or in Google Docs) are addresses elsewhere, not fetched: said, not dropped unseen.
        // (Word's are files on its own computer. The picture beside an equation is the equation.)
        away = (html.match(/<img\b(?![^>]*\bmwe-math)[^>]*\bsrc\s*=\s*["']?(https?:|\/\/|file:|data:image)/gi) || []).length;
      }
      // Plain text that isn't Markdown goes in as it is written, a paragraph a line (2*3*4 keeps its asterisks).
      if (!md) md = looksLikeMarkdown(plain) ? plain : plainBlocks(plain);
      if (!md?.length) return;
      const b = byId(sel.a.bid);
      if (!b) return;
      // Words that start with a space, pasted right after a word, keep one there ("Fresh rye" + " and spelt")
      const lead = /^[ \t]/.test(plain) && isText(b) && sel.collapsed && sel.a.off > 0 && /\S/.test(textOf(b).slice(sel.a.off - 1, sel.a.off));
      pasteMarkdown(md, sel, { lead });
      if (away) opts.onToast?.(`${away === 1 ? "A picture" : `${away} pictures`} on what you copied didn't come along: right-click ${away === 1 ? "it" : "one"}, Copy Image, and paste it here`);
    };
    // A long page (a whole article, a report with tables) takes seconds: a line says so first, and is drawn before
    // the work holds the page.
    if (text.length < 300000) return go(sel);
    opts.onToast?.("Bringing in a long page: a few seconds");
    const later = typeof requestAnimationFrame === "function" ? (f) => requestAnimationFrame(() => setTimeout(f, 0)) : (f) => setTimeout(f, 0);
    later(() => go(getSel() || sel));
  });

  function pasteGrid(b, sel, grid) {
    const r0 = Math.min(sel.a.cell[0], sel.f.cell?.[0] ?? sel.a.cell[0]), c0 = Math.min(sel.a.cell[1], sel.f.cell?.[1] ?? sel.a.cell[1]);
    const w = Math.max(...grid.map((r) => r.length));
    updateBlock(b.id, () => {
      while (b.rows[0].length < c0 + w) { for (const row of b.rows) row.push([]); b.aligns?.push(""); }
      while (b.rows.length < r0 + grid.length) b.rows.push(b.rows[0].map(() => []));
      grid.forEach((row, i) => row.forEach((runs, k) => { b.rows[r0 + i][c0 + k] = runs.map((x) => ({ ...x })); }));
    });
    const r = r0 + grid.length - 1, c = c0 + grid[grid.length - 1].length - 1;
    caret(b.id, plainRuns(b.rows[r][c]).length, [r, c]);
    say(`${grid.length * w} cells pasted`);
  }

  // md: Markdown, or the blocks themselves.
  function pasteMarkdown(md, sel = getSel(), { lead = false } = {}) {
    remember(true);
    // Over a picked chart or diagram: below it, so a paste doesn't take it away.
    const onArt = isArt(byId(sel.a.bid)) && (sel.a.bid === sel.f.bid || (sel.f.off === 0 && !sel.f.cell && indexOf(sel.f.bid) === indexOf(sel.a.bid) + 1));
    if (!sel.collapsed && !onArt) { deleteSelection(trimSel(sel)?.sel || sel); sel = getSel(); }
    // Each block keeps its Markdown as it was written unless the paste changes it, so a README pasted in comes out
    // of the doc line for line as it went in (bullets, emphasis, a table's rule row), not rewritten in our style.
    const list = Array.isArray(md) ? md.map((b) => ({ ...b })) : freshArt(parseDoc(md), E.blocks);
    if (!list.length) return;
    const b = byId(sel.a.bid);
    if (lead && list[0].type === "p" && !/^\s/.test(list[0].inl?.[0]?.text ?? "")) list[0].inl = [{ text: " " }, ...(list[0].inl || [])];
    if (list.length === 1 && list[0].type === "p" && isText(b)) {
      insertInline(list[0].inl);
      return;
    }
    // Several blocks: the first joins the words before the caret when it is a paragraph, the rest follow.
    const i = indexOf(b.id);
    if (isText(b)) {
      const tail = sliceRuns(b.inl, sel.a.off);
      b.inl = sliceRuns(b.inl, 0, sel.a.off); dirty(b);
      let k = 0;
      if (list[0].type === "p" && textOf(b).length) { b.inl = concatRuns(b.inl, list[0].inl); k = 1; }
      const rest = list.slice(k);
      const lastB = rest[rest.length - 1] || b;
      const caretAt = isText(lastB) ? textOf(lastB).length : 0;
      let after = null;          // where typing goes on after a paste that ends in a code block, a table, a picture
      if (tail.length) {
        if (isText(lastB)) { lastB.inl = concatRuns(lastB.inl, tail); dirty(lastB); }
        else rest.push(after = { type: "p", inl: tail, indent: 0, attrs: {} });
      }
      const empty = !textOf(b).length && b.type === "p";
      withIds(rest);
      E.blocks.splice(empty ? i : i + 1, empty ? 1 : 0, ...rest);
      if (empty && !rest.length) E.blocks.splice(i, 0, b);
      reconcile();
      if (isText(lastB) && byId(lastB.id)) caret(lastB.id, caretAt);
      else if (rest.length) {
        // After the pasted blocks: the words that were after the caret, the next block, or a new empty paragraph.
        if (!after) after = E.blocks[indexOf(lastB.id) + 1];
        if (!after) { after = { type: "p", inl: [], indent: 0, attrs: {} }; withIds([after]); E.blocks.splice(indexOf(lastB.id) + 1, 0, after); reconcile(); }
        caret(after.id, 0);
      }
    } else {
      withIds(list);
      E.blocks.splice(i + 1, 0, ...list);
      reconcile();
    }
    changed("shape");
  }

  async function insertMedia(file) { return insertMediaAll([file]); }
  // Several files upload side by side but go in in the order they were picked, at the place they were dropped or
  // pasted, also when he has gone on writing meanwhile: then his caret stays with his words.
  async function insertMediaAll(files) {
    if (!opts.uploadFile || !files.length) return;
    const at = getSel() || restoreSel(), place = at && placeNow(at.a), done = opts.adding?.(files);
    const ups = files.map((f) => opts.uploadFile(f).then((src) => ({ f, src }), (err) => ({ f, err })));
    Promise.all(ups).then(() => done?.());
    let lastId = null, left = false;
    for (const p of ups) {
      const { f, src, err } = await p;
      while (E.composing) await new Promise((r) => setTimeout(r, 100));      // (letters being composed are let be)
      if (held("add pictures")) return;          // switched to Suggesting while it uploaded
      if (err) { opts.onToast?.(`Couldn't add it: ${err.message}`, true); continue; }
      const blk = { type: "image", src, alt: f.type.startsWith("video/") ? "video" : f.name.replace(/\.[^.]+$/, ""), video: f.type.startsWith("video/") };
      if (lastId && byId(lastId)) {
        // The rest go right after the one before, wherever the caret has gone since.
        withIds([blk]); sealTyping(); remember(true);
        E.blocks.splice(indexOf(lastId) + 1, 0, blk);
        reconcile(); changed("shape");
      } else if (place && (left = leftIt(place))) insertAt([blk], place);
      else insertBlocks([blk]);
      lastId = blk.id;
    }
    // The last picture in is picked: what is typed next goes on a line of its own under it (doc-art-panel.js), not
    // into the paragraph after it.
    const last = lastId && byId(lastId);
    if (last && !left && !last.video && !E.readOnly) setSel({ bid: lastId, off: 0 });
  }

  // Another file in a picture's place: the same size and place, and the comments on it stay on it. A description that
  // was only the old file's name becomes the new one's.
  async function replaceMedia(id, file) {
    if (!opts.uploadFile || !file || !byId(id)) return;
    if (!/^image\//.test(file.type)) { opts.onToast?.("Only a picture can go in a picture's place"); return; }
    let src;
    try { src = await opts.uploadFile(file); } catch (err) { opts.onToast?.(`Couldn't add it: ${err.message}`, true); return; }
    const b = byId(id);
    if (!b || held("replace the picture")) return;
    const slug = (s) => String(s || "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40);
    const oldName = String(b.src || "").replace(/^.*\//, "").replace(/^[0-9a-z]+-/, "").replace(/\.[^.]+$/, "");
    updateBlock(id, (x) => { x.src = src; if (!x.alt || slug(x.alt) === oldName) x.alt = file.name.replace(/\.[^.]+$/, ""); });
    setSel({ bid: id, off: 0 });
  }

  // A footnote's number at the foot of the doc: back to where it is first cited, the caret right after the mark.
  root.addEventListener("click", (e) => {
    const mk = e.target.closest?.('.blk[data-type="footnote"] > .mk.fn');
    if (!mk || mk.classList.contains("uncited")) return;
    const fid = byId(mk.closest(".blk").dataset.bid)?.fid, n = E.fnNum?.get(fid);
    const ref = n && [...root.querySelectorAll("sup.fnref")].find((x) => x.textContent.replace(/^Footnote\s*/, "").trim() === n);
    if (!ref) return;
    e.preventDefault();
    ref.scrollIntoView?.({ block: "center", behavior: matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth" });
    if (!E.readOnly) root.focus({ preventScroll: true });
    // In a line: the caret right after the mark (in a table's cell the line is shown, and the mark lit).
    const b = E.blocks.find((x) => (x.inl || []).some((r) => r.atom === "fn" && r.id === fid));
    if (b) { let off = 0; for (const r of b.inl) { off += r.atom ? 1 : r.text.length; if (r.atom === "fn" && r.id === fid) break; } caret(b.id, off); }
    ref.classList.add("flash"); setTimeout(() => ref.classList.remove("flash"), 1200);
  });

  // Where a file dropped at (x, y) goes: between lines, never into the middle of one (a word cut in two). Before the
  // line under the pointer when it is in that line's top half, else after it; an empty line is taken. As a caret
  // insertBlocks reads that way: at the start of a line's words, at their end, or on a block without words (after it).
  function dropSpot(x, y) {
    const els = [...root.querySelectorAll(":scope > .blk:not(.hidden)")];
    let best = null, gap = Infinity;
    for (const el of els) {
      const r = el.getBoundingClientRect(), d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < gap) { gap = d; best = { el, r }; }
      if (!d) break;
    }
    const b = best && byId(best.el.dataset.bid);
    if (!b) return null;
    const before = y < best.r.top + best.r.height / 2, i = indexOf(b.id);
    const len = (x) => (x.type === "code" ? (x.text || "").length : textOf(x).length);
    if (isText(b)) return { bid: b.id, off: before && len(b) ? 0 : len(b) };
    // Before a picture, a table or a rule: at the end of the line above it (the top of the doc: after it).
    const up = before && E.blocks[i - 1];
    return up && isText(up) ? { bid: up.id, off: len(up) } : { bid: b.id, off: 0 };
  }

  root.addEventListener("drop", (e) => {
    const all = [...(e.dataTransfer?.files || [])], files = all.filter(isMedia);
    if (!all.length) { droppedLink(e); return; }
    e.preventDefault();          // (Any other file too: the browser would leave the doc to open it.)
    if (opts.onDropFiles) { opts.onDropFiles(all, e.clientX, e.clientY); return; }
    if (E.readOnly) return;
    if (!files.length) { opts.onToast?.("Only pictures and videos can be added to a doc"); return; }
    if (opts.suggesting?.()) { opts.onToast?.("Switch to Editing to add pictures"); return; }
    const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY) || document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (pos) { const r = document.createRange(); r.setStart(pos.offsetNode || pos.startContainer, pos.offset ?? pos.startOffset); getSelection().removeAllRanges(); getSelection().addRange(r); }
    insertMediaAll(files);
  });

  // ---------- words dragged within the doc

  let drag = null;          // what is being dragged from here: {sel, lines (whole lines), md, runs (words in one line), move}
  root.addEventListener("dragstart", (e) => {
    drag = null;
    if (E.readOnly || opts.suggesting?.() || e.target?.closest?.("[data-atom], .blk.picked, .drag-handle")) return;
    const s = getSel();
    if (!s || s.collapsed) return;
    const tr = trimSel(s), sel = tr?.sel || s, frag = withoutPending(fragment(sel));
    if (!frag.length) return;
    const one = sel.a.bid === sel.f.bid && String(sel.a.cell || "") === String(sel.f.cell || "") && (!!sel.a.cell || isText(byId(sel.a.bid)));
    // Whole lines (from the start of the first to the end of the last, or a triple-click): moved as lines.
    const lenOf = (b) => (b?.type === "code" ? (b.text || "").length : isText(b) ? textOf(b).length : -1);
    const ia = indexOf(sel.a.bid), ifi = indexOf(sel.f.bid);
    const lines = tr?.whole ? { n: tr.n } : !sel.a.cell && !sel.f.cell && ifi > ia && sel.a.off === 0 && sel.f.off === lenOf(byId(sel.f.bid)) ? { n: ifi - ia + 1 } : null;
    drag = { sel, lines, md: serializeDoc(frag), runs: one ? (sel.a.cell ? null : frag[0].inl) : null, move: false };
    if (one && sel.a.cell) drag.runs = sliceRuns(byId(sel.a.bid).rows[sel.a.cell[0]][sel.a.cell[1]], sel.a.off, sel.f.off);
    try { e.dataTransfer.setData("application/x-oa-doc", drag.md); } catch {}
  });
  root.addEventListener("dragend", () => setTimeout(() => { drag = null; }, 0));
  const before = (p, q) => { const i = indexOf(p.bid), j = indexOf(q.bid), c = (p.cell?.[0] - q.cell?.[0]) || (p.cell?.[1] - q.cell?.[1]) || 0; return i !== j ? i < j : c ? c < 0 : p.off <= q.off; };
  // Whether the words dragged still stand where they were picked up: somebody else's change can come in on the way.
  const asPicked = (d) => { const at = (p) => { const b = byId(p.bid); return !!b && (!p.cell || !!b.rows?.[p.cell[0]]?.[p.cell[1]]); }; return at(d.sel.a) && at(d.sel.f) && serializeDoc(withoutPending(fragment(d.sel))) === d.md; };
  function dropWords(e) {
    const r = e.getTargetRanges?.()[0], to = r && pointOf(r.startContainer, r.startOffset);
    const d = drag;
    drag = null;
    if (!to) return;
    if (d?.move && !asPicked(d)) { opts.onToast?.("The doc changed while you dragged. Drag the words again"); return; }
    // Only where words can stand: on a picture or a line across the page they would go in the place of it, or nowhere.
    const lands = !!to.cell || isText(byId(to.bid)) || byId(to.bid)?.type === "code";
    if (!lands && !(d?.move && d.lines)) { opts.onToast?.("Let go on a line with words"); return; }
    if (d?.move) {
      const s = d.sel, sameBox = (p) => p.bid === s.a.bid && String(p.cell || "") === String(s.a.cell || "");
      // Let go inside the words dragged: nothing moves.
      if (!before(to, s.a) && before(to, s.f) && !(to.bid === s.f.bid && to.off === s.f.off)) return;
      if (d.runs) {
        // Whole words moved take their space along and get one where they land, as Word's smart cut and paste does.
        const boxText = (p) => { const b = byId(p.bid); return p.cell ? plainRuns(b.rows[p.cell[0]][p.cell[1]]) : textOf(b); };
        const word = /[\p{L}\p{N}]/u, text = plainRuns(d.runs), T = boxText(s.a);
        const whole = word.test(text[0] || "") && word.test(text.at(-1) || "") && !word.test(T[s.a.off - 1] || "") && !word.test(T[s.f.off] || "");
        const from = whole && T[s.a.off - 1] === " " && (T[s.f.off] == null || /[\s.,;:!?)]/.test(T[s.f.off])) ? s.a.off - 1 : s.a.off;
        const upto = whole && from === s.a.off && !T[s.a.off - 1] && T[s.f.off] === " " ? s.f.off + 1 : s.f.off;
        if (sameBox(to) && to.off >= from && to.off <= upto) return;
        const len = upto - from;
        const at = sameBox(to) && to.off >= upto ? { ...to, off: to.off - len } : to;
        remember(true);
        deleteSelection({ ...s, a: { ...s.a, off: from }, f: { ...s.f, off: upto } });
        const U = boxText(at), lead = whole && word.test(U[at.off - 1] || "") ? " " : "", tail = whole && word.test(U[at.off] || "") ? " " : "";
        const runs = [...(lead ? [{ text: lead }] : []), ...d.runs, ...(tail ? [{ text: tail }] : [])];
        insertTextAt({ a: at, f: at, collapsed: true }, byId(at.bid).type === "code" ? readText(runs) : plainRuns(runs), runs);
        const w0 = { ...at, off: at.off + lead.length };
        setSel(w0, { ...w0, off: w0.off + text.length });
        changed();
        return;
      }
      // Lines dragged: let go outside them (inside, the place is gone once they are taken out).
      const i = indexOf(to.bid);
      if (i >= indexOf(s.a.bid) && i <= indexOf(s.f.bid)) { opts.onToast?.("Let go outside the lines you drag to move them"); return; }
      // Whole lines: moved as lines, above the line let go at its start, else below it (as Word does), one Undo.
      if (d.lines) {
        remember(true);
        const ia = indexOf(s.a.bid), moved = E.blocks.splice(ia, d.lines.n);
        const k = indexOf(to.bid) + (to.off === 0 ? 0 : 1);
        E.blocks.splice(k, 0, ...moved);
        reconcile();
        const last = moved[moved.length - 1];
        setSel({ bid: moved[0].id, off: 0 }, { bid: last.id, off: last.type === "code" ? (last.text || "").length : isText(last) ? textOf(last).length : 0 });
        changed("shape");
        return;
      }
      // (part of a table: a copy of it has the whole table, and taking it out leaves the cells)
      if (s.a.cell || s.f.cell || [s.a, s.f].some((p) => byId(p.bid).rows)) { opts.onToast?.("Cut and paste to move a part of a table"); return; }
      // Put in first, then taken out, so the two are one Undo (the paste opens the step, the take-out joins it).
      pasteMarkdown(d.md, { a: to, f: to, collapsed: true });
      const there = getSel();
      deleteSelection(s);
      if (there && byId(there.a.bid)) setSel(there.a, there.f && byId(there.f.bid) ? there.f : there.a);
      changed("shape");
      return;
    }
    // A copy (Option held), or words from another page or app: put in where let go, as pasted.
    const md = e.dataTransfer?.getData("application/x-oa-doc") || plainBlocks(e.dataTransfer?.getData("text/plain") || "");
    if (!md) return;
    setSel(to);
    pasteMarkdown(md, { a: to, f: to, collapsed: true });
    changed("shape");
  }

  // A link dragged in from another page: a link where it was let go, as one pasted (the browser would open it).
  function droppedLink(e) {
    const url = outsideLink(e) ? linkOf(e) : "";
    if (!url || E.readOnly) return;
    e.preventDefault();
    if (held("add a link")) return;
    const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY) || document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (pos) { const r = document.createRange(); r.setStart(pos.offsetNode || pos.startContainer, pos.offset ?? pos.startOffset); getSelection().removeAllRanges(); getSelection().addRange(r); }
    insertInline([{ text: url, link: url }]);
  }

  // ---------- moving blocks (the drag handle)

  // Where what hangs under block i ends. lvl: a heading's section, folded or not, up to the next heading at that level or above.
  function span(i, lvl = null) {
    const b = E.blocks[i];
    let j = i + 1;
    if (b.type === "toggle" || LIST_TYPES.includes(b.type)) while (j < E.blocks.length && (E.blocks[j].indent || 0) > (b.indent || 0)) j++;
    if (/^h[1-6]$/.test(b.type) && (lvl != null || E.folded.has(b.id))) {
      lvl ??= Number(b.type[1]);
      while (j < E.blocks.length && !(/^h[1-6]$/.test(E.blocks[j].type) && Number(E.blocks[j].type[1]) <= lvl)) j++;
    }
    return j;
  }
  function moveBlock(id, toIndex, section = false) {
    const i = indexOf(id);
    if (i < 0) return;
    const j = section ? span(i, Number(E.blocks[i].type[1])) : span(i);
    if (toIndex > i && toIndex <= j) return;
    remember(true);
    const moved = E.blocks.splice(i, j - i);
    const to = toIndex > i ? toIndex - moved.length : toIndex;
    const base = moved[0].indent || 0;
    const prev = E.blocks[to - 1];
    const ind = prev && (LIST_TYPES.includes(moved[0].type) || moved[0].type === "toggle") && (LIST_TYPES.includes(prev.type) || prev.type === "toggle") ? Math.min(base, (prev.indent || 0) + 1) : 0;
    for (const m of moved) { m.indent = Math.max(0, (m.indent || 0) - base + ind); dirty(m); }
    E.blocks.splice(to, 0, ...moved);
    reconcile();
    changed("shape");
  }
  // A block (with what hangs under it: a list item's own items, a folded heading's section) one place up or down, past
  // the next one with what hangs under that; in a table, its row. The caret goes along.
  function moveBy(id, dir, cell = null) {
    const i = indexOf(id), b = E.blocks[i];
    if (i < 0) return false;
    const sel = getSel(), off = sel && sel.a.bid === id ? sel.a.off : 0;
    if (b.type === "table" && cell) {
      const [r, c] = cell, to = r + dir, top = b.header === false ? 0 : 1;
      if (r < top || to < top || to >= b.rows.length) return false;          // (a header row stays on top; with the header off, any row moves)
      updateBlock(id, () => { const [row] = b.rows.splice(r, 1); b.rows.splice(to, 0, row); });
      caret(id, off, [to, c]);
      return true;
    }
    const seen = (k) => !E.els.get(E.blocks[k]?.id)?.classList.contains("hidden");
    // A heading takes its section along, past the section next to it, as Word's navigation pane and an agent's move_section
    // do (alone, it went into the words of the section above and left its own words behind under another heading).
    const lvl = /^h[1-6]$/.test(b.type) ? Number(b.type[1]) : null, head = (k) => /^h[1-6]$/.test(E.blocks[k]?.type) && Number(E.blocks[k].type[1]) <= lvl;
    if (lvl != null) {
      let to;
      if (dir < 0) { to = i - 1; while (to > 0 && !head(to)) to--; if (to < 0) return false; }
      else { const n = span(i, lvl); if (n >= E.blocks.length) return false; to = span(n, lvl); }
      moveBlock(id, to, true);
      caret(id, Math.min(off, textOf(b).length));
      E.els.get(id)?.scrollIntoView({ block: "nearest" });
      say(`Section moved ${dir < 0 ? "up" : "down"}`);
      return true;
    }
    if (dir < 0) {
      let p = i - 1;
      while (p >= 0 && !seen(p)) p--;
      while (p > 0 && (E.blocks[p].indent || 0) > (b.indent || 0) && (LIST_TYPES.includes(E.blocks[p - 1].type) || E.blocks[p - 1].type === "toggle")) p--;
      if (p < 0) return false;
      moveBlock(id, p);
    } else {
      const n = span(i);
      if (n >= E.blocks.length) return false;
      moveBlock(id, span(n));
    }
    if (isText(b) || b.type === "code") caret(id, Math.min(off, b.type === "code" ? (b.text || "").length : textOf(b).length));
    E.els.get(id)?.scrollIntoView({ block: "nearest" });
    return true;
  }
  // Blocks put in at an index, or over the block with id over (a part of an older version put back): one Undo step, the
  // caret at its end. Returns the first one's id.
  function putBlocks(list, { at = E.blocks.length, over = null } = {}) {
    if (!list.length) return null;
    sealTyping();
    remember(true);
    withIds(list);
    const i = over ? indexOf(over) : -1;
    if (over && i < 0) return null;
    if (i >= 0) E.blocks.splice(i, 1, ...list); else E.blocks.splice(Math.max(0, Math.min(at, E.blocks.length)), 0, ...list);
    reconcile();
    const last = list[list.length - 1];
    caret(last.id, isText(last) ? textOf(last).length : last.type === "code" ? (last.text || "").length : 0);
    changed("shape");
    return list[0].id;
  }
  function removeBlock(id) {
    const i = indexOf(id);
    if (i < 0) return;
    remember(true);
    E.blocks.splice(i, 1);
    if (!E.blocks.length) E.blocks.push(withIds([{ type: "p", inl: [], indent: 0, attrs: {} }])[0]);
    reconcile();
    const nx = E.blocks[Math.min(i, E.blocks.length - 1)];
    if (nx) caret(nx.id, 0);
    changed("shape");
  }
  function updateBlock(id, fn) {
    const b = byId(id);
    if (!b) return;
    remember(true);
    fn(b);
    dirty(b);
    draw(b);
    numberAll();
    changed("shape");
  }

  // A row or a column more or fewer: from a table's menu, its + buttons, Tab in the last cell and the key that does the last one
  // again (E.lastTable). cell: the one it is done beside; none: at the end. The caret ends in the new row or column, or in
  // what took the place of the one that went, so the next press has a place too.
  function tableAct(id, act, cell = null) {
    const b = byId(id);
    if (b?.type !== "table") return;
    const row = act.startsWith("row"), add = act.endsWith("Add"), size = () => (row ? b.rows.length : b.rows[0].length), noun = row ? "row" : "column";
    if (!add && size() < 2) { opts.onToast?.(`A table keeps one ${noun}`); return; }
    const [r, c] = cell || [b.rows.length - 1, b.rows[0].length - 1];
    // (a row put in after a total row goes above it; a total row taken out is no total row any more)
    const at = row && add && b.total && b.rows.length > 1 && r >= b.rows.length - 1 ? b.rows.length - 1 : (row ? r : c) + (add ? 1 : 0);
    updateBlock(id, () => {
      if (row && !add && b.total && r === b.rows.length - 1) b.total = false;
      if (row) b.rows.splice(at, add ? 0 : 1, ...(add ? [b.rows[0].map(() => [])] : []));
      else for (const list of [...b.rows, ...(b.aligns ? [b.aligns] : [])]) list.splice(at, add ? 0 : 1, ...(add ? [list === b.aligns ? "" : []] : []));
    });
    E.lastTable = act;
    const to = Math.min(at, size() - 1);
    // A new row is written from its first cell, as in Word (the next item of minutes starts with its name).
    caret(id, 0, row ? [to, add ? 0 : c] : [r, to]);
    say(`${row ? "Row" : "Column"} ${add ? "added" : "deleted"}, ${size()} ${noun}${size() === 1 ? "" : "s"}`);
  }

  // ---------- loading and replacing

  function setBlocks(blocks, { keepHistory = false, history = null } = {}) {
    clearTimeout(histTimer);
    E.blocks = withIds(blocks.length ? blocks : [{ type: "p", inl: [], indent: 0, attrs: {} }]);
    if (!keepHistory) E.hist = history || createHistory();
    if (history) history.absorb(snapshot(), snapshot()); else E.hist.settle(snapshot());
    reconcile();
    E.fnCited = citedNow();
  }
  // Another tab is about to be shown: this one's words and its Undo, to put back with setBlocks(blocks, {history}).
  function leave() {
    clearTimeout(histTimer);
    E.hist.leave(snapshot());
    return { blocks: E.blocks, history: E.hist };
  }

  // Blocks merged in from elsewhere (an agent's edit): the caret stays where it was, by the same words, and Undo leaves
  // them alone. own: the person did it, somewhere else on the page (a suggestion accepted, a version restored), so it
  // is a step Undo takes back.
  function replaceKeepingCaret(blocks, opts2 = {}) {
    // The view stays too: the caret's line, else the line at the top of the screen, where it was on the screen. (Words
    // that grow or shrink above it, a list turned into a table, would move what the person reads.)
    const hold = viewAnchor();
    try { replaceKeeping(blocks, opts2); } finally { if (hold) holdView(hold); }
  }
  function scroller() {
    for (let el = root.parentElement; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return document.scrollingElement;
  }
  function viewAnchor() {
    const sc = scroller(), box = sc === document.scrollingElement ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
    const seen = (el) => { const r = el.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; };
    const out = [];
    const s = getSelection(), cb = s.rangeCount && root.contains(s.anchorNode) ? (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)?.closest(".blk") : null;
    if (cb && seen(cb)) out.push(cb.dataset.bid);
    for (const el of root.querySelectorAll(":scope > .blk")) { if (out.length > 6) break; if (el.getBoundingClientRect().bottom > box.top && seen(el)) out.push(el.dataset.bid); }
    const ids = [...new Set(out.filter(Boolean))];
    return ids.length ? { sc, at: ids.map((id) => [id, E.els.get(id)?.getBoundingClientRect().top]) } : null;
  }
  function holdView({ sc, at }) {
    for (const [id, top] of at) {
      const el = E.els.get(id);
      if (top == null || !el?.isConnected) continue;
      const d = el.getBoundingClientRect().top - top;
      if (Math.abs(d) > 1) sc.scrollTop += d;
      return;
    }
  }
  // The words right before the caret, gone from its line to one near it (a paragraph made into a list, cut in two): the
  // caret goes after them there. Matched without case, as an edit may put a capital on them. While its line is still
  // there (by its id), only to a line made by this change: a line that was there already and ends the same way ("Milk
  // from the market" under "Bread from the market") is someone else's line, and what he types stays in his.
  function movedWords(from, off, b, gone = false, had = null) {
    const low = (t) => String(t || "").toLowerCase(), to = low(plainOf(b));
    for (const n of [24, 12]) {
      const ctx = low(from.slice(Math.max(0, off - n), off));
      if (ctx.trim().length < 6 || (!gone && to.includes(ctx))) return null;
      const i = indexOf(b.id);
      for (let k = Math.max(0, i - 8); k < Math.min(E.blocks.length, i + 9); k++) {
        const x = E.blocks[k];
        if ((k === i && !gone) || !(isText(x) || x.type === "code")) continue;
        // (his line cut in two: the new half is beside it, new blocks only between, and its words came out of his line)
        if (!gone && had && (had.has(x.id) || !E.blocks.slice(Math.min(i, k) + 1, Math.max(i, k)).every((y) => !had.has(y.id)) || !low(from).includes(low(plainOf(x)).trim().slice(0, 20)))) continue;
        const at = low(plainOf(x)).indexOf(ctx);
        if (at >= 0) return { bid: x.id, off: at + ctx.length };
      }
    }
    return null;
  }
  function replaceKeeping(blocks, { own = false } = {}) {
    const hadFocus = root.contains(document.activeElement) || document.activeElement === root, shown = hadFocus && getSel();
    const sel = shown || E.lastSel;          // (out of the doc, the place to go back to)
    const was = snapshot(), order = E.blocks.map((b) => b.id), had = new Set(order);
    if (own) { clearTimeout(histTimer); E.hist.settle(was); E.hist.begin(snapshot, sel); }
    const cellText = (b, c) => { const runs = b?.rows?.[c[0]]?.[c[1]]; return runs ? plainRuns(runs) : null; };
    const text = (b, p) => (p.cell ? cellText(b, p.cell) : plainOf(b));
    const before = new Map([sel?.a, sel?.f].filter(Boolean).map((p) => [p.bid + (p.cell || ""), text(was.blocks.find((b) => b.id === p.bid), p) || ""]));
    const rowsWere = sel?.a.cell && was.blocks.find((b) => b.id === sel.a.bid)?.rows;
    E.blocks = withIds(blocks.length ? blocks : [{ type: "p", inl: [], indent: 0, attrs: {} }]);
    reconcile();
    E.fnCited = citedNow();
    if (own) E.hist.settle(snapshot()); else E.hist.absorb(was, snapshot());
    if (!sel) return;
    const move = (p) => {
      let b = byId(p.bid);
      if (!b) {
        // Its line is gone: after its words where they went (near it), else the end of the nearest one above still there.
        for (let i = order.indexOf(p.bid) - 1; i >= 0 && !b; i--) { const x = byId(order[i]); if (x && (isText(x) || x.type === "code")) b = x; }
        b ||= E.blocks.find((x) => isText(x) || x.type === "code");
        const went = b && before.has(p.bid) && movedWords(before.get(p.bid), p.off, b, true);
        if (went) return went;
        return b ? { bid: b.id, off: plainOf(b).length } : null;
      }
      if (p.cell) {
        if (!b.rows) return { bid: b.id, off: 0 };
        // A row put in above the caret's moves it down with its row.
        let [r, c] = p.cell;
        const key = (row) => JSON.stringify(row || null);
        if (key(b.rows[r]) !== key(rowsWere?.[r])) {
          const at = b.rows.findIndex((row) => key(row) === key(rowsWere?.[r]));
          if (at >= 0) r = at;
          // Its row was taken out (the rows after it moved up): the end of the same cell in the row above, as a line
          // that went leaves the caret at the end of the one above, so the next key doesn't go into another row.
          else if (rowsWere && b.rows.length < rowsWere.length && r > 0 && key(b.rows[r]) === key(rowsWere[r + 1])) {
            r -= 1; c = Math.min(c, b.rows[r].length - 1);
            return { bid: b.id, off: (cellText(b, [r, c]) || "").length, cell: [r, c] };
          }
        }
        r = Math.min(r, b.rows.length - 1); c = Math.min(c, b.rows[r].length - 1);
        return { bid: b.id, off: mapOffset(before.get(p.bid + p.cell), cellText(b, [r, c]) || "", p.off), cell: [r, c] };
      }
      const from = before.get(p.bid), to = plainOf(b);
      // (ins, insOff: its place among words only suggested, which nobody else writes in.)
      if (from === to) return p;
      return movedWords(from, p.off, b, false, had) || { ...p, bid: b.id, off: mapOffset(from, to, p.off) };
    };
    const a = move(sel.a), f = move(sel.f);
    if (!a || !f) { if (!shown) E.lastSel = null; } else if (shown) setSel(a, f); else E.lastSel = { a, f };
  }

  function setDecorations(map) {
    // The line letters are being composed in stays as it is drawn, marks and all, until they are done (composed).
    const here = E.composing ? (E.compStart || E.lastSel)?.a.bid : null;
    if (here) { const was = E.decos.get(here); map = new Map(map); if (was) map.set(here, was); else map.delete(here); E.late = true; }
    E.decos = map;
    const sel = getSel();
    const focused = sel && (root.contains(document.activeElement) || document.activeElement === root);
    let touched = false, hit = false;
    for (const b of E.blocks) {
      const el = E.els.get(b.id);
      if (el && b.id !== here && el._sig !== sigOf(b)) { draw(b, { own: true }); touched = true; hit ||= !!sel && (b.id === sel.a.bid || b.id === sel.f.bid); }
    }
    // The caret put back once, after all of them (as each draw did for its own block, and always when the doc has focus).
    if (touched) { numberAll(); applyVisibility(); if (sel && !here && (focused || hit)) setSel(sel.a, sel.f); }
  }
  // A suggestion has its id from the server: its words on the page go by it at once, so the caret in them is found by it.
  function renameMark(old, id) {
    for (const el of root.querySelectorAll(`[data-sg="${CSS.escape(old)}"]`)) el.dataset.sg = id;
    for (const d of E.decos.values()) for (const m of [...(d.marks || []), ...(d.inserts || [])]) if (m.data.sg === old) m.data.sg = id;
    for (const p of [E.compStart?.a, E.compStart?.f]) { if (p?.ins === old) p.ins = id; if (p?.past) p.past = p.past.map((x) => (x === old ? id : x)); }
  }
  function setGhosts(list) { E.ghosts = list; placeGhosts(); }

  // Select words of a block (find, a comment's words).
  // Show a hidden block: open only the folded headings and closed toggles it sits under, not every one in the doc.
  function reveal(i) {
    let need = E.blocks[i]?.indent || 0, lvl = /^h[1-6]$/.test(E.blocks[i]?.type) ? Number(E.blocks[i].type[1]) : 9, opened = false;
    for (let k = i - 1; k >= 0; k--) {
      const x = E.blocks[k], xi = x.indent || 0;
      if (x.type === "toggle" && xi < need && !isOpen(x)) {
        if (viewing()) here.set(x.id, true); else { here.delete(x.id); aside(() => { x.open = true; dirty(x); }); opened = true; }
        draw(x);
      }
      need = Math.min(need, xi);
      const h = /^h[1-6]$/.test(x.type) ? Number(x.type[1]) : 0;
      if (h && h < lvl) { E.folded.delete(x.id); lvl = h; }
    }
    reconcile(); applyVisibility();
    // A toggle opened to show words stays open, as if clicked, and is saved like a click (no "unsaved changes").
    if (opened) changed("shape");
  }

  // Select words from block bi to block bi2 (the same block when bi2 is left out).
  function selectText(bi, start, end, bi2 = bi) {
    const b = E.blocks[bi], b2 = E.blocks[bi2] || b;
    if (!b) return;
    for (const x of [b, b2]) if (E.els.get(x.id)?.classList.contains("hidden")) reveal(indexOf(x.id));
    setSel({ bid: b.id, off: start }, { bid: b2.id, off: end });
    E.els.get(b.id)?.scrollIntoView({ block: "center", behavior: glide() });
  }

  document.addEventListener("selectionchange", () => {
    const s = getSel();
    if (s) E.lastSel = { a: s.a, f: s.f };
    if (s) leftTable(s);
    if (E.pending && !(s && s.collapsed && s.a.bid === E.pending.bid && s.a.off === E.pending.off)) E.pending = null;
    opts.onSelection?.(s);
  });

  const api = {
    get blocks() { return E.blocks; }, set readOnly(v) { if (!!v === E.readOnly) return; E.readOnly = !!v; setRole(); if (E.blocks.length) renderAll(); },
    get readOnly() { return E.readOnly; },
    get lastSel() { return E.lastSel; }, get lastTable() { return E.lastTable || null; },
    get canUndo() { return E.hist.canUndo; }, get canRedo() { return E.hist.canRedo; },
    get lastStep() { return E.hist.last; },          // the step an Undo now takes back (the same object until it changes)
    get depth() { return E.hist.depth; },      // how many steps it can undo (the design system page's one list, ds-undo.js)
    // For a toast's Undo, made right after the change it is about: it takes back that step only, and is false (doing
    // nothing) once another step came after it (words typed since would be taken back instead).
    // (Its Undo goes through api.undo, held while suggesting as ⌘Z is.)
    undoOnly() { const step = E.hist.last; return () => { if (!step || E.hist.last !== step) return false; api.undo(); return true; }; },
    root, byId, indexOf, els: E.els, setBlocks, leave, replaceKeepingCaret, get composing() { return E.composing; }, renderAll, reconcile, draw, numberAll,
    markdown: () => serializeDoc(E.blocks), toEnd, dropSpot, getSel, setSel, caret, caretRect, restoreSel, plainLen, readRuns, txOf,
    undo, redo, remember, sealTyping, moveBy, putBlocks, toggleMark, setMark, state, setType, setAttr, indent, toggleList, insertBlocks, insertInline,
    insertMedia, insertMediaAll, replaceMedia, pasteMarkdown, moveBlock, removeBlock, updateBlock, tableAct, span, setDecorations, renameMark, setGhosts, selectText,
    selectedBlocks, selMarkdown, ranges, deleteSelection, insertTextAt, setOpen, fold, words: () => wordCount(E.blocks), changed, held,
    renderStatic: (blocks, cls) => staticHtml(blocks, cls),
    focus() { root.focus({ preventScroll: true }); if (!restoreSel() && E.blocks[0]) caret(E.blocks[0].id, 0); },
  };

  // The commands that change the doc, and what each says while suggesting.
  const COMMANDS = {
    undo: UNDO, redo: UNDO, toggleMark: "change the style", setMark: "change the style", setAttr: "change the style",
    setType: "change the kind of line", toggleList: "make a list", indent: "indent", insertBlocks: "add or change blocks",
    insertInline: "add or change blocks", updateBlock: "change it", tableAct: "add or delete rows and columns", moveBlock: "move it", moveBy: "move it", removeBlock: "delete it",
    insertMedia: "add pictures", insertMediaAll: "add pictures", replaceMedia: "replace the picture", pasteMarkdown: "paste", deleteSelection: "delete words", insertTextAt: "change words", putBlocks: "put it back",
  };
  for (const [name, what] of Object.entries(COMMANDS)) { const run = api[name]; api[name] = (...a) => (held(what) ? null : run(...a)); }

  // Blocks drawn for reading only (a version in the history), with a class per block.
  function staticHtml(blocks, cls = () => "") {
    const saved = E.blocks, savedDecos = E.decos;
    E.still = true;
    E.blocks = withIds(blocks);
    E.decos = new Map();
    numberAll();
    const out = blocks.map((b) => { const el = renderBlock(b); const c = cls(b); const mk = el.querySelector(":scope > .mk.num"); if (mk) mk.textContent = E.numLabels.get(b.id) || ""; if (c) el.classList.add(...c.split(" ")); el.contentEditable = "false"; for (const x of el.querySelectorAll("[contenteditable]")) x.contentEditable = "false"; el.querySelector(".pd-x")?.remove(); return el.outerHTML; }).join("");
    E.blocks = saved; E.decos = savedDecos; E.still = false;
    numberAll();
    return out;
  }

  return api;
}

// The cells of what was copied, when it is a grid of at least two: a table in its HTML, else lines of tab-separated cells.
export function gridOf(html, plain) {
  if (html && /<table[\s>]/i.test(html)) {
    const t = parseDoc(htmlToMarkdown(html)).filter((x) => x.type === "table");
    if (t.length === 1 && t[0].rows.length * t[0].rows[0].length > 1) return t[0].rows;
  }
  if (!plain.includes("\t")) return null;
  const lines = plain.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  return lines.map((l) => l.split("\t").map((x) => (x.trim() ? [{ text: x.trim() }] : [])));
}

// ---------- HTML from elsewhere (pasted from a web page or another app) to Markdown

export function htmlToMarkdown(html) {
  // Word's list marks sit between <![if !supportLists]> and <![endif]>, for other programs to skip: read as its marks
  // to ignore (below), also when Word didn't say so inside.
  html = String(html).replace(/<!\[if !supportLists\]>([\s\S]*?)<!\[endif\]>/gi, '<span style="mso-list:Ignore">$1</span>');
  const doc = new DOMParser().parseFromString(html, "text/html");
  const blocks = [];
  // Word's list marks (· o 1.) are words in spans it says to ignore: they go, and say what kind of list it is.
  for (const x of doc.querySelectorAll("[style*='mso-list:Ignore'], [style*='mso-list: Ignore']")) {
    const p = x.closest("p, li, h1, h2, h3, h4, h5, h6");
    if (p && p.dataset.mark == null) p.dataset.mark = x.textContent.replace(/\s+/g, "");
    x.remove();
  }
  // Word's footnotes: the mark in the text and the note at the end, as the doc's own.
  const noteId = (href) => /^#_?ftn(\d+)$/i.exec(href || "")?.[1];
  const BLOCKY = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|UL|OL|TR|DL|DT|DD|SECTION|ARTICLE)$/;
  // An equation (ChatGPT, Wikipedia, a page with KaTeX) has its letters two or three times over, for the eye and for a
  // screen reader, and the TeX it was written in: that, once.
  const isMath = (c) => c.nodeName.toLowerCase() === "math" || c.matches(".katex, .mwe-math-element, mjx-container");
  const mathIn = (c) => {
    const said = c.querySelector('annotation[encoding="application/x-tex"]')?.textContent.replace(/\s+/g, " ").trim(), tex = said && (/^\{\\(?:display|text)style\s([\s\S]*)\}$/.exec(said)?.[1].trim() || said);
    if (tex) return { atom: "math", tex };
    const text = (c.querySelector("math") || c).textContent.replace(/\s+/g, " ");
    return text.trim() ? { text } : null;
  };
  const inline = (node, m = {}) => {
    const out = [];
    const walk = (n, mk) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { const t = c.data.replace(/\s+/g, " "); if (t) out.push({ ...mk, text: t }); continue; }
        if (c.nodeType !== 1) continue;
        const k = { ...mk };
        const tag = c.nodeName;
        const st = c.getAttribute("style") || "";
        if (tag === "A" && noteId(c.getAttribute("href")) && /_ftnref/i.test(c.getAttribute("name") || "")) { out.push({ atom: "fn", id: `w${noteId(c.getAttribute("href"))}` }); continue; }
        if (tag === "A" && /^#_?ftnref\d+$/i.test(c.getAttribute("href") || "")) continue;
        // Raised or lowered: as the letters for it (mc², H₂O)
        const script = tag === "SUP" || /vertical-align:\s*super/.test(st) ? "sup" : tag === "SUB" || /vertical-align:\s*sub/.test(st) ? "sub" : null;
        if (script && !c.querySelector("a, img, br")) { const t = c.textContent.replace(/\s+/g, " "); if (t) out.push({ ...k, text: scriptText(t, script) }); continue; }
        // A paragraph, a line or an item after words (in a table's cell): a line of its own, not glued on.
        if (BLOCKY.test(tag) && out.length && !/\n\s*$/.test(out[out.length - 1].text || "")) out.push({ ...mk, text: "\n" });
        // Google Docs wraps what it copies in <b style="font-weight:normal">, and marks plain words weight 400. (Word's
        // mso-bidi-font-weight:normal on its own bold is about other scripts: the property's own name, not the end of one.)
        if (/(?:^|;)\s*font-weight:\s*(normal|[1-5]00)\b/.test(st)) delete k.b;
        else if (tag === "B" || tag === "STRONG" || /(?:^|;)\s*font-weight:\s*(bold|[6-9]00)/.test(st)) k.b = true;
        if (/(?:^|;)\s*font-style:\s*normal/.test(st)) delete k.i;
        else if (tag === "I" || tag === "EM" || /(?:^|;)\s*font-style:\s*italic/.test(st)) k.i = true;
        if (tag === "U" || /text-decoration[^;]*underline/.test(st)) k.u = true;
        if (tag === "S" || tag === "DEL" || tag === "STRIKE" || /line-through/.test(st)) k.s = true;
        if (tag === "CODE") k.code = true;
        // A colour or a highlight somebody chose (red words, a yellow marker) comes along; the page's own ink (black, grey,
        // a link's blue) and its white or grey ground don't (inkOf, below; and the colour most of a paste has, at the end).
        const ink = tag === "FONT" && c.getAttribute("color") ? c.getAttribute("color") : styleOf(st, "color");
        if (ink != null) { const v = chosen(ink, false); if (v) k.color = v; else delete k.color; }
        const ground = tag === "MARK" ? "#ffff00" : styleOf(st, "background-color") ?? styleOf(st, "background");
        if (ground != null && !clear(ground)) { const v = chosen(ground, true); if (v) k.bg = v; else delete k.bg; }
        if (tag === "A" && c.getAttribute("href")?.trim() && !runsScript(c.getAttribute("href"))) k.link = c.getAttribute("href");
        if (tag === "BR") { out.push({ ...mk, text: "\n" }); continue; }
        if (isMath(c)) { const x = mathIn(c); if (x) out.push({ ...mk, ...x }); continue; }
        if (tag === "IMG" || tag === "SCRIPT" || tag === "STYLE") continue;
        if (c.matches?.("input[type=checkbox]")) continue;
        walk(c, k);
      }
    };
    walk(node, m);
    for (const r of out) { if (r.link) delete r.color; if (r.code) delete r.bg; }
    for (const r of out) if (!r.atom) r.text = r.text.replace(/[ \t]*\n[ \t]*/g, "\n");
    const runs = normRuns(out);
    if (runs[0] && !runs[0].atom) runs[0].text = runs[0].text.replace(/^\s+/, "");
    const l = runs[runs.length - 1];
    if (l && !l.atom) l.text = l.text.replace(/\s+$/, "");
    return normRuns(runs);
  };
  const block = (el, indent = 0) => {
    for (const c of el.childNodes) {
      if (c.nodeType === 3) { if (c.data.trim()) blocks.push({ type: "p", inl: [{ text: c.data.trim() }], indent, attrs: {} }); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.nodeName;
      if (/^(STYLE|SCRIPT|META|TITLE|LINK|TEMPLATE)$/.test(tag)) continue;
      if (isMath(c)) { const x = mathIn(c); if (x) blocks.push({ type: "p", inl: [x], indent, attrs: {} }); continue; }
      const word = (c.getAttribute("style") || "").match(/mso-list:\s*l\d+\s+level(\d+)/);
      const fn = /mso-element:\s*footnote(?!-)/.test(c.getAttribute("style") || "") && /^_?ftn(\d+)$/i.exec(c.id || "")?.[1];
      if (fn) { const inl = inline(c); if (inl[0] && !inl[0].atom) inl[0].text = inl[0].text.replace(/^\s+/, ""); blocks.push({ type: "footnote", fid: `w${fn}`, inl, indent: 0, attrs: {} }); }
      else if (/mso-element:\s*footnote-list/.test(c.getAttribute("style") || "")) block(c, indent);
      else if (tag === "HR" && c.closest("[style*='footnote-list']")) continue;
      else if (word && (tag === "P" || /^H[1-6]$/.test(tag))) {
        // (Its mark as words at the start, when what carried the paste dropped Word's note to skip it: · then spaces)
        if (c.dataset.mark == null) {
          const m = /^[\s\u00a0]*([·•▪◦§Øü]|o(?=[\s\u00a0]{2})|\(?(?:[0-9]+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)])[\s\u00a0]+/.exec(c.textContent);
          if (m) {
            c.dataset.mark = m[1];
            // those characters off the front, across the spans they are in
            let n = m[0].length;
            const walker = doc.createTreeWalker(c, NodeFilter.SHOW_TEXT);
            for (let t = walker.nextNode(); t && n > 0; t = walker.nextNode()) { const k = Math.min(n, t.data.length); t.data = t.data.slice(k); n -= k; }
          }
        }
        const mark = c.dataset.mark || "";
        const type = /^[☐☒✓✔□■]/.test(mark) ? "check" : /^\(?([0-9]+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)]/.test(mark) ? "number" : "bullet";
        blocks.push({ type, ...(type === "check" ? { checked: /^[☒✓✔■]/.test(mark) } : {}), inl: inline(c), indent: indent + Number(word[1]) - 1, attrs: {} });
      }
      else if (/^H[1-6]$/.test(tag)) blocks.push({ type: tag.toLowerCase(), inl: inline(c), indent: 0, attrs: {} });
      else if (tag === "P") blocks.push({ type: "p", inl: inline(c), indent, attrs: {} });
      else if (tag === "BLOCKQUOTE") blocks.push({ type: "quote", inl: inline(c), indent, attrs: {} });
      else if (tag === "PRE") blocks.push({ type: "code", text: c.textContent.replace(/\n$/, ""), lang: "", indent });
      else if (tag === "HR") blocks.push({ type: "divider", indent: 0, ...(c.classList.contains("pagebreak") ? { page: true } : {}) });
      else if (tag === "UL" || tag === "OL") {
        for (const li of c.children) {
          // Google Docs puts a deeper level straight inside the list, not inside an item.
          if (li.nodeName === "UL" || li.nodeName === "OL") { const w = document.createElement("div"); w.append(li.cloneNode(true)); block(w, indent + 1); continue; }
          if (li.nodeName !== "LI") continue;
          const box = li.querySelector(":scope > input[type=checkbox]");
          const own = li.cloneNode(true);
          for (const sub of own.querySelectorAll(":scope > ul, :scope > ol")) sub.remove();
          blocks.push({ type: box ? "check" : tag === "OL" ? "number" : "bullet", ...(box ? { checked: box.checked } : {}), inl: inline(own), indent, attrs: {} });
          for (const sub of li.querySelectorAll(":scope > ul, :scope > ol")) { const w = document.createElement("div"); w.append(sub.cloneNode(true)); block(w, indent + 1); }
        }
      } else if (tag === "TABLE") {
        // Its own rows (a table inside a cell is that cell's words); a cell over several columns or rows has empty ones beside
        // and under it, as a sheet pastes it, so what is under a heading stays under it.
        const rows = [], own = [...c.querySelectorAll("tr")].filter((tr) => tr.closest("table") === c);
        own.forEach((tr, i) => {
          const row = (rows[i] ||= []);
          let k = 0;
          for (const td of tr.children) {
            while (row[k]) k++;
            const span = (n, most) => Math.min(most, Math.max(1, Number(td.getAttribute(n)) || 1)), w = span("colspan", 100), h = span("rowspan", 1000);
            for (let a = 0; a < h; a++) for (let z = 0; z < w; z++) if (a || z) (rows[i + a] ||= [])[k + z] ||= [];
            row[k] = inline(td);
            k += w;
          }
        });
        rows.length = own.length;
        if (rows.length) { const n = Math.max(...rows.map((r) => r.length)); blocks.push({ type: "table", rows: Array.from(rows, (r) => Array.from({ length: n }, (_, k) => r[k] || [])), aligns: Array(n).fill(""), header: true, borders: "all", width: "" }); }
      } else if (tag === "IMG") { /* pictures from elsewhere are not fetched */ }
      // Any wrapper around blocks is opened: a div, Google Docs' <b> around everything it copies, Google Sheets'
      // <google-sheets-html-origin> around its table.
      else if ([...c.children].some((k) => /^(P|DIV|H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|HR|SECTION|ARTICLE)$/.test(k.nodeName))) block(c, indent);
      else { const inl = inline(c); if (inl.length) blocks.push({ type: "p", inl, indent, attrs: {} }); }
    }
  };
  block(doc.body);
  // The colour or the ground most of a longer paste has is the page's own (a site that writes in navy): it goes.
  const all = blocks.flatMap((b) => [...(b.inl || []), ...(b.rows || []).flat(2)]).filter((r) => r && !r.atom);
  const chars = all.reduce((n, r) => n + r.text.length, 0);
  for (const key of ["color", "bg"]) {
    const by = new Map();
    for (const r of all) if (r[key]) by.set(r[key], (by.get(r[key]) || 0) + r.text.length);
    for (const [v, n] of by) if (chars > 120 && n > chars * 0.6) for (const r of all) if (r[key] === v) delete r[key];
  }
  return serializeDoc(blocks.filter((b) => b.type !== "p" || b.inl.length));
}
// A CSS property's value in a style attribute (its own name, not the end of another: background-color isn't color).
const styleOf = (st, name) => { const m = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(st || ""); return m ? m[1].trim().replace(/\s*!important$/i, "") : null; };
const NAMED = { black: "#000000", white: "#ffffff", red: "#ff0000", yellow: "#ffff00", lime: "#00ff00", green: "#008000", blue: "#0000ff", aqua: "#00ffff", cyan: "#00ffff", magenta: "#ff00ff", fuchsia: "#ff00ff", orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080", maroon: "#800000", teal: "#008080", olive: "#808000", pink: "#ffc0cb" };
// A colour as #rrggbb with how much it is a colour (s) and how light (l), or null.
function rgbOf(v) {
  v = String(v || "").trim().toLowerCase();
  v = NAMED[v] || v;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) v = "#" + [...m[1]].map((c) => c + c).join("");
  let r, g, b, a = 1;
  if ((m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/.exec(v))) { [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16)); if (m[4]) a = parseInt(m[4], 16) / 255; }
  else if ((m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v))) { [r, g, b] = [m[1], m[2], m[3]].map(Number); if (m[4]) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : Number(m[4]); }
  else return null;
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2, s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  return { hex: "#" + [r, g, b].map((x) => Math.min(255, x).toString(16).padStart(2, "0")).join(""), s, l, a };
}
const clear = (v) => /^(transparent|none|initial|inherit|unset)$/i.test(String(v).trim()) || rgbOf(v)?.a === 0;
// A colour somebody picked: one with some colour in it, ink not too pale to read, a ground not white or grey.
function chosen(v, ground) {
  const c = rgbOf(String(v).split(/\s+(?![^(]*\))/)[0]);
  if (!c || c.a < 0.5 || c.s < 0.3) return null;
  return (ground ? c.l > 0.3 && c.l < 0.97 : c.l > 0.12 && c.l < 0.8) ? c.hex : null;
}
