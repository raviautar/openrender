// OpenRender inside a board, part two: tables (made with the Table tool, typed in with Tab, + for rows and
// columns, handles that select a column or a row, the cell menu), the element menu (right-click: cut, copy, paste,
// duplicate, lock, copy as PNG, SVG or HTML, properties, group, wrap, scale, flip, fill and border, order, delete)
// and its shortcuts, and moving and sizing by hand (drag to reorder in a flex or grid, drag to move an absolutely
// placed element with snapping, corner and side handles, arrow keys). Every change is a list of edits written
// into the board's file through inspect.js (commit, commitEdits), with one undo step each.

import { icon, esc, toast, openMenu, store, whenUsed } from "./ui.js";
import * as B from "./board-source.js";
import * as T from "./board-edits.js";
import { serverInfo } from "./server-info.js";
import { typedHref } from "./links.js";
import { K, pressed, guidesOn } from "./keys.js";
import { later } from "./later.js";

const SAME = later("./same-part.js", { rare: true });
const key = (p) => (p ? p.join(".") : "");
const TABLEY = new Set(["td", "th", "tr", "table", "tbody", "thead", "tfoot"]);
const CLIP = "oa-element-clip", PROPS = "oa-element-props";
const RO = "Read-only. Duplicate to edit.";

// The left or top that lines a box (r) up in its parent's content. p: the parent's box, padding [t, r, b, l] and border
// [top, left]; from: the corner its left and top count from, which is another box's when the parent isn't positioned.
export function alignedAt(which, r, p, from) {
  const x0 = p.rect.x + p.border[1] + p.padding[3], y0 = p.rect.y + p.border[0] + p.padding[0];
  const w = p.rect.w - p.padding[1] - p.padding[3] - p.border[1] * 2, h = p.rect.h - p.padding[0] - p.padding[2] - p.border[0] * 2;
  const left = { left: x0, center: x0 + (w - r.w) / 2, right: x0 + w - r.w }[which], top = { top: y0, middle: y0 + (h - r.h) / 2, bottom: y0 + h - r.h }[which];
  return left != null ? { left: Math.round(left - from.x) + "px" } : { top: Math.round(top - from.y) + "px" };
}

