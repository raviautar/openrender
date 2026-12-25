// OpenRender doc bars: the text bar over a selection (with the style menu), the "/" menu, the bottom toolbar,
// the drag handle beside a block and its menu, and the small cards for links, colours, dates and dropdowns.
//
// ctx: {E (doc-editor.js), page: {fonts(), setFonts(f), comment(), ask(), upload(kind), toast(t), readOnly()}}

import { icon, esc, openMenu, closeMenu, toast, shownBottom, glide, decoded } from "./ui.js";
import { COLORS, HIGHLIGHTS, readText, plainOf, TEXT_TYPES, plainRuns, noteNumbers, isCaption, TOTAL_LABEL } from "./doc-md.js";
import { isArt, isPicture } from "./doc-art.js";
import { K } from "./keys.js";
import { safeHref, typedHref } from "./links.js";
import { iso, listAt } from "./doc-at.js";
import { renderOf, followRender } from "./tabs.js";

const svg = (d, s = 16) => `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const DI = {
  table: svg('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M4 14.5h16M10 5v14"/>'),
  media: svg('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17 4.8-4.6 3.4 3.2 2.6-2.4 4.2 3.8"/>'),
  code: svg('<path d="m9 8-4 4 4 4M15 8l4 4-4 4"/>'),
  braces: svg('<path d="M9 5c-2 0-2.5 1-2.5 2.5v2c0 1.2-.8 2-2 2.5 1.2.5 2 1.3 2 2.5v2C6.5 18 7 19 9 19M15 5c2 0 2.5 1 2.5 2.5v2c0 1.2.8 2 2 2.5-1.2.5-2 1.3-2 2.5v2c0 1.5-.5 2.5-2.5 2.5"/>'),
  pagebreak: svg('<path d="M4 12h3M10.5 12h3M17 12h3"/><path d="M6 8V4h12v4M6 16v4h12v-4"/>'),
  divider: svg('<path d="M4 12h16"/><path d="M7 7h10M7 17h10" opacity=".35"/>'),
  toc: svg('<path d="M5 6.5h14M8 11h11M8 15.5h11M5 20h14" /><circle cx="5" cy="11" r=".5"/><circle cx="5" cy="15.5" r=".5"/>'),
  select: svg('<rect x="4" y="7" width="16" height="10" rx="2.5"/><path d="m13.5 11 1.5 1.5 1.5-1.5"/>'),
  date: svg('<rect x="4.5" y="5.5" width="15" height="14" rx="2"/><path d="M4.5 10h15M9 3.5v4M15 3.5v4"/>'),
  footnote: svg('<path d="M6 18V8M6 8h4M14 6h3.5v5M14 11h7"/>', 16),
  callout: svg('<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M8 10v.2M8 13v2.5"/>'),
  quote: svg('<path d="M6 6v12"/><path d="M10 9h9M10 13h9M10 17h6"/>'),
  check: svg('<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  toggle: svg('<path d="m6 7 4 3.5L6 14"/><path d="M13 10.5h7M13 16h7"/>'),
  h1: svg('<path d="M4 6v12M12 6v12M4 12h8M16.5 9 19 7.5V18"/>'),
  h2: svg('<path d="M4 6v12M12 6v12M4 12h8M15.5 9.5c.4-1.3 1.4-2 2.5-2 1.4 0 2.5 1 2.5 2.3 0 2.2-5 4.6-5 8.2h5"/>'),
  h4: svg('<path d="M4 6v12M12 6v12M4 12h8M19.5 18V7.5l-4.5 7h6.5"/>'),
  h5: svg('<path d="M4 6v12M12 6v12M4 12h8M20 7.5h-4l-.5 4.6c.6-.5 1.3-.7 2-.7 1.7 0 2.9 1.3 2.9 3.1s-1.3 3.3-3 3.3c-1 0-1.9-.4-2.4-1.2"/>'),
  h6: svg('<path d="M4 6v12M12 6v12M4 12h8M19.8 7.6c-2.8.4-4.6 3.2-4.6 6.5"/><circle cx="18" cy="14.8" r="2.9"/>'),
  chart: svg('<path d="M4 20h16"/><path d="M7.5 20v-6M12 20V7M16.5 20v-9" stroke-width="2.8"/>'),
  diagram: svg('<rect x="3.5" y="9.5" width="6" height="5" rx="1.2"/><rect x="14.5" y="4" width="6" height="5" rx="1.2"/><rect x="14.5" y="15" width="6" height="5" rx="1.2"/><path d="M9.5 12h2.5V6.5h2.5M12 12v5.5h2.5"/>'),
  at: svg('<circle cx="12" cy="12" r="3.6"/><path d="M15.6 8.5v4.7a2.3 2.3 0 0 0 4.6 0V12a8.2 8.2 0 1 0-3.4 6.6"/>'),
  emoji: svg('<circle cx="12" cy="12" r="8.2"/><path d="M8.6 14.2c.8 1.2 2 1.9 3.4 1.9s2.6-.7 3.4-1.9M9.3 9.7v.2M14.7 9.7v.2"/>'),
  timeline: svg('<path d="M3.5 12h17"/><circle cx="7" cy="12" r="1.8" fill="currentColor"/><circle cx="12.5" cy="12" r="1.8" fill="currentColor"/><circle cx="18" cy="12" r="1.8" fill="currentColor"/><path d="M7 8.5V5M12.5 19v-3.5M18 8.5V5"/>'),
  h3: svg('<path d="M4 6v12M12 6v12M4 12h8M15.5 8.2c.5-.6 1.4-1 2.3-1 1.4 0 2.5.9 2.5 2.2s-1.1 2.2-2.6 2.2c1.6 0 2.8.9 2.8 2.4s-1.2 2.6-2.8 2.6c-1 0-2-.5-2.5-1.3"/>'),
  text: svg('<path d="M6 6h12M12 6v13"/>'),
  alignLeft: icon("alignLeft", 16), alignCenter: icon("alignCenter", 16), alignRight: icon("alignRight", 16), alignJustify: icon("alignJustify", 16),
  spacing: svg('<path d="M11 6.5h9M11 12h9M11 17.5h9M5 5v14M3 7l2-2 2 2M3 17l2 2 2-2"/>'),
  indent: svg('<path d="M11 6.5h9M11 12h9M11 17.5h9M4 9l3 3-3 3"/>'),
  colorA: svg('<path d="M7 17 12 5l5 12M8.8 13h6.4"/>'),
  marker: svg('<path d="m14.5 4.5 5 5-8 8H6.5v-5z"/><path d="M4 20h16"/>'),
  grip: svg('<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>', 14),
  strike: svg('<path d="M5 12h14M16 7.5c-.6-1.5-2-2.5-4-2.5-2.5 0-4 1.3-4 3 0 1.4.9 2.3 2.5 2.9M8 16.5c.6 1.6 2.1 2.5 4.2 2.5 2.6 0 4.1-1.3 4.1-3.1 0-.8-.3-1.4-.8-1.9"/>'),
  video: icon("video", 16),
  math: svg('<path d="M17 5H7l6 7-6 7h10"/>'),
};

const TOOL_ITEMS = () => [
  { id: "h1", label: "Heading 1", icon: DI.h1, words: "title big" },
  { id: "h2", label: "Heading 2", icon: DI.h2, words: "subtitle" },
  { id: "h3", label: "Heading 3", icon: DI.h3, words: "" },
  // (more: only listed once something is typed)
  { id: "h4", label: "Heading 4", icon: DI.h4, words: "", more: true },
  { id: "h5", label: "Heading 5", icon: DI.h5, words: "", more: true },
  { id: "h6", label: "Heading 6", icon: DI.h6, words: "", more: true },
  { id: "table", label: "Table", icon: DI.table, words: "grid rows columns" },
  { id: "chart", label: "Chart", icon: DI.chart, words: "graph bar line area pie scatter numbers data" },
  { id: "sheetchart", label: "Chart from a sheet", icon: DI.chart, words: "graph sheet spreadsheet linked numbers data", more: true },
  { id: "diagram", label: "Diagram", icon: DI.diagram, words: "mermaid flowchart flow gantt sequence mind map picture" },
  { id: "timeline", label: "Timeline", icon: DI.timeline, words: "mermaid diagram dates plan", more: true },
  { id: "select", label: "Dropdown", icon: DI.select, words: "select choice options" },
  { id: "at", label: "Person, tab or render", icon: DI.at, words: "@ mention link person tab render date", more: true },
  { id: "emoji", label: "Emoji", icon: DI.emoji, words: ": smiley face symbol" },
  "-",
  { id: "bullet", label: "Bulleted list", icon: icon("bullets", 16), words: "unordered points" },
  { id: "callout", label: "Callout", icon: DI.callout, words: "note info box" },
  { id: "check", label: "Checklist", icon: DI.check, words: "todo to-do task" },
  { id: "code", label: "Code block", icon: DI.code, words: "snippet pre" },
  { id: "math", label: "Equation", icon: DI.math, words: "math formula latex tex $$ fraction sum integral" },
  { id: "date", label: "Date", icon: DI.date, words: "today day" },
  { id: "divider", label: "Divider", icon: DI.divider, words: "line rule hr separator" },
  { id: "footnote", label: "Footnote", icon: DI.footnote, words: "note reference" },
  { id: "media", label: "Picture or video", icon: DI.media, words: "image photo movie upload" },
  { id: "number", label: "Numbered list", icon: icon("numbered", 16), words: "ordered" },
  { id: "pagebreak", label: "Page break", icon: DI.pagebreak, words: "new page print pdf word divider" },
  { id: "quote", label: "Quote", icon: DI.quote, words: "blockquote citation" },
  { id: "toc", label: "Table of contents", icon: DI.toc, words: "toc outline headings" },
  { id: "toggle", label: "Toggle list", icon: DI.toggle, words: "collapse details fold" },
  "-",
  { id: "align-left", label: "Align left", icon: DI.alignLeft, words: "" },
  { id: "align-center", label: "Align centre", icon: DI.alignCenter, words: "middle" },
  { id: "align-right", label: "Align right", icon: DI.alignRight, words: "" },
  "-",
  { id: "indent", label: "Increase indent", icon: DI.indent, words: "tab nest" },
];

export const FONTS = [
  { id: "sans", label: "Sans", hint: "Body", css: "var(--doc-sans)" },
  { id: "serif", label: "Serif", hint: "Headings", css: "var(--doc-serif)" },
  { id: "mono", label: "Mono", hint: "", css: "ui-monospace, Menlo, monospace" },
  ...["Arial", "Courier New", "Georgia", "Helvetica", "Times New Roman", "Verdana"].map((f) => ({ id: f, label: f, hint: "", css: `"${f}"` })),
];

// One press on the block handle: moves go to onMove until the pointer lifts (onEnd(false)) or the browser cancels the
// touch, say for a system gesture (onEnd(true): nothing moves and no menu opens). Either way every listener goes, so a
// cancelled drag on a phone can't leave the handle stuck or fire a stale lift on the next press.
export function pressDrag(target, onMove, onEnd) {
  const end = (e) => {
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", end);
    target.removeEventListener("pointercancel", end);
    onEnd(e.type === "pointercancel");
  };
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", end);
  target.addEventListener("pointercancel", end);
}

export function initDocBars(ctx) {
  const { E, page } = ctx;
  const stage = ctx.stage;
  const ro = () => page.readOnly();

  // ---------- one command for the "/" menu, the toolbar and the handle menu

  function run(id) {
    // The insert and turn-into commands change the doc as it is: while suggesting they wait for Editing.
    if (page.suggesting?.() && id !== "comment") { toast("Switch to Editing to add or change blocks"); return; }
    E.root.focus({ preventScroll: true });
    E.restoreSel();
    const P = (type, extra = {}) => ({ type, inl: [], indent: 0, attrs: {}, ...extra });
    // A finger's tap puts the caret anywhere in a line: what stands on a line of its own goes under it, not in its middle.
    if (touchOnly.matches && /^(table|code|math|chart|sheetchart|diagram|timeline|divider|pagebreak|toc|media|image|video)$/.test(id)) {
      const s = E.getSel(), b = s && !s.a.cell && E.byId(s.a.bid), n = b && TEXT_TYPES.includes(b.type) ? plainOf(b).length : 0;
      if (n && s.a.off < n) E.caret(b.id, n);
    }
    switch (id) {
      case "p": case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": E.setType(id, { force: true }); break;
      case "bullet": case "number": case "check": case "toggle": case "quote": E.setType(id, { force: true }); break;
      case "callout": E.setType("callout", { force: true, kind: "note" }); break;
      case "table": E.insertBlocks([{ type: "table", rows: [[[{ text: "" }], [], []], [[], [], []], [[], [], []]].map((r) => r.map(() => [])), aligns: ["", "", ""], header: true, borders: "all", width: "" }]); break;
      case "code": {
        const sel = E.getSel();
        const b = sel && E.byId(sel.a.bid);
        if (b && TEXT_TYPES.includes(b.type) && !plainOf(b).length) E.updateBlock(b.id, (x) => { x.type = "code"; x.text = ""; x.lang = ""; delete x.inl; });
        else E.insertBlocks([{ type: "code", text: "", lang: "" }]);
        const nb = E.getSel() && E.byId(E.getSel().a.bid);
        if (nb) E.caret(nb.id, 0);
        break;
      }
      case "math": {
        // An equation: LaTeX between $$ lines in the file, drawn on the page (doc-math.js).
        const sel = E.getSel();
        const b = sel && E.byId(sel.a.bid);
        if (b && TEXT_TYPES.includes(b.type) && !plainOf(b).length) E.updateBlock(b.id, (x) => { x.type = "code"; x.text = ""; x.lang = "math"; x.dollars = true; delete x.inl; });
        else E.insertBlocks([{ type: "code", text: "", lang: "math", dollars: true }]);
        const nb = E.getSel() && E.byId(E.getSel().a.bid);
        if (nb) E.caret(nb.id, 0);
        break;
      }
      case "chart": case "diagram": case "timeline": page.art?.insert(id); break;
      case "sheetchart": page.art?.fromSheet(); break;
      case "at": case "emoji": page.at?.start(id); break;
      case "divider": E.insertBlocks([P("divider")], { caretIn: 1 }); break;
      case "pagebreak": E.insertBlocks([P("divider", { page: true })], { caretIn: 1 }); break;
      case "toc": E.insertBlocks([P("toc")]); break;
      case "media": case "image": case "video": page.upload(id === "video" ? "video" : id === "image" ? "image" : "media"); break;
      case "date": chip({ atom: "date", value: iso(new Date()) }); break;
      case "select": chip({ atom: "select", options: ["Option 1", "Option 2", "Option 3"], selected: 0 }); break;
      case "footnote": addFootnote(); break;
      case "align-left": E.setAttr("align", "left"); break;
      case "align-center": E.setAttr("align", "center"); break;
      case "align-right": E.setAttr("align", "right"); break;
      case "align-justify": E.setAttr("align", "justify"); break;
      case "indent": E.indent(1); break;
      case "outdent": E.indent(-1); break;
    }
  }

  // A date or a choice goes in as a word of its own: a space after it, and one before it when it would stick to a word.
  function chip(atom) {
    const at = (E.getSel() || E.lastSel)?.a, b = at && E.byId(at.bid), runs = at?.cell ? b.rows[at.cell[0]][at.cell[1]] : b?.inl;
    const stuck = runs && /[^\s([{"'“‘]$/.test(plainRuns(runs).slice(0, at.off));
    E.insertInline([...(stuck ? [{ text: " " }] : []), atom, { text: " " }]);
  }

  // A footnote: its number at the caret, its text at the end of the tab, the caret in it.
  function addFootnote() {
    if (E.held("add or change blocks")) return;
    let n = 1;
    const used = new Set([...noteNumbers(E.blocks).keys(), ...E.blocks.filter((b) => b.type === "footnote").map((b) => b.fid)]);
    while (used.has(String(n))) n++;
    const fid = String(n);
    E.insertInline([{ atom: "fn", id: fid }]);
    const list = E.blocks;
    const nb = { type: "footnote", fid, inl: [], indent: 0, attrs: {} };
    // (The same Undo step as its number: one Undo takes both away, as in Google Docs and Word.)
    list.push(nb);
    E.reconcile?.();
    E.changed("shape");
    const made = list.find((b) => b.type === "footnote" && b.fid === fid);
    if (made?.id) { E.caret(made.id, 0); E.els.get(made.id)?.scrollIntoView({ block: "center" }); }
  }

  // ---------- the "/" menu

  let slash = null;
  function openSlash({ bid, off }) {
    closeSlash();
    const el = document.createElement("div");
    el.className = "menu doc-slash";
    el.id = "doc-slash-list";
    el.setAttribute("role", "listbox");
    el.setAttribute("aria-label", "Insert");
    document.body.append(el);
    // The line's length when the menu opened: the caret stays at the end of what's typed after the "/" only while the
    // line grew by exactly that (a click or Ctrl+B inside the words closes the menu).
    slash = { el, bid, off, q: "", i: 0, items: [], len: plainOf(E.byId(bid)).length };
    renderSlash();
    placeAtCaret(el);
  }
  function filtered(q) {
    const all = TOOL_ITEMS();
    if (!q) return all.filter((it) => !it.more);
    const w = q.toLowerCase();
    // What the name starts with first ("equ": Equation before Diagram, whose words hold "sequence").
    const rank = (it) => {
      const l = it.label.toLowerCase(), starts = (t) => t.split(/[\s,]+/).some((x) => x.startsWith(w));
      return l.startsWith(w) ? 0 : starts(l) ? 1 : l.includes(w) ? 2 : starts(it.words) || it.id.startsWith(w) ? 3 : it.words.includes(w) || it.id.includes(w) ? 4 : -1;
    };
    return all.filter((it) => it !== "-").map((it) => [it, rank(it)]).filter(([, r]) => r >= 0).sort((a, b) => a[1] - b[1]).map(([it]) => it);
  }
  function renderSlash() {
    const items = filtered(slash.q);
    slash.items = items.filter((x) => x !== "-");
    if (!slash.items.length) { slash.el.innerHTML = `<div class="menu-head" role="status">No matches</div>`; listAt(E.root, slash.el); return; }
    slash.i = Math.min(slash.i, slash.items.length - 1);
    slash.el.innerHTML = items.map((it) => (it === "-" ? "<hr>" : `<button type="button" role="option" id="ds-${it.id}" aria-selected="${slash.items[slash.i] === it}" data-id="${it.id}" class="${slash.items[slash.i] === it ? "key" : ""}">${it.icon}<span class="label">${esc(it.label)}</span></button>`)).join("").replace(/^<hr>|<hr>$/g, "");
    slash.el.querySelector(".key")?.scrollIntoView({ block: "nearest" });
    listAt(E.root, slash.el, slash.el.querySelector(".key"));
    for (const b of slash.el.querySelectorAll("button")) {
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => chooseSlash(b.dataset.id));
    }
  }
  function chooseSlash(id) {
    const s = slash;
    closeSlash();
    // Take away the "/" and what was typed after it.
    const b = E.byId(s.bid);
    if (b && b.inl) {
      const len = 1 + s.q.length;
      E.setSel({ bid: s.bid, off: s.off - 1 }, { bid: s.bid, off: s.off - 1 + len });
      E.deleteSelection(E.getSel());
    }
    run(id);
  }
  function closeSlash() { if (slash) listAt(E.root); slash?.el.remove(); slash = null; }
  function slashTyped(sel) {
    if (!slash) return;
    if (!sel || sel.a.bid !== slash.bid || sel.a.off < slash.off) return closeSlash();
    const b = E.byId(slash.bid);
    if (!sel.collapsed || sel.a.off !== slash.off + plainOf(b).length - slash.len) return closeSlash();
    const q = plainOf(b).slice(slash.off, sel.a.off);
    if (/\s\s|^\s/.test(q) || q.length > 24) return closeSlash();
    slash.q = q;
    slash.i = 0;
    renderSlash();
    if (!slash.items.length && q.length > 3) return closeSlash();
    // Placed again as it grows or shrinks: over the line it stays right above it (it kept the top of the whole list and
    // hung far above the line once a few letters had narrowed it).
    placeAtCaret(slash.el);
  }
  function slashKey(e) {
    if (!slash || e.isComposing || e.keyCode === 229) return false;      // a word being composed has the keys
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = slash.items.length;
      if (n) slash.i = (slash.i + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      renderSlash();
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      if (!slash.items.length) { closeSlash(); return false; }
      e.preventDefault();
      chooseSlash(slash.items[slash.i].id);
      return true;
    }
    if (e.key === "Escape") { e.preventDefault(); closeSlash(); return true; }
    // Moving the caret sideways leaves the menu: the "/" and the words after it stay as typed (choosing with the
    // caret inside them used to take away only part of them).
    if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) closeSlash();
    return false;
  }

  function placeAtCaret(el, below = true) {
    const r = E.caretRect();
    if (!r) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    let y = below ? r.bottom + 6 : r.top - h - 6;
    if (y + h > shownBottom() - 8) y = Math.max(8, r.top - h - 6);
    el.style.left = x + "px";
    el.style.top = y + "px";
  }

  // ---------- the text bar over a selection

  const bar = document.createElement("div");
  bar.className = "doc-textbar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Text");
  bar.hidden = true;
  bar.innerHTML = `
    <button type="button" class="tb-style" data-a="style" aria-haspopup="menu"><span class="sname">Body</span><span class="ssize">11</span>${icon("down", 12)}</button>
    <span class="sep"></span>
    <button type="button" class="icon-btn" data-a="b" aria-label="Bold" data-tip="Bold  ${K("⌘B")}">${icon("bold", 16)}</button>
    <button type="button" class="icon-btn" data-a="i" aria-label="Italic" data-tip="Italic  ${K("⌘I")}">${icon("italic", 16)}</button>
    <button type="button" class="icon-btn" data-a="u" aria-label="Underline" data-tip="Underline  ${K("⌘U")}">${icon("underline", 16)}</button>
    <button type="button" class="icon-btn caret-btn" data-a="umore" aria-label="More text styles" aria-haspopup="menu">${icon("down", 12)}</button>
    <button type="button" class="icon-btn" data-a="code" aria-label="Inline code" data-tip="Inline code  ${K("⌘E")}">${DI.braces}</button>
    <button type="button" class="icon-btn swatch" data-a="color" aria-label="Text colour" data-tip="Text colour"><span class="sw-a">A</span></button>
    <button type="button" class="icon-btn swatch" data-a="bg" aria-label="Highlight" data-tip="Highlight"><span class="sw-hl"></span></button>
    <span class="sep"></span>
    <button type="button" class="icon-btn wide" data-a="list" aria-label="Lists" aria-haspopup="menu">${icon("bullets", 16)}${icon("down", 12)}</button>
    <button type="button" class="icon-btn wide" data-a="spacing" aria-label="Line spacing" aria-haspopup="menu">${DI.spacing}${icon("down", 12)}</button>
    <button type="button" class="icon-btn wide" data-a="align" aria-label="Alignment" aria-haspopup="menu">${DI.alignLeft}${icon("down", 12)}</button>
    <button type="button" class="icon-btn wide" data-a="link" aria-label="Link" aria-haspopup="menu" data-tip="Link  ${K("⌘K")}">${icon("link", 16)}${icon("down", 12)}</button>
    <span class="sep"></span>
    <button type="button" class="icon-btn" data-a="comment" aria-label="Comment" data-tip="Comment  ${K("⌥⌘M")}">${icon("comment", 16)}</button>
    <button type="button" class="icon-btn" data-a="ask" aria-label="Ask agent about this" data-tip="Ask agent about this">${icon("sparkle", 16)}</button>`;
  document.body.append(bar);
  bar.addEventListener("mousedown", (e) => { if (!e.target.closest("input, select")) e.preventDefault(); });
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    if (a === "b" || a === "i" || a === "u" || a === "code") { E.toggleMark(a); syncBar(); return; }
    if (a === "umore") return openMenu(b, [
      { label: "Underline", iconHtml: icon("underline", 16), hint: K("⌘U"), onSelect: () => { E.toggleMark("u"); syncBar(); } },
      { label: "Strikethrough", iconHtml: DI.strike, hint: K("⇧⌘X"), onSelect: () => { E.toggleMark("s"); syncBar(); } },
    ]);
    if (a === "color" || a === "bg") return colorCard(b, a);
    if (a === "list") return page.suggesting?.() ? toast("Switch to Editing to make a list") : openMenu(b, listItems());
    if (a === "spacing") return openMenu(b, [1, 1.15, 1.5, 2].map((v) => ({ label: String(v), checked: (E.state()?.spacing || 1) === v, onSelect: () => E.setAttr("spacing", v) })));
    if (a === "align") return openMenu(b, [["left", "Align left", DI.alignLeft], ["center", "Align centre", DI.alignCenter], ["right", "Align right", DI.alignRight], ["justify", "Justify", DI.alignJustify]].map(([v, l, ic]) => ({ label: l, iconHtml: ic, checked: (E.state()?.align || "left") === v, onSelect: () => E.setAttr("align", v) })));
    if (a === "link") return linkMenu(b);
    if (a === "comment") { page.comment(); return; }
    if (a === "ask") { page.ask?.(); return; }
    if (a === "style") return styleCard(b);
  });

  // On a phone the bar at the bottom has the headings too: there is no # to type, and the bar over the words asks for words picked.
  const lineItems = () => { const now = E.state()?.type; return [...[["h1", "Heading 1", DI.h1], ["h2", "Heading 2", DI.h2], ["p", "Body", icon("text", 16)]].map(([t, label, iconHtml]) => ({ label, iconHtml, checked: now === t, onSelect: () => E.setType(t, { force: true }) })), "-"]; };
  const listItems = () => [
    { label: "Bulleted list", iconHtml: icon("bullets", 16), hint: K("⇧⌘8"), onSelect: () => E.setType("bullet") },
    { label: "Numbered list", iconHtml: icon("numbered", 16), hint: K("⇧⌘7"), onSelect: () => E.setType("number") },
    { label: "Checklist", iconHtml: DI.check, hint: K("⇧⌘9"), onSelect: () => E.setType("check") },
    { label: "Toggle list", iconHtml: DI.toggle, onSelect: () => E.setType("toggle") },
  ];

  function syncBar() {
    const s = E.state();
    if (!s) return;
    for (const k of ["b", "i", "u", "code"]) bar.querySelector(`[data-a="${k}"]`).setAttribute("aria-pressed", String(!!s[k]));
    bar.querySelector('[data-a="link"]').setAttribute("aria-pressed", String(!!s.link));
    const names = { p: "Body", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6" };
    bar.querySelector(".sname").textContent = names[s.type] || "Body";
    bar.querySelector(".ssize").textContent = s.size || { h1: 18, h2: 15, h3: 13, h4: 12, h5: 11, h6: 10.5 }[s.type] || 11;
    bar.querySelector(".sw-a").style.setProperty("--sw", s.color ? `var(--doc-c-${s.color}, ${s.color})` : "currentColor");
    bar.querySelector(".sw-hl").style.setProperty("--sw", s.bg ? `var(--doc-h-${s.bg}, ${s.bg})` : "transparent");
    const al = bar.querySelector('[data-a="align"]');
    al.firstElementChild.outerHTML = { left: DI.alignLeft, center: DI.alignCenter, right: DI.alignRight, justify: DI.alignJustify }[s.align] || DI.alignLeft;
    bar.classList.toggle("in-code", !!s.inCode);
  }

  let barHidden = true;
  function showBar(sel) {
    // Suggesting, or a doc you can't edit: the bar keeps only Comment.
    const onlyComment = ro() || page.suggesting?.();
    if (!sel || sel.collapsed || (onlyComment ? !page.canComment?.() : page.art?.picked?.(true))) return hideBar();      // (a chart picked is no words)
    const r = getSelection().getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return hideBar();
    bar.classList.toggle("only-comment", !!onlyComment);
    bar.hidden = false;
    barHidden = false;
    syncBar();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    let y = r.top - h - 10;
    if (y < 90) y = r.bottom + 10;
    // (Words longer than the screen: the bar is over them, above the tool bar at the bottom.)
    const floor = Math.min(shownBottom(), dock.getClientRects().length ? dock.getBoundingClientRect().top : Infinity);
    bar.style.left = x + "px";
    bar.style.top = Math.max(90, Math.min(y, floor - h - 8)) + "px";
  }
  function hideBar() { if (barHidden) return; bar.hidden = true; barHidden = true; }

  // ---------- small cards

  let card = null;
  // What was being typed in it has the focus: it goes back to the text.
  function closeCard() {
    const typing = card?.contains(document.activeElement);
    card?.remove(); card = null;
    document.removeEventListener("pointerdown", outside, true);
    if (typing) { E.root.focus({ preventScroll: true }); E.restoreSel(); }
  }
  function outside(e) { if (card && !card.contains(e.target) && !e.target.closest(".doc-textbar, .menu")) closeCard(); }
  function openCard(anchor, html, cls = "") {
    closeMenu();
    closeCard();
    card = document.createElement("div");
    card.className = "doc-card " + cls;
    card.innerHTML = html;
    document.body.append(card);
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    const w = card.offsetWidth, h = card.offsetHeight;
    card.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    let y = r.bottom + 6;
    if (y + h > shownBottom() - 8) y = Math.max(8, r.top - h - 6);
    card.style.top = y + "px";
    setTimeout(() => document.addEventListener("pointerdown", outside, true));
    card.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeCard(); E.restoreSel(); } });
    return card;
  }

  function colorCard(anchor, which) {
    const names = Object.keys(which === "bg" ? HIGHLIGHTS : COLORS);
    const cur = E.state()?.[which] || null;
    const c = openCard(anchor, `<div class="cc-title">${which === "bg" ? "Highlight" : "Text colour"}</div><div class="cc-grid">
      <button type="button" class="cc ${!cur ? "on" : ""}" data-v="" aria-label="Default" title="Default"><span class="cc-none">${icon("none", 14)}</span></button>
      ${names.map((n) => `<button type="button" class="cc ${cur === n ? "on" : ""}" data-v="${n}" aria-label="${n}" title="${n[0].toUpperCase() + n.slice(1)}"><span style="${which === "bg" ? `background:var(--doc-h-${n})` : `color:var(--doc-c-${n})`}">${which === "bg" ? "" : "A"}</span></button>`).join("")}</div>`, "cc-card");
    c.addEventListener("mousedown", (e) => e.preventDefault());
    c.addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]");
      if (!b) return;
      E.setMark(which, b.dataset.v || null);
      closeCard();
      syncBar();
    });
  }

  // The whole link around a caret point: its runs with the same address, as a selection.
  function wholeLink(p, href) {
    const b = E.byId(p.bid), runs = p.cell ? b?.rows?.[p.cell[0]]?.[p.cell[1]] : b?.inl;
    if (!runs) return null;
    let at = 0;
    const spans = runs.map((r) => { const n = r.atom ? 1 : (r.text || "").length; at += n; return [at - n, at, r.link]; });
    let k = spans.findIndex(([a, z, l]) => l === href && a <= p.off && p.off <= z), j = k;
    if (k < 0) return null;
    while (k > 0 && spans[k - 1][2] === href) k--;
    while (j + 1 < spans.length && spans[j + 1][2] === href) j++;
    return { a: { ...p, off: spans[k][0] }, f: { ...p, off: spans[j][1] } };
  }

  function linkMenu(anchor) {
    const s = E.state();
    if (s?.link) {
      // From the keyboard (Cmd+K) the button may be out of sight: the menu hangs under the caret instead.
      const ar = anchor?.getBoundingClientRect?.();
      const cr = !(ar && (ar.width || ar.height)) ? E.caretRect?.() : null;
      return openMenu(cr ? null : anchor, [
        { label: "Edit link", icon: "edit", onSelect: () => linkCard(anchor, s.link) },
        { label: "Open link", icon: "open", onSelect: () => openLink(s.link) },
        { label: "Remove link", icon: "x", onSelect: () => {
          const sel = E.lastSel, w = sel && sel.a.bid === sel.f.bid && sel.a.off === sel.f.off ? wholeLink(sel.a, s.link) : null;
          if (w) { E.setSel(w.a, w.f); E.setMark("link", null); E.setSel(w.f); } else E.setMark("link", null);
        } },
      ], cr ? { x: cr.left, y: cr.bottom + 6 } : undefined);
    }
    linkCard(anchor, "");
  }
  // A link in the doc (#heading, #tab=..&h=..) goes there in this doc; any other opens in a new tab.
  function openLink(href) {
    if (!safeHref(href)) return;
    if (href.startsWith("#")) { page.follow?.(href); return; }
    // A link to a heading or tab of this same doc (a heading's Copy link) stays in this page.
    try { const u = new URL(href, location.href); if ((u.origin === location.origin || u.origin === page.origin?.()) && u.pathname === page.docPath && u.hash && page.follow?.(u.hash)) return; } catch {}
    // Another render of his: here, in the tab row (Cmd: beside), and Back comes back (viewer/tabs.js).
    if (renderOf(href)) { followRender(href).then((r) => { if (r === "not yours") toast("That render isn't one of yours, or it's gone."); }); return; }
    window.open(href, "_blank", "noopener");
  }
  // A click on a link while writing: where it goes, with Open, Copy, Edit and Remove. The caret stays where it was put.
  function linkPeek(linkEl, href) {
    const tx = linkEl.closest(".tx"), blk = linkEl.closest(".blk");
    if (!tx || !blk || ro()) return;
    // A link with a bold word or a comment on part of it is several <a>s in a row: the card works on all of them.
    const spans = [...tx.querySelectorAll("a[data-href]")].filter((a) => a.dataset.href === href).map((a) => {
      const r = document.createRange();
      r.setStart(tx, 0); r.setEndBefore(a);
      const s0 = E.plainLen(r.cloneContents());
      return { a, s: s0, e: s0 + E.plainLen(a) };
    });
    const k = spans.findIndex((x) => x.a === linkEl);
    let i0 = k, i1 = k;
    while (i0 > 0 && spans[i0 - 1].e === spans[i0].s) i0--;
    while (i1 < spans.length - 1 && spans[i1].e === spans[i1 + 1].s) i1++;
    const start = spans[i0].s, end = spans[i1].e;
    const cell = linkEl.closest(".cell");
    const pt = (off) => ({ bid: blk.dataset.bid, off, ...(cell ? { cell: [Number(cell.dataset.r), Number(cell.dataset.c)] } : {}) });
    let shown = href;
    const person = /^#person=(.+)$/.exec(href);
    try { if (!href.startsWith("#")) { const u = new URL(href, location.href); shown = u.host + (u.pathname === "/" ? "" : u.pathname) + u.search; } } catch {}
    if (href.startsWith("#")) {
      const p = new URLSearchParams(href.slice(1)), slug = p.get("h") || (p.has("tab") ? "" : decoded(href.slice(1)));
      const name = slug && page.headingName?.(slug);
      if (name) shown = name;
    }
    if (person) {
      // A person has no page to open: who it is, and taking it out again.
      const name = decoded(person[1]);
      const pc = openCard(linkEl, `<div class="lk-peek">${DI.at}<span class="lp-url">${esc(name)}</span><button type="button" class="icon-btn" data-a="remove" aria-label="Only their name" data-tip="Only their name">${icon("x", 14)}</button></div>`, "lk-card");
      pc.addEventListener("mousedown", (e) => e.preventDefault());
      pc.querySelector("[data-a]").addEventListener("click", () => { closeCard(); if (page.suggesting?.()) { toast("Switch to Editing to change the link"); return; } E.setSel(pt(start), pt(end)); E.setMark("link", null); E.setSel(pt(end)); });
      return;
    }
    const c = openCard(linkEl, `<div class="lk-peek">${icon(href.startsWith("#") ? "link" : "globe", 14)}
        <a class="lp-url" href="${esc(safeHref(href) || "#")}" title="${esc(href)}">${esc(shown)}</a>
        <button type="button" class="icon-btn" data-a="copy" aria-label="Copy link" data-tip="Copy link">${icon("copy", 14)}</button>
        ${linkEl.dataset.bare ? "" : `<button type="button" class="icon-btn" data-a="edit" aria-label="Edit link" data-tip="Edit link">${icon("edit", 14)}</button>
        <button type="button" class="icon-btn" data-a="remove" aria-label="Remove link" data-tip="Remove link">${icon("x", 14)}</button>`}</div>`, "lk-card");
    c.addEventListener("mousedown", (e) => { if (!e.target.closest("a")) e.preventDefault(); });
    c.addEventListener("click", (e) => {
      if (e.target.closest(".lp-url")) { e.preventDefault(); closeCard(); openLink(href); return; }
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "copy") { const full = href.startsWith("#") ? (page.origin?.() || location.origin) + location.pathname + href : href; navigator.clipboard?.writeText(full); closeCard(); return; }
      if ((a === "edit" || a === "remove") && page.suggesting?.()) { closeCard(); toast("Switch to Editing to change the link"); return; }
      if (a === "edit") { E.setSel(pt(start), pt(end)); linkCard(linkEl, href); return; }
      if (a === "remove") { closeCard(); E.setSel(pt(start), pt(end)); E.setMark("link", null); E.setSel(pt(end)); }
    });
    // Typing goes to the doc and the card gets out of the way.
    const away = (e) => { if (!card || card !== c) return E.root.removeEventListener("keydown", away, true); if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter" || e.key === "Escape") { closeCard(); E.root.removeEventListener("keydown", away, true); } };
    E.root.addEventListener("keydown", away, true);
  }
  function linkCard(anchor, value) {
    const sel = E.lastSel;
    // Under the words being linked, not over them.
    const gs = getSelection(), wr = gs.rangeCount && E.root.contains(gs.anchorNode) ? gs.getRangeAt(0).getBoundingClientRect() : null;
    if (wr && (wr.width || wr.height)) anchor = { left: wr.left, top: wr.top, bottom: wr.bottom };
    else {
      // Nothing selected (Cmd+K on an empty line): under the caret, not in the window's corner.
      const cr = E.caretRect?.(), ar = anchor?.getBoundingClientRect?.();
      if (cr && (cr.top || cr.height) && !(ar && (ar.width || ar.height))) anchor = { left: cr.left, top: cr.top, bottom: cr.bottom };
    }
    const c = openCard(anchor, `<form class="lk"><input type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="Paste or type a link" value="${esc(value)}" aria-label="Link"><button type="submit" class="btn primary">Apply</button></form>`);
    const input = c.querySelector("input");
    input.focus();
    c.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const typed = input.value.trim(), v = typedHref(typed);
      if (typed && !v) { toast("That isn't a web address. Paste the whole link.", { error: true }); input.focus(); return; }
      closeCard();
      if (sel) E.setSel(sel.a, sel.f);
      // With no words selected the address goes in as a link, as a pasted one does.
      if (sel && sel.a.bid === sel.f.bid && sel.a.off === sel.f.off && String(sel.a.cell || "") === String(sel.f.cell || "")) {
        // Editing the link the caret is in: the whole link takes the new address (or loses it).
        if (value) {
          const w = wholeLink(sel.a, value);
          if (w) { E.setSel(w.a, w.f); E.setMark("link", v || null); E.setSel(w.f); }
          return;
        }
        if (v) E.insertInline([{ text: v, link: v }]);
        return;
      }
      E.setMark("link", v || null);
      // Typing goes on after the linked words; they stay as they are.
      if (sel) E.setSel(sel.f);
    });
  }

  // The style menu: Styles (Body, Heading 1 to 6, Font styles ▸) and Custom (a font and a size in pt).
  function styleCard(anchor) {
    const s = E.state() || {};
    const sel = E.lastSel;
    const c = openCard(anchor, `<div class="sc-tabs" role="tablist"><button type="button" role="tab" data-t="styles" aria-selected="true">Styles</button><button type="button" role="tab" data-t="custom" aria-selected="false">Custom</button></div>
      <div class="sc-pane" data-p="styles">
        ${[["p", "Body", "⌥⌘0"], ["h1", "Heading 1", "⌥⌘1"], ["h2", "Heading 2", "⌥⌘2"], ["h3", "Heading 3", "⌥⌘3"], ["h4", "Heading 4", "⌥⌘4"], ["h5", "Heading 5", "⌥⌘5"], ["h6", "Heading 6", "⌥⌘6"]].map(([t, l, k]) => `<button type="button" class="sc-row sc-${t}" data-type="${t}"><span class="label">${l}</span>${(s.type || "p") === t ? `<span class="tick">${icon("check", 14)}</span>` : ""}<span class="hint">${K(k)}</span></button>`).join("")}
        <hr><button type="button" class="sc-row" data-fonts="1"><span class="label">Font styles</span><span class="hint">${esc(fontSummary())}</span>${icon("right", 14)}</button>
      </div>
      <div class="sc-pane" data-p="custom" hidden>
        <label class="sc-field"><span>Font</span><select>${FONTS.map((f) => `<option value="${esc(f.id)}"${s.font === f.id ? " selected" : ""}>${esc(f.label)}</option>`).join("")}<option value=""${!s.font ? " selected" : ""}>Default</option></select></label>
        <label class="sc-field"><span>Size</span><input type="number" min="6" max="96" step="1" value="${esc(s.size || "")}" placeholder="11"><span class="unit">pt</span></label>
        <button type="button" class="btn primary sc-apply">Apply</button>
      </div>`, "sc-card");
    c.addEventListener("click", (e) => {
      const t = e.target.closest("[data-t]");
      if (t) {
        for (const x of c.querySelectorAll("[data-t]")) x.setAttribute("aria-selected", String(x === t));
        for (const p of c.querySelectorAll(".sc-pane")) p.hidden = p.dataset.p !== t.dataset.t;
        return;
      }
      const row = e.target.closest("[data-type]");
      if (row) { closeCard(); if (sel) E.setSel(sel.a, sel.f); E.setType(row.dataset.type, { force: true }); syncBar(); return; }
      if (e.target.closest("[data-fonts]")) { fontStyles(e.target.closest("[data-fonts]")); return; }
      if (e.target.closest(".sc-apply")) {
        const font = c.querySelector("select").value || null;
        const size = Number(c.querySelector("input").value) || null;
        closeCard();
        if (sel) E.setSel(sel.a, sel.f);
        E.setMark("font", font);
        if (sel) E.setSel(sel.a, sel.f);
        E.setMark("size", size);
        syncBar();
      }
    });
  }
  const fontSummary = () => { const f = page.fonts(); const n = (v) => FONTS.find((x) => x.id === v)?.label || v; return f.headings === f.body ? n(f.body) : `${n(f.headings)}, ${n(f.body)}`; };

  // Font styles ▸: the doc's fonts for headings and body (All, Headings, Body), with a search.
  function fontStyles(anchor) {
    const r = anchor.getBoundingClientRect();
    let tab = "all";
    const c = openCard({ getBoundingClientRect: () => ({ left: r.right + 6, right: r.right + 6, top: r.top - 40, bottom: r.top - 40 }) }, `<div class="sc-tabs" role="tablist">${["all", "headings", "body"].map((t) => `<button type="button" role="tab" data-ft="${t}" aria-selected="${t === "all"}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>
      <input type="search" class="fs-search" placeholder="Search fonts" aria-label="Search fonts"><div class="fs-list"></div>`, "fs-card");
    const list = c.querySelector(".fs-list"), q = c.querySelector(".fs-search");
    const draw = () => {
      const f = page.fonts();
      const cur = tab === "headings" ? f.headings : tab === "body" ? f.body : f.headings === f.body ? f.body : null;
      const w = q.value.trim().toLowerCase();
      list.innerHTML = FONTS.filter((x) => !w || x.label.toLowerCase().includes(w)).map((x) => `<button type="button" class="sc-row" data-font="${esc(x.id)}"><span class="label" style="font-family:${esc(x.css)}">${esc(x.label)}</span>${x.hint ? `<span class="hint">${x.hint}</span>` : ""}${cur === x.id ? `<span class="tick">${icon("check", 14)}</span>` : ""}</button>`).join("");
    };
    draw();
    q.addEventListener("input", draw);
    c.addEventListener("click", (e) => {
      const t = e.target.closest("[data-ft]");
      if (t) { tab = t.dataset.ft; for (const x of c.querySelectorAll("[data-ft]")) x.setAttribute("aria-selected", String(x === t)); draw(); return; }
      const fb = e.target.closest("[data-font]");
      if (!fb) return;
      const v = fb.dataset.font;
      page.setFonts(tab === "headings" ? { headings: v } : tab === "body" ? { body: v } : { headings: v, body: v });
      draw();
    });
  }

  // A date: change it; a dropdown: pick, or edit its choices; an equation in the line: its LaTeX.
  function atomCard(atomEl, b, atom, replace) {
    if (atom.atom === "math") {
      const c = openCard(atomEl, `<form class="lk"><input type="text" value="${esc(atom.tex)}" aria-label="Equation, in LaTeX" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace"><button type="submit" class="btn primary">Set</button><button type="button" class="btn" data-x="1">Remove</button></form>`);
      const inp = c.querySelector("input");
      inp.focus(); inp.select();
      c.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); const v = inp.value.trim(); closeCard(); if (v) replace({ ...atom, tex: v }); });
      c.querySelector("[data-x]").addEventListener("click", () => { closeCard(); replace(null); });
      return;
    }
    if (atom.atom === "date") {
      const c = openCard(atomEl, `<form class="lk"><input type="date" value="${esc(atom.value)}" aria-label="Date"><button type="submit" class="btn primary">Set</button><button type="button" class="btn" data-x="1">Remove</button></form>`);
      c.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); const v = c.querySelector("input").value; closeCard(); if (v) replace({ ...atom, value: v }); });
      c.querySelector("[data-x]").addEventListener("click", () => { closeCard(); replace(null); });
      return;
    }
    if (atom.atom === "select") {
      openMenu(atomEl, [
        ...atom.options.map((o, k) => ({ label: o || "(empty)", checked: k === atom.selected, onSelect: () => replace({ ...atom, selected: k }) })),
        "-",
        { label: "Edit options…", icon: "edit", onSelect: () => {
          const c = openCard(atomEl, `<form class="opts"><div class="cc-title">Options, one per line</div><textarea rows="5">${esc(atom.options.join("\n"))}</textarea><div class="row"><button type="button" class="btn" data-x="1">Remove</button><button type="submit" class="btn primary">Save</button></div></form>`);
          const ta = c.querySelector("textarea");
          ta.focus();
          c.querySelector("form").addEventListener("submit", (e) => {
            e.preventDefault();
            const options = ta.value.split("\n").map((x) => x.trim()).filter(Boolean);
            closeCard();
            if (options.length) replace({ ...atom, options, selected: Math.min(atom.selected, options.length - 1) });
          });
          c.querySelector("[data-x]").addEventListener("click", () => { closeCard(); replace(null); });
        } },
      ]);
    }
    if (atom.atom === "fn") {
      const def = E.blocks.find((x) => x.type === "footnote" && x.fid === atom.id);
      if (def) { E.caret(def.id, plainOf(def).length); E.els.get(def.id)?.scrollIntoView({ block: "center", behavior: glide() }); }
    }
  }

  function codeLang(anchor, b, langs, set) {
    openMenu(anchor, langs.map((l) => ({ label: l === "auto" ? "Plain text" : l, checked: (b.lang && b.lang !== "plain" ? b.lang : "auto") === l, onSelect: () => set(l) })));
  }

  // ---------- the bottom toolbar

  const dock = document.createElement("div");
  dock.className = "doc-dock";
  dock.setAttribute("role", "toolbar");
  dock.setAttribute("aria-label", "Insert");
  dock.innerHTML = `
    <button type="button" class="icon-btn" data-d="table" aria-label="Table" data-tip="Table" data-tip-pos="top">${DI.table}</button>
    <button type="button" class="icon-btn wide" data-d="media" aria-label="Picture or video" aria-haspopup="menu" data-tip="Picture or video" data-tip-pos="top">${DI.media}${icon("down", 12)}</button>
    <button type="button" class="icon-btn wide" data-d="list" aria-label="Lists" aria-haspopup="menu" data-tip="Lists" data-tip-pos="top">${icon("bullets", 16)}${icon("down", 12)}</button>
    <button type="button" class="icon-btn wide" data-d="plus" aria-label="Insert" aria-haspopup="menu" data-tip="Insert" data-tip-pos="top">${icon("plus", 16)}${icon("down", 12)}</button>
    <button type="button" class="icon-btn" data-d="more" aria-label="Words and fonts" aria-haspopup="dialog" data-tip="Words and fonts" data-tip-pos="top">${icon("more", 16)}</button>
    <button type="button" class="text-btn dock-edit" data-d="edit" data-tip="Change this doc: Editing" data-tip-pos="top">${icon("edit", 15)}Edit</button>
    <span class="sep"></span>
    <button type="button" class="text-btn" data-d="ask" data-tip="Ask your agent about this doc" data-tip-pos="top">${icon("sparkle", 15)}Ask agent</button>`;
  document.body.append(dock);
  // On a phone the bar gets out of the way of the words while you read down, and comes back when you scroll up or reach the end.
  const phone = matchMedia("(max-width: 640px)");
  let lastTop = stage?.scrollTop || 0;
  stage?.addEventListener("scroll", () => {
    const top = stage.scrollTop, dy = top - lastTop;
    if (Math.abs(dy) < 8) return;
    lastTop = top;
    const atEnd = top + stage.clientHeight > stage.scrollHeight - 80;
    dock.classList.toggle("tucked", (phone.matches || !!page.reading?.()) && dy > 0 && !atEnd);
  }, { passive: true });
  dock.addEventListener("mousedown", (e) => e.preventDefault());
  dock.addEventListener("click", (e) => {
    const b = e.target.closest("[data-d]");
    if (!b) return;
    const d = b.dataset.d;
    if (d === "ask") { page.ask(); return; }
    if (d === "edit") { page.edit?.(); return; }
    if (ro() && d !== "more") { toast(page.reading?.() ? "Viewing. Choose Edit to change the doc" : "Read-only. Duplicate to edit."); return; }
    if (d === "table") run("table");
    if (d === "media") openMenu(b, [
      { label: "Picture…", iconHtml: DI.media, onSelect: () => run("image") },
      { label: "Video…", iconHtml: DI.video, onSelect: () => run("video") },
    ]);
    if (d === "list") { if (page.suggesting?.()) toast("Switch to Editing to make a list"); else openMenu(b, [...(touchOnly.matches ? lineItems() : []), ...listItems()]); }
    if (d === "plus") openMenu(b, [
      { label: "Chart", iconHtml: DI.chart, onSelect: () => run("chart") },
      { label: "Chart from a sheet…", iconHtml: DI.chart, onSelect: () => page.art?.fromSheet(b) },
      { label: "Diagram", iconHtml: DI.diagram, onSelect: () => run("diagram") },
      "-",
      { label: "Code block", iconHtml: DI.code, onSelect: () => run("code") },
      { label: "Divider", iconHtml: DI.divider, onSelect: () => run("divider") },
      { label: "Page break", iconHtml: DI.pagebreak, onSelect: () => run("pagebreak") },
      { label: "Table of contents", iconHtml: DI.toc, onSelect: () => run("toc") },
      "-",
      ...(page.at ? [{ label: "Person, date, tab or render", iconHtml: DI.at, hint: "@", onSelect: () => page.at.start("at") }, { label: "Emoji", iconHtml: DI.emoji, hint: ":", onSelect: () => page.at.start("emoji") }] : []),
      { label: "Dropdown", iconHtml: DI.select, onSelect: () => run("select") },
      { label: "Date", iconHtml: DI.date, onSelect: () => run("date") },
      { label: "Footnote", iconHtml: DI.footnote, onSelect: () => run("footnote") },
    ]);
    if (d === "more") moreCard(b);
  });

  function moreCard(anchor) {
    const { words, chars } = E.words();
    const c = openCard(anchor, `<div class="wc"><strong>${words.toLocaleString()} word${words === 1 ? "" : "s"}</strong> in this tab · ${chars.toLocaleString()} character${chars === 1 ? "" : "s"}</div><hr>
      <button type="button" class="sc-row" data-fonts="1"><span class="label">Font styles</span><span class="hint">${esc(fontSummary())}</span>${icon("right", 14)}</button>
      ${page.setWide ? `<label class="ol-pin more-wide"><span>Wide page</span><input type="checkbox" role="switch" ${page.wide() ? "checked" : ""} ${ro() ? "disabled" : ""}></label>` : ""}`, "more-card");
    c.querySelector(".more-wide input")?.addEventListener("change", (e) => { page.setWide(e.target.checked); e.target.checked = page.wide(); });
    c.querySelector("[data-fonts]").addEventListener("click", (e) => {
      openMenu(e.currentTarget, [
        { label: "Serif", checked: page.fonts().body === "serif", onSelect: () => page.setFonts({ body: "serif", headings: "serif" }) },
        { label: "Sans", checked: page.fonts().body === "sans", onSelect: () => page.setFonts({ body: "sans", headings: "serif" }) },
      ]);
    });
    const r = anchor.getBoundingClientRect();
    c.style.top = Math.max(8, r.top - c.offsetHeight - 10) + "px";
  }

  // ---------- the drag handle

  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "doc-handle";
  handle.setAttribute("aria-label", "Drag to move, click for the block's menu");
  handle.innerHTML = DI.grip;
  handle.hidden = true;
  stage.append(handle);
  let hoverId = null;
  // A touch screen gets the handle beside the block with the caret, not under the pointer: Safari sends a tap's
  // mousemove first, and a handle shown then makes it drop the tap (the first tap on a paragraph put no caret there).
  const touchOnly = matchMedia("(hover: none)"), touch = touchOnly;
  // Deleted from its menu: on a phone, which has no keys for it, with an Undo in reach, as on a whiteboard.
  function goes(id) {
    E.removeBlock(id);
    if (!touch.matches) return;
    const back = E.undoOnly();
    toast("Deleted", { action: { label: "Undo", onClick: () => { if (!back()) toast("Couldn't undo that: something changed since. Undo is in the ··· menu"); } } });
  }
  stage.addEventListener("mousemove", (e) => {
    if (ro() || dragging || touchOnly.matches || page.suggesting?.()) return;
    placeHandle(e.target.closest?.(".blk"), e.target);
  });
  document.addEventListener("selectionchange", () => {
    if (!touchOnly.matches || ro() || dragging) return;
    // While suggesting the handle stays away (moving or turning blocks would change the doc as it is).
    if (page.suggesting?.()) { handle.hidden = true; return; }
    const n = document.getSelection()?.anchorNode;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    let blk = el?.closest?.(".blk");
    while (blk && blk.parentNode !== E.root) blk = blk.parentElement?.closest(".blk");
    if (blk || !el?.closest?.(".doc-handle, .menu")) placeHandle(blk, el);
  });
  // The last cell of a table the pointer was over: the table's menu does its row and column ones on it.
  let hoverCell = null;
  function placeHandle(blk, target) {
    if (blk && blk.parentNode === E.root && !blk.classList.contains("hidden")) {
      if (hoverId !== blk.dataset.bid) hoverCell = null;
      const c = target?.closest?.(".cell[data-r]");
      if (c && blk.contains(c)) hoverCell = [Number(c.dataset.r), Number(c.dataset.c)];
      hoverId = blk.dataset.bid;
      const r = blk.getBoundingClientRect(), s = stage.getBoundingClientRect();
      const tx = blk.querySelector(":scope > .tx, :scope > figure, :scope > hr, :scope > .tbl-wrap, :scope > .code-head, :scope > nav") || blk;
      const lineTop = tx.getBoundingClientRect().top;
      const lh = /^(table|code|chart|diagram)$/.test(blk.dataset.type) ? 22 : Math.min(28, parseFloat(getComputedStyle(tx).lineHeight) || 24);
      handle.style.top = (lineTop - s.top + stage.scrollTop + lh / 2 - 11) + "px";
      handle.style.left = Math.max(touch.matches ? 0 : -Infinity, r.left - s.left - 26) + "px";
      handle.hidden = false;
    } else if (!target?.closest?.(".doc-handle")) handle.hidden = true;
  }
  stage.addEventListener("mouseleave", () => { if (!dragging) handle.hidden = true; });
  // On a touch screen there's no hover: the handle shows beside a table while the caret is in it, and beside a picture,
  // rule or contents list once tapped, so a phone can reach their menu (delete, header row, borders).
  const touchHandle = (blk) => {
    if (!touch.matches || ro() || page.suggesting?.() || !blk || blk.parentNode !== E.root) { if (touch.matches) handle.hidden = true; return; }
    hoverId = blk.dataset.bid;
    const r = blk.getBoundingClientRect(), s = stage.getBoundingClientRect();
    handle.style.top = (r.top - s.top + stage.scrollTop + 2) + "px";
    handle.style.left = Math.max(0, r.left - s.left - 24) + "px";
    handle.hidden = false;
  };
  document.addEventListener("selectionchange", () => {
    if (!touch.matches || dragging) return;
    const n = getSelection().anchorNode;
    const cell = n && E.root.contains(n) ? (n.nodeType === 1 ? n : n.parentElement)?.closest(".cell") : null;
    if (cell) touchHandle(cell.closest(".blk"));
    else if (!handle.hidden && (!E.byId(hoverId) || E.byId(hoverId).type === "table")) handle.hidden = true;
  });
  E.root.addEventListener("click", (e) => {
    if (!touch.matches) return;
    const blk = e.target.closest?.(".blk");
    // (A tap in words is the caret's block: the selectionchange above puts the handle there.)
    if (blk && /^(image|divider|toc|chart|diagram|pending)$/.test(blk.dataset.type)) touchHandle(blk);
    else if (!blk && !e.target.closest?.(".cell")) handle.hidden = true;
  });

  let dragging = null;
  handle.addEventListener("pointerdown", (e) => {
    if (!hoverId) return;
    e.preventDefault();
    const id = hoverId;
    const start = { x: e.clientX, y: e.clientY };
    let moved = false, line = null, to = null;
    handle.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      moved = true;
      dragging = id;
      E.els.get(id)?.classList.add("dragging");
      if (!line) { line = document.createElement("div"); line.className = "doc-drop"; stage.append(line); }
      // Where it would land: before the block under the pointer, or after it in its lower half.
      const els = E.blocks.map((b) => E.els.get(b.id)).filter((el) => el && !el.classList.contains("hidden"));
      let target = els.length, y = 0;
      for (let k = 0; k < els.length; k++) {
        const r = els[k].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { target = E.indexOf(els[k].dataset.bid); y = r.top; break; }
        y = r.bottom;
      }
      if (target === els.length) target = E.blocks.length;
      to = target;
      const s = stage.getBoundingClientRect(), root = E.root.getBoundingClientRect();
      line.style.top = (y - s.top + stage.scrollTop - 1) + "px";
      line.style.left = (root.left - s.left) + "px";
      line.style.width = root.width + "px";
    };
    pressDrag(handle, onMove, (cancelled) => {
      line?.remove();
      E.els.get(id)?.classList.remove("dragging");
      dragging = null;
      if (cancelled) return;
      if (moved) { if (to != null) E.moveBlock(id, to); }
      else blockMenu(id);
    });
  });

  // A picture's description (its alt text): read aloud by screen readers and shown when the picture can't load.
  function altCard(id) {
    const b = E.byId(id), el = E.els.get(id);
    if (!b || !el) return;
    const c = openCard(el.querySelector("figure") || el, `<form class="lk"><input type="text" autocomplete="off" placeholder="What the picture shows" value="${esc(b.alt || "")}" aria-label="Description"><button type="submit" class="btn primary">Save</button></form>`);
    const input = c.querySelector("input");
    input.focus(); input.select();
    // Saved or left, the picture is picked again: what is typed next goes on a line under it (not onto the line above).
    const back = () => { closeCard(); page.art?.pickAgain?.(id); };
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); back(); } });
    c.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      // "video" alone is how the doc marks a video: a picture can't be described by that one word.
      if (/^video$/i.test(v)) { toast("Describe it in a few more words"); return; }
      if (v !== (b.alt || "")) E.updateBlock(id, (x) => { x.alt = v; });
      back();
    });
  }

  // The handle's menu: for a table its borders and width, for any block turning into another, duplicating, deleting.
  // anchor: the button it opens from, when it isn't the handle.
  function blockMenu(id, anchor = null) {
    // On a touch screen the handle goes once its menu opens (the block may be deleted or moved from it).
    const hr = (anchor || handle).getBoundingClientRect();
    if (touch.matches) handle.hidden = true;
    const b = E.byId(id);
    if (!b) return;
    const upd = (fn) => E.updateBlock(id, fn);
    // Comment only where a comment can go: a block with words in it (not a table, picture, code or empty line).
    const items = TEXT_TYPES.includes(b.type) && plainOf(b).trim() && page.canComment?.() !== false
      ? [{ label: "Comment", icon: "comment", onSelect: () => { E.selectText(E.indexOf(id), 0, plainOf(b).length); page.comment(); } }] : [];
    if (b.type === "table") {
      const sel = E.getSel();
      const cell = (sel && sel.a.bid === id ? sel.a.cell : null) || (hoverId === id ? hoverCell : null);
      // A comment on the whole row (words selected in a cell get one on those words).
      if (cell && page.canComment?.() !== false) items.push({ label: "Comment on this row", icon: "comment", onSelect: () => page.comment(id, { row: cell[0] }) });
      items.push("-",
        { label: "Full page width", checked: b.width === "full", onSelect: () => upd((x) => { x.width = x.width === "full" ? "" : "full"; }) },
        "-",
        { label: "All borders", checked: (b.borders || "all") === "all", onSelect: () => upd((x) => { x.borders = "all"; }) },
        { label: "Row lines only", checked: b.borders === "rows", onSelect: () => upd((x) => { x.borders = "rows"; }) },
        { label: "No borders", checked: b.borders === "none", onSelect: () => upd((x) => { x.borders = "none"; }) },
        "-",
        { label: "Header row", checked: b.header !== false, onSelect: () => upd((x) => { x.header = x.header === false; }) },
        // A total row: the last row adds up each column of amounts and follows them. Its last row is taken when it
        // already says Total; else a row is put in for it. Off: the row stays with its last figures, as words.
        { label: "Total row", checked: !!b.total, onSelect: () => upd((x) => {
          if (x.total) { x.total = false; return; }
          x.total = true;
          const last = x.rows[x.rows.length - 1], label = plainRuns(last?.[0] || []).trim();
          if (!(x.rows.length > (x.header === false ? 1 : 2) && TOTAL_LABEL.test(label))) x.rows.push(x.rows[0].map((_, k) => (k ? [] : [{ text: "Total", b: true }])));
        }) },
        { label: "Add row", icon: "plus", onSelect: () => E.tableAct(id, "rowAdd", cell) },
        { label: "Add column", icon: "plus", onSelect: () => E.tableAct(id, "colAdd", cell) },
        { label: cell ? "Delete this row" : "Delete the last row", icon: "minus", disabled: b.rows.length < 2, onSelect: () => E.tableAct(id, "rowDel", cell) },
        { label: cell ? "Delete this column" : "Delete the last column", icon: "minus", disabled: b.rows[0].length < 2, onSelect: () => E.tableAct(id, "colDel", cell) },
        "-",
        { label: "Delete table", icon: "trash", danger: true, onSelect: () => goes(id) });
    } else {
      if (TEXT_TYPES.includes(b.type) && b.type !== "footnote") {
        items.push({ label: "Turn into", icon: "refresh", items: [["p", "Body"], ["h1", "Heading 1"], ["h2", "Heading 2"], ["h3", "Heading 3"], ["h4", "Heading 4"], ["h5", "Heading 5"], ["h6", "Heading 6"], ["bullet", "Bulleted list"], ["number", "Numbered list"], ["check", "Checklist"], ["toggle", "Toggle list"], ["quote", "Quote"], ["callout", "Callout"]].map(([t, l]) => ({ label: l, checked: b.type === t, onSelect: () => { E.caret(id, 0); E.setType(t, { force: true }); } })) });
      }
      if (b.type === "image" && !b.video) {
        if (page.canComment?.() !== false) items.push({ label: "Comment", icon: "comment", onSelect: () => page.comment(id) });
        // Its caption is the line in italics, or "Figure 2: ...", right under it (kept with it on a page, in Word and the PDF).
        const nx = E.blocks[E.indexOf(id) + 1], cap = nx?.type === "p" && isCaption(nx.inl) ? nx : null;
        items.push({ label: cap ? "Edit the caption" : "Add a caption", icon: "text", onSelect: () => {
          if (cap) { E.caret(cap.id, plainOf(cap).length); E.els.get(cap.id)?.scrollIntoView({ block: "nearest" }); return; }
          if (E.held("add a caption")) return;
          const n = E.blocks.slice(0, E.indexOf(id) + 1).filter(isPicture).length;
          E.setSel({ bid: id, off: 0 });
          E.insertBlocks([{ type: "p", inl: [{ text: `Figure ${n}: ` }], indent: 0, attrs: {} }]);
        } });
        items.push({ label: "Replace the picture…", icon: "refresh", onSelect: () => {
          const input = document.createElement("input");
          input.type = "file"; input.accept = "image/*";
          input.addEventListener("change", () => { if (input.files[0]) E.replaceMedia(id, input.files[0]); });
          input.click();
        } });
        items.push({ label: "Describe the picture", icon: "edit", onSelect: () => altCard(id) });
        // Smaller pictures sit in the middle of the page; Original is as big as it is, up to the page's width.
        // (Set left or right it needs a share of the page: no Original.)
        items.push({ label: "Size", icon: "image", items: [[33, "Small"], [50, "Medium"], [75, "Large"], [0, "Original"]].filter(([w]) => w || !b.float).map(([w, l]) => ({ label: l, checked: (b.width || 0) === w, onSelect: () => upd((x) => { if (w) x.width = w; else delete x.width; }) })) });
        // Left or right: the words go beside it (a picture that was full width becomes half the page to leave them room).
        items.push({ label: "Position", icon: "alignLeft", items: [["", "In the middle"], ["left", "Left, words beside it"], ["right", "Right, words beside it"]].map(([f, l]) => ({ label: l, checked: (b.float || "") === f, onSelect: () => upd((x) => {
          if (f) { if (!x.float) x.preFloatWidth = x.width || 0; x.float = f; if (!x.width || x.width > 75) x.width = 50; }
          else { delete x.float; if (x.preFloatWidth != null) { if (x.preFloatWidth) x.width = x.preFloatWidth; else delete x.width; delete x.preFloatWidth; } }
        }) })) });
      }
      const art = isArt(b) && page.art;
      if (art) {
        if (page.canComment?.() !== false) items.push({ label: "Comment", icon: "comment", onSelect: () => page.comment(id) });
        items.push(...art.menuItems(id));
      }
      if (b.type === "callout") items.push({ label: "Callout type", icon: "palette", items: ["note", "tip", "important", "warning", "caution"].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), checked: (b.kind || "note") === k, onSelect: () => upd((x) => { x.kind = k; }) })) });
      // Move up and down, as Cmd+Shift+Up and Down do (art moves by its own panel)
      if (!art) { const i = E.indexOf(id); items.push("-", { label: "Move up", icon: "up", hint: "⌃⇧↑", disabled: i <= 0, onSelect: () => E.moveBy(id, -1) }, { label: "Move down", icon: "down", hint: "⌃⇧↓", disabled: i >= E.blocks.length - 1, onSelect: () => E.moveBy(id, 1) }); }
      items.push("-", { label: "Duplicate", icon: "copy", onSelect: () => { if (art) { art.duplicate(id); return; } if (E.held("duplicate it")) return; const i = E.indexOf(id); const c = JSON.parse(JSON.stringify({ ...b, id: undefined, fromSrc: undefined })); c.raw = null; E.remember(true); E.blocks.splice(i + 1, 0, ...[c].map((x) => { delete x.id; return x; })); E.setBlocks(E.blocks, { keepHistory: true }); E.changed("shape"); } },
        { label: "Delete", icon: "trash", danger: true, onSelect: () => goes(id) });
    }
    const r = hr;
    while (items[0] === "-") items.shift();
    openMenu(null, items, { x: r.left, y: r.bottom + 4 });
  }

  return {
    openSlash, blockMenu, altCard, slashTyped, slashKey, closeSlash, showBar, hideBar, syncBar, atomCard, codeLang, run, closeCard, linkPeek, openLink,
    get dock() { return dock; }, get bar() { return bar; }, handle,
    destroy() { bar.remove(); dock.remove(); handle.remove(); closeSlash(); closeCard(); },
  };
}