export function initInspectMore(X) {
  const { D, I, marks } = X;
  const M = { table: null, srcOf: new Map(), sib: null, guides: [], line: null, ghost: null, menuAt: null, drag: null };

  // An undo or redo moves it back: the next nudge goes on from where the board says it is.
  D.on?.("undid", () => { M.nudged = null; });
  const board = () => D.canvas.boards[I.file];
  const toScreen = (x, y) => { const b = board(); return D.toScreen(b.x + x, b.y + y); };
  const can = () => !X.readOnly && !!I.src;
  const locked = () => !!I.node?.locked;
  const isCell = () => I.info?.tag === "td" || I.info?.tag === "th";

  // ---------- what is selected: its parent's layout and, in a table, the table's cells

  function selected() {
    I.tableSel = null;
    M.table = null;
    M.sib = null;
    const file = I.file, run = I.run;
    X.ask(file, "siblings", { path: run }).then((s) => { if (I.active && I.file === file && key(I.run) === key(run)) { M.sib = s; X.draw(); } });
    if (TABLEY.has(I.info?.tag)) loadTable();
  }

  async function loadTable() {
    const file = I.file, run = I.run;
    const t = await X.ask(file, "table", { path: run });
    if (!t || !I.active || I.file !== file || key(I.run) !== key(run)) return;
    const m = await X.model(file).catch(() => null);
    M.srcOf = new Map();
    for (const row of t.rows) for (const c of row.cells) M.srcOf.set(key(c.path), m?.byRun.get(key(c.path))?.src || null);
    M.table = t;
    X.draw();
  }

  function left() {
    Object.assign(M, { table: null, sib: null, guides: [], line: null, ghost: null, drag: null });
    I.tableSel = null;
    I.dragging = false;
  }

  // The cell selected: its row and column in the table.
  function cellAt() {
    const t = M.table;
    if (!t) return null;
    for (let r = 0; r < t.rows.length; r++) {
      const c = t.rows[r].cells.findIndex((x) => key(x.path) === key(I.run));
      if (c >= 0) return { r, c };
    }
    return null;
  }

  // The cells a change goes to when a row or a column is selected.
  // What a change from the bar goes to: a table's row or column; several picked (Shift-click, a box drawn): a look (a
  // fill, a colour, a size, a lock) goes to all of them as one step, as in Figma, the words only to the one typed in.
  function targets(patch = null) {
    const t = M.table, s = I.tableSel;
    if ((!t || !s) && I.also?.length && patch && patch.text == null) return [{ run: I.run, src: I.src, tag: I.info?.tag }, ...I.also.filter((o) => o.src).map((o) => ({ run: o.run, src: o.src }))];
    if (!t || !s) return null;
    const cells = s.kind === "col" ? t.rows.map((row) => row.cells[s.i]).filter(Boolean) : (t.rows[s.i]?.cells || []);
    return cells.map((c) => ({ run: c.path, src: M.srcOf.get(key(c.path)), tag: c.tag })).filter((c) => c.src);
  }

  // ---------- the marks: layout guides, snapping guides, the insertion line, and a table's buttons

  function mk(cls, x, y, w, h) {
    const el = document.createElement("div");
    el.className = cls;
    Object.assign(el.style, { left: x + "px", top: y + "px" });
    if (w != null) el.style.width = w + "px";
    if (h != null) el.style.height = h + "px";
    marks.append(el);
    return el;
  }
  function btn(cls, x, y, html, label, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.innerHTML = html;
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
    Object.assign(b.style, { left: x + "px", top: y + "px" });
    b.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
    b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
    marks.append(b);
    return b;
  }

  function draw() {
    const b = board();
    if (!b) return;
    const z = D.z;
    // Layout guides: the box of the parent the element sits in.
    if (guidesOn() && M.sib && !I.editing) {
      const pr = M.sib.parent.rect, p = toScreen(pr.x, pr.y);
      if (pr.w && pr.h) mk("in-guide-box", p.x, p.y, pr.w * z, pr.h * z);
    }
    // While dragging: snapping guides, the insertion line, the element where it would go.
    if (M.sib && (M.guides.length || M.line)) {
      const pr = M.sib.parent.rect;
      for (const g of M.guides) {
        if (g.x != null) { const p = toScreen(g.x, Math.min(pr.y, g.y0 ?? pr.y)); mk("in-snap v", p.x, p.y, null, Math.max(pr.h, (g.y1 ?? 0) - (g.y0 ?? 0)) * z); }
        else { const p = toScreen(Math.min(pr.x, g.x0 ?? pr.x), g.y); mk("in-snap h", p.x, p.y, Math.max(pr.w, (g.x1 ?? 0) - (g.x0 ?? 0)) * z, null); }
      }
      if (M.line) {
        const l = M.line, p = toScreen(l.x, l.y);
        mk("in-insert" + (l.v ? " v" : " h"), p.x, p.y, l.v ? null : l.len * z, l.v ? l.len * z : null);
      }
    }
    if (M.ghost) { const g = M.ghost, p = toScreen(g.x, g.y); mk("in-ghost", p.x, p.y, g.w * z, g.h * z); }
    // A table: + for a column (right of the header row) and a row (under the first column); while a cell is
    // selected, a handle above its column and left of its row.
    const t = M.table;
    if (!t || I.dragging || !t.rows.length) return;
    const tr = t.rect, head = t.rows[0], first = head.cells[0];
    if (can() && !locked()) {
      const pc = toScreen(tr.x + tr.w, head.rect.y + head.rect.h / 2);
      btn("in-plus", pc.x + 16, pc.y, icon("plus", 14), "Add a column", () => tableAction("colRight", lastCellOf(0)));
      if (first) {
        const pr = toScreen(first.rect.x + first.rect.w / 2, tr.y + tr.h);
        btn("in-plus", pr.x, pr.y + 16, icon("plus", 14), "Add a row", () => tableAction("rowBelow", t.rows[t.rows.length - 1].cells[0]?.path));
      }
    }
    const at = cellAt();
    if (at) {
      const row = t.rows[at.r], cell = row.cells[at.c];
      const ch = toScreen(cell.rect.x + cell.rect.w / 2, tr.y);
      btn("in-handle-btn col" + (I.tableSel?.kind === "col" ? " on" : ""), ch.x, ch.y - 11, '<svg width="14" height="8" viewBox="0 0 14 8" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.2"/><circle cx="7" cy="2" r="1.2"/><circle cx="12" cy="2" r="1.2"/><circle cx="2" cy="6" r="1.2"/><circle cx="7" cy="6" r="1.2"/><circle cx="12" cy="6" r="1.2"/></g></svg>', "Select the column", () => selectLine("col", at.c));
      const rh = toScreen(tr.x, row.rect.y + row.rect.h / 2);
      btn("in-handle-btn row" + (I.tableSel?.kind === "row" ? " on" : ""), rh.x - 11, rh.y, '<svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true"><path d="M1 3h8M1 6h8M1 9h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>', "Select the row", () => selectLine("row", at.r));
    }
    if (I.tableSel) {
      const cells = I.tableSel.kind === "col" ? t.rows.map((r) => r.cells[I.tableSel.i]).filter(Boolean) : t.rows[I.tableSel.i]?.cells || [];
      for (const c of cells) { const p = toScreen(c.rect.x, c.rect.y); mk("in-tint", p.x, p.y, c.rect.w * z, c.rect.h * z); }
    }
  }

  const lastCellOf = (r) => { const row = M.table?.rows[r]; return row?.cells[row.cells.length - 1]?.path; };

  function selectLine(kind, i) {
    I.tableSel = I.tableSel?.kind === kind && I.tableSel.i === i ? null : { kind, i };
    X.draw();
    X.emit();
  }

  // ---------- tables

  // A table where the board was clicked with the Table tool: in the element under the pointer that holds others,
  // as its last element, or at the click when that one places its elements by position.
  async function addTable(file, w, width = null) {
    if (X.readOnly) { toast(RO); return; }
    const b = D.canvas.boards[file];
    if (!b || !(await X.frameReady(file))) { toast("That artboard didn't load. Try again in a moment."); return; }
    const x = w.x - b.x, y = w.y - b.y;
    const drop = await X.ask(file, "drop", { x, y });
    if (!drop) { toast("That artboard didn't answer. Try again, or ask your agent to add the table."); return; }
    const parent = await srcOfRun(file, drop.path);
    if (!parent) { toast("A script made that part: ask your agent to change it"); return; }
    const at = drop.abs ? { left: x - drop.rect.x, top: y - drop.rect.y } : null;
    await X.commitEdits(file, (text) => {
      const r = T.insertAt(text, parent, T.tableHtml({ at, width }));
      return { edits: r.edits, select: r.select.concat(0, 0, 0) };
    }, "New table", { edit: true });
  }

  // A rectangle, an ellipse or words drawn on a board with the canvas tools: an element of the board, placed by
  // position where it was drawn (g: its box on the canvas), so it moves, plays and exports with the board.
  // Words open for typing at once; a shape is selected, and typing on it labels it.
  async function addDrawn(file, kind, g) {
    if (X.readOnly) { toast(RO); return false; }
    const b = D.canvas.boards[file];
    if (!b || !(await X.frameReady(file))) { toast("That artboard didn't load. Try again in a moment."); return false; }
    const html = T.drawnHtml(kind, { left: g.x - b.x, top: g.y - b.y, w: g.w, h: g.h });
    const label = kind === "text" ? "New text" : kind === "oval" ? "New ellipse" : "New rectangle";
    const res = await X.commitEdits(file, (text) => T.insertAt(text, T.topParent(text), html), label, { edit: kind === "text" });
    return !!res;
  }

  async function srcOfRun(file, run) {
    if (!run.length) return [];
    const m = await X.model(file).catch(() => null);
    const n = m?.byRun.get(key(run));
    return n && !n.made ? n.src : null;
  }

  // An action on the table of the cell at `src` (the selected cell when left out).
  async function tableAction(action, run = I.run) {
    if (!can()) { toast(X.readOnly ? RO : "A script made this table: ask your agent to change it"); return; }
    if (locked()) { toast("Locked: unlock it to change it"); return; }
    const src = M.srcOf.get(key(run)) || (key(run) === key(I.run) ? I.src : null) || (await srcOfRun(I.file, run));
    if (!src) return;
    const labels = { rowAbove: "Add row", rowBelow: "Add row", colLeft: "Add column", colRight: "Add column", moveColLeft: "Move column", moveColRight: "Move column",
      moveRowUp: "Move row", moveRowDown: "Move row", header: "Header row", deleteRow: "Delete row", deleteCol: "Delete column", deleteTable: "Delete table" };
    const keepSel = I.tableSel;
    await X.commitEdits(I.file, (text) => T.tableEdits(text, src, action), labels[action] || "Table");
    if (keepSel && /^move/.test(action)) {
      const d = /Right|Down/.test(action) ? 1 : -1;
      I.tableSel = { kind: keepSel.kind, i: keepSel.i + d };
      X.draw();
    }
  }

  // Tab out of a cell: the next one, or a new row after the last.
  async function tab(nav, file = I.file, src = I.src) {
    const m = await X.model(file).catch(() => null);
    if (!m) return;
    const t = T.tableAt(m.text, src);
    if (!t || t.r < 0 || t.c < 0) return;
    const n = T.nextCell(t, t.r, t.c, nav === "prev" ? -1 : 1);
    if (n) { await X.selectBySrc(file, n.path, { edit: true }); return; }
    if (nav !== "next" || !can()) return;
    await X.commitEdits(file, (text) => {
      const tt = T.tableAt(text, src);
      const last = tt.rows[tt.rows.length - 1];
      return T.tableEdits(text, last.cells[0].path, "rowBelow");
    }, "Add row", { edit: true });
  }

  // ---------- the element menu

  const clip = () => { try { return JSON.parse(localStorage.getItem(CLIP) || "null"); } catch { return null; } };
  const hasClip = () => !!clip()?.html;

  // From the keyboard (Shift+F10): at the element's corner, its first item ready.
  function menuHere() {
    if (!I.active) return null;
    const b = board(), r = I.info.rect, at = D.stage.getBoundingClientRect();
    const w = { x: b.x + r.x + Math.min(12 / D.z, r.w / 2), y: b.y + r.y + Math.min(12 / D.z, r.h / 2) }, p = D.toScreen(w.x, w.y);
    const clamp = (v, max) => Math.max(8, Math.min(max - 8, v));
    return menu({ clientX: at.left + clamp(p.x, D.stage.clientWidth), clientY: at.top + clamp(p.y, D.stage.clientHeight), keys: true }, I.file, w);
  }
  async function menu(e, file, w) {
    const b = D.canvas.boards[file];
    if (!b) return;
    const x = w.x - b.x, y = w.y - b.y;
    const r = I.active && I.file === file ? I.info?.rect : null;
    if (!r || x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) {
      const run = await X.ask(file, "hit", { x, y });
      if (run) await X.select(file, run);
    }
    if (!I.active || I.file !== file) return;
    M.menuAt = { x, y };
    // A cell: whether its table has a header row, from the file as it is now (the ✓ on Header row).
    M.head = false;
    if (isCell()) {
      const src = I.src;
      const m = await X.model(file).catch(() => null);
      try { M.head = src && m ? T.headerRowOn(m.text, src) : !!M.table?.rows[0]?.cells.every((c) => c.tag === "th"); } catch { M.head = false; }
      if (!I.active || I.file !== file) return;
    }
    openMenu(null, items(), { x: e.clientX, y: e.clientY, keys: !!e.keys, label: X.describe() });
  }

  function items() {
    const ok = can() && !locked();
    const dis = (cond) => !!cond;
    const out = [];
    if (isCell()) {
      const head = M.head;
      out.push(
        { label: "Insert", icon: "plus", disabled: !ok, items: [
          { label: "Row above", onSelect: () => tableAction("rowAbove") },
          { label: "Row below", onSelect: () => tableAction("rowBelow") },
          { label: "Column left", onSelect: () => tableAction("colLeft") },
          { label: "Column right", onSelect: () => tableAction("colRight") },
        ] },
        { label: "Move", icon: "right", disabled: !ok, items: [
          { label: "Column left", onSelect: () => tableAction("moveColLeft") },
          { label: "Column right", onSelect: () => tableAction("moveColRight") },
          { label: "Row up", onSelect: () => tableAction("moveRowUp") },
          { label: "Row down", onSelect: () => tableAction("moveRowDown") },
        ] },
        "-",
        { label: "Header row", checked: !!head, disabled: !ok, onSelect: () => tableAction("header") },
        "-",
      );
    }
    // (Asked about here, where it is: a design's elements have their tools in the panel, not in a bar by them.)
    if (D.hooks.commentElement) out.push({ label: "Comment", icon: "comment", onSelect: () => X.comment() });
    if (D.hooks.ask && !X.readOnly) out.push({ label: "Ask agent", icon: "sparkle", onSelect: () => X.askAgent() });
    if (out.length && out.at(-1) !== "-") out.push("-");
    out.push(
      { label: "Cut", icon: "copy", hint: K("⌘X"), disabled: dis(!ok), onSelect: () => copy(true) },
      { label: "Copy", icon: "copy", hint: K("⌘C"), onSelect: () => copy(false) },
      { label: D.kind === "slides" ? "Copy link to slide" : "Copy link to artboard", icon: "link", hint: K("⌥⌘L"), onSelect: copyLink },
      { label: "Paste", icon: "page", hint: K("⌘V"), disabled: dis(!can() || !hasClip()), onSelect: () => paste(false) },
      { label: "Paste here", icon: "page", disabled: dis(!can() || !hasClip()), onSelect: () => paste(true) },
      { label: "Duplicate", icon: "copy", hint: K("⌘D"), disabled: dis(!ok), onSelect: () => run("duplicate", "Duplicate", dupArg()) },
      { label: locked() ? "Unlock" : "Lock", icon: locked() ? "unlock" : "lock", hint: K("⇧⌘L"), disabled: dis(!can()), onSelect: toggleLock },
      "-",
      { label: "Copy as", icon: "image", items: [
        { label: "PNG", hint: K("⇧⌘C"), onSelect: copyPng },
        { label: "SVG", onSelect: copySvg },
        { label: "HTML", onSelect: copyHtml },
      ] },
      { label: "Copy properties", icon: "sliders", hint: K("⌥⌘C"), disabled: dis(!I.src), onSelect: copyProps },
      { label: "Paste properties", icon: "sliders", hint: K("⌥⌘V"), disabled: dis(!ok || store(PROPS) == null), onSelect: pasteProps },
      { label: `Same on the other ${D.kind === "slides" ? "slides" : "artboards"}…`, icon: "copy", disabled: dis(!ok || Object.keys(D.canvas.boards).length < 2 || !D.boardText), onSelect: sameOnOthers },
      "-",
      { label: "Group", icon: "group", hint: K("⌘G"), disabled: dis(!ok), onSelect: () => run("group", "Group") },
      { label: "Ungroup", icon: "ungroup", hint: K("⇧⌘G"), disabled: dis(!ok || !I.info?.kids || I.info?.tag !== "div"), onSelect: () => run("ungroup", "Ungroup") },
      { label: "Wrap in", icon: "row", disabled: dis(!ok), items: [
        { label: "Flex", hint: K("⇧A"), onSelect: () => run("wrapFlex", "Wrap in flex") },
        { label: "Grid", onSelect: () => run("wrapGrid", "Wrap in grid") },
      ] },
      { label: "Scale…", icon: "sizeText", hint: "K", disabled: dis(!ok), onSelect: scale },
      "-",
      { label: "Flip", icon: "straight", disabled: dis(!ok), items: [
        { label: "Horizontal", hint: K("⇧H"), onSelect: () => run("flipH", "Flip") },
        { label: "Vertical", hint: K("⇧V"), onSelect: () => run("flipV", "Flip") },
      ] },
      { label: "Swap fill and border", icon: "border", hint: K("⇧X"), disabled: dis(!ok), onSelect: () => run("swapFill", "Swap fill and border") },
      { label: "Remove fill", icon: "none", hint: "X", disabled: dis(!ok), onSelect: () => run("removeFill", "Remove fill") },
      "-",
      { label: "Bring to front", icon: "bringFront", hint: "]", disabled: dis(!ok), onSelect: () => order("front") },
      { label: "Bring forward", icon: "bringFront", hint: K("⌘]"), disabled: dis(!ok), onSelect: () => order("forward") },
      { label: "Send backward", icon: "sendBack", hint: K("⌘["), disabled: dis(!ok), onSelect: () => order("backward") },
      { label: "Send to back", icon: "sendBack", hint: "[", disabled: dis(!ok), onSelect: () => order("back") },
      "-",
    );
    if (isCell()) {
      out.push({ label: "Delete", icon: "trash", danger: true, disabled: !ok, items: [
        { label: "Row", danger: true, onSelect: () => tableAction("deleteRow") },
        { label: "Column", danger: true, onSelect: () => tableAction("deleteCol") },
        { label: "Table", danger: true, onSelect: () => tableAction("deleteTable") },
      ] });
    } else out.push({ label: "Delete", icon: "trash", hint: K("⌫"), danger: true, disabled: !ok, onSelect: () => run("delete", "Delete") });
    return out;
  }

  // ---------- the same piece on the other artboards (same-part.js): which have it, found by what it is, not by its words;
  // they all become like this one, each keeping its own words where they differ, in one undo step. No components: each
  // artboard keeps its own copy, changed once from here.
  async function sameOnOthers() {
    if (!guard()) return;
    const file = I.file, src = I.src, run0 = I.run, boards = D.canvas.boards, word = D.kind === "slides" ? "slide" : "artboard";
    let text, SP;
    try { [text, SP] = await Promise.all([D.boardText(file), whenUsed(SAME())]); } catch (e) { toast(e.message, { error: true }); return; }
    if (!I.active || I.file !== file || key(I.run) !== key(run0)) return;
    const sig = SP.describe(text, src), html = B.outerOf(text, src), place = SP.placeOf(text, src), label = X.describe();
    const order = [...new Set([...(D.canvas.order || []), ...Object.keys(boards)])].filter((f) => boards[f] && f !== file);
    const rows = await Promise.all(order.map(async (f) => {
      if (boards[f].locked) return { f, why: "locked" };
      try { const t = await D.boardText(f), found = SP.findSame(t, sig); return found.path ? { f, t, path: found.path, name: found.name } : { f, t, why: found.why, none: found.why === "none like it" }; }
      catch { return { f, why: "couldn't be read" }; }
    }));
    for (const r of rows) if (r.none && !SP.placeIn(r.t, place).why) r.canPut = true;
    const title = (f) => boards[f].title || f.replace(/\.dc\.html$/, "");
    const was = rows.filter((r) => r.path).map((r) => B.outerOf(r.t, r.path));
    // with each keeping its words, a board that would lose something of its own is left alone (said why); word for word, none
    const lostOf = (keep) => new Map(rows.filter((r) => r.path).map((r) => [r.f, keep ? SP.sameEdits(r.t, r.path, { html, keep, was }).why || null : null]));
    X.pop(I.bar || document.body, (el) => {
      el.classList.add("form", "same-pop");
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", `Same on the other ${word}s`);
      let keep = true, lost = lostOf(true);
      const row = (r, on, note, can) => `<label class="same-row${can ? "" : " off"}"><input type="checkbox" data-f="${esc(r.f)}"${on && can ? " checked" : ""}${can ? "" : " disabled"}><span class="same-name">${esc(title(r.f))}</span>${note ? `<span class="same-why" title="${esc(note)}">${esc(note)}</span>` : ""}</label>`;
      const render = () => {
        const have = rows.filter((r) => r.path && !lost.get(r.f)), put = rows.filter((r) => r.canPut), rest = rows.filter((r) => (r.path && lost.get(r.f)) || (!r.path && !r.canPut));
        el.innerHTML = `<p class="pop-note">${esc(label)}: on ${rows.filter((r) => r.path).length} of ${rows.length} other ${word}${rows.length === 1 ? "" : "s"}.</p>
          <div class="same-list">${have.map((r) => row(r, true, "", true)).join("")}${put.length ? `<p class="pop-note same-head">Without one: put it in</p>${put.map((r) => row(r, false, "", true)).join("")}` : ""}${rest.length ? `<p class="pop-note same-head">Left alone</p>${rest.map((r) => row(r, false, lost.get(r.f) || r.why, false)).join("")}` : ""}</div>
          <label class="same-row same-keep"><input type="checkbox" data-keep${keep ? " checked" : ""}><span>Each keeps its own words</span></label>
          <div class="same-go"><button type="button" class="btn primary" data-go></button></div>`;
        count();
      };
      const boxes = () => [...el.querySelectorAll("input[data-f]")].filter((x) => x.checked);
      const count = () => { const go = el.querySelector("[data-go]"), n = boxes().length; go.textContent = n ? `Make ${n} ${word}${n === 1 ? "" : "s"} like this one` : `Pick a ${word}`; go.disabled = !n; };
      el.addEventListener("change", (ev) => { if (ev.target.matches("[data-keep]")) { keep = ev.target.checked; lost = lostOf(keep); render(); } else count(); });
      el.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape") X.closePop(); });
      el.addEventListener("click", async (ev) => {
        if (!ev.target.closest("[data-go]")) return;
        const chosen = boxes().map((x) => rows.find((r) => r.f === x.dataset.f)).filter(Boolean), alone = rows.filter((r) => lost.get(r.f)).map((r) => title(r.f));
        X.closePop();
        // each artboard's edits made again on its file as it is when written, so a change meanwhile isn't written over;
        // one that would lose something of its own by then is left as it is
        const build = (r) => (t) => {
          const found = SP.findSame(t, sig);
          if (found.path) { const e = SP.sameEdits(t, found.path, { html, keep, was }); return e.edits || []; }
          const at = r.canPut ? SP.placeIn(t, place) : { why: "gone" };
          return at.why ? [] : [{ op: "insert", parent: at.parent, index: at.index, html }];
        };
        const n = await X.commitEditsMany(chosen.map((r) => [r.f, build(r)]), `Same on other ${word}s`);
        const left = alone.length ? `; left alone, or it would lose its own: ${alone.slice(0, 3).join(", ")}${alone.length > 3 ? ` and ${alone.length - 3} more` : ""}` : "";
        toast(n ? `Changed on ${n} ${word}${n === 1 ? "" : "s"}${left}` : `Nothing changed${left || ": they are like this one already"}`);
      });
      render();
    });
  }

  function guard() {
    if (!I.active) return false;
    if (!can()) { toast(X.readOnly ? RO : "A script made this element: ask your agent to change it"); return false; }
    if (locked()) { toast("Locked: unlock it to change it"); return false; }
    if (D.canvas.boards[I.file]?.locked) { toast("Locked: unlock the artboard to change it"); return false; }
    return true;
  }

  // Whether a box of the board (its own px) shows on the screen.
  const onScreen = (r) => { if (!r) return true; const p = toScreen(r.x, r.y), z = D.z, s = D.stage.getBoundingClientRect(); return p.x < s.width && p.y < s.height && p.x + r.w * z > 0 && p.y + r.h * z > 0; };
  // A delete of something out of sight (the view moved away from what stayed selected) says so, with an Undo.
  // A toast's Undo takes back only the step it is about: after another (words typed, an Undo meanwhile) it says so.
  const undoOnly = () => {
    const step = D.lastStep?.();
    return { label: "Undo", onClick: () => { if (!step || D.lastStep() === step) D.undo(); else toast(`Couldn't undo that: something changed since. ${K("⌘Z")} undoes the latest`); } };
  };
  const saidGone = (n) => toast(`Deleted ${n === 1 ? "1 layer" : `${n} layers`}, out of sight`, { action: undoOnly() });

  // On a slide a copy placed by position goes a little down and to the right of its original, as in Keynote.
  // ⌘D on a design: beside it, and on the copy again the same step (M.dup: the copy, and where the one it came from was).
  const dupArg = () => {
    if (D.kind === "slides") return { offset: 40 };
    const b = board(), room = b ? [b.w, b.h] : undefined, last = M.dup;
    return last && last.file === I.file && key(last.path) === key(I.src) ? { last: last.placed, beside: 16, room } : { beside: 16, room };
  };
  async function run(action, label, arg = {}) {
    if (!guard()) return;
    const src = I.src, away = action === "delete" && ![I.info?.rect, ...(I.also || []).map((o) => o.rect)].some(onScreen);
    // Several picked together (a box drawn over the board): Delete takes them all, last in the file first, as one step.
    if (action === "delete" && I.also?.length) {
      const all = [src, ...I.also.map((o) => o.src)];
      if (all.some((p) => !p)) { toast("A script made one of them: ask your agent to change it"); return; }
      const later = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return b[i] - a[i]; return b.length - a.length; };
      const res = await X.commitEdits(I.file, () => ({ edits: all.sort(later).map((path) => ({ op: "remove", path })), select: null }), `Delete ${all.length} layers`);
      if (res && !res.same && away) saidGone(all.length);
      return;
    }
    // Several picked (Shift-click, or a box drawn over them): Group takes them all, as one thing (T.groupMany).
    if (action === "group" && I.also?.length) {
      const all = [{ path: src, rect: I.info?.rect }, ...I.also.map((o) => ({ path: o.src, rect: o.rect }))];
      if (all.some((p) => !p.path)) { toast("A script made one of them: ask your agent to change it"); return; }
      await X.commitEdits(I.file, (text) => T.groupMany(text, all), `Group ${all.length}`);
      return;
    }
    if (I.info?.tag === "body" || (action === "delete" && src.length === 1 && I.info?.tag === "x-dc")) { toast("Select something inside it first"); return; }
    let made = null;
    const file = I.file;
    const res = await X.commitEdits(file, (text) => { const r = T.elementEdits(text, src, action, arg); made = r; return r; }, label);
    if (action === "duplicate") M.dup = res && !res.same && made?.placed ? { file, path: made.select, placed: made.placed } : null;
    if (res && !res.same && away) saidGone(1);
  }

  function toggleLock() {
    if (!I.active) return;
    X.commit({ attrs: { "data-oa-locked": locked() ? null : "" } }, locked() ? "Unlock" : "Lock", { lockToggle: true });
  }

  async function order(which) {
    if (!guard()) return;
    const s = M.sib || await X.ask(I.file, "siblings", { path: I.run });
    const others = (s?.kids || []).filter((_, i) => i !== s.index).map((k) => k.z);
    await run(which, { front: "Bring to front", back: "Send to back", forward: "Bring forward", backward: "Send backward" }[which], { siblings: others });
  }

  // The element's text as the file has it (one a script made: as it shows).
  async function outer() {
    if (I.src) {
      const m = await X.model(I.file).catch(() => null);
      try { return B.outerOf(m?.text ?? (await X.fetchText(I.file)), I.src); } catch {}
    }
    return (await X.ask(I.file, "snapshot", { path: I.run }))?.html || "";
  }

  async function writeClip(parts) {
    try {
      await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(parts).map(([t, v]) => [t, v instanceof Blob || v instanceof Promise ? v : new Blob([v], { type: t })])))]);
      return true;
    } catch {
      try { if (parts["text/plain"] != null && typeof parts["text/plain"] === "string") { await navigator.clipboard.writeText(parts["text/plain"]); return true; } } catch {}
      return false;
    }
  }

  async function copy(cut) {
    if (!I.active) return;
    if (cut && !guard()) return;
    const html = await outer();
    if (!html) return;
    try { localStorage.setItem(CLIP, JSON.stringify({ html, at: Date.now() })); } catch {}
    await writeClip({ "text/html": html, "text/plain": html });
    if (cut) await run("delete", "Cut");
    // In the layer list's words ("Copied heading “Home”"), not the agent's (which name the HTML tag).
    const n = I.node, name = n ? B.layerName(n.role, n.words) : "";
    toast(cut ? "Cut" : name ? `Copied ${name[0].toLowerCase()}${name.slice(1)}` : "Copied");
  }

  // A deck's slide is #slide-<its id>, as the strip's own Copy link to slide gives it.
  function copyLink() {
    const slide = D.kind === "slides" && D.pageId;
    const url = `${location.origin}${location.pathname}#${slide ? `slide-${encodeURIComponent(slide)}` : `artboard-${encodeURIComponent(I.file)}`}`;
    writeClip({ "text/plain": url }).then((ok) => toast(ok ? `Link to the ${slide ? "slide" : "artboard"} copied` : url, { ms: ok ? 2600 : 6000 }));
  }

  // Copy as PNG: the server's Chrome takes the element (lib/export.mjs), and the picture goes on the clipboard.
  async function copyPng() {
    if (!I.active) return;
    const i = await serverInfo();
    if (!i.export) { toast("Copy as PNG needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
    const r = I.info.rect;
    const busy = toast("Taking the picture…", { ms: 60000 });
    const png = fetch(`/api/artifacts/${encodeURIComponent(D.id)}/export`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ board: I.file, rect: { x: r.x, y: r.y, w: r.w, h: r.h } }),
    }).then(async (res) => { if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "something went wrong"); return res.blob(); });
    let ok = false;
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); ok = true; } catch (e) { ok = false; }
    busy.remove();
    if (ok) toast("Copied as PNG");
    else png.then(() => toast("This browser didn't let the picture onto the clipboard. Use Export instead.", { error: true }), (e) => toast(`Couldn't copy it: ${e.message}`, { error: true }));
  }

  async function copySvg() {
    if (!I.active) return;
    const s = await X.ask(I.file, "snapshot", { path: I.run });
    if (!s) return;
    const svg = T.svgOf(s.html, s.w, s.h);
    const ok = await writeClip({ "text/plain": svg });
    toast(ok ? "Copied as SVG" : "Couldn't copy it: this browser didn't allow it", { error: !ok });
  }

  async function copyHtml() {
    const html = await outer();
    const ok = await writeClip({ "text/plain": html, "text/html": html });
    toast(ok ? "Copied as HTML" : "Couldn't copy it: this browser didn't allow it", { error: !ok });
  }

  function copyProps() {
    if (!I.active || !I.src) return;
    store(PROPS, I.srcStyle ?? "");
    toast("Properties copied");
  }
  function pasteProps() {
    const css = store(PROPS);
    if (css == null || !guard()) return;
    X.commit({ css }, "Paste properties");
  }

  // Paste: into the element selected when it holds others, else after it; "Paste here" at the spot clicked.
  async function paste(here, html = clip()?.html) {
    html = cleanHtml(html);
    if (!html || !guard()) return;
    const file = I.file;
    if (here && M.menuAt) {
      const drop = await X.ask(file, "drop", M.menuAt);
      if (!drop) return;
      const parent = await srcOfRun(file, drop.path);
      if (!parent) { toast("A script made that part: ask your agent to change it"); return; }
      const at = drop.abs ? { left: M.menuAt.x - drop.rect.x, top: M.menuAt.y - drop.rect.y } : null;
      await X.commitEdits(file, (text) => T.insertAt(text, parent, html, { at }), "Paste");
      return;
    }
    const src = I.src, away = !onScreen(I.info?.rect);
    const res = await X.commitEdits(file, (text) => T.elementEdits(text, src, "paste", { html }), "Paste");
    // Into an artboard out of sight (the view moved away from what stayed selected): it says where, with an Undo.
    if (res && !res.same && away) toast(`Pasted into “${board()?.title || file.replace(/\.dc\.html$/, "")}”, out of sight`, { action: undoOnly() });
  }

  const cleanHtml = T.cleanHtml;

  // ⌘V inside a board: what the clipboard holds, as HTML (from another board, or anywhere) or as words. Markup on
  // text/plain wins over text/html, which the browser rewrote with full addresses (board-edits.js, pasteHtml).
  function pasteEvent(e) {
    if (!I.active || I.editing) return false;
    const d = e.clipboardData;
    const html = T.pasteHtml({ html: d?.getData("text/html") || "", plain: d?.getData("text/plain") || "", fallback: clip()?.html || "" });
    if (!html) return false;
    e.preventDefault();
    paste(false, html);
    return true;
  }

  function scale() {
    if (!guard()) return;
    const anchor = I.bar || document.body;
    X.pop(anchor, (el) => {
      el.classList.add("form");
      el.innerHTML = `<label class="pop-field"><span>Scale, in percent</span><input type="number" min="5" max="1000" step="5" value="100"></label><p class="pop-note">Everything in it grows or shrinks together.</p>`;
      const input = el.querySelector("input");
      input.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") { const v = Number(input.value); X.closePop(); if (v > 0 && v !== 100) run("scale", "Scale", { scale: v / 100 }); }
        if (ev.key === "Escape") X.closePop();
      });
      setTimeout(() => input.select(), 0);
    });
  }

  // ---------- text shortcuts on the element selected (or being typed in)

  function textKey(k) {
    const c = I.info?.cs || {};
    if (k === "bold") return X.commit({ style: { "font-weight": Number(c["font-weight"]) >= 600 ? "400" : "700" } }, "Bold");
    if (k === "italic") return X.commit({ style: { "font-style": c["font-style"] === "italic" ? "normal" : "italic" } }, "Italic");
    if (k === "underline") return X.commit({ style: { "text-decoration": /underline/.test(c["text-decoration-line"] || "") ? "none" : "underline" } }, "Underline");
    if (k === "strike") return X.commit({ style: { "text-decoration": /line-through/.test(c["text-decoration-line"] || "") ? "none" : "line-through" } }, "Strikethrough");
    if (k === "bullets" || k === "numbers") {
      const want = k === "bullets" ? "disc" : "decimal";
      const isList = I.info.tag === "ul" || I.info.tag === "ol";
      const cur = isList ? c["list-style-type"] : c.display === "list-item" ? c["list-style-type"] : "none";
      const v = cur === want ? "none" : want;
      return X.commit({ style: isList ? { "list-style-type": v } : v === "none" ? { display: null, "list-style": null } : { display: "list-item", "list-style": `${v} inside` } }, "List");
    }
    if (k === "bigger" || k === "smaller") {
      const size = Math.round(parseFloat(c["font-size"]) || 16);
      const next = k === "bigger" ? size + 2 : Math.max(6, size - 2);
      return X.commit({ style: { "font-size": next + "px" } }, k === "bigger" ? "Bigger text" : "Smaller text");
    }
    if (k === "link") return linkPop();
    return null;
  }

  // Link: where a link goes. On a slide a text that is no link yet becomes one as a whole (T.linkWords), as its other
  // looks are the whole text's; typing in it ends first, so its words are written before.
  async function linkPop(anchor = null) {
    if (!guard()) return;
    const words = D.kind === "slides" && (I.info.tag === "a" || X.textual() || ["Heading", "Text"].includes(I.node?.role));
    if (I.info.tag !== "a" && !words) { toast("Select a link to set where it goes"); return; }
    if (words && I.editing) { await X.ask(I.file, "stop-edit", { keep: true }, 1500).catch(() => null); await new Promise((r) => setTimeout(r, 80)); }
    const file = I.file, src = I.src;
    X.pop(anchor || I.bar || document.body, (el) => {
      el.classList.add("form");
      el.innerHTML = `<label class="pop-field"><span>Destination</span><input type="url" placeholder="https://…" value="${esc(I.info.attrs?.href || "")}"></label>`;
      const input = el.querySelector("input");
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          // (on a slide, an address typed as in a doc: mill.example is https://mill.example)
          const typed = input.value.trim(), to = words ? (typed ? typedHref(typed) : null) : X.linkTyped(input.value);
          if (to === false || (words && typed && !to)) { if (to !== false) toast("That isn't a web address. Paste the whole link.", { error: true }); return; }
          X.closePop();
          if (words) X.commitEdits(file, (text) => T.linkWords(text, src, to || ""), to ? "Link" : "Remove link");
          else X.commit({ attrs: { href: to } }, "Link");
        }
        if (e.key === "Escape") X.closePop();
      });
      if (words) requestAnimationFrame(() => input.focus());
    });
  }

  // A shortcut pressed while typing in the board (the shim passes it up).
  function typingKey(m) {
    const is = pressed(D.kind || "design", { key: String(m.key || ""), code: m.code || "", shiftKey: !!m.shift, altKey: !!m.alt, metaKey: !!m.meta, ctrlKey: !!m.ctrl });
    const style = ["bold", "italic", "underline", "strike", "bullets", "numbers", "bigger", "smaller", "link"].find((w) => is.has(w));
    if (style) textKey(style);
  }

  // ---------- moving and sizing

  const absolute = () => /^(absolute|fixed)$/.test(I.info?.cs?.position || "");

  // Pointer down inside the board while an element of it is selected: drag it when the press is on it, else
  // select the element pressed.
  function down(e, file, w) {
    if (!I.active || I.file !== file || I.editing) return false;
    const b = board();
    const x = w.x - b.x, y = w.y - b.y, inR = (r) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    // Several picked together (a box drawn over the board): a press on any of them drags them all.
    const many = I.also?.length > 0;
    const on = inR(I.info.rect) || (many && I.also.some((o) => inR(o.rect)));
    if (!on) {
      // The pick is on its way (keys typed meanwhile wait for it: I.picking).
      const picking = X.ask(file, "hit", { x, y }).then((run) => (run && I.active && I.file === file ? X.select(file, run) : null));
      I.picking = picking;
      picking.finally(() => { if (I.picking === picking) I.picking = null; });
      return true;
    }
    if (!can() || locked() || I.info.tag === "x-dc" || !I.src.length) {
      // A drag that can't move it says why, as an artboard's does (a press alone says nothing).
      const why = X.readOnly ? RO : locked() ? "Locked: unlock it to move it" : !I.src ? "A script made this element: ask your agent to move it" : null;
      if (why) { let said = false; const sx = e.clientX, sy = e.clientY; capture(e, { move(ev) { if (!said && Math.hypot(ev.clientX - sx, ev.clientY - sy) >= 4) { said = true; toast(why); } }, up() {} }); }
      return true;
    }
    if (many) startDragMany(e, w); else startDrag(e, w);
    return true;
  }

  // Several picked layers dragged together, one undo step. Placed freely (left, top), each moves by the same amount;
  // side by side in one row or column, they go together, in their order, to where the line shows. Some of each (or
  // in different rows) can't go together: it says so, and nothing moves.
  function startDragMany(e, w0) {
    const file = I.file, all = [{ run: I.run, src: I.src, rect: I.info.rect }, ...I.also.map((o) => ({ ...o }))];
    if (all.some((t) => !t.src)) { toast("A script made one of them: ask your agent to move it"); return; }
    const parentOf = (p) => key(p.slice(0, -1)), last = (p) => p[p.length - 1];
    let how = null, infos = null, bases = null, sib = null, moved = false, said = false, styles = null, slot = null, busy = false, again = null;
    (async () => {
      infos = await Promise.all(all.map((t) => X.ask(file, "info", { path: t.run })));
      if (infos.some((i) => !i)) { how = "mixed"; return; }
      const free = infos.map((i) => /^(absolute|fixed)$/.test(i.cs?.position || ""));
      const oneRow = all.every((t) => parentOf(t.run) === parentOf(all[0].run) && parentOf(t.src) === parentOf(all[0].src) && last(t.run) === last(t.src));
      if (free.every(Boolean)) {
        // Where each one's left and top count from (its parent's content box when they are "auto").
        bases = await Promise.all(all.map(async (t, i) => {
          const c = infos[i].cs, l = parseFloat(c.left), tp = parseFloat(c.top);
          if (Number.isFinite(l) && Number.isFinite(tp)) return { left: l, top: tp };
          const sb = await X.ask(file, "siblings", { path: t.run }), p = sb?.parent;
          const px = p ? p.rect.x + p.border[1] + p.padding[3] : 0, py = p ? p.rect.y + p.border[0] + p.padding[0] : 0;
          return { left: Number.isFinite(l) ? l : infos[i].rect.x - px, top: Number.isFinite(tp) ? tp : infos[i].rect.y - py };
        }));
        how = "free";
      } else if (!free.some(Boolean) && oneRow) {
        sib = M.sib || await X.ask(file, "siblings", { path: all[0].run });
        how = sib ? "flow" : "mixed";
      } else how = "mixed";
    })().catch(() => { how = "mixed"; });
    const show = (list) => {
      if (busy) { again = list; return; }
      busy = true;
      Promise.all(all.map((t, i) => X.ask(file, "apply", { path: t.run, change: { style: list[i] } }))).then((got) => {
        busy = false;
        if (I.active && I.file === file) {
          got.forEach((g, i) => { if (!g) return; if (i === 0) I.info = g; else if (I.also[i - 1]) I.also[i - 1].rect = g.rect; });
          X.draw();
        }
        if (again) { const n = again; again = null; show(n); }
      });
    };
    const box = () => { const xs = all.map((t) => t.rect); const x = Math.min(...xs.map((r) => r.x)), y = Math.min(...xs.map((r) => r.y)); return { x, y, w: Math.max(...xs.map((r) => r.x + r.w)) - x, h: Math.max(...xs.map((r) => r.y + r.h)) - y }; };
    capture(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        const dx = p.x - w0.x, dy = p.y - w0.y;
        if (!moved && Math.hypot(dx, dy) * D.z < 4) return;
        if (!how) return;
        if (how === "mixed") { if (!said) toast("These can't move together: some sit in the layout and some are placed freely. Drag them one at a time"); said = true; return; }
        if (!moved) { moved = true; I.dragging = true; }
        if (how === "free") {
          styles = bases.map((b0) => ({ left: Math.round(b0.left + dx) + "px", top: Math.round(b0.top + dy) + "px" }));
          show(styles);
          return;
        }
        // In a row, a column or a grid: where they would go among the others.
        const par = sib.parent, mine = new Set(all.map((t) => last(t.run)));
        const across = /flex/.test(par.display) ? !/column/.test(par.dir) : /grid/.test(par.display);
        const others = sib.kids.map((k, i) => ({ ...k.rect, i })).filter((k) => !mine.has(k.i));
        const lx = p.x - board().x, ly = p.y - board().y;
        let n = 0;
        if (/grid/.test(par.display) && others.length) {
          let best = null;
          for (const o of others) { const d = Math.hypot(o.x + o.w / 2 - lx, o.y + o.h / 2 - ly); if (!best || d < best.d) best = { o, d }; }
          n = others.indexOf(best.o) + (lx > best.o.x + best.o.w / 2 ? 1 : 0);
        } else for (const o of others) if ((across ? o.x + o.w / 2 : o.y + o.h / 2) < (across ? lx : ly)) n++;
        slot = n;
        const ref = others[n] || others[n - 1], after = !others[n];
        if (ref) {
          const vline = across || /grid/.test(par.display);
          M.line = vline ? { v: true, x: after ? ref.x + ref.w + 2 : ref.x - 2, y: ref.y, len: ref.h } : { v: false, x: ref.x, y: after ? ref.y + ref.h + 2 : ref.y - 2, len: ref.w };
        } else M.line = null;
        M.sib = sib;
        const g = box();
        M.ghost = { x: g.x + dx, y: g.y + dy, w: g.w, h: g.h };
        X.draw();
      },
      async up() {
        const wasMoved = moved;
        I.dragging = false;
        M.guides = []; M.line = null; M.ghost = null;
        if (!wasMoved) { X.draw(); return; }
        const n = all.length;
        if (how === "free") {
          if (styles) await X.commitEdits(file, { edits: all.map((t, i) => ({ path: t.src, tag: infos[i].tag, style: styles[i] })) }, `Move ${n} layers`);
          X.draw();
          return;
        }
        X.draw();
        if (how !== "flow" || slot == null) return;
        // The order wanted: the others before the slot, these in their order, the others after. Edits that get there,
        // each one taking the one wanted next from further on.
        const count = sib.kids.length, mine = all.map((t) => last(t.src)).sort((a, b) => a - b), set = new Set(mine);
        const rest = [...Array(count).keys()].filter((i) => !set.has(i)), want = [...rest.slice(0, slot), ...mine, ...rest.slice(slot)];
        const now = [...Array(count).keys()], parent = all[0].src.slice(0, -1), edits = [];
        for (let t = 0; t < count; t++) {
          if (now[t] === want[t]) continue;
          const at = now.indexOf(want[t]);
          edits.push({ op: "move", path: parent.concat(at), index: t });
          now.splice(t, 0, now.splice(at, 1)[0]);
        }
        if (!edits.length) return;
        const res = await X.commitEdits(file, { edits, select: parent.concat(slot) }, `Move ${n} layers`);
        if (res && !res.same) await pickAlso(file, mine.slice(1).map((_, j) => parent.concat(slot + 1 + j)));
      },
      cancel() {
        I.dragging = false;
        M.guides = []; M.line = null; M.ghost = null;
        if (how === "free" && styles) Promise.all(all.map((t, i) => X.ask(file, "apply", { path: t.run, change: { style: { left: infos[i].cs.left, top: infos[i].cs.top } } }))).then(() => X.reselect());
        X.draw();
      },
    });
  }

  // The lines of the list the picked one is in, itself first: what the bar's menus offer to change at once. A list's
  // own (li), or the bullets that stand under each other on a slide.
  const isLine = (n) => n.tag === "li" || n.display === "list-item";
  async function lines() {
    if (!I.active || I.also?.length || !I.node || !isLine(I.node)) return [];
    const m = await X.model(I.file).catch(() => null), all = (I.run.length > 1 ? m?.byRun.get(key(I.run.slice(0, -1)))?.kids : m?.nodes) || [];
    let a = all.findIndex((n) => key(n.run) === key(I.run)), b = a;
    if (a < 0) return [];
    while (a > 0 && isLine(all[a - 1])) a--;
    while (b < all.length - 1 && isLine(all[b + 1])) b++;
    const run = all.slice(a, b + 1).filter((n) => n.src);
    return [...run.filter((n) => key(n.run) === key(I.run)), ...run.filter((n) => key(n.run) !== key(I.run))];
  }
  const pickLines = async () => pickAlso(I.file, (await lines()).slice(1).map((n) => n.src));

  // After the move: the others picked with the first again, by where they are in the file now.
  async function pickAlso(file, srcs) {
    if (!I.active || I.file !== file) return;
    const m = await X.model(file).catch(() => null);
    const nodes = srcs.map((s) => m?.bySrc.get(key(s))).filter(Boolean);
    const rects = nodes.length ? await X.ask(file, "rects", { paths: nodes.map((x) => x.run) }) : null;
    if (!rects || !I.active || I.file !== file) return;
    I.also = nodes.map((x, i) => ({ run: x.run, src: x.src, rect: rects[i], name: X.nodeName(x) })).filter((o) => o.rect);
    X.draw();
    X.emit();
  }

  function capture(e, act) {
    const stage = D.stage, id = e.pointerId;
    try { stage.setPointerCapture(id); } catch {}
    const mv = (ev) => { if (ev.pointerId === id) act.move(ev); };
    const end = (ev, cancel) => {
      if (ev.pointerId !== id) return;
      stage.removeEventListener("pointermove", mv);
      stage.removeEventListener("pointerup", upH);
      stage.removeEventListener("pointercancel", cancelH);
      try { stage.releasePointerCapture(id); } catch {}
      M.drag = null;
      if (cancel) act.cancel?.(); else act.up(ev);
    };
    const upH = (ev) => end(ev, false), cancelH = (ev) => end(ev, true);
    stage.addEventListener("pointermove", mv);
    stage.addEventListener("pointerup", upH);
    stage.addEventListener("pointercancel", cancelH);
    M.drag = { cancel: () => end({ pointerId: id }, true) };
  }

  // Snap a box (board pixels) to its siblings' and its parent's edges and centres: the moves that do it, and the
  // guides to show.
  function snapOf(box, others, tol) {
    const xs = [], ys = [];
    for (const o of others) {
      xs.push({ v: o.x, o }, { v: o.x + o.w / 2, o }, { v: o.x + o.w, o });
      ys.push({ v: o.y, o }, { v: o.y + o.h / 2, o }, { v: o.y + o.h, o });
    }
    let bx = null, by = null;
    for (const e of [box.x, box.x + box.w / 2, box.x + box.w]) for (const c of xs) { const d = c.v - e; if (Math.abs(d) <= tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v: c.v, o: c.o }; }
    for (const e of [box.y, box.y + box.h / 2, box.y + box.h]) for (const c of ys) { const d = c.v - e; if (Math.abs(d) <= tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v: c.v, o: c.o }; }
    const guides = [];
    if (bx) guides.push({ x: bx.v, y0: Math.min(box.y, bx.o.y), y1: Math.max(box.y + box.h, bx.o.y + bx.o.h) });
    if (by) guides.push({ y: by.v, x0: Math.min(box.x, by.o.x), x1: Math.max(box.x + box.w, by.o.x + by.o.w) });
    return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, guides };
  }

  function startDrag(e, w0) {
    const file = I.file, run = I.run, src = I.src, info = I.info, r = info.rect;
    const abs = absolute();
    let sib = M.sib, moved = false, last = null, slot = null, busy = false, again = null, copy = false;
    if (!sib) X.ask(file, "siblings", { path: run }).then((s) => { sib = s; });
    const from = run[run.length - 1];
    const parentBox = () => { const p = sib.parent; return { x: p.rect.x + p.border[1] + p.padding[3], y: p.rect.y + p.border[0] + p.padding[0], w: p.rect.w - p.padding[1] - p.padding[3] - p.border[1] * 2, h: p.rect.h - p.padding[0] - p.padding[2] - p.border[0] * 2 }; };
    const show = (style) => {
      if (busy) { again = style; return; }
      busy = true;
      X.ask(file, "apply", { path: run, change: { style } }).then((i) => {
        busy = false;
        if (i && I.active && key(I.run) === key(run)) { I.info = i; X.draw(); }
        if (again) { const s = again; again = null; show(s); }
      });
    };
    capture(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        let dx = p.x - w0.x, dy = p.y - w0.y;
        if (!moved && Math.hypot(dx, dy) * D.z < 4) return;
        if (!sib) return;
        if (!moved) { moved = true; I.dragging = true; }
        if (abs) {
          // ⌥ held when let go: a copy goes there and this one stays (Figma); ⇧: in a straight line; ⌘: no snapping.
          copy = ev.altKey && !!src;
          if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
          const l0 = Number.isFinite(parseFloat(info.cs.left)) ? parseFloat(info.cs.left) : r.x - parentBox().x;
          const t0 = Number.isFinite(parseFloat(info.cs.top)) ? parseFloat(info.cs.top) : r.y - parentBox().y;
          const others = sib.kids.filter((_, i) => i !== sib.index).map((k) => k.rect).concat([parentBox()]);
          const s = ev.metaKey || ev.ctrlKey || !guidesOn() ? { dx: 0, dy: 0, guides: [] } : snapOf({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }, others, 6 / D.z);
          if (ev.shiftKey) { if (dx) s.dy = 0; else s.dx = 0; }
          dx += s.dx; dy += s.dy;
          M.guides = s.guides;
          last = { left: Math.round(l0 + dx) + "px", top: Math.round(t0 + dy) + "px" };
          show(last);
          return;
        }
        // In a flex, a grid or a column of blocks: where it would go among its siblings.
        const par = sib.parent;
        const across = /flex/.test(par.display) ? !/column/.test(par.dir) : /grid/.test(par.display);
        const others = sib.kids.map((k, i) => ({ ...k.rect, i })).filter((k) => k.i !== sib.index);
        const lx = p.x - board().x, ly = p.y - board().y;
        let n = 0;
        if (/grid/.test(par.display) && others.length) {
          let best = null;
          for (const o of others) { const d = Math.hypot(o.x + o.w / 2 - lx, o.y + o.h / 2 - ly); if (!best || d < best.d) best = { o, d }; }
          n = others.indexOf(best.o) + (lx > best.o.x + best.o.w / 2 ? 1 : 0);
        } else for (const o of others) if ((across ? o.x + o.w / 2 : o.y + o.h / 2) < (across ? lx : ly)) n++;
        slot = n;
        const ref = others[n] || others[n - 1];
        const after = !others[n];
        if (ref) {
          const vline = across || /grid/.test(par.display);
          M.line = vline
            ? { v: true, x: after ? ref.x + ref.w + 2 : ref.x - 2, y: ref.y, len: ref.h }
            : { v: false, x: ref.x, y: after ? ref.y + ref.h + 2 : ref.y - 2, len: ref.w };
        } else M.line = null;
        M.guides = [];
        M.ghost = { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
        X.draw();
      },
      up() {
        const wasMoved = moved;
        I.dragging = false;
        M.guides = []; M.line = null; M.ghost = null;
        if (!wasMoved) { X.draw(); return; }
        if (abs && last && copy) {
          // back where it was, and a copy where it was let go (⌘D after it takes the same step again)
          X.ask(file, "apply", { path: run, change: { style: { left: info.cs.left, top: info.cs.top } } }).then(async () => {
            let made = null;
            const res = await X.commitEdits(file, (text) => { made = T.elementEdits(text, src, "duplicate", { to: { left: parseFloat(last.left), top: parseFloat(last.top) } }); return made; }, "Duplicate");
            M.dup = res && !res.same && made?.placed ? { file, path: made.select, placed: made.placed } : null;
            if (!res) X.reselect();
          });
          return;
        }
        if (abs) { if (last) X.commit({ style: last }, "Move"); else X.draw(); return; }
        X.draw();
        if (slot != null && slot !== from) {
          const parent = src.slice(0, -1);
          X.commitEdits(file, { edits: [{ op: "move", path: src, index: slot }], select: parent.concat(slot) }, "Move");
        }
      },
      cancel() {
        I.dragging = false;
        M.guides = []; M.line = null; M.ghost = null;
        if (abs && last) X.ask(file, "apply", { path: run, change: { style: { left: info.cs.left, top: info.cs.top } } }).then(() => X.reselect());
        X.draw();
      },
    });
  }

  // A handle pulled: width and height fixed in pixels (and left, top for an element placed by position).
  function resizeDown(e, which) {
    if (e.button !== 0 || !I.active || !can() || locked()) return;
    e.stopPropagation();
    e.preventDefault();
    const file = I.file, run = I.run, info = I.info, r = info.rect, c = info.cs;
    const w0 = D.toWorld(e.clientX, e.clientY);
    const abs = absolute();
    const px = (v) => parseFloat(v) || 0;
    const border = c["box-sizing"] === "border-box";
    const padX = border ? 0 : px(c["padding-left"]) + px(c["padding-right"]) + px(c["border-left-width"]) + px(c["border-right-width"]);
    const padY = border ? 0 : px(c["padding-top"]) + px(c["padding-bottom"]) + px(c["border-top-width"]) + px(c["border-bottom-width"]);
    const l0 = px(c.left), t0 = px(c.top);
    let style = null, busy = false, again = null;
    const show = (s) => {
      if (busy) { again = s; return; }
      busy = true;
      X.ask(file, "apply", { path: run, change: { style: s } }).then((i) => {
        busy = false;
        if (i && I.active && key(I.run) === key(run)) { I.info = i; X.draw(); }
        if (again) { const n = again; again = null; show(n); }
      });
    };
    I.dragging = true;
    capture(e, {
      move(ev) {
        const p = D.toWorld(ev.clientX, ev.clientY);
        const dx = p.x - w0.x, dy = p.y - w0.y;
        const s = {};
        if (/[ew]/.test(which)) {
          const w = Math.max(4, which.includes("e") ? r.w + dx : r.w - dx);
          s.width = Math.round(w - padX) + "px";
          if (which.includes("w") && abs) s.left = Math.round(l0 + (r.w - w)) + "px";
        }
        if (/[ns]/.test(which)) {
          const h = Math.max(4, which.includes("s") ? r.h + dy : r.h - dy);
          s.height = Math.round(h - padY) + "px";
          if (which.includes("n") && abs) s.top = Math.round(t0 + (r.h - h)) + "px";
        }
        style = s;
        show(s);
      },
      up() { I.dragging = false; if (style) X.commit({ style }, "Resize"); else X.draw(); },
      cancel() { I.dragging = false; X.reselect(); },
    });
  }

  // Arrow keys: 1 px (Shift: 10) for an element placed by position; one place among its siblings otherwise.
  async function nudge(dx, dy, big) {
    if (!guard()) return;
    if (absolute()) {
      // An undo being written: the press waits for it, and goes on from where it put the element.
      if (X.replaying?.()) { await X.replayed(); if (!I.active || !I.info || !absolute()) return; }
      const c = I.info.cs, step = big ? 10 : 1;
      // Presses quicker than the board answers: each goes on from where the one before put it (the board's
      // answer still says where it was), and a run of them is one undo.
      const key = I.file + "|" + I.src.join(".");
      const now = { left: parseFloat(c.left) || 0, top: parseFloat(c.top) || 0 };
      const p = M.nudged;
      const at = p?.key === key && performance.now() - p.t < 1000 ? p : now;
      const left = Math.round(at.left + dx * step), top = Math.round(at.top + dy * step);
      M.nudged = { key, left, top, t: performance.now() };
      const style = {};
      if (dx) style.left = left + "px";
      if (dy) style.top = top + "px";
      X.commit({ style }, "Nudge", { merge: "nudge:" + I.src.join(".") });
      return;
    }
    await place((dx || dy) * (big ? 10 : 1));
  }
  // One of its siblings along: d places further on, or back.
  async function place(d) {
    const src = I.src, from = src[src.length - 1];
    const s = M.sib || await X.ask(I.file, "siblings", { path: I.run });
    const count = s?.kids.length || 1;
    const to = Math.max(0, Math.min(count - 1, from + d));
    if (to === from) return;
    const parent = src.slice(0, -1);
    await X.commitEdits(I.file, { edits: [{ op: "move", path: src, index: to }], select: parent.concat(to) }, "Move");
  }

  // ⌥ and an arrow: its place in the order. Placed freely, that is what it covers: one over or one under.
  async function step(d) {
    if (!guard()) return;
    if (absolute()) await order(d > 0 ? "forward" : "backward"); else await place(d);
  }

  // ⌥A, ⌥H, ⌥D, ⌥W, ⌥V, ⌥S: where it sits in its parent.
  function align(which) {
    if (!guard()) return;
    const parentFlex = /flex/.test(I.info.parent?.display || "");
    const row = parentFlex && !/column/.test(I.info.parent?.dir || "");
    if (absolute() && M.sib) {
      X.commit({ style: alignedAt(which, I.info.rect, M.sib.parent, M.sib.from) }, "Align");
      return;
    }
    const patch = {
      left: row ? { "align-self": null, "margin-left": "0", "margin-right": "auto" } : { "margin-left": "0", "margin-right": "auto" },
      center: { "margin-left": "auto", "margin-right": "auto" },
      right: { "margin-left": "auto", "margin-right": "0" },
      top: { "align-self": "flex-start" }, middle: { "align-self": "center" }, bottom: { "align-self": "flex-end" },
    }[which];
    X.commit({ style: patch }, "Align");
  }

  // ---------- keys while an element of a board is selected; true when one was used

  function onKey(e) {
    if (!I.active || I.editing) return false;
    const k = e.key, is = pressed(D.kind || "design", e);
    const done = (fn) => { e.preventDefault(); fn(); return true; };
    if (I.dragging && k !== "Escape") { if (["delete", "nudge", "nudgeMore", "undo", "redo", "duplicate", "group", "ungroup", "cut", "copy", "paste"].some((x) => is.has(x))) e.preventDefault(); return true; }
    if (k === "Escape" && I.tableSel) return done(() => { I.tableSel = null; X.draw(); X.emit(); });
    if (is.has("copyProps")) return done(copyProps);
    if (is.has("pasteProps")) return done(pasteProps);
    if (is.has("copyLink") && D.kind !== "slides") return done(copyLink);
    if (is.has("cut")) return done(() => copy(true));
    if (is.has("copyPng")) return done(copyPng);
    if (is.has("copy")) return done(() => copy(false));
    if (is.has("paste")) return true;          // the paste event that follows does it (pasteEvent)
    if (is.has("duplicate")) return done(() => run("duplicate", "Duplicate", dupArg()));
    if (is.has("lock")) return done(toggleLock);
    if (is.has("ungroup")) return done(() => run("ungroup", "Ungroup"));
    if (is.has("group")) return done(() => run("group", "Group"));
    const way = ["front", "back", "forward", "backward"].find((w) => is.has(w));
    if (way) return done(() => order(way));
    const style = ["bold", "italic", "underline", "strike", "bullets", "numbers", "bigger", "smaller", "link"].find((w) => is.has(w));
    if (style) {
      if (!can()) { e.preventDefault(); toast(X.readOnly ? RO : "A script made this element: ask your agent to change it"); return true; }
      return done(() => textKey(style));
    }
    const side = ["Left", "Center", "Right", "Top", "Middle", "Bottom"].find((w) => is.has("align" + w));
    if (side) return done(() => align(side.toLowerCase()));
    if (is.has("delete")) return done(() => (isCell() ? tableAction("deleteRow") : run("delete", "Delete")));
    if (is.has("nudge") || is.has("nudgeMore")) return done(() => nudge(k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0, k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0, e.shiftKey));
    if (is.has("wrapFlex")) return done(() => run("wrapFlex", "Wrap in flex"));
    if (is.has("flipH")) return done(() => run("flipH", "Flip"));
    if (is.has("flipV")) return done(() => run("flipV", "Flip"));
    if (is.has("swapFill")) return done(() => run("swapFill", "Swap fill and border"));
    if (is.has("removeFill")) return done(() => run("removeFill", "Remove fill"));
    if (is.has("scale")) return done(scale);
    return false;
  }

  document.addEventListener("paste", (e) => {
    if (!I.active || I.editing || e.target.closest?.("input, textarea, [contenteditable]")) return;
    pasteEvent(e);
  });

  return { lines, pickLines, linkPop, selected, left, draw, targets, tab, menu, addTable, addDrawn, pasteEvent, onKey, typingKey, menuHere, step, down, resizeDown, align, cancelDrag: () => M.drag?.cancel() };
}
