// OpenRender sheet page: the workbook in a grid, kept in step with the server.
//
// Every change is a sheet op (viewer/sheet-ops.js): applied here at once (the engine recalculates what depends on it,
// the grid redraws), then sent to the server, which applies the same ops to the latest files. Ops name only the cells
// they change, so the person and an agent writing other cells never clash. When another writer's change arrives (the
// event stream's `changed`), the page reads the sheets it names and takes in what differs, keeping the cell being
// typed. Undo and redo are ops too: each change keeps the ops that put back what it changed.
//
// The parts: sheet-grid.js draws; sheet-dock.js is the bottom toolbar; sheet-acts.js does what a key or the toolbar does to
// the selected cells; and after the first look (sheet-parts.js) sheet-menus.js holds the menus, sheet-side.js the charts
// over the grid, comments on cells, version history, import and export.

import { whenUsed, use, icon, esc, openMenu, closeMenu, confirmDialog, toast, say, relTime, touchOnly, keyboardUp, keyboardBar, shownTop, shownBottom } from "./ui.js";
import { later } from "./later.js";
import { K, pressed } from "./keys.js";
import { parseRange, parseAddr, addr, rangeText, colName, colIndex, tokenize, parse, ownForm, editForm, refRange, shiftFormula, moveFormula, bookHere, MAX_ROWS, MAX_COLS, sheetRef } from "./sheet-formula.js";
import { editText as plainEdit, typedDay, displayGeneral, formatValue, isDateFormat, parseInput, todayIn, nowIn, LOCALES } from "./sheet-format.js";
import { FUNCS, FUNC_NAMES } from "./sheet-funcs.js";
import { sheetSystem } from "./sheet-system.js";
import { createEngine } from "./sheet-engine.js";
import { applySheetOps, putCell, percentTyped, shiftSteps, moveBack, shiftRangeText, shiftIndex, shiftView, filteredRows, viewOrder, tableAt, mergeAt, regionAround, looksLikeTable, quietTable, widthOf, foldedLines, usedBy } from "./sheet-ops.js";
import { linkOf } from "./sheet-shape.js";
import { importUndo } from "./sheet-undo.js";
import { copiedCell, pastedCell } from "./sheet-io.js";
import { fillCrosses, headedBlock } from "./sheet-lines.js";
import { othersSince, rebase, stillToSend, never, sortSteps, rowAfter, Lost } from "./sheet-follow.js";
import { createGrid, REF_COLORS, openingZoom } from "./sheet-grid.js";
import { createActs } from "./sheet-acts.js";
import { createDock } from "./sheet-dock.js";
import { createChecks } from "./sheet-checks.js";
import { totalRow } from "./sheet-totals.js";
import { plainWords } from "./sheet-plain-words.js";
import { createMine } from "./sheet-mine.js";
import { createGroups } from "./sheet-groups.js";
import { orderOf, shiftSegments, keepSegments } from "./sheet-order.js";
import { createSaveQueue, bindSaveQueue, saveNotice } from "./save-queue.js";
import { shown } from "./threads.js";

// Two versions compared, and an Excel file that came back taken in: read when one is looked at.
let compareBooks, compareValues, tabChanged, marksFor, cellText, takeOps, writtenIn, apartLine, comparing = null;
let compareSelect, startWith, changesButton, setChanges, wireChanges, legend, askName, nameButton, called;
const loadCompare = () => (comparing ||= whenUsed(Promise.all([import("./sheet-compare.js"), import("./sheet-back.js"), import("./versions.js"), import("./version-name.js")])).then(([c, b, v, n]) => {
  ({ compareBooks, compareValues, tabChanged, marksFor, cellText } = c); ({ takeOps, writtenIn, apartLine } = b);
  ({ compareSelect, startWith, changesButton, setChanges, wireChanges, legend } = v); ({ askName, nameButton, verLabel: called } = n);
}, (e) => { comparing = null; throw e; }));

const enc = encodeURIComponent;
const $ = (s, el = document) => el.querySelector(s);
const CLIENT = "page-" + Math.random().toString(36).slice(2, 10);
const rid = (p) => p + Math.random().toString(36).slice(2, 9);
const FULL_R = MAX_ROWS - 1, FULL_C = MAX_COLS - 1;
const TRYING = "You're trying other numbers. Keep them, or close the panel, to edit the sheet.";
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

async function req(method, url, body) {
  let sent = body ? JSON.stringify(body) : undefined, zip = {};
  // more than the hosted site takes at once (a paste of 400,000 cells) goes zipped
  if (sent?.length > 1e6) ({ body: sent, headers: zip } = await (await import("./zip-long.js")).zipLong(sent));
  const res = await fetch(url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...zip }, body: sent });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data?.error || (res.status === 413 ? "that's more than the hosted site takes at once" : `the server answered ${res.status}`));
  return data;
}

// F4 on a formula: the reference at caret p goes A1, $A$1, A$1, $A1 and back -> {value, at}, or null when none is
// there. A sheet's name that looks like a cell (Q1 in =Q1!A1) is a name, not a reference, so it's left as it is.
export function cycleRef(v, p) {
  const re = /(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(!'])/gi;
  let m;
  while ((m = re.exec(v))) {
    if (p < m.index || p > m.index + m[0].length) continue;
    if (m.index > 0 && /[\w.']/.test(v[m.index - 1]) && v[m.index - 1] !== "$") continue;
    const st = (m[1] ? 2 : 0) + (m[3] ? 1 : 0);   // 0 A1, 3 $A$1, 1 A$1, 2 $A1
    const next = { 0: 3, 3: 1, 1: 2, 2: 0 }[st];
    const ref = `${next & 2 ? "$" : ""}${m[2]}${next & 1 ? "$" : ""}${m[4]}`;
    return { value: v.slice(0, m.index) + ref + v.slice(m.index + m[0].length), at: m.index + ref.length };
  }
  return null;
}

// The page's controller, and what comes after its first look, for the tests.
export const hooks = {};

// What comes after the first look: the menus first, then the charts and the rest. Until it is in, X has these in their
// places. A press waits for its part (use: the last press counts), unless another cell is selected by then; a call that
// only tells a part of a change is left out, as each draws the sheet as it is when it is made. A cell's own menu and a
// table's hold lines of the other parts, so those two wait for all of it.
const MENUS = later("./sheet-menus.js", { first: true, plain: true });
const LATE = hooks.parts = later("./sheet-parts.js", { next: true, plain: true });
const SUM = later("./sheet-autosum.js", { next: true, plain: true }), PASTE = later("./sheet-paste.js", { next: true, plain: true }), ADD = later("./sheet-add-box.js", { next: true, plain: true });
function standIn(X) {
  const here = () => JSON.stringify([X.G.sid, X.G.sel]);
  const pressed = (part, what, from = LATE) => { const f = (...a) => { const at = here(); use(from, () => { if (here() === at && X[part][what] !== f) X[part][what](...a); }); }; return f; };
  const then = (part, what) => { const f = (...a) => { const at = here(); LATE.when(() => { if (here() === at && X[part][what] !== f) X[part][what](...a); }); }; return f; };
  const all = (part, how, names) => Object.fromEntries(names.split(" ").map((n) => [n, how(part, n)])), told = () => () => {}, menu = (part, what) => pressed(part, what, MENUS);
  X.menus = { ...all("menus", told, "place closePop"), ...all("menus", menu, "dockAct sheetList nameMenu newMenu titleMenu headerMenu atMenu pickOption datePicker filterColumn splitColumn tabMenu"), ...all("menus", pressed, "cellMenu tableMenu") };
  X.side = { ...all("side", told, "changed moved sheetShown selChanged place escape historySoon loadHistory versionClosed closePanel copySelected"), ...all("side", then, "cellClicked"), ...all("side", pressed, "openPanel openThread commentOn openHistory openExport importFile printTab dropped addChart") };
  X.pivot = { ...all("pivot", told, "changed sheetShown"), ...all("pivot", then, "clicked") };
  X.notes = {
    two: () => null, ready() {}, ...all("notes", told, "hover leave close"), ...all("notes", then, "tap"),
    // the keys of a note and a link (viewer/sheet-notes.js key)
    key(e) {
      const mod = (e.metaKey || e.ctrlKey) && !e.altKey, { r, c } = X.G.sel;
      if (!(e.key === "F2" && e.shiftKey && !mod) && !(mod && !e.shiftKey && e.key.toLowerCase() === "k") && !(e.key === "Enter" && e.altKey && !mod && linkOf(X.cell(r, c)))) return false;
      e.preventDefault();
      pressed("notes", "key")(e);
      return true;
    },
  };
  X.trace = { refs: () => [], on: () => false, place() {}, close() {} };
  X.tryout = { on: () => false, place() {}, close() {} };
  X.fix = { place() {}, wanted: pressed("fix", "wanted") };
  X.whose = { update() {} };
  X.said = {
    formula: () => null, waiting: () => true, load: () => LATE().then(() => X.said.load(), () => {}), pop: pressed("said", "pop"),
    field(input, ...a) {
      let real = null;
      LATE.when(() => { if (input.isConnected) real = X.said.field(input, ...a); });
      return { go: () => use(LATE, () => real?.go()) };
    },
  };
  X.sources = { kept: (...a) => LATE.when(() => X.sources.kept(...a)) };
}

export async function startSheet(A, ctx) {
  const base = `/api/artifacts/${enc(A.id)}/sheet`;
  document.body.classList.add("is-sheet");
  for (const s of ["#stage", "#toolbar", "#zoom", "#empty"]) { const el = $(s); if (el) el.hidden = true; }

  // ---------- the page's parts
  const left = $(".subbar .left"), right = $(".subbar .right") || $(".topbar .right");
  left.innerHTML = `
    <div class="sx-namebox"><input class="sx-name" spellcheck="false" aria-label="Name box: go to a cell or range" value="A1"><button type="button" class="sx-name-more" aria-label="Named ranges and tables" aria-haspopup="menu">${icon("down", 12)}</button></div>
    <span class="sx-fx" aria-hidden="true">ƒx</span>
    <div class="sx-field"><div class="sx-hl" aria-hidden="true"></div><input class="sx-input" spellcheck="false" autocomplete="off" aria-label="Cell contents" placeholder="Type a value, = for a formula, or @ to insert a person, date, or dropdown"></div>`;
  right.insertAdjacentHTML("afterbegin", `<span class="sx-saving" aria-live="polite"></span><button type="button" class="icon-btn" id="sx-comments" aria-label="Comments" data-tip="Comments" data-tip-pos="left">${icon("comment", 16)}</button>`);
  $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="sx-new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);
  const stage = document.createElement("main");
  stage.id = "sheet-stage";
  stage.innerHTML = `<div class="sx-grid"></div><div class="sx-version" hidden></div>`;
  document.body.insertBefore(stage, $("#toolbar"));
  const foot = document.createElement("footer");
  foot.className = "sx-tabs";
  foot.innerHTML = `<button type="button" class="icon-btn sx-add" aria-label="Add tab" data-tip="Add tab" data-tip-pos="top-start">${icon("plus", 16)}</button>
    <button type="button" class="icon-btn wide sx-list" aria-label="All tabs" aria-haspopup="menu" data-tip="All tabs" data-tip-pos="top">${icon("list", 16)}${icon("down", 12)}</button>
    <div class="sx-tablist" role="tablist" aria-label="Sheets"></div><span class="grow"></span>
    <button type="button" class="text-btn sx-views" aria-haspopup="menu" hidden></button>
    <button type="button" class="text-btn sx-sum" aria-haspopup="menu" hidden></button>`;
  document.body.append(foot);
  const sink = document.createElement("textarea");
  sink.className = "sx-sink";
  sink.setAttribute("aria-label", "Sheet");
  sink.tabIndex = 0;
  // It holds the focus for typing, not for a phone's keyboard: that comes up when a cell is edited.
  sink.inputMode = "none";
  stage.append(sink);

  const nameEl = $(".sx-name"), inputEl = $(".sx-input"), hlEl = $(".sx-hl"), savingEl = $(".sx-saving");

  // ---------- state
  // iOS zooms the page into a field under 16px. ui.js turns that off in Safari; in other apps' browsers, which would
  // lose pinch zoom with it, the fields a sheet types in are 16px instead.
  if (/iPhone|iPod/.test(navigator.userAgent) && !/maximum-scale/.test($('meta[name="viewport"]')?.content || "")) document.body.classList.add("sx-bigtype");
  // seq and run: how far this page has read (lib/sheets.mjs); stale: what to read again, once our own edits are sent;
  // base: the last write that is in what is on the screen, which our next edit is made on; ready: the page is drawn;
  // ahead: a read of some tabs was of after this write, and what it did to another tab hasn't been read (or heard of).
  const SY = { ready: false, reading: false, seq: 0, run: null, stale: null, retry: null, base: 0, also: null, ahead: 0 };
  const U = { undo: [], redo: [] };
  let savingTimer = null;
  const notice = saveNotice(toast, () => Q);
  const Q = createSaveQueue({
    url: `${base}/ops`, client: CLIENT, storeKey: `oa-unsaved:${A.id}`, together: true, again: [409],
    on: () => ({ seq: SY.base, run: SY.run, by: [CLIENT], ...(SY.also ? { also: SY.also } : {}) }),
    onSaved, onRefused, onState: (st, was) => { setSaving(st.state); notice(st, was); },
    // A server of the release before doesn't know the growing step (it grows inside the write, or not at all): what
    // was written is sent without it, and the sheet read again shows what that server made of it.
    amend: async (message, b) => {
      if (!/unknown op "ranges\.grow"/.test(message) || !b.ops.some((o) => o.op === "ranges.grow")) return null;
      SY.stale = { all: true };
      return b.ops.filter((o) => o.op !== "ranges.grow");
    },
  });
  // What an earlier visit could not send goes first, so the sheet read now has it.
  const back = A.readOnly ? { saved: 0, refused: [], waiting: [] } : await Q.recover();
  const first = await req("GET", base);
  const G = {
    A, model: { book: first.book, sheets: first.sheets }, engine: null, sid: null,
    sel: { r: 0, c: 0, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], end: { r: 0, c: 0 } },
    editing: null, hiddenRows: new Set(), order: orderOf(), copied: null, fillTo: null, viewing: null,
    sheet: () => G.model.sheets[G.sid],
    get readOnly() { return !!A.readOnly || !!G.viewing; },
  };
  // sortLater: someone else changed what this person sorts by; orders: sheet id -> the segments of its order (sheet-order.js)
  let sortLater = false;
  const orders = new Map();
  bookHere(() => G.model.book);
  G.engine = createEngine(G.model);
  Object.assign(SY, { seq: first.seq || 0, run: first.run || null, base: first.seq || 0 });
  if (back.waiting.length) { SY.also = rebase(back.waiting, first, CLIENT); Q.keep(); }
  for (const ops of stillToSend(back.waiting)) try { applySheetOps(G.model, ops, { engine: G.engine, undo: false }); G.engine.rebuild(); } catch {}
  if (back.saved) toast("Saved what was left from your last visit");
  if (back.refused.length) toast(`Some changes from your last visit couldn't be saved (${back.refusedOps.map(editName).join("; ")}): ${back.refused[0]}`, { error: true, ms: 15000 });
  for (const r of back.answers) sayGone(r);

  const h0 = new URLSearchParams(location.hash.slice(1));
  let startSid = h0.get("sheet");
  if (!startSid) try { startSid = localStorage.getItem(`oa-sheet-tab-${A.id}`); } catch {}
  G.sid = G.model.book.sheets.find((s) => s.id === startSid && !s.hidden)?.id || G.model.book.sheets.find((s) => !s.hidden)?.id || G.model.book.sheets[0].id;

  // How much of the grid's bottom the floating format toolbar covers, in screen pixels (0 when it sits elsewhere).
  G.bottomInset = () => {
    const dock = document.querySelector(".sx-dock"), el = stage.querySelector(".sx-grid");
    if (!dock || dock.hidden || !el) return 0;
    const d = dock.getBoundingClientRect?.(), g = el.getBoundingClientRect?.();
    if (!d || !g || !d.height || !(d.top > g.top && d.top < g.bottom)) return 0;
    return g.bottom - d.top;
  };
  G.system = sheetSystem({ redraw: () => { X.grid?.schedule(); X.side?.changed(); X.dock?.update(); } });
  const grid = createGrid(G, stage.querySelector(".sx-grid"));

  // the controller the menus and side parts use
  const X = {
    A, G, grid, base, req, ctx, CLIENT, apply, applyMore, applyFit, fitOps, undo, undoToast, redo, undoTop: () => U.undo.at(-1), asItIs, cameIn, setSel, selRange, selRanges, sheetName, switchSheet, startEdit, commitEdit, cancelEdit,
    reveal: (r, c) => { grid.reveal(r, c); grid.schedule(); }, guard, refetch: () => refetch(true), afterLocal, hiddenNow, updateBars, rid, blockRuns, blockRows,
    shown: (r, c, sid = G.sid) => G.engine.show(sid, r, c), cell: (r, c, sid = G.sid) => G.model.sheets[sid]?.cells[addr(r, c)] || null,
    copySel: () => copySelection(false), cutSel: () => copySelection(true), pasteSel: (how) => pasteFromClipboard(how),
    focus: () => focusSink(), settled, shownRuns,
    // a file dropped here came back onto this sheet: shown from its own answer (the hosted site sends no event of it)
    cameBack: (back) => loadBacks({ back }),
  };
  // While something is asked or read, others may move rows and columns. pin({r, c}): a cell that goes along (gone: it was
  // deleted), until unpin(it). still() -> ask(): whether none were moved on this tab since; if some were, it says that
  // nothing was done.
  // own: true on a pin has it go along with what this page itself moves too, for one kept while the sheet is worked in.
  // placeNow(x) -> pin: where a cell of a model tried in the sheet's place (X.swapIn) is in the sheet itself by now.
  // onMoved: told when they are.
  const pins = new Set();
  let timesMoved = 0;
  X.onMoved = new Set();
  X.pin = (at) => { at.sid ??= G.sid; pins.add(at); return at; };
  X.unpin = (at) => pins.delete(at);
  X.placeNow = ({ sid, r, c }) => { const p = { sid, r, c }; for (const m of G.viewing?.moves || []) goAlong(p, m); return p; };
  X.still = () => { const n = timesMoved; return () => n === timesMoved || (toast("Someone moved rows or columns meanwhile, so nothing was changed. Try again.", { error: true }), false); };
  // What everyone's filters hide of a tab: charts go by that, as SUBTOTAL does.
  X.hiddenForAll = () => (G.sheet() ? filteredRows(G.sheet(), G.sid, (sid, r, c) => G.engine.show(sid, r, c), null) : new Set());
  // What this person sees of the tables for themselves (sheet-mine.js): read back before anything is drawn.
  const mine = X.mine = createMine(X, { button: foot.querySelector(".sx-views"), redraw: ({ sort }) => { seeRows({ sort }); grid.layout(); updateBars(); } });
  const redrawAll = () => { seeRows({ sort: true }); grid.layout(); updateBars(); };
  standIn(X);
  X.acts = createActs(X);
  X.askAgent = X.acts.askAgent;
  X.dock = createDock(X);
  mine.load(h0.get("view"));
  seeRows({ sort: true });
  grid.layout();
  // on a phone, the block at the top left whole when it only just misses the width
  if (touchOnly() && G.sheet()) {
    const reg = regionAround(G.sheet(), 0, 0), b = reg && grid.cellBox(reg.r1, reg.c2);
    const z = b ? openingZoom(grid.viewSize().w, b.x + b.w) : 1;
    if (z < 1) grid.zoomTo(z, 0, 0);
  }
  const groups = createGroups(X);
  X.checks = createChecks(X);
  // The rows of a tab its filters hide, for an op that leaves them alone.
  X.hiddenRows = (sid) => { const S = G.model.sheets[sid], set = sid === G.sid ? G.hiddenRows : S ? filteredRows(S, sid, (id, r, c) => G.engine.show(id, r, c)) : new Set(); return set.size ? { skip: [...set].map((r) => r + 1) } : {}; };
  hooks.X = X;
  X.groups = groups;

  // ---------- the sheets as tabs

  function sheetName(sid = G.sid) { return G.model.book.sheets.find((s) => s.id === sid)?.name || sid; }
  // A hidden tab is one to be on only while a tour shows it (sheet-tour.js).
  const inBar = (s) => !!s && (!s.hidden || s.id === X.tour?.tab?.());
  function renderTabs() {
    const box = foot.querySelector(".sx-tablist");
    box.innerHTML = "";
    for (const s of G.model.book.sheets) {
      if (!inBar(s)) continue;
      const b = document.createElement("div");
      const vt = G.viewing?.cmp?.tabs.get(s.id), vm = G.versionMarks?.get(s.id);
      b.className = "sx-tab" + (s.id === G.sid ? " on" : "") + (vt && (vt.only || vm?.cells.size || vm?.rows.size || vm?.cols.size || vm?.gapRows.size || vm?.gapCols.size || vt.sorted || vt.was !== s.name) ? " v-chg" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(s.id === G.sid));
      b.dataset.sid = s.id;
      if (s.hidden) { b.classList.add("hid"); b.dataset.tip = "A hidden tab, here for the tour"; }
      if (s.color) { b.classList.add("tinted"); b.style.setProperty("--tab", s.color); }
      b.innerHTML = `<span class="nm">${esc(s.name)}</span>${s.protected ? icon("lock", 12) : ""}<button type="button" class="caret" aria-label="Sheet menu" aria-haspopup="menu">${icon("down", 12)}</button>`;
      box.append(b);
    }
  }
  foot.querySelector(".sx-tablist").addEventListener("pointerdown", (e) => {
    const tab = e.target.closest(".sx-tab");
    if (!tab || e.button !== 0) return;
    if (e.target.closest(".caret")) return;
    if (tab.querySelector("input")) return;
    const sid = tab.dataset.sid;
    // Typing a formula with a reference due (after = ( , or an operator): the other sheet opens to point at its
    // cells, and the formula stays open (Sheet2!A1 goes in); else what was typed is kept first.
    if (sid !== G.sid) {
      if (G.editing?.formula && pointable()) {
        e.preventDefault();
        // The cell being typed in is on the other sheet: the formula bar holds the typing meanwhile.
        const at = (G.editing.from === "bar" ? inputEl : edText).selectionStart;
        inputEl.value = edText.value;
        G.editing.from = "bar";
        switchSheet(sid);
        inputEl.focus();
        inputEl.setSelectionRange(at, at);
        return;
      }
      commitEdit(); switchSheet(sid);
    }
    // drag to reorder
    const x0 = e.clientX;
    let moving = false;
    const tabs = [...foot.querySelectorAll(".sx-tab")];
    const move = (ev) => {
      if (!moving && Math.abs(ev.clientX - x0) < 6) return;
      moving = true;
      const t2 = foot.querySelector(`.sx-tab[data-sid="${sid}"]`);
      t2?.classList.add("dragging");
      foot.querySelectorAll(".sx-tab").forEach((t) => t.classList.remove("drop-before", "drop-after"));
      const over = tabs.find((t) => { const r = t.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; });
      if (over && over.dataset.sid !== sid) { const r = over.getBoundingClientRect(); over.classList.add(ev.clientX < r.left + r.width / 2 ? "drop-before" : "drop-after"); }
    };
    const up = (ev) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      foot.querySelectorAll(".sx-tab").forEach((t) => t.classList.remove("drop-before", "drop-after", "dragging"));
      if (!moving) return;
      const visible = G.model.book.sheets.filter((s) => !s.hidden).map((s) => s.id);
      let to = visible.length - 1;
      for (let i = 0; i < tabs.length; i++) { const r = tabs[i].getBoundingClientRect(); if (ev.clientX < r.left + r.width / 2) { to = i; break; } }
      const from = visible.indexOf(sid);
      if (to > from) to--;
      const targetId = visible.filter((x) => x !== sid)[to];
      const all = G.model.book.sheets.map((s) => s.id);
      const at = targetId ? all.filter((x) => x !== sid).indexOf(targetId) + (to >= visible.length - 1 ? 1 : 0) : all.length - 1;
      if (all.indexOf(sid) !== at) apply([{ op: "sheet.move", sheet: sid, to: at }]);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
  foot.querySelector(".sx-tablist").addEventListener("click", (e) => {
    const c = e.target.closest(".caret");
    if (c) { const tab = c.closest(".sx-tab"); if (tab.dataset.sid !== G.sid) switchSheet(tab.dataset.sid); X.menus.tabMenu(c, tab.dataset.sid); }
  });
  foot.querySelector(".sx-tablist").addEventListener("dblclick", (e) => { const tab = e.target.closest(".sx-tab"); if (tab && !G.readOnly) renameTab(tab.dataset.sid); });
  foot.querySelector(".sx-tablist").addEventListener("contextmenu", (e) => { const tab = e.target.closest(".sx-tab"); if (!tab) return; e.preventDefault(); const sid = tab.dataset.sid; if (sid !== G.sid) switchSheet(sid);
    // Switching draws the tabs again: the menu hangs from the tab as it is now, else it lands in the corner.
    const now = [...foot.querySelectorAll(".sx-tab")].find((t) => t.dataset.sid === sid);
    X.menus.tabMenu(now?.querySelector(".caret") || now || null, sid); });
  function renameTab(sid) {
    const tab = foot.querySelector(`.sx-tab[data-sid="${sid}"]`);
    if (!tab) return;
    const nm = tab.querySelector(".nm");
    const input = document.createElement("input");
    input.className = "sx-tab-input";
    input.value = sheetName(sid);
    nm.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const finish = (save) => {
      if (done) return; done = true;
      const v = input.value.trim();
      if (save && v && v !== sheetName(sid)) apply([{ op: "sheet.rename", sheet: sid, name: v }]);
      renderTabs(); focusSink();
    };
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    input.addEventListener("blur", () => finish(true));
  }
  X.renameTab = renameTab;
  foot.querySelector(".sx-add").addEventListener("click", () => {
    if (G.readOnly) return;
    const id = nextSheetId();
    // The new sheet takes the keyboard, so what is typed next goes in its A1 (not another click on +).
    if (apply([{ op: "sheet.add", id }])) { switchSheet(id); focusSink(); }
  });
  foot.querySelector(".sx-list").addEventListener("click", (e) => X.menus.sheetList(e.currentTarget));
  function nextSheetId() { let n = G.model.book.sheets.length + 1, id; do id = `s${n++}`; while (G.model.book.sheets.some((s) => s.id === id) || G.model.sheets[id]); return id + Math.random().toString(36).slice(2, 5); }
  X.nextSheetId = nextSheetId;

  function switchSheet(sid, { keepSel = false } = {}) {
    if (!G.model.sheets[sid]) return;
    if (G.editing && !G.editing.formula) commitEdit();
    G.sid = sid;
    try { localStorage.setItem(`oa-sheet-tab-${A.id}`, sid); } catch {}
    mine.link();
    if (!keepSel) G.sel = { r: 0, c: 0, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], end: { r: 0, c: 0 } };
    G.copied = G.copied?.sid === sid ? G.copied : G.copied;
    seeRows({ sort: true });
    grid.scroller.scrollTop = 0; grid.scroller.scrollLeft = 0;
    grid.layout();
    renderTabs();
    updateBars();
    mine.draw();
    X.side.sheetShown();
    X.pivot.sheetShown(sid);
  }

  // ---------- applying changes: here at once, then on the server

  // An op with no sheet lands on the first one, so every op from this page names the sheet on screen; an op
  // that names its own sheet, or works on the book, a sheet or a name, keeps what it says.
  const BOOK_OPS = /^(sheet|book|name)\./;
  function withIds(ops) {
    return ops.map((o) => (o.sheet == null && !BOOK_OPS.test(o.op) ? { ...o, sheet: G.sid } : o)).map((o) => {
      if (/^(rows|cols)\.group$/.test(o.op) && !o.id) return { ...o, id: rid("g") };
      if ((/^(rows|cols)\.delete$/.test(o.op) || (o.op === "undo.shift" && o.count < 0)) && !o.id) return { ...o, id: rid("d") };
      if (o.op === "source.add" && !o.id) return { ...o, id: rid("i") };
      if ((o.op === "chart.add" || o.op === "table.add" || o.op === "cf.add") && !o.id) return { ...o, id: rid(o.op[0]) };
      if ((o.op === "sheet.add" || o.op === "sheet.duplicate" || (o.op === "pivot.add" && !o.at)) && !o.id) return { ...o, id: nextSheetId() };
      return o;
    });
  }

  const GROWS = new Set(["cells.set", "cells.fill", "cells.copy"]);
  let lastStep = null;       // the step the last apply made, if it made one
  // ops on the model; record: an undo step; returns {results, undo, changed} or null when the ops are refused
  // tell: false leaves what rows put in took in (out.grewSaid) to the caller's own line, so one step has one Undo toast
  function apply(ops, { record = true, sel = null, refused = "", tell = true } = {}) {
    if (G.readOnly) { toast(G.viewing ? (G.viewing.trying ? TRYING : "This is an older version. Restore it, or go back to the current one, to edit.") : "This sheet is read-only"); return null; }
    ops = withIds(ops);
    // what the cells written under the data make grow is a step of its own, after them (growStep)
    if (record) ops = ops.map((o) => (GROWS.has(o.op) && o.grow === undefined && !(o.op === "cells.copy" && o.cut) ? { ...o, grow: false } : o));
    let out;
    try { out = applySheetOps(G.model, ops, { engine: G.engine }); } catch (e) { toast(refused + e.message, { error: true }); return null; }
    if (!changes(out)) return out;
    for (const sh of out.changed.shifts) { shiftClip(sh); followOrder(sh); }
    ownMoved(out.changed.moves);
    X.side.moved(out.changed.moves);
    afterLocal(out.changed);
    let entry = null;
    if (record && out.undo.length) { entry = { undo: out.undo, sid: G.sid, sel: sel || snapSel() }; U.undo.push(entry); if (U.undo.length > 200) U.undo.shift(); U.redo = []; }
    lastStep = entry;
    out.batch = send(sortedOps(ops, out.results), entry);
    if (record) growStep(out.results);
    // rows put in right over a total: what took them in with it is said, and the toast's Undo takes back all of it
    const put = record ? out.results.filter((r, i) => ops[i]?.op === "rows.insert" && r?.grew?.length) : [];
    if (put.length) { if (tell) undoToast(grewText(put)); else out.grewSaid = grewText(put); }
    return out;
  }
  // Rows written right under the data: the sums, charts, colours, pivots, tables and names over all of it take them in,
  // as a step of its own, said in a toast whose Undo (or the next ⌘Z) takes back only that and keeps what was written.
  function growStep(results) {
    const ops = results.flatMap((r) => (r?.grow ? [{ op: "ranges.grow", sheet: r.sheet, ...r.grow }] : []));
    if (!ops.length) return;
    const top = U.undo.at(-1), out = apply(ops);
    if (U.undo.at(-1) !== top) U.undo.at(-1).grow = true;
    const grew = (out?.results || []).filter((r) => r?.grew?.length || r?.filled?.length), said = grew.length ? grewText(grew) : "";
    if (said) undoToast(said);
  }
  // "F8 and G8 take the formula of their column. Row 8 counts in K1 and the table now.": a sum is named only when the
  // row has something in what it reads
  function grewText(list) {
    const rows = [...new Set(list.flatMap((r) => r.rows || []))].sort((a, b) => a - b), here = G.model.book.sheets.find((x) => x.id === G.sid)?.name;
    const filled = list.flatMap((r) => r.filled || []);
    const both = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0]);
    const took = filled.length ? `${filled.length > 4 ? `${filled.slice(0, 3).join(", ")} and ${filled.length - 3} more cells take` : `${both(filled)} ${filled.length > 1 ? "take" : "takes"}`} the formula of ${filled.length > 1 ? "their column" : "its column"}.` : "";
    const cells = [], what = [];
    for (const g of list.flatMap((r) => r.grew || [])) {
      if (g.empty) continue;
      if (g.kind === "formula") cells.push(g.sheet === here ? g.at : `${g.sheet}!${g.at}`);
      else what.push(g.kind === "pivot" ? "the pivot table" : g.kind === "chart" ? "the chart" : g.kind === "table" ? "the table" : g.kind === "colours" ? "the colours" : `the name ${g.name}`);
    }
    const parts = [...(cells.length ? [cells.length > 3 ? `${cells.slice(0, 2).join(", ")} and ${cells.length - 2} more formulas` : cells.join(", ")] : []), ...new Set(what)];
    const counts = parts.length && rows.length ? `${rows.length > 1 ? `Rows ${rows[0] + 1} to ${rows.at(-1) + 1} count` : `Row ${rows[0] + 1} counts`} in ${both(parts)} now.` : "";
    return [took, counts].filter(Boolean).join(" ");
  }
  // more ops that belong to the undo step just made (a table made from what was just typed, say); one of their own when
  // none was
  function applyMore(ops) {
    ops = withIds(ops);
    let out;
    try { out = applySheetOps(G.model, ops, { engine: G.engine }); } catch (e) { toast(e.message, { error: true }); return null; }
    for (const sh of out.changed.shifts) { shiftClip(sh); followOrder(sh); }
    ownMoved(out.changed.moves);
    X.side.moved(out.changed.moves);
    afterLocal(out.changed);
    if (lastStep && U.undo.at(-1) === lastStep) lastStep.undo = [...out.undo, ...lastStep.undo];
    else if (out.undo.length) { U.undo.push((lastStep = { undo: out.undo, sid: G.sid, sel: snapSel() })); U.redo = []; send(sortedOps(ops, out.results), lastStep); return out; }
    send(sortedOps(ops, out.results));
    return out;
  }
  // The ops that make rows as high as the wrapped text in them needs (o: viewer/sheet-grid.js fitRows), rows of one height
  // next to each other in one; refit adds them to the step just made, applyFit does ops and them as one step.
  function fitOps(o) {
    const ops = [];
    for (const [r, h] of [...grid.fitRows(o)].sort((a, b) => a[0] - b[0])) {
      const l = ops.at(-1);
      if (l && l.size === h && l.at + l.count === r + 1) l.count++; else ops.push({ op: "rows.resize", at: r + 1, count: 1, size: h, ...(h == null ? {} : { fit: true }) });
    }
    return ops;
  }
  function refit(o) { const ops = fitOps(o); if (ops.length) applyMore(ops); }
  function applyFit(ops, o) {
    const out = apply(ops);
    if (!out || !o) return out;
    // (ops that changed nothing made no step to add to)
    if (changes(out)) refit(o); else { const more = fitOps(o); if (more.length) apply(more); }
    return out;
  }
  const rowsIn = (gs) => ({ rows: gs.map((g) => [g.r1, g.r2]) });
  // A sort goes out as the order it gave here: the same rows are next to each other there, whatever someone typed in them
  // meanwhile, and what is done next here is in the right one.
  const sortedOps = (ops, results) => ops.flatMap((o, i) => (o.op === "view.apply" && results[i]?.sorts ? [{ ...o, sort: false }, ...results[i].sorts.map((x) => ({ op: "sort", sheet: o.sheet, ...x }))]
    : o.op !== "sort" || o.order ? [o] : results[i]?.order ? [{ op: "sort", sheet: o.sheet, ...results[i] }] : []));
  function afterLocal(changed) {
    // (rows put in, taken out or moved, a tab put in: only those tabs, and what reads them, are worked out again)
    G.engine.follow(changed);
    if (!G.model.sheets[G.sid] || !inBar(G.model.book.sheets.find((s) => s.id === G.sid))) {
      G.sid = G.model.book.sheets.find((s) => !s.hidden)?.id || G.model.book.sheets[0].id;
      seeRows({ sort: true });
      grid.layout();
    } else {
      const look = () => JSON.stringify([[...G.hiddenRows], G.order.segments]), before = look();
      // Rows stay where they are while their person types in them; a sort of the rows themselves, or someone else's value
      // that came in while they typed, puts them in order again.
      seeRows({ sort: sortLater || !!changed.sorts?.some((s) => s.sheet === G.sid) });
      if (changed.structure.has(G.sid) || changed.layout?.has(G.sid) || look() !== before) grid.layout();
      else grid.schedule();
    }
    mine.save();
    mine.draw();
    if (changed.book) renderTabs();
    updateBars();
    X.side.changed(changed);
    X.pivot.changed();
  }
  // The rows on the screen: without the ones a filter hides, and in this person's own order. sort: as the values are now;
  // else the order stays the one there was, with the rows there are now.
  function seeRows({ sort = false } = {}) {
    const S = G.sheet(), sid = G.sid;
    G.hiddenRows = hiddenNow();
    if (sort) sortLater = false;
    const sorts = S && !G.viewing && Object.values(S.mine?.tables || {}).some((x) => x.sort?.length);
    const fresh = sorts ? viewOrder(S, (r, c) => G.engine.value(sid, r, c)) : [];
    G.order = orderOf(!sorts ? [] : sort ? fresh : keepSegments(orders.get(sid) || [], S, fresh));
    orders.set(sid, G.order.segments);
    X.whose.update();
  }
  function followOrder(sh) { const o = orders.get(sh.sheet); if (o) orders.set(sh.sheet, shiftSegments(o, sh)); }
  function hiddenNow() { const S = G.sheet(); return S ? filteredRows(S, G.sid, (sid, r, c) => G.engine.show(sid, r, c)) : new Set(); }

  // Our own edits are saved, or 5 s went by: whether they are.
  function settled() { return Q.settled(); }
  const changes = (out) => out.changed.sheets.size > 0 || out.changed.book;
  function send(ops, entry = null) {
    if (!ops.length) return null;
    const b = Q.add(ops);
    if (entry) entry.batch = b;
    return b;
  }
  // The sheet's count starts anew (its files were put there from elsewhere): everything is read again, and no step back
  // can be told where its cells are now.
  function newRun(run) {
    clearUndo();
    SY.run = run; SY.seq = 0; SY.base = 0; SY.also = null; SY.stale = { all: true };
  }
  // What an edit was about, for a message about it: "B4", "rows at 7".
  function editName(ops) {
    if (ops?.[0]?.op === "lost") ops = ops[0].ops;
    const o = (Array.isArray(ops) ? ops : []).find((x) => x) || {}, at = o.range ?? o.at ?? o.to ?? Object.keys(o.cells || o.now?.cells || {})[0];
    const what = /^(rows|cols)\./.test(o.op) ? `${o.op.startsWith("rows") ? "row" : "column"} ${at}` : typeof at === "string" ? at : { sheet: "a tab", chart: "a chart", table: "a table", filter: "a filter", name: "a named range", sort: "a sort", undo: "an undo" }[String(o.op).split(".")[0]] ?? "an edit";
    return ops?.length > 1 ? `${what} and more` : String(what);
  }
  // Cells typed in while someone deleted their rows or columns.
  function sayGone(r, why = "Someone deleted the rows or columns they were in.") { if (r.gone?.length) toast(`Not saved: what you put in ${r.gone.slice(0, 5).join(", ")}${r.gone.length > 5 ? ` and ${r.gone.length - 5} more cells` : ""}. ${why}`, { error: true, ms: 15000 }); }
  // What this page wrote over that an agent or another person had put there a moment before, unseen here: said, with
  // their words, and put back on a click (a step of its own, to undo like any other).
  // One that went with a row, column or tab this page took out is said too, with nothing to put back there.
  function sayOver(all) {
    if (!Array.isArray(all) || !all.length) return;
    const said = (list, end) => {
      const by = [...new Set(list.map((o) => o.by))], cells = list.map((o) => (o.sheet && o.sid !== G.sid ? `${o.sheet}!${o.cell}` : o.cell));
      const words = list.filter((o) => o.was).slice(0, 3).map((o) => `“${o.was.length > 40 ? o.was.slice(0, 39) + "…" : o.was}”`);
      const where = cells.length > 4 ? `${cells.slice(0, 4).join(", ")} and ${cells.length - 4} more` : cells.length > 1 ? `${cells.slice(0, -1).join(", ")} and ${cells.at(-1)}` : cells[0];
      return `${by.length > 1 ? `${by.slice(0, -1).join(", ")} and ${by.at(-1)}` : by[0]} had just put ${words.length ? words.join(", ") + (list.length > words.length ? " and more" : "") : "something"} in ${where}, and ${end}.`;
    };
    // a tab both gave a name: theirs, and a click gives it back
    for (const o of all.filter((x) => x.tab && x.took)) toast(`${o.by[0].toUpperCase() + o.by.slice(1)} had just named the tab “${o.was}”, and you deleted it. Undo brings it back.`, { ms: 20000 });
    for (const o of all.filter((x) => x.tab && !x.took)) toast(`${o.by[0].toUpperCase() + o.by.slice(1)} had just named the tab “${o.was}”, and you renamed it “${o.sheet}”.`, { ms: 20000, action: { label: `Call it “${o.was.length > 30 ? o.was.slice(0, 29) + "…" : o.was}”`, onClick: () => apply([{ op: "sheet.rename", sheet: o.sid, name: o.was }]) } });
    all = all.filter((x) => !x.tab);
    if (!all.length) return;
    const took = all.filter((o) => o.took), over = all.filter((o) => !o.took);
    const gone = took.length ? said(took, `it went with the ${[...new Set(took.map((o) => o.took))].join(" or ")} you deleted`) : "";
    if (!over.length) { toast(gone, { ms: 20000 }); return; }
    const text = [said(over, "your edit wrote over it"), gone].filter(Boolean).join(" ");
    toast(text, { ms: 20000, action: { label: "Put it back", onClick: () => {
      const per = new Map();
      for (const o of over) { if (!per.has(o.sid)) per.set(o.sid, {}); per.get(o.sid)[o.cell] = o.put; }
      apply([...per].map(([sid, cells]) => ({ op: "cells.put", sheet: sid, cells })));
    } } });
  }
  function onSaved(r, batches = []) {
    if (r.run !== SY.run) newRun(r.run);
    sayGone(r);
    sayOver(r.over);
    // a growth this page showed ("Row 6 counts in E1 now") that the sheet there didn't make, as the rows changed first:
    // said, not left to a total that quietly goes back
    const ops = batches.flatMap((b) => b.ops || []);
    if (Array.isArray(r.results) && r.results.length === ops.length) ops.forEach((o, i) => {
      if (o.op !== "ranges.grow" || r.results[i]?.grew?.length || r.results[i]?.filled?.length || r.repeated) return;
      const rows = (o.rows || []).map(([k]) => k + 1);
      if (rows.length) toast(`${rows.length > 1 ? `Rows ${rows.join(", ")} aren't` : `Row ${rows[0]} isn't`} counted in the totals after all: the rows around ${rows.length > 1 ? "them" : "it"} changed before ${rows.length > 1 ? "they were" : "it was"} saved. Check the totals.`, { error: true, ms: 12000 });
    });
    if (r.repeated) { SY.seq = r.seq; SY.stale = { all: true }; }
    else if (!r.unchanged) {
      // Someone else's write came before ours: what ours did (a copy of a tab, say) may be other than what it did here.
      if (r.seq !== SY.seq + 1) SY.stale = { all: true };
      SY.seq = Math.max(SY.seq, r.seq);
      X.side.historySoon();
    }
    if (!Q.size && !SY.stale && !SY.reading) { SY.base = SY.seq; SY.also = null; }      // nobody else wrote, and all of ours is in
    if (!Q.size) refetch();
  }
  // The server said no to an edit: it is taken off the screen, and off the undo list.
  function onRefused(message, batches, { gaveUp = false, status = 0 } = {}) {
    // a reading by itself of a range someone changed meanwhile (sheet-source.js): its quiet line, not an error
    const auto = batches.flatMap((b) => b.ops || []).find((o) => o.op === "source.fill" && o.auto);
    if (auto && /no longer refreshes by itself/.test(message)) X.sources?.kept(auto.sheet, auto.source, message);
    else if (auto && /read meanwhile, by another page/.test(message)) {}      // that page's reading comes in instead: nothing to say
    // a tab another tab deleted meanwhile: said in words, not the server's list of tab ids
    else toast(`Not saved (${batches.map((b) => editName(b.ops)).join("; ")}): ${/^no sheet "/i.test(message) ? "that tab was deleted meanwhile" : message}`, { error: true, ms: 15000 });
    ctx.threads.load?.();       // the comments went along with it here
    // The sheet there never heard of it (the server failed on it, or it was too big to take in): what came after it is
    // put right here.
    if (gaveUp || status === 413) { sayGone({ gone: never(batches, Q.pending, G.model.book) }, "The rows or columns they were in couldn't be saved."); clearUndo(); }
    U.undo = U.undo.filter((e) => !batches.includes(e.batch));
    U.redo = U.redo.filter((e) => !batches.includes(e.batch));
    SY.stale = { all: true };
    if (!Q.size) refetch();
  }
  function setSaving(state) {
    clearTimeout(savingTimer);
    savingEl.classList.toggle("waiting", state === "waiting");
    if (state !== "idle") savingEl.textContent = state === "waiting" ? "Not saved yet" : "Saving…";
    else savingTimer = setTimeout(() => { savingEl.textContent = ""; }, 400);
  }

  // Another writer's change: read what it touched and take it in, once our own sends are done.
  let backSoon = null;
  function onChange(path, evt = {}) {
    // someone else's write, while an Excel file's changes wait: taken that way? (the button goes)
    if (backs.length && evt.client !== CLIENT) { clearTimeout(backSoon); backSoon = setTimeout(() => loadBacks(), 600); }
    if (evt.client === CLIENT) return;
    if (evt.run && evt.run !== SY.run) newRun(evt.run);
    if (evt.seq && evt.seq <= SY.seq) return;
    SY.stale = both(SY.stale, evt.book || !evt.sheets ? { all: true } : { sheets: evt.sheets, seq: evt.seq || 0 });
    if (!Q.size) refetch();
  }
  // Two lists of what to read as one. seq: the last write we heard of that it is for.
  // every: all the tabs there are, asked about at once (the hosted site): the answer is up to its own last write.
  const both = (a, b) => (!a ? b : !b ? a : a.all || b.all ? { all: true } : { sheets: [...new Set([...a.sheets, ...b.sheets])], seq: Math.max(a.seq, b.seq), ...(a.every || b.every ? { every: true } : {}) });
  // One read at a time; what changes meanwhile, or can't be read now, is read after.
  async function refetch(force = false) {
    if (force) SY.stale = { all: true };
    if (!SY.ready) return;
    if (SY.reading) return SY.reading;
    SY.reading = readStale();
    try { await SY.reading; } finally { SY.reading = null; }
  }
  async function readStale() {
    clearTimeout(SY.retry);
    let old = 0;
    while (SY.stale && !Q.size) {
      const want = SY.stale;
      SY.stale = null;
      const later = () => { SY.stale = both(SY.stale, want); };
      let d;
      try { d = await req("GET", `${base}?since=${SY.base}${want.all ? "" : `&sheets=${want.sheets.map(enc).join(",")}${SY.ahead ? "" : "&cells=1"}`}`); } catch { later(); SY.retry = setTimeout(() => refetch(), 4000); return; }
      if (Q.size) { later(); return; }   // we wrote meanwhile: read again after
      if (d.run !== SY.run) { newRun(d.run); if (!want.all) continue; SY.stale = null; }
      if (d.seq < SY.seq) {   // read before an edit of ours that is in by now: once more, and then in a while
        later();
        if (old++) { SY.retry = setTimeout(() => refetch(), 4000); return; }
        continue;
      }
      const here = (G.viewing?.liveModel || G.model).sheets;
      if (!want.all && d.moves.some((m) => m.seq > SY.base && !want.sheets.includes(m.sheet))) { SY.stale = { all: true }; continue; }   // rows of a tab we haven't read moved
      if (!want.all && d.book.sheets.some((s) => !d.sheets[s.id] && !here[s.id])) { SY.stale = { all: true }; continue; }   // a tab whose own event is still to come
      // Only the cells changed since our last read: they go into the tabs as we have them.
      if (d.delta) {
        if (Object.keys(d.cells).some((sid) => !here[sid])) { SY.stale = { all: true }; continue; }
        for (const [sid, cells] of Object.entries(d.cells)) {
          const S = { ...here[sid], cells: { ...here[sid].cells } };
          for (const [a, cell] of Object.entries(cells)) putCell(S.cells, a, cell);
          d.sheets[sid] = S;
        }
      }
      takeIn(d, want);
      // A read of some sheets says nothing of a write to another one: that one's own event does.
      SY.seq = Math.max(SY.seq, want.all || want.every ? d.seq || 0 : want.seq);
      // Two writes right after each other, on two tabs: the second one's event asks for its tab whole, as the cells changed
      // "since" this read leave its own out.
      if (want.all || want.every || want.seq >= Math.max(SY.ahead, d.seq)) SY.ahead = 0; else SY.ahead = Math.max(SY.ahead, d.seq);
      X.side.historySoon();
    }
  }
  // What others moved since the last read: our steps back and forward, the selection and what was copied go to where
  // their cells are now. model: the sheets as they were.
  function followMoves(d, model) {
    let moves = null;
    try { if (d.run === SY.run && !(d.from > SY.base)) moves = othersSince(d.moves || [], { seq: SY.base, by: [CLIENT], also: SY.also }); } catch (e) { if (!(e instanceof Lost)) throw e; }
    SY.base = d.seq || 0;
    SY.also = null;
    // A version was put back, two of us sorted the same rows, or it is too long ago: no telling where the cells of a step are.
    if (!moves) {
      clearUndo();
      if (G.editing && typed()) toast(`The sheet was changed a lot while you were typing. Check that ${addr(G.editing.r, G.editing.c)} is still the cell you mean.`, { error: true, ms: 15000 });
      return;
    }
    const names = model.book.sheets.map(({ id, name }) => ({ id, name }));
    for (const m of moves) {
      if (m.of) continue;
      if (m.back) { clearUndo(); continue; }
      if (!names.some((s) => s.id === m.sheet)) continue;      // a tab made since: no step knows it
      if (m.order) { for (const steps of [U.undo, U.redo]) sortSteps(steps, m, { sheets: names }); followSorted(m); continue; }
      for (const steps of [U.undo, U.redo]) {
        shiftSteps({ book: { sheets: names } }, steps, m);
        if (m.axis) for (const e of steps) if (e.sel?.sid === m.sheet) e.sel = { ...e.sel, sel: movedSel(e.sel.sel, m) };
      }
      if (m.axis) { followShift(m); const S = model.sheets[m.sheet]; if (S?.mine) S.mine = shiftView(S.mine, m); }
      else for (const s of names) if (s.id === m.sheet) s.name = m.to;
    }
    // What a step says of a tab that is gone is #REF!, as it is in the cells: another tab can have its name by now.
    for (const s of names) if (!d.book.sheets.some((x) => x.id === s.id)) for (const steps of [U.undo, U.redo]) shiftSteps({ book: { sheets: names } }, steps, { sheet: s.id, gone: true });
  }
  // A cell {sid, r, c} goes along with rows or columns put in, taken out or moved, or with a sort; gone: it was deleted.
  function goAlong(p, m) {
    if (p.sid !== m.sheet) return;
    if (m.order) { if (p.c >= m.c1 && p.c <= m.c2) p.r = rowAfter(m, p.r); return; }
    if (!m.axis) return;
    const k = m.axis === "rows" ? "r" : "c", i = p.gone ? null : shiftIndex(p[k], m.at, m.count, m.to);
    if (i == null) p.gone = true;
    p[k] = i ?? Math.min(p[k], m.at);
  }
  function ownMoved(moves) { for (const p of pins) if (p.own) for (const m of moves) goAlong(p, m); }
  // Others moved cells of this tab: a menu or a drag is about the cells as they were, so it ends.
  function othersMoved(m) {
    if (G.sid === m.sheet) {
      timesMoved++;
      closeMenu();
      X.menus.closePop();
      if (drag && drag.kind !== "cells") { drag = null; G.fillTo = null; }
      for (const fn of [...X.onMoved]) fn();
    }
    X.side.moved([m], false);
  }
  // Rows or columns someone else put in or took out: the cell being typed in, the cells its formula reads, the selection
  // and what was copied go along with their cells.
  function followShift(sh) {
    othersMoved(sh);
    shiftClip(sh);
    followOrder(sh);
    for (const p of new Set([...pins, G.editing])) if (p) goAlong(p, sh);
    G.viewing?.moves?.push(sh);
    if (G.editing) followTyping(sh);
    if (G.sid === sh.sheet) G.sel = movedSel(G.sel, sh);
  }
  function followTyping(sh) {
    const E = G.editing, go = (t) => { try { return t.startsWith("=") ? shiftFormula(t, { ...sh, sheet: sheetName(sh.sheet), here: sheetName(E.sid) }) : t; } catch { return t; } };
    E.orig = go(E.orig);
    const el = E.from === "bar" ? inputEl : edText, was = el.value, now = go(was);
    if (now === was) return;
    const p = Math.max(0, Math.min(now.length, go(was.slice(0, el.selectionStart)).length));
    edText.value = inputEl.value = now;
    el.setSelectionRange(p, p);
    E.point = null;
    paintEdit();
  }
  // Rows someone else sorted: the cell being typed in goes with its row, and so does a copied one.
  function followSorted(m) {
    othersMoved(m);
    for (const p of pins) if (p !== G.editing) goAlong(p, m);
    G.viewing?.moves?.push(m);
    const ed = G.editing;
    if (ed?.sid === m.sheet && ed.c >= m.c1 && ed.c <= m.c2 && rowAfter(m, ed.r) !== ed.r) {
      const r = rowAfter(m, ed.r);
      if (G.sid === m.sheet && G.sel.r === ed.r && G.sel.c === ed.c) G.sel = { ...G.sel, r, end: { ...G.sel.end, r }, ranges: [{ r1: r, r2: r, c1: ed.c, c2: ed.c }] };
      ed.r = r;
    }
    const g = clip?.sid === m.sheet ? clip.g : null;
    if (!g || g.r2 < m.at || g.r1 >= m.at + m.count || g.c2 < m.c1 || g.c1 > m.c2 || (g.r1 <= m.at && g.r2 >= m.at + m.count - 1)) return;
    if (g.r1 === g.r2 && g.c1 >= m.c1 && g.c2 <= m.c2) { const r = rowAfter(m, g.r1); clip.g = { ...g, r1: r, r2: r }; if (G.copied) G.copied = { sid: clip.sid, g: clip.g }; } else { clip = null; G.copied = null; }
  }
  function movedSel(sel, sh) {
    const k = sh.axis === "rows" ? "r" : "c", go = (i) => shiftIndex(i, sh.at, sh.count, sh.to) ?? sh.at;
    const whole = (g) => (k === "r" ? g.r2 >= FULL_R : g.c2 >= FULL_C);
    return { ...sel, [k]: go(sel[k]), end: { ...sel.end, [k]: go(sel.end[k]) }, ranges: sel.ranges.map((g) => {
      if (whole(g)) return g;
      if (sh.to != null) { const x = parseRange(shiftRangeText(rangeText(g), sh.axis, sh.at, sh.count, sh.to)); return x || g; }
      const a = go(g[k + "1"]), b = go(g[k + "2"]);
      return { ...g, [k + "1"]: a, [k + "2"]: Math.max(a, b) };
    }) };
  }
  function shiftClip(sh) {
    if (!clip || clip.sid !== sh.sheet) return;
    const g = parseRange(shiftRangeText(rangeText(clip.g), sh.axis, sh.at, sh.count, sh.to) || ""), k = sh.axis === "rows" ? "r" : "c", go = (i) => shiftIndex(i, sh.at, sh.count, sh.to);
    // every line of it stands beside the same ones as before
    let same = g && g.r2 - g.r1 === clip.g.r2 - clip.g.r1 && g.c2 - g.c1 === clip.g.c2 - clip.g.c1;
    for (let i = clip.g[k + "1"]; same && i <= clip.g[k + "2"]; i++) same = go(i) === g[k + "1"] + i - clip.g[k + "1"];
    if (!same) { clip = null; G.copied = null; return; }
    const d = g.r1 - clip.g.r1;
    if (clip.skip.skip) clip.skip = { skip: clip.skip.skip.map((r) => r + d) };
    if (clip.rows) clip.rows = clip.rows.map((r) => r + d);
    if (clip.taken) clip.taken = clip.taken.map((r) => r + d);
    clip.g = g;
    if (G.copied) G.copied = { sid: clip.sid, g, ...(clip.rows ? { gs: runsOf(clip.rows, g) } : {}) };
  }
  function takeIn(d, want) {
    const model = G.viewing ? G.viewing.liveModel : G.model;
    followMoves(d, model);
    const bookChanged = JSON.stringify(d.book) !== JSON.stringify(model.book);
    let added = false;
    const big = new Set();
    const touched = new Map();
    let structure = false;
    for (const [sid, S] of Object.entries(d.sheets)) {
      const old = model.sheets[sid];
      if (!old) { added = true; model.sheets[sid] = S; continue; }
      mine.carry(old, S);
      const metaOld = JSON.stringify({ ...old, cells: 0 }), metaNew = JSON.stringify({ ...S, cells: 0 });
      if (metaOld !== metaNew) structure = true;
      const set = new Set();
      // a value this person sorts by is another one now
      const keys = Object.entries(S.mine?.tables || {}).flatMap(([id, x]) => { const t = S.tables.find((y) => y.id === id), g = t && x.sort?.length && parseRange(t.range); return g ? [{ g, cols: new Set(x.sort.map((s) => colIndex(s.col))) }] : []; });
      for (const a of d.delta ? Object.keys(d.cells[sid]) : new Set([...Object.keys(old.cells), ...Object.keys(S.cells)])) if (JSON.stringify(old.cells[a]) !== JSON.stringify(S.cells[a])) set.add(a);
      if (set.size > 3000) big.add(sid);
      if (sid === G.sid && keys.length && [...set].some((a) => { const p = parseAddr(a); return keys.some((k) => p.r >= k.g.r1 && p.r <= k.g.r2 && k.cols.has(p.c)); })) sortLater = true;
      touched.set(sid, set);
      model.sheets[sid] = S;
    }
    if (want.all) for (const sid of Object.keys(model.sheets)) if (!d.sheets[sid]) delete model.sheets[sid];
    // a tab deleted elsewhere: its cells go here too (only the book says it's gone)
    if (d.book?.sheets) for (const sid of Object.keys(model.sheets)) if (!d.book.sheets.some((x) => x.id === sid)) delete model.sheets[sid];
    model.book = d.book;
    if (G.viewing) return;
    // typing in it: the cell closes now, and one line says the words weren't saved, with the words
    if (G.editing && !model.sheets[G.editing.sid]) commitEdit();
    // (a tab put in, the next month, or most of one changed: only those, and what reads them, are worked out again)
    // (the whole book fetched again too: a tab gone or renamed reads all of it again)
    G.engine.follow({ book: bookChanged || added || !!want.all, structure: big, cells: touched, layout: new Set(structure ? ["meta"] : []) });
    if (!G.model.sheets[G.sid] || !inBar(G.model.book.sheets.find((s) => s.id === G.sid))) G.sid = G.model.book.sheets.find((s) => !s.hidden)?.id || G.model.book.sheets[0].id;
    // Not while a cell is open: the row being typed in stays under the finger.
    seeRows({ sort: sortLater && !G.editing });
    grid.layout();
    renderTabs();
    mine.save();
    mine.draw();
    updateBars({ keepField: true });
    X.side.changed({ cells: touched, sheets: new Set(Object.keys(d.sheets)), structure: new Set(), layout: new Set(structure ? Object.keys(d.sheets) : []), book: bookChanged });
    X.pivot.changed();
  }

  // ---------- undo and redo

  function snapSel() { return { sid: G.sid, sel: JSON.parse(JSON.stringify(G.sel)) }; }
  function clearUndo(stays = () => false) { for (const e of U.undo) if (!stays(e)) e.toast?.remove(); U.undo = U.undo.filter(stays); U.redo = U.redo.filter(stays); }
  // A step back or forward: its ops take back what the step changed and is still so, and give the ops for the way back.
  function step(from, to, verb) {
    const e = from.pop();
    if (!e) return;
    e.toast?.remove();
    const out = apply(e.undo, { record: false, refused: `Can't ${verb} that: ` });
    if (!out) { staysDone(from, e.undo); return; }
    if (!changes(out)) { toast(`Can't ${verb} that: it was changed since`, { error: true }); return; }
    to.push({ undo: out.undo, sid: e.sid, sel: e.sel, batch: out.batch });
    // A tab that is back under another name: the steps before it mean it by that one.
    e.undo.forEach((o, i) => { const name = out.results[i]?.name; if (o.op === "undo.deleted" && name !== o.entry.name) shiftSteps(G.model, from, { sheet: o.sheet, from: o.entry.name, to: name }); });
    restoreSel(e.sel);
  }
  // A step that can't be taken back: the rows and columns it moved stay as they are, and the steps before it go by that.
  function staysDone(steps, ops) {
    for (const o of ops.slice().reverse()) {
      if (o.op !== "undo.shift" && o.op !== "undo.move") continue;
      const m = { sheet: o.sheet, axis: o.axis, ...(o.op === "undo.move" ? moveBack(o.at, o.count, o.to) : { at: o.at, count: -o.count }) };
      shiftSteps(G.model, steps, m);
      for (const s of steps) if (s.sel?.sid === m.sheet) s.sel = { ...s.sel, sel: movedSel(s.sel.sel, m) };
    }
  }
  function undo() {
    if (G.editing) return cancelEdit();
    step(U.undo, U.redo, "undo");
  }
  // A toast with an Undo for the step just done: it undoes that step only, and goes once the step is undone, or when the
  // next step has one (its Undo would say it can't any more, and lie over what is there to press).
  let undoSaid = null;
  // ms: how long it stays; also: a second button beside Undo.
  function undoToast(text, { ms, also } = {}) {
    const entry = U.undo.at(-1);
    if (undoSaid && undoSaid.entry !== entry) undoSaid.t.remove();
    const t = toast(text, { action: { label: "Undo", onClick: () => { if (entry && U.undo.at(-1) === entry) undo(); else toast(`Couldn't undo that: something changed since. ${K("⌘Z")} takes back one step at a time`); } }, ...(ms ? { ms } : {}), ...(also ? { also } : {}) });
    if (entry) entry.toast = t;
    undoSaid = { entry, t };
  }
  function redo() { step(U.redo, U.undo, "redo"); }
  // What the server put into the sheet by itself, on this page's word (a file brought in), as a step to take back:
  // asItIs() before it is asked, cameIn(was, r, tabs) once it is read; r: its answer {seq, run}, tabs: the ids it made
  // or filled. False, and no step, when anything else was written around it: then the two can't be told apart.
  function asItIs() { return { book: structuredClone(G.model.book), sheets: { ...G.model.sheets }, seq: SY.seq, run: SY.run, busy: !!(Q.size || SY.stale || SY.reading), back: snapSel() }; }
  function cameIn(was, r, tabs) {
    if (was.busy || G.readOnly || Q.size || SY.stale || r.run !== was.run || SY.run !== was.run || r.seq !== was.seq + 1 || SY.seq !== r.seq) return false;
    if (tabs.some((id) => was.sheets[id] && Object.keys(G.model.sheets[id]?.cells || {}).length > 200000)) return false;      // too much to send
    const undo = importUndo(was, G.model, tabs, (ids) => usedBy(G.model, ids));
    if (!undo.length) return false;
    U.undo.push({ undo, sid: was.back.sid, sel: was.back });
    U.redo = [];
    return true;
  }
  function restoreSel(s) {
    if (!s) return;
    if (s.sid !== G.sid && G.model.sheets[s.sid]) switchSheet(s.sid, { keepSel: true });
    G.sel = s.sel;
    grid.reveal(G.sel.r, G.sel.c);
    updateBars();
  }

  // ---------- selection

  const norm = (a, b) => ({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
  // a range grown to take in whole merged cells
  function growMerges(g) {
    const S = G.sheet();
    if (!S.merges?.length) return g;
    let out = { ...g }, grew = true;
    while (grew) {
      grew = false;
      for (const m of S.merges) { const x = parseRange(m); if (!x) continue; if (x.r2 >= out.r1 && x.r1 <= out.r2 && x.c2 >= out.c1 && x.c1 <= out.c2 && (x.r1 < out.r1 || x.r2 > out.r2 || x.c1 < out.c1 || x.c2 > out.c2)) { out = { r1: Math.min(out.r1, x.r1), c1: Math.min(out.c1, x.c1), r2: Math.max(out.r2, x.r2), c2: Math.max(out.c2, x.c2) }; grew = true; } }
    }
    return out;
  }
  // The block from one cell to another as it stands on the screen: its ranges in the sheet (one, unless this person sorted).
  function blockOfCells(a, b) {
    if (!G.order.on || (a.r === b.r)) return [growMerges(norm(a, b))];
    const g = norm({ r: G.order.place(a.r), c: a.c }, { r: G.order.place(b.r), c: b.c }), runs = G.order.rows(g.r1, g.r2);
    return runs.length === 1 ? [growMerges({ ...g, r1: runs[0][0], r2: runs[0][1] })] : runs.map(([r1, r2]) => ({ ...g, r1, r2 }));
  }
  // ranges: the block as several ranges of the sheet (G.sel.n says how many of the last ones are the block at hand)
  function setSel(r, c, { extend = false, add = false, end = null, range = null, ranges: many = null, keepRun = false } = {}) {
    r = Math.max(0, Math.min(FULL_R, r)); c = Math.max(0, Math.min(FULL_C, c));
    if (many?.length > 1) {
      G.sel = { r, c, ranges: many, end: { r: many.at(-1).r2, c: many.at(-1).c2 }, n: many.length };
    } else if (range || many) {
      range ||= many[0];
      G.sel = add ? { ...G.sel, r, c, ranges: [...G.sel.ranges, range], end: { r: range.r2, c: range.c2 }, n: 1 } : { r, c, ranges: [range], end: { r: range.r2, c: range.c2 } };
    } else if (extend) {
      const e = end || { r, c };
      const block = blockOfCells({ r: G.sel.r, c: G.sel.c }, e);
      G.sel = { ...G.sel, ranges: [...G.sel.ranges.slice(0, -(G.sel.n || 1)), ...block], end: e, n: block.length };
    } else if (add) {
      G.sel = { r, c, ranges: [...G.sel.ranges, growMerges({ r1: r, c1: c, r2: r, c2: c })], end: { r, c } };
    } else {
      const m = mergeAt(G.sheet(), r, c);
      G.sel = { r: m ? m.r1 : r, c: m ? m.c1 : c, ranges: [m || { r1: r, c1: c, r2: r, c2: c }], end: { r, c } };
    }
    if (!keepRun) G.run = null;
    updateBars();
    grid.schedule();
    tellSel();
  }
  // For a screen reader, once the selection rests: the cell and what it shows, or how big the range is.
  let telling = null;
  function tellSel(cell = false) {
    clearTimeout(telling);
    telling = setTimeout(() => {
      if (G.editing || document.activeElement !== sink) return;
      const g = cell ? { r1: G.sel.r, r2: G.sel.r, c1: G.sel.c, c2: G.sel.c } : selRange(), n = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1), one = n === 1 || mergeAt(G.sheet(), g.r1, g.c1)?.r2 === g.r2 && mergeAt(G.sheet(), g.r1, g.c1)?.c2 === g.c2;
      if (!one) { say(g.r2 >= FULL_R || g.c2 >= FULL_C ? rangeName(g) : `${rangeName(g)}, ${n} cells`); return; }
      const text = String(G.engine.show(G.sid, g.r1, g.c1).text ?? "").slice(0, 300), f = G.sheet().cells[addr(g.r1, g.c1)]?.f;
      say(`${addr(g.r1, g.c1)}, ${text || "empty"}${f ? ", formula" : ""}`);
    }, 150);
  }
  // The block at hand; of one whose rows lie apart in the sheet, the part with the current cell.
  function selRange() { const list = G.sel.ranges.slice(-(G.sel.n || 1)); return list.find((g) => G.sel.r >= g.r1 && G.sel.r <= g.r2) || list.at(-1); }
  function blockRuns() { return G.sel.ranges.slice(-(G.sel.n || 1)); }
  // Its rows as they stand on the screen, without the ones a filter hides.
  function blockRows(list = blockRuns().map(X.clip)) {
    const rows = [];
    for (const g of list) for (let r = g.r1; r <= g.r2; r++) if (!G.hiddenRows.has(r)) rows.push(r);
    return G.order.on ? rows.sort((a, b) => G.order.place(a) - G.order.place(b)) : rows;
  }
  // rows (in any order) in the columns of g, as ranges
  function runsOf(rows, g) {
    const out = [];
    for (const r of rows.slice().sort((a, b) => a - b)) { const l = out.at(-1); if (l && l.r2 === r - 1) l.r2 = r; else out.push({ ...g, r1: r, r2: r }); }
    return out;
  }
  // Where n rows go that are put in from the place p on: the rows one sees there, or (all) every one.
  function landing(p, n, all = false) {
    const rows = [];
    for (; rows.length < n && p <= FULL_R; p++) { const r = G.order.row(p); if (all || !G.hiddenRows.has(r)) rows.push(r); }
    return rows;
  }
  const inARow = (rows) => rows.every((r, i) => r === rows[0] + i), oneBased = (rows) => rows.map((r) => r + 1);
  function selRanges() { return G.sel.ranges; }
  // a range as far as the data goes (whole columns and rows are cut to the used part)
  X.clip = (g) => { const b = G.engine.bounds(G.sid); return { r1: g.r1, c1: g.c1, r2: g.r2 >= FULL_R ? Math.max(g.r1, b.rows - 1) : g.r2, c2: g.c2 >= FULL_C ? Math.max(g.c1, b.cols - 1) : g.c2 }; };

  function move(dr, dc, { extend = false } = {}) {
    const from = extend ? G.sel.end : { r: G.sel.r, c: G.sel.c };
    let r = from.r, c = from.c;
    // skip hidden rows and columns, and the rest of a merged cell
    const m = !extend && mergeAt(G.sheet(), r, c);
    if (m) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; }
    r = G.order.place(r);
    do { r += dr; } while (dr && r > 0 && r < FULL_R && grid.rowH(G.order.row(r)) === 0);
    do { c += dc; } while (dc && c > 0 && c < FULL_C && grid.colW(c) === 0);
    r = G.order.row(Math.max(0, Math.min(FULL_R, r))); c = Math.max(0, Math.min(FULL_C, c));
    if (extend) setSel(r, c, { extend: true, end: { r, c } });
    else setSel(r, c);
    grid.reveal(r, c);
  }
  // Several cells selected (not one merged one)?
  function several() {
    const g = G.sel.ranges[0], m = G.sel.ranges.length === 1 && mergeAt(G.sheet(), g.r1, g.c1);
    return G.sel.ranges.length > 1 || ((g.r1 !== g.r2 || g.c1 !== g.c2) && !(m && sameRange(m, g)));
  }
  // Enter and Tab with several cells selected go round inside them, as in Excel and Sheets: down each column or along each
  // row, on to the next block selected, and from the last cell to the first. Rows a filter hides, hidden columns and what
  // lies under a merged cell are passed over. False when there is one cell.
  function moveInside(dr, dc) {
    if (!several()) return false;
    // the blocks as they stand on the screen (rows sorted for oneself: places, not rows of the sheet)
    const areas = [];
    for (const g of G.sel.ranges) for (const [p1, p2] of G.order.places(g.r1, g.r2).sort((a, b) => a[0] - b[0])) {
      const l = areas.find((x) => G.order.on && x.c1 === g.c1 && x.c2 === g.c2 && (x.p2 === p1 - 1 || x.p1 === p2 + 1));
      if (l) { l.p1 = Math.min(l.p1, p1); l.p2 = Math.max(l.p2, p2); } else areas.push({ p1, p2, c1: g.c1, c2: g.c2 });
    }
    const S = G.sheet(), step = dr || dc;
    let hops = 0;
    let p = G.order.place(G.sel.r), c = G.sel.c, i = areas.findIndex((a) => p >= a.p1 && p <= a.p2 && c >= a.c1 && c <= a.c2);
    if (i < 0) return false;
    const next = () => {
      const a = areas[i];
      if (dr) { p += step; if (p >= a.p1 && p <= a.p2) return; c += step; p = step > 0 ? a.p1 : a.p2; if (c >= a.c1 && c <= a.c2) return; }
      else { c += step; if (c >= a.c1 && c <= a.c2 && !out(p)) return; p += step; c = step > 0 ? a.c1 : a.c2; if (p >= a.p1 && p <= a.p2) return; }
      i = (i + step + areas.length) % areas.length; hops++;
      p = step > 0 ? areas[i].p1 : areas[i].p2; c = step > 0 ? areas[i].c1 : areas[i].c2;
    };
    const out = (q) => grid.rowH(G.order.row(q)) === 0;
    const passed = () => { if (out(p) || grid.colW(c) === 0) return true; const r = G.order.row(p), m = S.merges?.length ? mergeAt(S, r, c) : null; return !!m && (m.r1 !== r || m.c1 !== c); };
    do next(); while (passed() && hops <= areas.length);
    if (passed()) return true;       // nothing of it shows
    G.sel = { ...G.sel, r: G.order.row(p), c };
    G.run = null;
    updateBars();
    grid.reveal(G.sel.r, c);
    grid.schedule();
    tellSel(true);
    return true;
  }
  // ⌘ arrow: to the edge of the data run
  function jump(dr, dc, { extend = false } = {}) {
    const from = extend ? { ...G.sel.end } : { r: G.sel.r, c: G.sel.c };
    // up and down go by the places on the screen
    const has = (p, c) => { const v = G.engine.value(G.sid, G.order.row(p), c); return v != null && v !== ""; };
    from.r = G.order.place(from.r);
    let r = from.r, c = from.c;
    const b = G.engine.bounds(G.sid);
    const limR = Math.max(b.rows, r + 1), limC = Math.max(b.cols, c + 1);
    const inside = (rr, cc) => rr >= 0 && cc >= 0 && rr < limR + 1 && cc < limC + 1;
    const nr = r + dr, nc = c + dc;
    if (has(r, c) && inside(nr, nc) && has(nr, nc)) { while (inside(r + dr, c + dc) && has(r + dr, c + dc)) { r += dr; c += dc; } }
    else {
      r = nr; c = nc;
      while (inside(r, c) && !has(r, c)) { r += dr; c += dc; }
      if (!inside(r, c)) { r = dr > 0 ? Math.max(0, limR - 1) : dr < 0 ? 0 : r; c = dc > 0 ? Math.max(0, limC - 1) : dc < 0 ? 0 : c; if (dr > 0 && !has(r, from.c)) r = Math.max(from.r, b.rows - 1); if (dc > 0 && !has(from.r, c)) c = Math.max(from.c, b.cols - 1); }
    }
    r = G.order.row(Math.max(0, r)); c = Math.max(0, c);
    if (extend) setSel(r, c, { extend: true, end: { r, c } }); else setSel(r, c);
    grid.reveal(r, c);
  }

  // ---------- protection: a protected cell asks before it changes

  function isProtected(r, c, sid = G.sid) {
    const S = G.model.sheets[sid];
    if (!S) return false;
    if (G.model.book.sheets.find((s) => s.id === sid)?.protected) return true;
    if (S.cells[addr(r, c)]?.protected) return true;
    return (S.protectedRanges || []).some((p) => { const g = parseRange(p); return g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2; });
  }
  // Whether these cells may be changed, asked where some are protected; not when others moved rows or columns meanwhile.
  async function guard(ranges = selRanges(), sid = G.sid) {
    const still = X.still(), yes = await asked(ranges, sid);
    return yes && still();
  }
  async function asked(ranges, sid) {
    if (G.readOnly) return true;       // the edit itself says that it can't
    let hit = false;
    const S = G.model.sheets[sid];
    if (G.model.book.sheets.find((s) => s.id === sid)?.protected) hit = true;
    else for (const g0 of ranges) {
      const g = X.clip(g0);
      for (const p of S.protectedRanges || []) { const x = parseRange(p); if (x && x.r2 >= g.r1 && x.r1 <= g.r2 && x.c2 >= g.c1 && x.c1 <= g.c2) hit = true; }
      if (!hit) for (const [a, cell] of Object.entries(S.cells)) { if (!cell.protected) continue; const p = parseAddr(a); if (p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2) { hit = true; break; } }
      if (hit) break;
    }
    if (!hit) return true;
    return confirmDialog({ title: "Change protected cells?", body: "Some of these cells are protected so they aren't changed by mistake.", confirm: "Change them" });
  }
  X.isProtected = isProtected;

  // ---------- the editor: in the cell and in the formula bar at once

  const ed = document.createElement("div");
  ed.className = "sx-editor";
  ed.hidden = true;
  ed.innerHTML = `<div class="sx-hl" aria-hidden="true"></div><textarea spellcheck="false" autocomplete="off" aria-label="Edit cell" rows="1"></textarea>`;
  grid.over.append(ed);
  const edText = ed.querySelector("textarea"), edHl = ed.querySelector(".sx-hl");
  // A phone's keys for a number cell: the number pad, and what it lacks (a minus, =, the letters) in a small bar on the
  // cell. A tap there keeps the cell open and its keys up.
  const numKeys = document.createElement("div");
  numKeys.className = "sx-numkeys";
  numKeys.hidden = true;
  numKeys.innerHTML = `<button type="button" data-k="-" aria-label="Minus">−</button><button type="button" data-k="=" aria-label="Start a formula">=</button><button type="button" data-k="abc" aria-label="Letters">abc</button><button type="button" data-k="next" aria-label="Save and go one cell down">↓</button>`;
  ed.append(numKeys);
  for (const t of ["pointerdown", "mousedown", "touchstart"]) numKeys.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  numKeys.addEventListener("click", (e) => {
    const k = e.target.closest?.("button")?.dataset.k;
    if (!k || !G.editing) return;
    if (k === "next") { entered(); return; }      // (the number pad has no Return)
    let v = edText.value;
    if (k === "-") v = v.startsWith("-") ? v.slice(1) : `-${v}`;
    if (k === "=" && !v.startsWith("=")) v = `=${v}`;
    if (k !== "-") { edText.inputMode = "text"; numKeys.hidden = true; edText.blur(); edText.focus({ preventScroll: true }); }      // (a phone changes its keys on a new focus)
    edText.value = v;
    edText.setSelectionRange(v.length, v.length);
    onEditInput(edText);
  });
  // A cell that takes a number: one holds a plain number now, or, empty, the column over it does (not a date, which
  // needs - or /).
  function numberCell(r, c) {
    const S = G.sheet(), num = (x) => !!x && !x.f && typeof x.v === "number" && !isDateFormat(x.fmt || "");
    const cell = S.cells[addr(r, c)];
    if (cell?.f || (cell?.v != null && cell.v !== "")) return num(cell);
    for (let k = r - 1; k >= Math.max(0, r - 6); k--) { const x = S.cells[addr(k, c)]; if (x?.f || (x?.v != null && x.v !== "")) return num(x); }
    return false;
  }
  function keysFor(target, text) {
    const num = touchOnly() && target === edText && /^-?[\d.,]*$/.test(text) && numberCell(G.editing.r, G.editing.c);
    edText.inputMode = num ? "decimal" : "text";
    numKeys.hidden = !num;
  }
  const sugg = document.createElement("div");
  sugg.className = "menu sx-suggest";
  sugg.hidden = true;
  document.body.append(sugg);

  // A phone's keyboard covers the lower half: a cell down there goes up first, so the bars and the formula stay on the
  // screen, where the phone would push the whole page up.
  function aboveKeyboard(r, c) {
    const b = grid.cellBox(r, c), under = grid.canvas.getBoundingClientRect().top + b.y + b.h - innerHeight * 0.45;
    // and all of the cell on the screen: one cut off at the right edge is opened where it can be seen whole
    const right = b.x + b.w - grid.viewSize().w + 4;
    if (under > 0) sc.scrollTop += Math.min(under, Math.max(0, b.y - 60));
    if (right > 0) sc.scrollLeft += Math.min(right, Math.max(0, b.x - 50));
    if (under > 0 || right > 0) grid.layout();
  }
  // Held sideways, the keyboard and its bar leave a strip of the page (58 px on an iPhone) too low for the bars and the
  // grid: the formula bar, made low, moves up into that strip, and the row being typed in stands right under it, with the
  // rows over it as far as there is room, until the typing ends or the keyboard goes. (iPhone Safari makes the window
  // itself as short as that strip now: the keyboard is told by the tallest it has been.)
  const subbar = $(".subbar");
  let strip = false;
  function inKeyboardView() {
    const E = G.editing, vv = window.visualViewport;
    const on = !!(E && E.sid === G.sid && vv && touchOnly() && !ed.hidden && keyboardUp() && vv.height - keyboardBar() < 160);
    subbar.classList.toggle("sx-pinned", on);
    subbar.style.top = on ? shownTop() + "px" : "";
    document.body.classList.toggle("sx-over-keys", on);
    if (!on && !strip) return;
    strip = on;
    // (the grid keeps a height of its own: in a window as short as the strip it would have none and draw nothing)
    Object.assign(stage.style, on ? { bottom: "auto", height: "320px" } : { top: "", bottom: "", height: "" });
    grid.resize();
    if (!on) return;
    grid.reveal(E.r, E.c); grid.layout();
    const b = grid.cellBox(E.r, E.c), bar = subbar.offsetHeight, over = Math.max(0, Math.min(b.y, vv.height - keyboardBar() - bar - b.h));
    stage.style.top = shownTop() + bar + over - b.y + "px";
    placeEditor();
  }
  // iOS tells of the keyboard before its last numbers are in: looked at again once it has settled
  let kbLater = null;
  const keyboardMoved = () => { requestAnimationFrame(inKeyboardView); clearTimeout(kbLater); kbLater = setTimeout(inKeyboardView, 400); };
  for (const t of ["resize", "scroll"]) { window.visualViewport?.addEventListener(t, keyboardMoved); addEventListener(t, keyboardMoved); }
  function startEdit({ text = null, origin = "edit", caretEnd = true, from = "cell" } = {}) {
    if (G.readOnly) { toast(G.viewing ? (G.viewing.trying ? TRYING : "This is an older version") : "This sheet is read-only"); return; }
    const r = G.sel.r, c = G.sel.c;
    const cell = X.cell(r, c);
    if (cell?.type === "checkbox" && text == null) { toggleCheck(r, c); return; }
    const start = text ?? editText(cell, G.model.book.locale);
    G.editing = { r, c, sid: G.sid, origin, formula: start.startsWith("="), inCell: true, point: null, from, orig: editText(cell, G.model.book.locale) };
    errTip(null); X.notes.close();
    edText.value = start;
    inputEl.value = start;
    ed.hidden = false;
    // a cell half under the left edge (or the column that stays) comes into view whole: typed there it would show nothing
    { const sc = grid.scroller || null, was = sc && [sc.scrollLeft, sc.scrollTop]; grid.reveal(r, c); if (sc && (sc.scrollLeft !== was[0] || sc.scrollTop !== was[1])) grid.layout(); }
    if (touchOnly()) aboveKeyboard(r, c);
    placeEditor();
    inKeyboardView();
    const target = from === "bar" ? inputEl : edText;
    keysFor(target, start);
    // the layer the editor is on never scrolls: a browser bringing the focused box into view would move it off its cell
    target.focus({ preventScroll: true });
    if (ed.parentElement) ed.parentElement.scrollLeft = ed.parentElement.scrollTop = 0;
    const n = caretEnd ? start.length : 0;
    target.setSelectionRange(n, n);
    paintEdit();
    grid.schedule();
  }
  function placeEditor() {
    const E = G.editing;
    if (!E || E.sid !== G.sid) { ed.style.display = "none"; return; }
    ed.style.display = "";
    const b = grid.cellBox(E.r, E.c);
    const cell = X.cell(E.r, E.c);
    ed.style.left = b.x + "px";
    ed.style.top = b.y + "px";
    ed.style.minWidth = Math.max(b.w, 40) + "px";
    ed.style.minHeight = b.h + "px";
    ed.style.maxWidth = Math.max(b.w, grid.viewSize().w - b.x - 20) + "px";
    const st = cell?.s || {};
    ed.style.fontWeight = st.b ? "600" : "";
    ed.style.fontStyle = st.i ? "italic" : "";
    ed.style.fontSize = ((Number(st.size) || 10) * 4 / 3) * grid.zoom() + "px";   // as big as the zoomed cell
    ed.style.textAlign = st.al || (!E.formula && typeof G.engine.value(G.sid, E.r, E.c) === "number" && edText.value === E.orig ? "right" : "left");
    // grow with the text
    edText.style.height = "0px";
    edText.style.width = "0px";
    const w = Math.min(Math.max(b.w - 2, edText.scrollWidth + 8), Math.max(b.w, grid.viewSize().w - b.x - 20));
    edText.style.width = w + "px";
    edText.style.height = Math.max(b.h - 2, edText.scrollHeight) + "px";
  }
  // the references being typed: coloured in the text and outlined on the grid
  function refsOf(text) {
    if (!text.startsWith("=")) return [];
    let toks;
    try { toks = tokenize(text).filter((t) => t.type !== "ws"); } catch { return []; }
    const seen = new Map(), out = [];
    const placed = (t) => {
      if (t?.type !== "ref" && t?.type !== "name") return null;
      let g = null, sid = G.editing?.sid || G.sid;
      if (t.type === "ref") { try { g = refRange(t); } catch {} if (t.sheet) sid = G.engine.sheetId(t.sheet); }
      else { const ref = G.model.book.names[Object.keys(G.model.book.names).find((k) => k.toLowerCase() === t.name.toLowerCase())]; if (!ref || ref.startsWith("=")) return null; const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref); g = parseRange(m ? m[3] : ref); if (m) sid = G.engine.sheetId(m[1] != null ? m[1].replace(/''/g, "'") : m[2]); }
      return g && { g, sid };
    };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], one = placed(t);
      if (!one) continue;
      // Costs!B1:End, where End is a name: all the cells from the one to the other
      const last = toks[i + 1]?.type === "colon" && toks[i + 3]?.type !== "colon" ? placed(toks[i + 2]) : null, to = last?.sid === one.sid ? toks[i + 2] : null;
      const { sid } = one, g = to ? { r1: Math.min(one.g.r1, last.g.r1), c1: Math.min(one.g.c1, last.g.c1), r2: Math.max(one.g.r2, last.g.r2), c2: Math.max(one.g.c2, last.g.c2) } : one.g, end = (to || t).end;
      if (to) i += 2;
      const key = text.slice(t.start, end).toUpperCase().replace(/\$/g, "");
      if (!seen.has(key)) seen.set(key, REF_COLORS[seen.size % REF_COLORS.length]);
      if (g.r2 > FULL_R) g.r2 = FULL_R;
      if (g.c2 > FULL_C) g.c2 = FULL_C;
      out.push({ start: t.start, end, color: seen.get(key), g, sid });
    }
    return out;
  }
  G.typedRefs = () => (G.editing?.formula ? refsOf(edText.value).filter((x) => x.sid === G.sid) : X.trace?.refs() || []);
  function paintHl(el, text, refs) {
    let html = "", at = 0;
    for (const r of refs) { html += esc(text.slice(at, r.start)) + `<span style="color:${r.color}">${esc(text.slice(r.start, r.end))}</span>`; at = r.end; }
    el.innerHTML = html + esc(text.slice(at)) + "​";
  }
  function paintEdit() {
    const E = G.editing;
    if (!E) return;
    const text = edText.value;
    E.formula = text.startsWith("=");
    const refs = E.formula ? refsOf(text) : [];
    paintHl(edHl, text, refs);
    paintHl(hlEl, text, refs);
    ed.classList.toggle("formula", E.formula);
    $(".sx-field").classList.toggle("formula", E.formula);
    hlEl.scrollLeft = inputEl.scrollLeft;
    placeEditor();
    suggest();
    grid.schedule();
  }
  function onEditInput(src) {
    const E = G.editing;
    if (!E) return;
    if (src === inputEl) edText.value = inputEl.value; else inputEl.value = edText.value;
    E.point = null;
    // "@" typed into an empty cell opens the insert menu
    if (edText.value === "@" && E.origin !== "edit") { cancelEdit(); X.menus.atMenu(); return; }
    paintEdit();
  }
  edText.addEventListener("input", () => onEditInput(edText));
  inputEl.addEventListener("input", () => onEditInput(inputEl));
  // On a phone the keyboard's Done (or a tap outside) takes the focus away and the keyboard down: what was typed is
  // saved then, as Enter would. Focus going to the cell or the formula bar, or a formula being written, keeps it open.
  for (const el of [edText, inputEl]) el.addEventListener("blur", () => setTimeout(() => {
    const E = G.editing, a = document.activeElement;
    if (E && !E.formula && touchOnly() && a !== edText && a !== inputEl) commitEdit();
  }, 250));
  inputEl.addEventListener("scroll", () => { hlEl.scrollLeft = inputEl.scrollLeft; });
  inputEl.addEventListener("focus", () => {
    if (G.editing) { G.editing.from = "bar"; return; }
    if (G.readOnly) return;
    startEdit({ from: "bar" });
  });
  for (const el of [edText, inputEl]) {
    el.addEventListener("keydown", (e) => editKey(e, el));
    el.addEventListener("keyup", () => suggest());
    el.addEventListener("click", () => suggest());
  }

  // which function the caret is in, and which argument
  function callAt(text, pos) {
    let depth = 0, arg = 0;
    const toks = (() => { try { return tokenize(text.slice(0, pos)); } catch { return []; } })();
    const stack = [];
    for (const t of toks) {
      if (t.type === "fn") stack.push({ name: t.name, arg: 0, pending: true });
      else if (t.type === "lp") { const top = stack.at(-1); if (top?.pending) top.pending = false; else stack.push({ name: null, arg: 0 }); }
      else if (t.type === "rp") stack.pop();
      else if ((t.type === "comma" || t.type === "semi") && stack.length) stack.at(-1).arg++;
    }
    void depth; void arg;
    const top = [...stack].reverse().find((s) => s.name && !s.pending);
    return top || null;
  }
  let suggestIndex = 0;
  X.suggest = suggest;
  function suggest() {
    const E = G.editing;
    const el = E?.from === "bar" ? inputEl : edText;
    if (!E || !E.formula) { sugg.hidden = true; return; }
    const pos = el.selectionStart, text = el.value;
    const word = /[A-Za-z][A-Za-z0-9_.]*$/.exec(text.slice(0, pos));
    const before = word ? text.slice(0, pos - word[0].length) : "";
    const fnPos = word && /[=(,;{+\-*/^&<>:\s]$/.test(before);
    let html = "";
    // words after the =: "total of cost where status is paid", as the formula it is; else, and beside it, the agent writes it
    const said = pos === text.length ? X.said.formula(text) : null, inWords = ctx.chat?.() && plainWords(text, knownName);
    if (said) {
      suggestIndex = Math.min(suggestIndex, inWords ? 1 : 0);
      html = `<button type="button" class="${suggestIndex ? "" : "key"}" data-said="${esc(said.f)}"><span class="label two"><span><b>${esc(said.say)}</b></span><span class="desc">${esc(said.f)}</span></span></button>`;
      sugg.classList.add("list");
    } else if (fnPos && word[0].length >= 1) {
      const w = word[0].toUpperCase();
      const list = FUNC_NAMES.filter((n) => n.startsWith(w)).slice(0, 8);
      if (list.length && !(list.length === 1 && list[0] === w && text[pos] === "(")) {
        suggestIndex = Math.min(suggestIndex, list.length - (inWords ? 0 : 1));
        sugg.dataset.word = word[0];
        html = list.map((n, i) => `<button type="button" class="${i + (inWords ? 1 : 0) === suggestIndex ? "key" : ""}" data-fn="${n}"><span class="label two"><span><b>${n}</b>(${esc(FUNCS[n].args)})</span><span class="desc">${esc(FUNCS[n].desc)}</span></span></button>`).join("");
        sugg.classList.add("list");
      }
    }
    // Plain words are no formula: the agent writes it, first in the list, so Return hands them over (under a formula read from them).
    if (inWords) {
      if (!html) { suggestIndex = 0; sugg.classList.add("list"); }
      const ask = `<button type="button" class="${suggestIndex === (said ? 1 : 0) ? "key" : ""}" data-ask><span class="ask-ic">${icon("sparkle", 14)}</span><span class="label two"><span><b>Ask agent</b> for “${esc(inWords)}”</span><span class="desc">It writes the formula into ${addr(E.r, E.c)}. Nothing is sent before you send it.</span></span></button>`;
      html = said ? html + ask : ask + html;
    }
    if (!html) {
      sugg.classList.remove("list");
      const call = callAt(text, pos);
      if (call && FUNCS[call.name]) {
        const args = FUNCS[call.name].args.split(/,\s*/);
        const k = Math.min(call.arg, args.length - 1);
        const shown = args.map((a, i) => (i === k || (i === args.length - 1 && call.arg >= args.length && /…/.test(a)) ? `<b>${esc(a)}</b>` : esc(a))).join(", ");
        html = `<div class="sx-sig"><div><span class="fn">${call.name}</span>(${shown})</div><div class="desc">${esc(FUNCS[call.name].desc)}</div></div>`;
      }
    }
    if (!html) { sugg.hidden = true; return; }
    sugg.innerHTML = html;
    sugg.hidden = false;
    const r = (E.from === "bar" ? $(".sx-field") : ed).getBoundingClientRect();
    sugg.style.left = Math.min(r.left, innerWidth - 340) + "px";
    // above the cell where there is no room under it
    const h = sugg.offsetHeight, room = shownBottom() - 8;
    sugg.style.top = (r.bottom + 4 + h > room && r.top - 4 - h > 8 ? r.top - 4 - h : r.bottom + 4) + "px";
  }
  sugg.addEventListener("mousedown", (e) => { e.preventDefault(); const b = e.target.closest("[data-fn], [data-said], [data-ask]"); if (b) pickSugg(b); });
  function pickSugg(b) {
    if (b.dataset.said) { pickSaid(b.dataset.said); return; }
    if (b.dataset.fn) { pickFn(b.dataset.fn); return; }
    const E = G.editing, words = plainWords(edText.value, knownName);
    suggestIndex = 0;
    cancelEdit();
    if (E && words) X.fix.wanted(words, E.r, E.c);
  }
  // the formula in the place of the words, to look at: Enter once more puts it in the cell
  function pickSaid(f) {
    const el = G.editing?.from === "bar" ? inputEl : edText;
    el.value = f;
    el.setSelectionRange(f.length, f.length);
    onEditInput(el);
  }
  const knownName = (n) => Object.keys(G.model.book.names).some((x) => x.toLowerCase() === n.toLowerCase()) || Object.values(G.model.sheets).some((S) => (S.tables || []).some((t) => t.name?.toLowerCase() === n.toLowerCase()));
  function pickFn(name) {
    const el = G.editing?.from === "bar" ? inputEl : edText;
    const pos = el.selectionStart, w = sugg.dataset.word || "";
    const text = el.value.slice(0, pos - w.length) + name + "(" + el.value.slice(pos);
    el.value = text;
    const n = pos - w.length + name.length + 1;
    el.setSelectionRange(n, n);
    onEditInput(el);
    suggestIndex = 0;
  }

  // Return in a cell: saved, and one down (back under the first of a row typed with Tab). On a phone the next cell opens
  // too, so its keyboard stays for a whole column: a filled one with all of it picked, to type over or leave as it is.
  function entered(up = false) {
    const run = G.run;
    if (!commitEdit(true)) return;
    if (!moveInside(up ? -1 : 1, 0)) { if (run && !up) { setSel(G.sel.r, run.c); move(1, 0); } else move(up ? -1 : 1, 0); }
    if (!touchOnly() || G.readOnly || kindAt(G.sel.r, G.sel.c)) return;
    startEdit({ origin: "type" });
    edText.select();
  }
  function editKey(e, el) {
    const E = G.editing;
    if (!E) return;
    e.stopPropagation();
    // Keys of a word being composed (Japanese, Chinese, Korean) are the keyboard's: its Enter ends the word, not the cell.
    if (e.isComposing || e.keyCode === 229) return;
    const list = !sugg.hidden && sugg.classList.contains("list") ? [...sugg.querySelectorAll("[data-fn], [data-said], [data-ask]")] : null;
    if (list && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); suggestIndex = (suggestIndex + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length; suggest(); return; }
    if (list && (e.key === "Tab" || e.key === "Enter")) {
      e.preventDefault();
      const b = list[suggestIndex] || list[0], text = el.value;
      // (what reads words is still loading: it waits for that, else words the sheet knows went to the agent)
      if (b.hasAttribute("data-ask") && X.said.waiting()) X.said.load().then(() => { if (G.editing !== E || el.value !== text) return; suggestIndex = 0; suggest(); const now = sugg.querySelector("[data-said], [data-ask]"); if (now) pickSugg(now); });
      else pickSugg(b);
      return;
    }
    // Escape leaves the cell as it was, suggestions open or not (as in Excel and Google Sheets).
    if (e.key === "Escape") { e.preventDefault(); cancelEdit(); return; }
    if (e.key === "Enter" && (e.altKey || e.ctrlKey && !MAC)) {
      e.preventDefault();
      const p = el.selectionStart;
      el.value = el.value.slice(0, p) + "\n" + el.value.slice(el.selectionEnd);
      el.setSelectionRange(p + 1, p + 1);
      onEditInput(el);
      return;
    }
    // ⌘Enter with a range picked: what was typed goes into each of its cells in one step, a formula moved for each as a
    // copy is (as in Sheets and Excel; Ctrl+Enter elsewhere stays a new line)
    if (e.key === "Enter" && e.metaKey && MAC && E.sid === G.sid && (G.sel.ranges.length > 1 || G.sel.ranges.some((g) => g.r1 !== g.r2 || g.c1 !== g.c2))) { e.preventDefault(); fillTyped(); return; }
    if (e.key === "Enter") { e.preventDefault(); entered(e.shiftKey); return; }
    if (e.key === "Tab") { e.preventDefault(); const run = G.run || { c: G.sel.c }; if (commitEdit(true) && !moveInside(0, e.shiftKey ? -1 : 1)) { move(0, e.shiftKey ? -1 : 1); if (!e.shiftKey) G.run = run; } return; }
    // F4 in a formula: the reference at the caret goes A1, $A$1, A$1, $A1 and back.
    if ((e.metaKey || e.ctrlKey) && e.key === ";" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const p = el.selectionStart, t = today();
      el.value = el.value.slice(0, p) + t + el.value.slice(el.selectionEnd);
      el.setSelectionRange(p + t.length, p + t.length);
      onEditInput(el);
      return;
    }
    if (e.key === "F4" && E.formula) {
      e.preventDefault();
      const got = cycleRef(el.value, el.selectionStart);
      if (got) { el.value = got.value; el.setSelectionRange(got.at, got.at); onEditInput(el); }
      return;
    }
    // In a formula, after = ( , or an operator: the arrows point at a cell and put in its reference, from the cell
    // being typed in; again moves it, Shift+arrow stretches it to a range (as in Excel and Google Sheets).
    const AR = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    // Arrows point at cells while a new entry is typed, or after a click pointed at one; editing a formula already
    // there (F2, a double-click) they move the caret, as in Excel.
    if (AR && E.formula && (E.origin === "type" || E.point) && !e.metaKey && !e.ctrlKey && !e.altKey && el.selectionStart === el.selectionEnd && pointable()) {
      e.preventDefault();
      const live = !!(E.point && el.selectionStart === E.point.end && E.point.cur);
      const cur = live ? E.point.cur : { r: E.r, c: E.c };
      const r = Math.max(0, Math.min(MAX_ROWS - 1, cur.r + AR[0])), c = Math.max(0, Math.min(MAX_COLS - 1, cur.c + AR[1]));
      if (!live) E.point = { start: el.selectionStart, end: el.selectionEnd, r0: r, c0: c };
      else if (!e.shiftKey) { E.point.r0 = r; E.point.c0 = c; }
      E.point.cur = { r, c };
      pointTo(r, c);
      X.reveal?.(r, c);
      return;
    }
    // arrows leave a cell whose typing replaced it (not a formula, not opened to edit)
    if (E.origin === "type" && !E.formula && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && el === edText) {
      e.preventDefault();
      if (commitEdit(true)) move(e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0, e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { /* the field's own undo */ return; }
  }

  const inList = (E, text) => { const v = X.checks.meant(E.sid, E.r, E.c, text); return v == null ? null : { v }; };
  // what a cell opens: its own kind, or the list that stands over it (sheet-checks.js), also where nothing is filled in yet
  const kindAt = (r, c) => X.cell(r, c)?.type || (X.checks.listAt(r, c) ? "dropdown" : undefined);
  // Store what was typed. false when it was refused.
  // by: a key or a click of whoever types. Only then a check on the cell may refuse (sheet-checks.js), with the words still in
  // the editor; a tab shut or a sheet switched takes them in, marked.
  function commitEdit(by = false) {
    const E = G.editing;
    if (!E) return true;
    const text = asTyped(E);
    const no = by && text !== E.orig && !E.gone && G.model.sheets[E.sid] ? X.checks.refused(E, text) : null;
    if (no) { toast(no, { error: true }); return false; }
    G.editing = null;
    ed.hidden = true;
    sugg.hidden = true;
    $(".sx-field").classList.remove("formula");
    inKeyboardView();
    // a formula finished on the tab it pointed at: back to its own first
    if (E.sid !== G.sid && G.model.sheets[E.sid]) { switchSheet(E.sid, { keepSel: true }); setSel(E.r, E.c); }
    let ok = true;
    if (!G.model.sheets[E.sid]) {
      if (text !== E.orig) toast(`Not saved: that tab was deleted meanwhile. You had typed: ${text}`, { error: true, ms: 15000 });
      updateBars(); focusSink();
      return true;
    }
    const put = () => {
      if (E.gone) { toast(`Not saved: the row or column you were typing in was deleted meanwhile. You had typed: ${text}`, { error: true, ms: 15000 }); return true; }
      const cell = G.model.sheets[E.sid]?.cells[addr(E.r, E.c)], val = cell?.fmt === "@" && !text.startsWith("=") ? { v: text } : inList(E, text) || dayIn(text, cell) || percentIn(text, E.sid, E.r, E.c) || text;
      // someone else's words that arrived in this cell while it was open here: said, with a way back, not lost unseen
      const now = cell ? editText(cell, G.model.book.locale) : "", theirs = now !== "" && now !== E.orig && now !== text && cell ? { ...cell } : null;
      const shownWas = theirs && G.engine.show(E.sid, E.r, E.c).text;
      const done = !!apply([{ op: "cells.set", sheet: E.sid, at: addr(E.r, E.c), values: [[val]] }], { sel: { sid: E.sid, sel: { r: E.r, c: E.c, ranges: [{ r1: E.r, c1: E.c, r2: E.r, c2: E.c }], end: { r: E.r, c: E.c } } } });
      if (done && theirs) sayOver([{ by: "Someone", sid: E.sid, cell: addr(E.r, E.c), was: String(shownWas || now).slice(0, 200), put: theirs }]);
      if (done) { afterTyped(E.sid, E.r, E.c); X.checks.after(E.sid, E.r, E.c); }
      return done;
    };
    if (text !== E.orig) {
      if (!E.gone && isProtected(E.r, E.c, E.sid)) { X.pin(E); asked([{ r1: E.r, c1: E.c, r2: E.r, c2: E.c }], E.sid).then((yes) => { X.unpin(E); if (yes) put(); }); }
      else ok = put();
    }
    updateBars();
    focusSink();
    return ok;
  }
  // "3 Mar" typed in a cell without a format of its own, or one of dates, is that day
  const dayIn = (text, cell) => { const d = cell?.type || (cell?.fmt && !isDateFormat(cell.fmt)) ? null : typedDay(text, G.model.book.locale); return d && { v: d.v, fmt: cell?.fmt || d.fmt }; };
  const percentIn = (text, sid, r, c) => percentTyped(text, G.model.sheets[sid], r, c, G.model.book.locale);
  // Today as the sheet's language writes a date (3/12/2027), where the sheet is.
  function today() {
    const locale = G.model.book.locale || "en-US";
    return formatValue(todayIn(G.model.book.timeZone), (LOCALES[locale] || LOCALES["en-US"]).date, locale).text;
  }
  // How the sheet's language writes a time, and the time there now.
  const timeFmt = () => ((G.model.book.locale || "en-US") === "en-US" ? "h:mm AM/PM" : "hh:mm");
  function timeNow() { const t = nowIn(G.model.book.timeZone); return formatValue((t.H * 60 + t.M) / 1440, timeFmt(), G.model.book.locale || "en-US").text; }
  // What is being typed, put in every cell of the picked ranges (⌘Enter); the rows a filter hides are left as they are.
  async function fillTyped() {
    const E = G.editing, text = asTyped(E);
    const runs = G.sel.ranges.flatMap((g) => shownRuns(X.clip(g)));
    cancelEdit();
    if (runs.reduce((n, g) => n + (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1), 0) > 100000) { toast("That's more than 100,000 cells: pick fewer, or fill with the handle", { error: true }); return; }
    if (!(await guard(runs))) return;
    const one = (r, c) => (text.startsWith("=") ? moveFormula(text, r - E.r, c - E.c) : dayIn(text, X.cell(r, c)) || percentIn(text, G.sid, r, c) || text);
    apply(runs.map((g) => ({ op: "cells.set", at: addr(g.r1, g.c1), values: Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => Array.from({ length: g.c2 - g.c1 + 1 }, (_, j) => one(g.r1 + i, g.c1 + j))) })));
    focusSink();
  }
  const editText = (cell, locale) => (cell?.f ? editForm(cell.f, (LOCALES[locale] || LOCALES["en-US"]).dec) : plainEdit(cell, locale));
  // What stands in the editor; a formula that was changed in the form it is kept in (=SUM(A1*1,21) in a Dutch sheet).
  function asTyped(E) { const t = closeBrackets(edText.value); return t === E.orig ? t : ownForm(t, (LOCALES[G.model.book.locale] || LOCALES["en-US"]).dec, { typed: true }); }
  // A formula left with brackets open (=SUM(B2:B4) is closed, as Excel does; text in quotes and quoted sheet names
  // ('Q1 (draft)'!A1) do not count.
  function closeBrackets(text) {
    if (!text.startsWith("=")) return text;
    let open = 0, q = null;
    for (const ch of text) {
      if (q) { if (ch === q) q = null; }
      else if (ch === '"' || ch === "'") q = ch;
      else if (ch === "(") open++;
      else if (ch === ")") open--;
    }
    return !q && open > 0 ? text + ")".repeat(open) : text;
  }
  function cancelEdit() {
    if (!G.editing) return;
    const E = G.editing;
    G.editing = null;
    ed.hidden = true;
    sugg.hidden = true;
    $(".sx-field").classList.remove("formula");
    inKeyboardView();
    if (E.sid !== G.sid) { switchSheet(E.sid, { keepSel: true }); setSel(E.r, E.c); }
    updateBars();
    grid.schedule();
    focusSink();
  }

  // What was typed or pasted may make a table: a block with a text first row, or a row typed under a table.
  function afterTyped(sid, r, c, g = null) {
    if (sid !== G.sid) return;
    const S = G.sheet(), asTyped = { value: (y, x) => G.engine.value(G.sid, y, x), typing: true };
    widen(S, r, c);
    showLines(S, r, c);
    const t = tableAt(S, r, c);
    if (t && !g) return;
    const under = !g && (S.tables || []).find((x) => { const tg = parseRange(x.range); return tg && tg.r2 === r - 1 && c >= tg.c1 && c <= tg.c2 && !totalRow(S, r, tg.c1, tg.c2, asTyped); });
    if (under) { const tg = parseRange(under.range); applyMore([{ op: "table.update", table: under.id, grow: true, range: rangeText({ ...tg, r2: r }) }]); return; }
    // A header typed just right of a table's header row: a new column of that table, as in Excel.
    const beside = !g && (S.tables || []).find((x) => { const tg = parseRange(x.range); return tg && x.header !== false && tg.r1 === r && tg.c2 === c - 1; });
    if (beside && !tableAt(S, r, c)) { const tg = parseRange(beside.range); applyMore([{ op: "table.update", table: beside.id, grow: true, range: rangeText({ ...tg, c2: c }) }]); return; }
    const region = g || regionAround(S, r, c);
    if ((S.tables || []).some((x) => { const tg = parseRange(x.range); return tg && tg.r2 >= region.r1 && tg.r1 <= region.r2 && tg.c2 >= region.c1 && tg.c1 <= region.c2; })) return;
    const block = headedBlock(S, region, (rr, cc) => G.engine.value(G.sid, rr, cc));
    // a row of totals under the rows stays out of the table: a sort or a filter would take it in among them
    while (block && block.r2 > block.r1 + 1 && totalRow(S, block.r2, block.c1, block.c2, asTyped)) block.r2--;
    if (looksLikeTable(S, block)) applyMore([{ op: "table.add", range: rangeText(block), auto: true }]);
  }
  X.afterTyped = afterTyped;
  X.adding = () => ADD();

  // Text typed with a line break (Alt+Enter) wraps, in a row high enough for its lines when nobody sized that, as in Excel.
  // A row it made higher goes back down when its lines go, as in Sheets; one somebody sized stays.
  function showLines(S, r, c) {
    const a = addr(r, c), cell = S.cells[a];
    if (typeof cell?.v === "string" && cell.v.includes("\n") && !cell.s?.wrap) applyMore([{ op: "cells.format", range: a, style: { wrap: "wrap" } }]);
    refit({ rows: [[r, r]] });
  }

  // A number too wide for its cell shows ###; a column nobody sized grows to show it, as in Excel.
  function widen(S, r, c) {
    if (S.cols?.[colName(c)]?.w != null || typeof G.engine.value(G.sid, r, c) !== "number") return;
    const need = grid.fitWidth(c, true);
    if (need > grid.colW(c)) { applyMore([{ op: "cols.resize", at: colName(c), size: need }]); refit({ cols: [[c, c]] }); }
  }

  function toggleCheck(r, c) {
    if (G.readOnly) return;
    const v = G.engine.value(G.sid, r, c) === true;
    const cell = X.cell(r, c);
    if (cell?.f) { toast("This box is set by a formula"); return; }
    const go = () => apply([{ op: "cells.set", at: addr(r, c), values: [[{ v: !v }]] }]);
    if (isProtected(r, c)) guard([{ r1: r, c1: c, r2: r, c2: c }]).then((y) => y && go()); else go();
  }
  X.toggleCheck = toggleCheck;

  // ---------- the bars: name box, formula bar, Sum

  function updateBars({ keepField = false } = {}) {
    const g = selRange();
    const one = G.sel.ranges.length === 1 && g.r1 === g.r2 && g.c1 === g.c2 || (mergeAt(G.sheet(), G.sel.r, G.sel.c) && G.sel.ranges.length === 1 && JSON.stringify(mergeAt(G.sheet(), G.sel.r, G.sel.c)) === JSON.stringify(g));
    if (document.activeElement !== nameEl) nameEl.value = one || (G.sel.n || 1) > 1 ? addr(G.sel.r, G.sel.c) : rangeName(g);      // (rows that lie apart in the sheet, in an order of one's own, have no range: the cell)
    if (!G.editing && !(keepField && document.activeElement === inputEl)) {
      const cell = X.cell(G.sel.r, G.sel.c);
      const sp = !cell && G.engine.spillAt(G.sid, G.sel.r, G.sel.c);
      const text = sp ? X.cell(sp.r, sp.c)?.f || "" : editText(cell, G.model.book.locale);
      inputEl.value = text;
      const refs = text.startsWith("=") ? refsOfStatic(text) : [];
      paintHl(hlEl, text, refs);
      $(".sx-field").classList.toggle("formula", text.startsWith("="));
      $(".sx-field").classList.toggle("spill", !!sp);
      inputEl.readOnly = G.readOnly;
    }
    updateSum();
    X.dock.update();
    X.side.selChanged();
    updateEmpty();
  }
  function refsOfStatic(text, sid = G.sid) {
    const keep = G.editing;
    G.editing = { sid };
    try { return refsOf(text); } finally { G.editing = keep; }
  }
  // All the cells a formula reads, also through a name that stands for a formula (Vat: =0.21*Costs!B2): via says which.
  X.refsIn = (text, sid = G.sid, been = new Set()) => {
    const out = refsOfStatic(text, sid), names = G.model.book.names;
    for (const x of X.namesIn(text)) {
      if (been.has(x.name)) continue;
      been.add(x.name);
      const more = X.refsIn(names[x.name], G.model.book.sheets[0].id, been);
      for (const y of more) out.push({ ...y, start: x.start, end: x.end, via: x.name, color: REF_COLORS[out.length % REF_COLORS.length] });
    }
    return out.sort((a, b) => a.start - b.start);
  };
  // The names in a formula that stand for a formula themselves: [{name, f, start, end}].
  X.namesIn = (text) => {
    const names = G.model.book.names, own = Object.keys(names).filter((k) => names[k].startsWith("="));
    if (!own.length || !text.startsWith("=")) return [];
    try { return tokenize(text).flatMap((t) => { const name = t.type === "name" || t.type === "fn" ? own.find((k) => k.toLowerCase() === t.name.toLowerCase()) : null; return name ? [{ name, f: names[name], start: t.start, end: t.end }] : []; }); } catch { return []; }
  };
  function rangeName(g) {
    if (g.r1 === 0 && g.r2 >= FULL_R) return g.c1 === g.c2 ? `${colName(g.c1)}:${colName(g.c2)}` : `${colName(g.c1)}:${colName(g.c2)}`;
    if (g.c1 === 0 && g.c2 >= FULL_C) return `${g.r1 + 1}:${g.r2 + 1}`;
    return rangeText(g);
  }
  // the name box takes the keys: a cell being written is finished first, as in any spreadsheet (left open, what is
  // typed after going somewhere would land in neither)
  nameEl.addEventListener("focus", () => { if (G.editing) commitEdit(); nameEl.select(); });
  nameEl.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { updateBars(); focusSink(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    goTo(nameEl.value.trim());
  });
  nameEl.addEventListener("blur", () => setTimeout(() => updateBars(), 0));
  function goTo(text) {
    let t = text, sid = G.sid;
    const named = Object.keys(G.model.book.names).find((k) => k.toLowerCase() === t.toLowerCase());
    if (named && !G.model.book.names[named].startsWith("=")) t = G.model.book.names[named];
    const table = (G.model.sheets[G.sid].tables || []).find((x) => x.name && x.name.toLowerCase() === text.toLowerCase());
    if (table) t = table.range;
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(t);
    if (m) { sid = G.engine.sheetId(m[1] != null ? m[1].replace(/''/g, "'") : m[2]); t = m[3]; }
    const g = parseRange(t.replace(/\$/g, ""));
    if (!g || !sid) { toast(`No cell or range called “${text}”`, { error: true }); return; }
    if (sid !== G.sid) switchSheet(sid);
    const r2 = Math.min(g.r2, FULL_R), c2 = Math.min(g.c2, FULL_C);
    setSel(g.r1, g.c1, { range: { r1: g.r1, c1: g.c1, r2, c2 } });
    grid.reveal(g.r1, g.c1);
    focusSink();
  }
  X.goTo = goTo;
  $(".sx-name-more").addEventListener("click", (e) => X.menus.nameMenu(e.currentTarget));

  const sumEl = foot.querySelector(".sx-sum");
  let sumKind = "sum";
  try { sumKind = localStorage.getItem("oa-sheet-sum") || "sum"; } catch {}
  const MOST_SUMMED = 2e6;           // past it the sum says that it is of the first ones
  function stats() {
    let sum = 0, count = 0, n = 0, min = Infinity, max = -Infinity, seen = 0, fmt;
    const S = G.sheet(), shut = { rows: foldedLines(S, "rows", S.mine?.folds), cols: foldedLines(S, "cols", S.mine?.folds) };
    for (const g0 of G.sel.ranges) {
      const g = X.clip(g0);
      for (let r = g.r1; r <= g.r2; r++) {
        if (G.hiddenRows.has(r) || S.rows?.[r + 1]?.hidden || shut.rows.has(r)) continue;
        for (let c = g.c1; c <= g.c2; c++) {
          if (S.cols?.[colName(c)]?.hidden || shut.cols.has(c)) continue;
          if (++seen > MOST_SUMMED) break;
          const v = G.engine.value(G.sid, r, c);
          if (v == null || v === "") continue;
          count++;
          if (typeof v === "number") {
            n++; sum += v; if (v < min) min = v; if (v > max) max = v;
            // the numbers' own format ($, %), when they share one
            if (fmt === null) continue;
            const f = G.engine.fmtOf(G.sid, r, c);
            if (f && f !== "General" && f !== "@") fmt = fmt === undefined || fmt === f ? f : null;
          }
        }
      }
    }
    return { sum, count, n, min, max, average: n ? sum / n : 0, fmt: fmt && !isDateFormat(fmt) ? fmt : null, dateFmt: fmt && isDateFormat(fmt) ? fmt : null, cut: seen > MOST_SUMMED };
  }
  function updateSum() {
    const g = selRange();
    const many = G.sel.ranges.length > 1 || g.r1 !== g.r2 || g.c1 !== g.c2;
    if (!many) { sumEl.hidden = true; return; }
    const s = stats();
    if (!s.count) { sumEl.hidden = true; return; }
    // dates: a sum of them is no date (1,393,749), so their count; the earliest, the latest and the average as dates
    const kind = sumKind === "sum" && s.dateFmt ? "count" : sumKind;
    const label = { sum: "Sum", average: "Average", count: "Count", min: "Min", max: "Max" }[kind];
    const val = kind === "count" ? s.count : !s.n ? null : s[kind];
    sumEl.hidden = false;
    sumEl.innerHTML = `${label}${s.cut ? " of the first 2,000,000 cells" : ""} ${val == null ? "–" : esc(kind === "count" ? fmtThousands(val) : fmtStat(val, s.fmt || s.dateFmt))}${icon("down", 12)}`;
    sumEl._stats = s;
  }
  // A sum, average, min or max in the cells' own format ($129,200.00, 100%) when they share one.
  function fmtStat(v, fmt) {
    if (!fmt) return fmtThousands(v);
    try { const t = formatValue(v, fmt, G.model.book.locale)?.text; if (t) return t; } catch {}
    return fmtThousands(v);
  }
  // The readout: at most two decimals, thousands grouped, in the sheet's locale (78.33, 470, 1,591.5).
  function fmtThousands(v) {
    const n = Number(v);
    if (Math.abs(n) >= 1e15) return displayGeneral(n, G.model.book.locale);
    try { return new Intl.NumberFormat(G.model.book.locale || "en-US", { maximumFractionDigits: 2 }).format(n); } catch { return String(Math.round(n * 100) / 100); }
  }
  sumEl.addEventListener("click", () => {
    const s = sumEl._stats || stats();
    const it = (k, label, v) => ({ label: `${label}`, hint: v == null ? "–" : k === "count" ? fmtThousands(v) : fmtStat(v, s.fmt || s.dateFmt), checked: sumKind === k, onSelect: () => { sumKind = k; try { localStorage.setItem("oa-sheet-sum", k); } catch {} updateSum(); } });
    openMenu(sumEl, [it("sum", "Sum", s.n && !s.dateFmt ? s.sum : null), it("average", "Average", s.n ? s.average : null), it("count", "Count", s.count), it("min", "Min", s.n ? s.min : null), it("max", "Max", s.n ? s.max : null)], { align: "right" });
  });

  // An empty sheet's strip: ask the agent, or import.
  function updateEmpty() {
    const S = G.sheet();
    const empty = !G.readOnly && S && !Object.keys(S.cells).length && !(S.charts || []).length && !G.editing;
    X.dock.strip(empty);
  }

  // ---------- the pointer on the grid

  const sc = grid.scroller;
  let drag = null;
  let lastClick = { t: 0, r: -1, c: -1 };
  sc.addEventListener("pointerdown", (e) => {
    if (e.button === 2) return;
    if (e.button !== 0) return;
    closeMenu();
    const h = grid.hit(e.clientX, e.clientY, e.pointerType === "touch");
    // the scroll bars
    const at = sc.getBoundingClientRect();
    if (e.clientX - at.left > sc.clientWidth || e.clientY - at.top > sc.clientHeight) return;
    e.preventDefault();
    const E = G.editing;
    if (E && E.formula && (h.area === "cell") && pointable()) { startPoint(h, e); return; }
    if (E) { if (!commitEdit(true)) return; }
    sc.setPointerCapture(e.pointerId);
    const add = e.metaKey || e.ctrlKey;
    if (h.area === "corner") { setSel(0, 0, { range: { r1: 0, c1: 0, r2: FULL_R, c2: FULL_C } }); focusSink(); return; }
    if (h.area === "leftout") { toLeftOut(h.r, h.c); return; }
    if (h.area === "colEdge" || h.area === "rowEdge") { startResize(h, e); return; }
    // the selection's edge: its cells go where it is dropped
    if (h.edge && e.button === 0 && !G.readOnly && !e.shiftKey && !add && e.pointerType !== "touch") { const src = G.fillHandle(); if (src) { drag = { kind: "move", src, p0: h.place ?? 0, c0: h.c, at: { r: h.r, c: h.c } }; focusSink(); return; } }
    if (h.area === "fill" && !G.readOnly) {
      // a double-click on the handle fills down as far as the column beside it goes, as in Sheets and Excel
      const twice = e.pointerType !== "touch" && e.timeStamp - lastFill < 400;
      lastFill = twice ? -1e9 : e.timeStamp;
      if (twice) { const s = G.fillHandle(), t = s && fillDownTo(s); if (t) fill(s, t); focusSink(); return; }
      drag = { kind: "fill", src: G.fillHandle(), tap: e.pointerType === "touch" ? { r: h.r, c: h.c, x: e.clientX, y: e.clientY, t: e.timeStamp, h } : null };
      focusSink();
      return;
    }
    // The header of a row or column that is selected already: a drag carries it, a click selects it alone.
    if ((h.area === "colhead" || h.area === "rowhead") && !e.shiftKey && !add && groups.startMove(h, e, (moved) => { if (!moved) setSel(h.area === "rowhead" ? h.r : 0, h.area === "rowhead" ? 0 : h.c, { range: h.area === "rowhead" ? { r1: h.r, c1: 0, r2: h.r, c2: FULL_C } : { r1: 0, c1: h.c, r2: FULL_R, c2: h.c } }); })) { focusSink(); return; }
    if (h.area === "colhead") {
      if (e.shiftKey) setSel(0, G.sel.c, { extend: true, end: { r: FULL_R, c: h.c } });
      else setSel(0, h.c, { range: { r1: 0, c1: h.c, r2: FULL_R, c2: h.c }, add });
      drag = { kind: "cols", c0: e.shiftKey ? G.sel.c : h.c };
      focusSink();
      return;
    }
    if (h.area === "rowhead") {
      if (e.shiftKey) setSel(G.sel.r, 0, { extend: true, end: { r: h.r, c: FULL_C } });
      else setSel(h.r, 0, { range: { r1: h.r, c1: 0, r2: h.r, c2: FULL_C }, add });
      drag = { kind: "rows", r0: e.shiftKey ? G.sel.r : h.r };
      focusSink();
      return;
    }
    // A finger picks its cell when it lifts: one that moves scrolls, and the selection stays where it was.
    if (e.pointerType === "touch" && !e.shiftKey && !add) {
      const x0 = e.clientX, y0 = e.clientY, t0 = e.timeStamp, done = new AbortController();
      sc.addEventListener("pointercancel", () => done.abort(), { once: true, signal: done.signal });   // a swipe
      sc.addEventListener("contextmenu", () => done.abort(), { once: true, signal: done.signal });     // a long press
      sc.addEventListener("pointerup", (u) => {
        done.abort();
        // A long press is the cell's menu (Android), not a tap.
        if (u.timeStamp - t0 > 500 || Math.hypot(u.clientX - x0, u.clientY - y0) > 8 || G.editing) return;
        // Tapping the one cell that's selected opens it (a phone's double tap is slow, and zooms).
        const one = G.sel.ranges.length === 1 && G.sel.ranges[0].r1 === G.sel.ranges[0].r2 && G.sel.ranges[0].c1 === G.sel.ranges[0].c2;
        if (one && G.sel.r === h.r && G.sel.c === h.c && !G.readOnly && X.cell(h.r, h.c)?.type !== "checkbox") { if (!filterClicked(h.r, h.c, h)) tapCell(h.r, h.c); }
        else pressCell(h, e);
      }, { once: true, signal: done.signal });
      return;
    }
    pressCell(h, e);
  });
  // A cell pressed: its checkbox, its dropdown chip, or it's selected.
  function pressCell(h, e) {
    const add = e.metaKey || e.ctrlKey;
    const now = Date.now();
    const dbl = now - lastClick.t < 400 && lastClick.r === h.r && lastClick.c === h.c;
    lastClick = { t: now, r: h.r, c: h.c };
    if (e.shiftKey) setSel(h.r, h.c, { extend: true, end: { r: h.r, c: h.c } });
    else setSel(h.r, h.c, { add });
    focusSink();
    const cell = X.cell(h.r, h.c);
    if (!e.shiftKey && !add && cell?.type === "checkbox" && onCheckbox(h)) { toggleCheck(h.r, h.c); return; }
    // a dropdown's arrow (the right of the cell): its list at once; elsewhere in it, one click selects and a second opens
    if (!e.shiftKey && !add && kindAt(h.r, h.c) === "dropdown" && !dbl && e.pointerType !== "touch" && !G.readOnly) { const b = grid.cellBox(h.r, h.c); if (h.vx > b.x + b.w - 22) { X.menus.pickOption(h.r, h.c); return; } }
    if (dbl) {
      if (["dropdown", "person"].includes(kindAt(h.r, h.c))) { X.menus.pickOption(h.r, h.c); return; }
      if (cell?.type === "date") { X.menus.datePicker(h.r, h.c); return; }
      startEdit();
      return;
    }
    if (e.pointerType === "touch") tapTip(h, e);
    if (!filterClicked(h.r, h.c, h)) X.side.cellClicked(h.r, h.c);
    if (!e.shiftKey && !add) X.pivot.clicked(h.r, h.c);
    drag = e.pointerType === "touch" ? null : { kind: "cells", add };   // a finger moving scrolls; it doesn't stretch the selection
  }
  // The filter button at the end of a table's header cell, pressed: its column's filter opens.
  function filterClicked(r, c, h) {
    const S = G.sheet();
    for (const t of S.tables || []) {
      const g = parseRange(t.range);
      if (!g || t.header === false || r !== g.r1 || c < g.c1 || c > g.c2 || quietTable(t, S)) continue;
      const b = grid.cellBox(r, c);
      if (h?.vx > b.x + b.w - 22) { X.menus.filterColumn(t, c - g.c1); return true; }
    }
    return false;
  }
  // A finger's tap on a cell: one that isn't selected is selected, the selected one opens.
  function tapCell(r, c) {
    if (G.sel.r !== r || G.sel.c !== c) { setSel(r, c); focusSink(); return; }
    const type = kindAt(r, c);
    if (type === "dropdown" || type === "person") X.menus.pickOption(r, c);
    else if (type === "date") X.menus.datePicker(r, c);
    else if (type !== "checkbox") startEdit();
  }
  function onCheckbox(h) { const b = grid.cellBox(h.r, h.c); const st = X.cell(h.r, h.c)?.s || {}; const x0 = st.al === "left" ? b.x + 5 : st.al === "right" ? b.x + b.w - 18 : b.x + (b.w - 13) / 2; return h.vx >= x0 - 4 && h.vx <= x0 + 17; }
  let autoScroll = null;
  sc.addEventListener("pointermove", (e) => {
    if (!drag && e.pointerType === "touch") return;
    const h = grid.hit(e.clientX, e.clientY);
    if (!drag) {
      sc.style.cursor = h.area === "colEdge" ? "col-resize" : h.area === "rowEdge" ? "row-resize" : h.area === "fill" ? "crosshair" : h.area === "cell" && h.edge && !G.readOnly ? "move" : h.area === "leftout" ? "pointer" : (h.area === "rowhead" || h.area === "colhead") && !G.readOnly && G.sel.ranges.length === 1 && (h.area === "rowhead" ? selRange().c2 >= FULL_C && h.r >= selRange().r1 && h.r <= selRange().r2 : selRange().r2 >= FULL_R && h.c >= selRange().c1 && h.c <= selRange().c2) ? "grab" : (h.area === "cell" && X.cell(h.r, h.c)?.type === "checkbox" && onCheckbox(h)) ? "pointer" : "cell";
      errTip(h, e);
      X.notes.hover(h);
      return;
    }
    errTip(null);
    X.notes.close();
    dragTo(e.clientX, e.clientY);
    // scroll when the pointer leaves the grid
    const b = sc.getBoundingClientRect();
    const dx = e.clientX < b.left + 50 ? -1 : e.clientX > b.right - 20 ? 1 : 0, dy = e.clientY < b.top + 30 ? -1 : e.clientY > b.bottom - 20 ? 1 : 0;
    clearInterval(autoScroll);
    if (dx || dy) autoScroll = setInterval(() => { sc.scrollLeft += dx * 24; sc.scrollTop += dy * 24; dragTo(e.clientX, e.clientY); }, 30);
  });
  // Hovering a cell that shows an error: what the error means, in a line.
  let errTipEl = null;
  // What a total leaves out without a word (engine leftOut()): a line for the text it skips, one for amounts it nets.
  const where = (x) => (x.sid === G.sid ? "" : sheetRef(sheetName(x.sid)) + "!") + addr(x.r, x.c);
  const money = (v) => (v > 0 ? "+" : "−") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  function leftOutSays(o) {
    const out = [], n = o.text.length, k = o.signs.length;
    if (n) out.push({ head: n === 1 ? "1 cell isn't a number" : `${n} cells aren't numbers`, more: `and ${n === 1 ? "is" : "are"} left out of this: ${o.text.slice(0, 3).map((x) => `${where(x)} “${String(x.t).slice(0, 30)}”`).join(", ")}${n > 3 ? ` and ${n - 3} more` : ""}.` });
    if (k) {
      const up = o.signs.filter((x) => x.rest < 0).length;
      out.push({ head: k === 1 ? `1 amount goes the other way` : `${k} amounts go the other way`, more: `from the rest it adds up, so ${k === 1 ? "it is" : "they are"} netted: ${o.signs.slice(0, 3).map((x) => `${where(x)} ${money(x.v)}`).join(", ")}${k > 3 ? ` and ${k - 3} more` : ""}${up === k ? " (a refund, or income without a rule?)" : ""}.` });
    }
    out.push({ head: "", more: "Click the ring to go there." });
    return out;
  }
  // The ring at a total: to what it leaves out, the next one at each click.
  const loNext = new Map();
  function toLeftOut(r, c) {
    const o = G.engine.leftOutKnown?.(G.sid, r, c);
    if (!o) return;
    const all = [...o.text, ...o.signs], key = G.sid + " " + r + " " + c, i = (loNext.get(key) || 0) % all.length, x = all[i];
    loNext.set(key, i + 1);
    errTip(null);
    goTo(sheetRef(sheetName(x.sid)) + "!" + addr(x.r, x.c));
    const what = x.t != null ? `“${String(x.t).slice(0, 40)}” isn't a number, so the total at ${addr(r, c)} leaves it out` : `${money(x.v)} goes the other way from the rest the total at ${addr(r, c)} adds up`;
    toast(all.length > 1 ? `${i + 1} of ${all.length}: ${what}. The ring takes you to the next.` : `${what}.`, { ms: 6000 });
  }
  function errTip(h, e) {
    const vt = h && !G.editing && G.versionMarks ? versionTip(h) : null;
    if (vt) {
      if (!errTipEl) { errTipEl = document.createElement("div"); errTipEl.className = "sx-errtip"; document.body.append(errTipEl); }
      errTipEl.replaceChildren(...vt.map((t) => { const d = document.createElement("div"); d.textContent = t; return d; }));
      errTipEl.style.left = Math.min(e.clientX + 14, innerWidth - 300) + "px";
      errTipEl.style.top = (e.clientY + 18) + "px";
      return;
    }
    const lo = h && (h.area === "cell" || h.area === "leftout") && !G.editing ? G.engine.leftOutKnown?.(G.sid, h.r, h.c) : null;
    if (lo) {
      if (!errTipEl) { errTipEl = document.createElement("div"); errTipEl.className = "sx-errtip"; document.body.append(errTipEl); }
      errTipEl.replaceChildren(...leftOutSays(lo).map((x) => { const d = document.createElement("div"), b = document.createElement("b"); b.textContent = x.head; if (x.head) d.append(b, " "); d.append(x.more); return d; }));
      errTipEl.style.left = Math.min(e.clientX + 14, innerWidth - 300) + "px";
      errTipEl.style.top = (e.clientY + 18) + "px";
      return;
    }
    // (an error says what is wrong in a card one can press: viewer/sheet-X.notes.js)
    errTipEl?.remove(); errTipEl = null;
  }
  sc.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") { errTip(null); X.notes.leave(); } });
  // A finger has no hover: a tap on the cell (it has lifted by now) shows its note, its link and what its error means,
  // until the next tap, a scroll or typing.
  function tapTip(h, e) { errTip(null); errTip(h, e); X.notes.tap(h); }
  function dragTo(x, y) {
    const h = grid.hit(x, y);
    if (!drag) return;
    const r = Math.max(0, h.r ?? 0), c = Math.max(0, h.c ?? 0);
    if (drag.kind === "cells" && h.r != null) { if (G.sel.end.r !== r || G.sel.end.c !== c) setSel(r, c, { extend: true, end: { r, c } }); }
    else if (drag.kind === "cols" && h.c != null) setSel(0, drag.c0, { extend: true, end: { r: FULL_R, c } });
    else if (drag.kind === "rows" && h.r != null) setSel(drag.r0, 0, { extend: true, end: { r, c: FULL_C } });
    else if (drag.kind === "move" && h.r != null) {
      const s = drag.src, dr = Math.max(-s.r1, (h.place ?? 0) - drag.p0), dc = Math.max(-s.c1, c - drag.c0);
      G.fillTo = dr || dc ? { r1: s.r1 + dr, r2: s.r2 + dr, c1: s.c1 + dc, c2: s.c2 + dc } : null;
      grid.schedule();
    }
    else if (drag.kind === "fill" && h.r != null) {
      const s = drag.src, r = Math.max(0, h.place ?? 0);       // places on the screen, not rows of the sheet
      const dDown = r - s.r2, dUp = s.r1 - r, dRight = c - s.c2, dLeft = s.c1 - c;
      const best = Math.max(dDown, dUp, dRight, dLeft);
      let t = null;
      if (best > 0) {
        if (best === dDown) t = { ...s, r2: r }; else if (best === dUp) t = { ...s, r1: r };
        else if (best === dRight) t = { ...s, c2: c }; else t = { ...s, c1: c };
      }
      G.fillTo = t;
      grid.schedule();
    } else if (drag.kind === "point" && h.r != null) pointTo(r, c);
  }
  // The browser took the finger over (a scroll): the drag never happened.
  addEventListener("pointercancel", () => {
    clearInterval(autoScroll);
    if (!drag) return;
    drag = null;
    G.fillTo = null;
    grid.schedule();
  });
  // A finger that starts on the fill handle fills; it doesn't scroll the grid.
  sc.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length === 1 && !G.readOnly && grid.hit(t.clientX, t.clientY, true).area === "fill") e.preventDefault();
  }, { passive: false });
  addEventListener("pointerup", (e) => {
    clearInterval(autoScroll);
    if (!drag) return;
    const d = drag;
    drag = null;
    // not moved: a click on the cell there, as anywhere else
    if (d.kind === "move") { const t = G.fillTo; G.fillTo = null; grid.schedule(); if (t) moveCells(d.src, t); else setSel(d.at.r, d.at.c); return; }
    if (d.kind === "fill") {
      const t = G.fillTo;
      G.fillTo = null;
      // For a finger the handle reaches over a good part of its cell: one that lifts where it landed was a tap on the cell.
      if (!t && d.tap && e.timeStamp - d.tap.t < 500 && Math.hypot(e.clientX - d.tap.x, e.clientY - d.tap.y) <= 8) { if (!filterClicked(d.tap.r, d.tap.c, d.tap.h)) tapCell(d.tap.r, d.tap.c); return; }
      if (t) fill(d.src, t);
      grid.schedule();
    }
    if (d.kind === "point") { (G.editing?.from === "bar" ? inputEl : edText).focus(); }
  });

  // The block from moved to to (places on the screen), as a cut and paste: formulas that read it follow it. What is
  // there already is asked about first, as in Excel.
  async function moveCells(from, to) {
    if (G.order.on) { toast("Cells move in the sheet's own order: go back to what everyone sees first"); return; }
    let taken = 0;
    for (let r = to.r1; r <= to.r2; r++) for (let c = to.c1; c <= to.c2; c++) {
      if (r >= from.r1 && r <= from.r2 && c >= from.c1 && c <= from.c2) continue;
      const v = G.engine.value(G.sid, r, c); if (v != null && v !== "") taken++;
    }
    const still = X.still();
    if (taken && !(await confirmDialog({ title: "Replace what's there?", body: `${taken === 1 ? "A cell" : `${taken} cells`} where these go ${taken === 1 ? "holds" : "hold"} something already.`, confirm: "Replace" }))) return;
    if (!still() || !(await guard([from, to]))) return;
    if (apply([{ op: "cells.copy", from: rangeText(from), to: addr(to.r1, to.c1), cut: true }])) setSel(to.r1, to.c1, { range: to });
  }
  // Where a double-click on the fill handle fills to: down along the column left of the block (else right of it) while
  // it has something, and not onto a row where the block's columns have something already. null: nowhere.
  let lastFill = -1e9;
  function fillDownTo(s) {
    const has = (p, c) => { const v = G.engine.value(G.sid, G.order.row(p), c); return v != null && v !== ""; };
    const side = [s.c1 - 1, s.c2 + 1].find((c) => c >= 0 && c <= FULL_C && has(s.r2 + 1, c));
    if (side == null) return null;
    let p = s.r2;
    const free = (q) => { for (let c = s.c1; c <= s.c2; c++) if (has(q, c)) return false; return true; };
    while (p + 1 <= FULL_R && has(p + 1, side) && free(p + 1)) p++;
    return p > s.r2 ? { ...s, r2: p } : null;
  }
  // Fill the block from over to (from made longer one way), both as places on the screen.
  async function fill(from, to) {
    const runs = G.order.rows(to.r1, to.r2).map(([r1, r2]) => ({ ...to, r1, r2 }));
    if (!(await guard(runs))) return;
    const rows = (a, b) => landing(a, b - a + 1, true).filter((r) => !G.hiddenRows.has(r));
    let ops, kept = [];
    if (!G.order.on) {
      // a total the fill goes over stays as it is: the formula filled down from an order isn't the total's
      kept = totalsCrossed(from, to);
      const skip = [...new Set([...(hiddenIn(to).skip || []), ...kept.map((r) => r + 1)])].sort((a, b) => a - b);
      ops = [{ op: "cells.fill", from: rangeText(from), to: rangeText(to), ...(skip.length ? { skip } : {}) }];
    }
    else if (from.r1 === to.r1 && from.r2 === to.r2) ops = runs.map((g) => ({ op: "cells.fill", from: rangeText({ ...from, r1: g.r1, r2: g.r2 }), to: rangeText(g), ...hiddenIn(g) }));
    else {
      const toRows = to.r2 > from.r2 ? rows(from.r2 + 1, to.r2) : rows(to.r1, from.r1 - 1).reverse(), fromRows = from.r1 === from.r2 ? [G.order.row(from.r1)] : rows(from.r1, from.r2);
      if (!toRows.length || !fromRows.length) return;
      ops = [{ op: "cells.fill", from: rangeText(from), to: rangeText(to), fromRows: oneBased(fromRows), toRows: oneBased(toRows) }];
    }
    if (!applyFit(ops, rowsIn(runs))) return false;
    setSel(G.order.row(to.r1), to.c1, { ranges: runs });
    if (kept.length) toast(`${kept.length > 1 ? "The totals in rows" : "The total in row"} ${kept.map((r) => r + 1).join(", ").replace(/, (\d+)$/, " and $1")} stayed as ${kept.length > 1 ? "they were" : "it was"}`, { ms: 6000 });
    return true;
  }
  const totalsCrossed = (from, to) => fillCrosses(G.sheet(), from, to, (r, c) => G.engine.value(G.sid, r, c), regionAround(G.sheet(), from.r1, from.c1));

  // column and row edges: drag to resize, double-click to fit
  let lastEdge = { t: 0, k: "" };
  function startResize(h, e) {
    const isCol = h.area === "colEdge";
    const idx = isCol ? h.c : h.r;
    const k = `${h.area}:${idx}`;
    const sel = selRange();
    const whole = isCol ? (sel.r1 === 0 && sel.r2 >= FULL_R && idx >= sel.c1 && idx <= sel.c2) : (sel.c1 === 0 && sel.c2 >= FULL_C && idx >= sel.r1 && idx <= sel.r2);
    const span = whole ? (isCol ? [sel.c1, sel.c2] : [sel.r1, sel.r2]) : [idx, idx];
    if (Date.now() - lastEdge.t < 400 && lastEdge.k === k) {
      if (isCol) applyFit(Array.from({ length: span[1] - span[0] + 1 }, (_, i) => ({ op: "cols.resize", at: colName(span[0] + i), size: grid.fitWidth(span[0] + i) })), { cols: [span] });
      else { const ops = fitOps({ rows: [span], all: true }); if (ops.length) apply(ops); }
      lastEdge = { t: 0, k: "" };
      return;
    }
    lastEdge = { t: Date.now(), k };
    const start = isCol ? e.clientX : e.clientY;
    const size0 = isCol ? grid.colW(idx) : grid.rowH(idx);
    const line = document.createElement("div");
    line.className = "sx-resize " + (isCol ? "col" : "row");
    grid.over.append(line);
    const place = (v) => { const b = grid.cellBox(isCol ? 0 : idx, isCol ? idx : 0); if (isCol) { line.style.left = (b.x + v) + "px"; } else line.style.top = (b.y + v) + "px"; };
    let size = size0;
    place(size);
    const stop = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); X.onMoved.delete(stop); line.remove(); };
    const mv = (ev) => { size = Math.max(isCol ? 20 : 12, size0 + ((isCol ? ev.clientX : ev.clientY) - start)); place(size); };
    const up = () => {
      stop();
      if (Math.round(size) === size0) return;
      applyFit([isCol ? { op: "cols.resize", at: colName(span[0]), count: span[1] - span[0] + 1, size: Math.round(size) } : { op: "rows.resize", at: span[0] + 1, count: span[1] - span[0] + 1, size: Math.round(size) }], isCol ? { cols: [span] } : null);
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", up);
    X.onMoved.add(stop);
  }

  // right-click: the cell menu, or a header's
  sc.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const h = grid.hit(e.clientX, e.clientY);
    // A finger resting on a cell it points at for a formula: the formula goes on.
    if (G.editing?.formula && h.area === "cell" && (e.held || e.pointerType === "touch")) return;
    if (G.editing) commitEdit();
    const inSel = (r, c) => G.sel.ranges.some((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
    if (h.area === "colhead") { if (!inSel(0, h.c) || selRange().r2 < FULL_R) setSel(0, h.c, { range: { r1: 0, c1: h.c, r2: FULL_R, c2: h.c } }); X.menus.headerMenu("col", e.clientX, e.clientY); return; }
    if (h.area === "rowhead") { if (!inSel(h.r, 0) || selRange().c2 < FULL_C) setSel(h.r, 0, { range: { r1: h.r, c1: 0, r2: h.r, c2: FULL_C } }); X.menus.headerMenu("row", e.clientX, e.clientY); return; }
    if (h.area === "cell") { if (!inSel(h.r, h.c)) setSel(h.r, h.c); X.menus.cellMenu(e.clientX, e.clientY); }
  });

  // pointing at cells while typing a formula puts in their reference
  function pointable() {
    const el = G.editing.from === "bar" ? inputEl : edText;
    const before = el.value.slice(0, el.selectionStart).replace(/\s+$/, "");
    if (G.editing.point && el.selectionStart === G.editing.point.end) return true;
    return /[=(,;{+\-*/^&<>:]$/.test(before);
  }
  function startPoint(h, e) {
    const E = G.editing;
    const el = E.from === "bar" ? inputEl : edText;
    if (!(E.point && el.selectionStart === E.point.end)) E.point = { start: el.selectionStart, end: el.selectionEnd, r0: h.r, c0: h.c };
    else { E.point.r0 = h.r; E.point.c0 = h.c; }
    drag = { kind: "point" };
    pointTo(h.r, h.c);
    e.preventDefault();
  }
  function pointTo(r, c) {
    const E = G.editing;
    if (!E?.point) return;
    const el = E.from === "bar" ? inputEl : edText;
    const g = norm({ r: E.point.r0, c: E.point.c0 }, { r, c });
    let ref = g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : rangeText(g);
    if (G.sid !== E.sid) ref = `${sheetRef(sheetName(G.sid))}!${ref}`;
    el.value = el.value.slice(0, E.point.start) + ref + el.value.slice(E.point.end);
    E.point.end = E.point.start + ref.length;
    E.point.cur = { r, c };
    el.setSelectionRange(E.point.end, E.point.end);
    const keep = E.point;
    onEditInput(el);
    E.point = keep;
  }

  // ---------- the keyboard on the grid (the focus sits in a hidden field, which also takes copy and paste)

  function focusSink() { if (document.activeElement !== sink) sink.focus({ preventScroll: true }); }
  X.focusSink = focusSink;
  let pasteHow = "";
  addEventListener("keydown", () => { lastClick.t = 0; }, true);
  // The focus fell to the page after a click on the grid's own things (a menu went away with the item clicked in it,
  // a chart was added from the dock): the grid takes the key, as if it had kept the focus. Not after a click in a
  // panel, the chat or a comment, nor with words selected there. Letters and copy or paste follow the focus by
  // themselves.
  let lastDown = null;
  const HANDED = new Set(["choose", "tabNext", "tabPrev", "menu", "strike", "today", "now", "sum", "insert", "remove", "toCell", "pasteFormats", "formulas", "asNumber", "asTime", "asDate", "asMoney", "asPercent", "asScience", "note", "link", "openLink"]);
  addEventListener("pointerdown", (e) => { lastDown = e.target; }, true);
  addEventListener("keydown", (e) => {
    if (document.activeElement !== document.body || G.editing || e.isComposing || e.key === "Tab" || e.key === "Process" || e.key === "Dead") return;
    // a question closed by a click (Remove duplicates' Remove) hands the keys back to the sheet: Cmd+Z right after works
    if (!lastDown || !(stage.contains(lastDown) || lastDown.closest?.(".sx-dock, .sx-tabs, .menu, dialog.oa-dialog"))) return;
    if (document.querySelector(".menu:not([hidden]), dialog[open]") || !getSelection()?.isCollapsed) return;
    focusSink();
    if (document.activeElement !== sink) return;
    const mod = e.metaKey || e.ctrlKey, own = [...pressed("sheet", e)].some((id) => HANDED.has(id));
    if (!own && e.key.length === 1 && !(e.key === " " && (e.shiftKey || e.ctrlKey)) && (!mod || /^[cvx]$/i.test(e.key))) return;
    // Only the grid's own keys are handed on; the rest (Cmd+F, Cmd+L, F5, Cmd+P...) stay the browser's.
    const gridKey = own || e.key === "ContextMenu" || /^(Arrow(Up|Down|Left|Right)|Enter|Escape|Delete|Backspace|F2|Home|End|PageUp|PageDown| )$/.test(e.key)
      || (mod && !e.altKey && /^[zyabiudr]$/i.test(e.key)) || (mod && e.altKey && e.code === "KeyM");
    if (!gridKey) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    sink.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true }));
  }, true);
  // F6 and ⇧F6 go round the parts of the page: in the sheet Tab goes from cell to cell and leads nowhere else. Each has the
  // focus again where it was.
  const AREAS = [".topbar, .subbar", ".sx-version", ".sx-sink", ".sx-pivot, .sx-ncard", ".sx-dock", ".sx-tabs", ".sx-panel", "#chat-panel"], been = new Map();
  const areaOf = (el) => AREAS.findIndex((x) => el?.closest?.(x)), onShow = (el) => el.getClientRects().length > 0 && !el.disabled;
  document.addEventListener("focusin", (e) => { const i = areaOf(e.target); if (i >= 0) been.set(i, e.target); });
  addEventListener("keydown", (e) => {
    const is = pressed("sheet", e), d = is.has("area") ? 1 : is.has("areaBack") ? -1 : 0;
    if (!d || G.editing || e.defaultPrevented || document.querySelector(".menu:not([hidden]), dialog[open]")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const SHEET = AREAS.indexOf(".sx-sink"), at = areaOf(document.activeElement), from = at < 0 ? SHEET : at;
    for (let n = 1; n <= AREAS.length; n++) {
      const i = (from + d * n + AREAS.length * n) % AREAS.length;
      if (i === SHEET) { focusSink(); return; }
      const list = [...document.querySelectorAll(AREAS[i])].flatMap((r) => [...r.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")]).filter(onShow);
      const to = list.includes(been.get(i)) ? been.get(i) : list.find((x) => x.tabIndex >= 0) || list[0];
      if (to) { to.focus(); return; }
    }
  }, true);
  // The menu key (not on a Mac) sends a right-click of its own after it.
  let menuKey = false;
  document.addEventListener("contextmenu", (e) => { if (menuKey) { menuKey = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener("pointerdown", () => { menuKey = false; }, true);
  // What opens at the selected cell, once that is in view: scrolling closes what is open.
  function atCell(open) {
    const was = [sc.scrollLeft, sc.scrollTop];
    grid.reveal(G.sel.r, G.sel.c);
    if (sc.scrollLeft === was[0] && sc.scrollTop === was[1]) open(); else setTimeout(open, 60);
  }
  // ⌥↓: the cell's dropdown, its people or its month; on the names of a table with filters, that column's filter. False
  // when the cell has nothing to open.
  function choose() {
    const { r, c } = G.sel, type = G.readOnly ? null : kindAt(r, c);
    if (type === "dropdown" || type === "person") { atCell(() => X.menus.pickOption(r, c, true)); return true; }
    if (type === "date") { atCell(() => X.menus.datePicker(r, c, true)); return true; }
    const S = G.sheet(), t = tableAt(S, r, c), g = t && parseRange(t.range);
    if (!t || t.header === false || r !== g.r1 || quietTable(t, S)) return false;
    X.menus.filterColumn(t, c - g.c1);
    return true;
  }
  // The tab next to this one, without the hidden ones; the first and the last are the ends.
  function stepTab(by) {
    const list = G.model.book.sheets.filter((s) => !s.hidden), to = list[list.findIndex((s) => s.id === G.sid) + by];
    if (!to) return;
    switchSheet(to.id);
    foot.querySelector(".sx-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    say(to.name);
  }
  // ⌘A: the block the cell stands in first, then (or with nothing around it) the whole sheet.
  function selectAll() {
    const g = regionAround(G.sheet(), G.sel.r, G.sel.c), n = G.sel.ranges.length === 1 && G.sel.ranges[0];
    if ((g.r1 === g.r2 && g.c1 === g.c2) || (n && n.r1 <= g.r1 && n.c1 <= g.c1 && n.r2 >= g.r2 && n.c2 >= g.c2)) setSel(0, 0, { range: { r1: 0, c1: 0, r2: FULL_R, c2: FULL_C } });
    else setSel(G.sel.r, G.sel.c, { range: growMerges(g) });
  }
  // (what a part does that a press had to wait for goes into the cells it was pressed on, or nowhere)
  const here = () => JSON.stringify([G.sid, G.sel]);
  // ⌥=: the sum of the numbers above the cell, or left of it, ready in its editor (Enter keeps it, pointing at others
  // changes it); with several cells selected their sums at once, under each column or in the empty cells selected.
  const autoSum = () => { const at = here(); return use(SUM, (m) => here() === at && sum(m), { typing: true }); };
  async function sum({ sumFor, sumsFor }) {
    const see = { S: G.sheet(), value: (r, c) => G.engine.value(G.sid, r, c), date: (r, c) => isDateFormat(G.engine.fmtOf(G.sid, r, c) || "") };
    if (!several() || G.readOnly) {
      const { r, c } = G.sel, refs = sumFor({ r, c }, see), go = () => { startEdit({ text: `=SUM(${refs || ""})`, origin: "type" }); if (G.editing && !refs) edText.setSelectionRange(5, 5); };
      if (G.readOnly || !isProtected(r, c)) go(); else if (await guard([{ r1: r, c1: c, r2: r, c2: c }])) go();
      return;
    }
    const { puts, taken } = sumsFor(X.clip(selRange()), see);
    if (!puts.length) { toast(taken.length ? `${taken[0]} holds something already, so nothing was added up there` : "Select numbers to add them up", { error: true }); return; }
    if (!(await guard(puts.map(({ r, c }) => ({ r1: r, c1: c, r2: r, c2: c }))))) return;
    if (!apply(puts.map(({ r, c, f }) => ({ op: "cells.set", at: addr(r, c), values: [[f]] })))) return;
    for (const { r, c } of puts) widen(G.sheet(), r, c);
    if (taken.length) toast(`${taken.slice(0, 3).join(", ")}${taken.length > 3 ? ` and ${taken.length - 3} more` : ""} ${taken.length > 1 ? "hold" : "holds"} something already and stayed`);
  }
  const locale = () => LOCALES[G.model.book.locale] || LOCALES["en-US"], shows = (fmt) => () => X.acts.format({ fmt: fmt() });
  // the keys of the list that work only here, not while typing in a cell (the rest are below)
  const KEYS = {
    choose: () => choose() || stepTab(1), tabNext: () => stepTab(1), tabPrev: () => stepTab(-1), menu: () => atCell(() => { const b = grid.cellBox(G.sel.r, G.sel.c), at = grid.canvas.getBoundingClientRect(); X.menus.cellMenu(at.left + b.x + Math.min(b.w, 40), at.top + b.y + b.h, false, true); }),
    toCell: () => { grid.reveal(G.sel.r, G.sel.c); grid.schedule(); },
    today: () => startEdit({ text: today(), origin: "type" }), now: () => startEdit({ text: timeNow(), origin: "type" }),
    sum: autoSum, strike: () => X.acts.toggleStyle("st"), insert: () => X.acts.insertLines(), remove: () => X.acts.deleteLines(),
    pasteFormats: () => pasteFromClipboard("formats"), formulas: () => X.acts.toggleFormulas(),
    asNumber: shows(() => "#,##0.00"), asTime: shows(timeFmt), asDate: shows(() => locale().date), asMoney: shows(() => `${locale().cur}#,##0.00`), asPercent: shows(() => "0%"), asScience: shows(() => "0.00E+00"),
  };
  sink.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey, k = e.key;
    if (G.editing || e.isComposing || e.keyCode === 229) return;
    if (X.notes.key(e)) return;
    // the ones the list of shortcuts says, by the key itself where Option types another sign (viewer/keys.js)
    // (AltGr on a Windows keyboard says Ctrl+Alt, and types)
    const is = e.getModifierState?.("AltGraph") ? new Set() : pressed("sheet", e), act = is.has("choose") ? KEYS.choose : [...is].map((id) => KEYS[id]).find(Boolean);
    if (act || k === "ContextMenu") { e.preventDefault(); menuKey = k === "ContextMenu"; (act || KEYS.menu)(); return; }
    if (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      const dr = k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0, dc = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0;
      if (mod) jump(dr, dc, { extend: e.shiftKey }); else move(dr, dc, { extend: e.shiftKey });
      return;
    }
    if (k === "Tab" && !mod && moveInside(0, e.shiftKey ? -1 : 1)) { e.preventDefault(); return; }
    if (k === "Tab") { e.preventDefault(); const run = G.run || { c: G.sel.c }; move(0, e.shiftKey ? -1 : 1); if (!e.shiftKey) G.run = run; return; }
    if (k === "Enter" && !mod) {
      e.preventDefault();
      if (moveInside(e.shiftKey ? -1 : 1, 0)) return;
      if (e.shiftKey) { move(-1, 0); return; }
      // in a row typed with Tab, Enter on a cell left as it is (the last ones empty) goes on to the next row, under
      // where the row began, as it does after typing; elsewhere it opens the cell
      if (G.run) { const run = G.run; setSel(G.sel.r, run.c); move(1, 0); return; }
      startEdit();
      return;
    }
    if (k === "F2") { e.preventDefault(); startEdit(); return; }
    if (k === "Escape") { if (G.copied) { G.copied = null; grid.schedule(); } else if (X.tryout.on()) X.tryout.close(); else if (X.trace.on()) X.trace.close(); else if (X.tour.on()) X.tour.stop(); X.side.escape(); return; }
    // with Shift the selection reaches to there from the cell it began at
    if (e.shiftKey && (k === "Home" || k === "End")) {
      e.preventDefault();
      const b = G.engine.bounds(G.sid), end = { r: !mod ? G.sel.end.r : G.order.row(k === "Home" ? 0 : Math.max(0, b.rows - 1)), c: k === "Home" ? 0 : Math.max(0, b.cols - 1) };
      setSel(end.r, end.c, { extend: true, end });
      grid.reveal(end.r, end.c);
      return;
    }
    if (k === "Home") { e.preventDefault(); if (mod) setSel(0, 0); else setSel(G.sel.r, 0); grid.reveal(G.sel.r, G.sel.c); return; }
    if (k === "End") { e.preventDefault(); const b = G.engine.bounds(G.sid); if (mod) setSel(G.order.row(Math.max(0, b.rows - 1)), Math.max(0, b.cols - 1)); else setSel(G.sel.r, Math.max(0, b.cols - 1)); grid.reveal(G.sel.r, G.sel.c); return; }
    if (k === "PageDown" || k === "PageUp") { e.preventDefault(); const n = grid.visibleRows().count; move(k === "PageDown" ? n : -n, 0, { extend: e.shiftKey }); return; }
    if (k === "Backspace" || k === "Delete") { e.preventDefault(); clearSel(); return; }
    if (mod && !e.altKey) {
      const key = k.toLowerCase();
      if (key === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (key === "y") { e.preventDefault(); redo(); return; }
      if (key === "a") { e.preventDefault(); selectAll(); return; }
      if (key === "b" || key === "i" || key === "u") { e.preventDefault(); X.acts.toggleStyle({ b: "b", i: "i", u: "u" }[key]); return; }
      if (key === "v" && e.shiftKey) { pasteHow = "values"; return; }   // the paste event follows
      // Fill down and right: the first row (column) of the selection over the rest; one cell takes the one above
      // (left of) it. Formulas move with it, as the fill handle does.
      if ((key === "d" || key === "r") && !e.shiftKey && !G.readOnly) {
        e.preventDefault();
        const runs = blockRuns().map(X.clip), places = runs.flatMap((g) => G.order.places(g.r1, g.r2)), down = key === "d";
        const g = { ...runs[0], r1: Math.min(...places.map((p) => p[0])), r2: Math.max(...places.map((p) => p[1])) };
        let from, to;
        if (down) { from = g.r1 === g.r2 ? { ...g, r1: g.r1 - 1, r2: g.r1 - 1 } : { ...g, r2: g.r1 }; to = { ...g, r1: from.r1 }; }
        else { from = g.c1 === g.c2 ? { ...g, c1: g.c1 - 1, c2: g.c1 - 1 } : { ...g, c2: g.c1 }; to = { ...g, c1: from.c1 }; }
        if (from.r1 < 0 || from.c1 < 0) return;
        // the row above is the one that shows there, not one a filter hides in between
        if (down && g.r1 === g.r2) while (from.r1 > 0 && G.hiddenRows.has(G.order.row(from.r1))) to.r1 = from.r1 = from.r2 = from.r1 - 1;
        const keep = snapSel();
        fill(from, to).then((done) => done && restoreSel(keep));
        return;
      }
    }
    if (mod && e.altKey && e.code === "KeyM") { e.preventDefault(); X.side.commentOn(G.sel.r, G.sel.c); return; }
    // Shift+Space: the whole row; Ctrl+Space: the whole column (as in Excel and Google Sheets).
    if (k === " " && e.shiftKey && !mod && !e.altKey) { e.preventDefault(); setSel(G.sel.r, 0, { ranges: blockRuns().map((g) => ({ ...g, c1: 0, c2: FULL_C })) }); return; }
    if (k === " " && e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); const g = selRange(); setSel(0, g.c1, { range: { r1: 0, c1: g.c1, r2: FULL_R, c2: g.c2 } }); return; }
    if (k === " " && X.cell(G.sel.r, G.sel.c)?.type === "checkbox") { e.preventDefault(); toggleCheck(G.sel.r, G.sel.c); return; }
    if (!mod && !e.altKey && k.length === 1) {
      e.preventDefault();
      if (k === "@" && !G.readOnly) { X.menus.atMenu(); return; }
      const cell = X.cell(G.sel.r, G.sel.c);
      if (cell?.type === "checkbox") return;
      if (isProtected(G.sel.r, G.sel.c)) { guard([{ r1: G.sel.r, c1: G.sel.c, r2: G.sel.r, c2: G.sel.c }]).then((y) => y && startEdit({ text: k, origin: "type" })); return; }
      startEdit({ text: k, origin: "type" });
    }
  });
  // composed text (accents, IME) starts an edit too
  // A word being composed stays in the sink until it is done (taking the field away mid-word doubles or drops its first
  // letter): the sink lies over the cell meanwhile, so the word is seen, and the next keys go to the cell's editor.
  const fromSink = () => {
    const v = sink.value;
    sink.value = "";
    if (!v || G.editing || G.readOnly) return;
    const r = G.sel.r, c = G.sel.c, go = () => startEdit({ text: v, origin: "type" });
    if (X.cell(r, c)?.type === "checkbox") return;
    if (isProtected(r, c)) guard([{ r1: r, c1: c, r2: r, c2: c }]).then((y) => y && go()); else go();
  };
  sink.addEventListener("input", (e) => { if (!e.isComposing) fromSink(); });
  sink.addEventListener("compositionstart", () => {
    if (G.editing || G.readOnly) return;
    const b = grid.cellBox(G.sel.r, G.sel.c), at = sc.getBoundingClientRect();
    sink.classList.add("composing");
    Object.assign(sink.style, { left: at.left + b.x + "px", top: at.top + b.y + "px", width: Math.max(b.w, 120) + "px", height: Math.max(b.h, 22) + "px" });
  });
  sink.addEventListener("compositionend", () => { sink.classList.remove("composing"); sink.removeAttribute("style"); fromSink(); });

  // A range as the blocks of rows in it that no filter hides.
  function shownRuns(g) {
    if (!G.hiddenRows.size) return [g];
    const out = [];
    for (let r = g.r1; r <= g.r2; r++) {
      if (G.hiddenRows.has(r)) continue;
      const last = out.at(-1);
      if (last?.r2 === r - 1) last.r2 = r; else out.push({ ...g, r1: r, r2: r });
    }
    return out;
  }
  const hiddenIn = (g) => { const rows = [...G.hiddenRows].filter((r) => r >= g.r1 && r <= g.r2).map((r) => r + 1); return rows.length ? { skip: rows } : {}; };
  async function clearSel() {
    if (G.readOnly) return;
    if (!(await guard())) return;
    // Rows a filter hides are not cleared with the ones around them.
    const ops = G.sel.ranges.flatMap((g) => shownRuns(X.clip(g))).map((g) => ({ op: "cells.clear", range: rangeText(g), what: "contents" }));
    if (ops.length) apply(ops);
  }
  X.clearSel = clearSel;

  // ---------- copy, cut and paste: tab-separated text and an HTML table for other apps; formulas move within the sheet

  function blockOf(list, g) {
    const rows = [], vals = [], fmts = [];
    for (const r of list) {
      const row = [], vrow = [], frow = [];
      for (let c = g.c1; c <= g.c2; c++) { const sh = G.engine.show(G.sid, r, c); row.push(sh.text ?? ""); const v = sh.value; vrow.push(v && typeof v === "object" ? sh.text : v ?? null); frow.push(v && typeof v === "object" ? null : sh.fmt); }
      rows.push(row); vals.push(vrow); fmts.push(frow);
    }
    return { rows, vals, fmts };
  }
  let clip = null;
  function copySelection(cut, ev = null) {
    const runs = blockRuns().map(X.clip), list = blockRows(runs), g = { ...runs[0], r1: Math.min(...runs.map((x) => x.r1)), r2: Math.max(...runs.map((x) => x.r2)) };
    // the rows one by one, where the sheet has them in another order or apart
    const apart = G.order.on && !(runs.length === 1 && list.every((r, i) => !i || r > list[i - 1]));
    if (cut && apart) { toast("You sorted these rows just for you, and in the sheet they don't lie together. Copy them instead, or sort for everyone first.", { error: true }); return; }
    const { rows, vals, fmts } = blockOf(list, g);
    const tsv = rows.map((r) => r.map((x) => (/[\t\n"]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join("\t")).join("\n");
    const S = G.sheet();
    // the cells themselves (formulas, formats), as they are now: what a paste puts down, also from an older version, once
    // the tab changed, in another sheet or window
    const W = g.c2 - g.c1 + 1, raw = list.length * W <= 200000;
    const own = (r, c) => { const x = S.cells[addr(r, c)]; return x ? JSON.parse(JSON.stringify(x)) : null; };
    const widths = Array.from({ length: W }, (_, j) => S.cols?.[colName(g.c1 + j)]?.w ?? null);
    const html = `<meta charset="utf-8"><table${raw ? ` data-or-c="${g.c1}" data-or-w="${widths.map((w) => w ?? "").join()}"` : ""}>${rows.map((r, i) => `<tr${raw ? ` data-or-r="${list[i]}"` : ""}>${r.map((x, j) => { const st = S.cells[addr(list[i], g.c1 + j)]?.s || {}; const css = [st.b ? "font-weight:bold" : "", st.i ? "font-style:italic" : "", st.fill ? `background:${st.fill}` : "", st.color ? `color:${st.color}` : ""].filter(Boolean).join(";"); const c = raw ? own(list[i], g.c1 + j) : null; return `<td${css ? ` style="${esc(css)}"` : ""}${copiedCell(vals[i][j], fmts[i][j])}${c ? ` data-or-x="${esc(JSON.stringify(c))}"` : ""}>${esc(x)}</td>`; }).join("")}</tr>`).join("")}</table>`;
    // Copied with a filter on, the rows it hides stay behind; cut, the whole block moves.
    const skip = cut ? {} : hiddenIn(g), gone = new Set((skip.skip || []).map((r) => r - 1));
    const taken = apart ? list : Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => g.r1 + i).filter((r) => !gone.has(r));
    clip = { sid: G.sid, g, cut, tsv, vals, fmts, widths, skip, ...(apart ? { rows: list } : {}), taken, cells: raw ? taken.map((r) => Array.from({ length: W }, (_, j) => own(r, g.c1 + j))) : null };
    G.copied = { sid: G.sid, g, ...(apart ? { gs: runs } : {}) };
    if (ev) { ev.clipboardData.setData("text/plain", tsv); ev.clipboardData.setData("text/html", html); }
    else {
      try { navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([tsv], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]); } catch { navigator.clipboard?.writeText(tsv); }
    }
    grid.schedule();
    tickCopy();
  }
  function tickCopy() { if (!G.copied) return; grid.schedule(); setTimeout(tickCopy, 120); }
  document.addEventListener("copy", (e) => { if (document.activeElement !== sink || G.editing) return; e.preventDefault(); if (X.side.copySelected?.(e)) return; copySelection(false, e); });
  document.addEventListener("cut", (e) => { if (document.activeElement !== sink || G.editing || G.readOnly) return; e.preventDefault(); copySelection(true, e); });
  document.addEventListener("paste", (e) => {
    if (document.activeElement !== sink || G.editing) return;
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain"), html = e.clipboardData.getData("text/html");
    paste(text, html, pasteHow);
    pasteHow = "";
  });
  // how: "" as it is, or a kind of Paste special (sheet-paste.js PASTES)
  async function pasteFromClipboard(how = "") {
    const read = async () => {
      let text = "", html = "";
      try {
        const items = await navigator.clipboard.read();
        for (const it of items) {
          if (it.types.includes("text/html")) html = await (await it.getType("text/html")).text();
          if (it.types.includes("text/plain")) text = await (await it.getType("text/plain")).text();
        }
      } catch { try { text = await navigator.clipboard.readText(); } catch { return null; } }
      return { text, html };
    };
    // a browser may refuse, or keep the page waiting on a permission: give it a moment
    const got = await Promise.race([read(), new Promise((r) => setTimeout(() => r(null), 1500))]);
    if (got && (got.text || got.html)) { await paste(got.text, got.html, how); return; }
    // what was copied on this page still pastes
    if (clip) { await paste(clip.tsv, "", how); return; }
    toast(`Paste with ${K("⌘V")}`);
  }
  // What is pasted goes in the rows one sees, from the first cell selected on: the ones a filter hides are passed over.
  // again: what was copied on a sheet fills a bigger selection over and over, as in Excel and Sheets (one cell copied
  // onto twenty is in all twenty), as often as it goes in whole; a merged cell selected is one cell.
  function placeFor(n, w, again = false) {
    const runs = blockRuns(), from = Math.min(...runs.flatMap((g) => G.order.places(g.r1, g.r2).map((p) => p[0]))), c = selRange().c1;
    const lone = runs.length === 1 && mergeAt(G.sheet(), runs[0].r1, runs[0].c1), seen = again && !(lone && sameRange(lone, runs[0])) ? runs.map(X.clip) : null;
    const fits = (has, one) => Math.max(1, Math.floor(has / one)) * one;
    const h = seen ? fits(blockRows(seen).length, n) : n, wide = Math.min(seen ? fits(seen[0].c2 - seen[0].c1 + 1, w) : w, MAX_COLS - c);
    const rows = landing(from, h);
    return { r: G.order.row(from), c, rows, w: wide, more: h !== n || wide !== w, plain: inARow(rows), gs: runsOf(rows, { r1: 0, r2: 0, c1: c, c2: c + wide - 1 }) };
  }
  const sameRange = (a, b) => a.r1 === b.r1 && a.r2 === b.r2 && a.c1 === b.c1 && a.c2 === b.c2;
  const TOO_MANY = "That's more than 500,000 cells. Select fewer, then paste";
  async function paste(text, html, how = "") {
    if (G.readOnly) return;
    if (how && how !== "values") { await pasteSpecial(how, text, html); return; }
    const values = !!how, at = { r: 0, c: 0 };
    const where = (n, w, again) => {
      let to = placeFor(n, w, again);
      // (merged cells in the selection: over them again and again would fill the ones they cover)
      if (to.more && (G.sheet().merges || []).some((m) => { const x = parseRange(m); return x && to.gs.some((g) => x.r1 <= g.r2 && x.r2 >= g.r1 && x.c1 <= g.c2 && x.c2 >= g.c1); })) to = placeFor(n, w);
      at.r = to.r; at.c = to.c;
      to.at = to.more ? rangeText({ r1: at.r, c1: at.c, r2: at.r + to.rows.length - 1, c2: at.c + to.w - 1 }) : addr(at.r, at.c);
      return to;
    };
    const over = (to, list, h, w) => (to.more ? to.rows.map((_, i) => Array.from({ length: to.w }, (_, j) => list[i % h][j % w])) : list);
    // from this page: the block itself, formulas moving. The cells as they were copied, when the sheet has others there
    // by now (copied from an older version, the tab changed or lost rows since, or it is another sheet)
    const here = clip && G.model.sheets[clip.sid];
    if (clip && text.replace(/\r/g, "") === clip.tsv && (here || clip.cells)) {
      const same = here && (!clip.cells || clip.taken.every((r, i) => clip.cells[i].every((x, j) => JSON.stringify(here.cells[addr(r, clip.g.c1 + j)] || null) === JSON.stringify(x))));
      const moves = clip.cut && !values, h = moves ? clip.g.r2 - clip.g.r1 + 1 : clip.vals.length, w = clip.g.c2 - clip.g.c1 + 1;
      if (!h) return;
      const to = where(h, w, !moves);
      if (to.more && to.rows.length * to.w > 500000) { toast(TOO_MANY, { error: true }); return; }
      if (moves && !same) { toast("The cells you cut have changed since. Cut them again, or copy them.", { error: true }); return; }
      if (moves && !to.plain) { toast("Some rows here are hidden by a filter, or sorted just for you. Copy instead of cut, or show every row first.", { error: true }); return; }
      if (!(await guard(to.gs))) return;
      const rows = to.plain ? null : oneBased(to.rows);
      const fit = rowsIn([...to.gs, ...(moves && clip.sid === G.sid ? [clip.g] : [])]);
      if (values) applyFit([{ op: "cells.set", at: addr(at.r, at.c), values: over(to, clip.vals, h, w), raw: true, ...(rows ? { rows } : {}) }], fit);
      else if (!same) applyFit([{ op: "cells.copy", ...(here ? { fromSheet: clip.sid } : {}), from: rangeText(clip.g), fromRows: oneBased(clip.taken), cells: clip.cells, to: to.at, ...(rows ? { toRows: rows } : {}) }], fit);
      else applyFit([{ op: "cells.copy", fromSheet: clip.sid, from: rangeText(clip.g), to: to.at, ...(moves ? { cut: true } : clip.rows ? { fromRows: oneBased(clip.rows) } : clip.skip), ...(rows ? { toRows: rows } : {}) }], fit);
      if (clip.cut) { clip = null; G.copied = null; }
      setSel(at.r, at.c, { ranges: to.gs });
      return;
    }
    const { rows, kept } = tableOf(text, html);
    if (!rows?.length) return;
    // next month's rows for the list here: asked first, so no column goes under another's name and no row counts twice
    if (!values && rows.length > 1 && widthOf(rows) > 1) {
      const p = placeFor(1, 1), up = (n) => p.r >= n && G.sheet().cells[addr(p.r - n, p.c)];
      if (up(1) || up(2) || up(0)) {
        const mine = JSON.stringify([G.sid, G.sel]), m = await ADD().catch(() => null);
        if (JSON.stringify([G.sid, G.sel]) !== mine) return;
        const said = await m?.offerAdd(X, rows, { at: { r: p.r, c: p.c }, more: [["as", "Paste as it is"]] });
        if (said && said !== "as") return;
      }
    }
    const w = widthOf(rows), whole = !!kept && kept.cells.length === rows.length && kept.cells.every((r) => r.length === w);
    const to = where(rows.length, w, whole);
    if (to.more && to.rows.length * to.w > 500000) { toast(TOO_MANY, { error: true }); return; }
    if (!(await guard(to.gs))) return;
    const vals = over(to, rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] == null ? "" : r[j])).map((x) => (x === "" ? null : x))), rows.length, w);
    // copied from a sheet here in another window: its cells, formulas moving, as from this page
    if (whole && !values) {
      if (applyFit([{ op: "cells.copy", from: rangeText({ r1: kept.rows[0], c1: kept.c1, r2: kept.rows[0] + kept.rows.length - 1, c2: kept.c1 + w - 1 }), fromRows: oneBased(kept.rows), cells: kept.cells, to: to.at, ...(to.plain ? {} : { toRows: oneBased(to.rows) }) }], rowsIn(to.gs))) {
        setSel(at.r, at.c, { ranges: to.gs });
        afterTyped(G.sid, at.r, at.c, regionAround(G.sheet(), at.r, at.c));
      }
      return;
    }
    if (applyFit([{ op: "cells.set", at: addr(at.r, at.c), values: vals, ...(to.plain ? {} : { rows: oneBased(to.rows) }) }], rowsIn(to.gs))) {
      setSel(at.r, at.c, { ranges: to.gs });
      afterTyped(G.sid, at.r, at.c, regionAround(G.sheet(), at.r, at.c));
      // lines with commas (or semicolons) in them, put in one column: a split offered, as a spreadsheet does
      const sep = !html && w === 1 && rows.length > 1 ? [",", ";"].find((x) => rows.filter((r) => String(r[0] ?? "").includes(x)).length >= Math.max(2, rows.length * 0.8)) : null;
      if (sep) {
        const sid = G.sid, top = U.undo.at(-1);
        toast(`Pasted in one column. Split it at the ${sep === "," ? "commas" : "semicolons"}?`, { ms: 12000, action: { label: "Split into columns", onClick: () => {
          if (G.sid !== sid || U.undo.at(-1) !== top) return;
          setSel(at.r, at.c, { ranges: to.gs });
          X.menus.splitColumn(sep);
        } } });
      }
    }
  }
  // The clipboard as rows of cells: a table's, with what a sheet here put on it (kept), else the text's.
  function tableOf(text, html) {
    let rows = null, kept = null;
    if (html && /<table/i.test(html)) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const t = doc.querySelector("table");
      if (t) {
        kept = keptCells(t);
        rows = [];
        const taken = new Map();
        [...t.rows].forEach((tr, i) => {
          const row = rows[i] = rows[i] || [];
          let j = 0;
          for (const td of tr.cells) {
            while (taken.has(`${i},${j}`)) j++;
            row[j] = pastedCell(td.getAttribute("data-or-v"), td.getAttribute("data-or-f")) || (td.innerText != null && td.innerText !== "" ? td.innerText.trim() : td.textContent.replace(/\s+/g, " ").trim());
            const rs = Number(td.rowSpan) || 1, cs = Number(td.colSpan) || 1;
            for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) if (a || b) { taken.set(`${i + a},${j + b}`, 1); (rows[i + a] = rows[i + a] || [])[j + b] = ""; }
            j += cs;
          }
        });
        rows = rows.map((r) => Array.from(r, (x) => x ?? ""));
      }
    }
    if (!rows) {
      const t = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
      if (t) rows = parseTsv(t);
    }
    return { rows, kept };
  }
  // Paste special: what was copied, here, in another window or elsewhere, onto the cells selected in part, turned or
  // counted with them (sheet-paste.js).
  const pasteSpecial = (...a) => { const at = here(); return use(PASTE, (m) => here() === at && pasteAs(m, ...a)); };
  async function pasteAs({ specialOps, COUNTS }, how, text, html) {
    const here = clip && G.model.sheets[clip.sid], own = clip && text.replace(/\r/g, "") === clip.tsv && (here || clip.cells);
    if (own && clip.cut) { toast("Cells you cut go somewhere as they are. Copy them for Paste special", { error: true }); return; }
    let src, words = null;
    if (own) src = { rows: clip.taken, c1: clip.g.c1, vals: clip.vals, fmts: clip.fmts, widths: clip.widths, cells: clip.cells || clip.taken.map((r) => clip.vals[0].map((_, j) => here.cells[addr(r, clip.g.c1 + j)] || null)) };
    else {
      const { rows, kept } = tableOf(text, html);
      if (!rows?.length) return;
      // words from elsewhere have no formulas or formats of their own: they go in as they do with a plain paste
      if (!kept && how === "formulas") { await paste(text, html); return; }
      const w = widthOf(rows), read = (x) => (x && typeof x === "object" ? x : parseInput(x ?? "", G.model.book.locale));
      words = rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] == null || r[j] === "" ? null : r[j])));
      const got = words.map((r) => r.map(read)), whole = kept && kept.cells.length === rows.length && kept.cells.every((r) => r.length === w);
      src = { rows: whole ? kept.rows : [], c1: whole ? kept.c1 : 0, vals: got.map((r) => r.map((x) => x.v ?? null)), fmts: got.map((r) => r.map((x) => x.fmt || null)), widths: whole ? kept.widths : null, cells: whole ? kept.cells : null };
    }
    if (!src.vals.length) return;
    const turned = how === "transposed", h = src.vals.length, w = src.vals[0].length, to = placeFor(turned ? w : h, turned ? h : w, true);
    if (to.rows.length * to.w > 500000) { toast(TOO_MANY, { error: true }); return; }
    if (turned && own && clip.sid === G.sid && to.c <= clip.g.c2 && to.c + to.w - 1 >= clip.g.c1 && to.rows.some((r) => clip.taken.includes(r))) { toast("Transposed, this would land on the cells you copied. Pick a cell beside them", { error: true }); return; }
    if (how !== "widths" && !(await guard(to.gs))) return;
    const S = G.sheet();
    let ops;
    if (turned && !src.cells) ops = [{ op: "cells.set", at: addr(to.r, to.c), values: to.rows.map((_, i) => Array.from({ length: to.w }, (_, j) => words[j % h][i % w])), ...(to.plain ? {} : { rows: oneBased(to.rows) }) }];
    else {
      // the cells a merged one covers, and the ones a formula beside them fills, are nobody's to write in
      const covered = (S.merges || []).map(parseRange).filter(Boolean);
      const skip = (r, c) => (S.merges?.length && covered.some((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && (r !== m.r1 || c !== m.c1))) || (!!COUNTS[how] && !S.cells[addr(r, c)] && !!G.engine.spillAt(G.sid, r, c));
      const made = specialOps(how, src, { ...to, skip, cell: (r, c) => S.cells[addr(r, c)] || null, value: (r, c) => G.engine.value(G.sid, r, c), fmt: (r, c) => G.engine.fmtOf(G.sid, r, c) });
      if (made.no != null) { toast(made.no, { error: true }); return; }
      ops = made.ops;
    }
    if (applyFit(ops, how === "widths" ? { cols: [[to.c, to.c + to.w - 1]] } : rowsIn(to.gs))) setSel(to.r, to.c, { ranges: how === "widths" ? blockRuns() : to.gs });
  }
  // The cells a sheet here put on the clipboard with what it shows (copySelection): {c1, rows, cells, widths}, or null for
  // a table from anywhere else, or one with merged cells.
  function keptCells(t) {
    // (only a table this page wrote: one from anywhere else, a doc's say, has no marks, and no mark isn't row or column 0)
    if (!t.hasAttribute("data-or-c")) return null;
    const c1 = Number(t.getAttribute("data-or-c"));
    if (!Number.isInteger(c1) || c1 < 0) return null;
    const rows = [], cells = [];
    for (const tr of t.rows) {
      if (!tr.hasAttribute("data-or-r")) return null;
      const r = Number(tr.getAttribute("data-or-r"));
      if (!Number.isInteger(r) || r < 0) return null;
      const row = [];
      for (const td of tr.cells) {
        if ((Number(td.rowSpan) || 1) > 1 || (Number(td.colSpan) || 1) > 1) return null;
        const x = td.getAttribute("data-or-x");
        let cell = null;
        if (x) { try { cell = JSON.parse(x); } catch { return null; } }
        if (cell != null && (typeof cell !== "object" || Array.isArray(cell) || (cell.f != null && !String(cell.f).startsWith("=")))) return null;
        row.push(cell);
      }
      rows.push(r); cells.push(row);
    }
    const w = (t.getAttribute("data-or-w") ?? "").split(",").map((x) => (Number(x) >= 4 && Number(x) <= 2000 ? Math.round(Number(x)) : null));
    return rows.length ? { c1, rows, cells, widths: t.hasAttribute("data-or-w") && w.length === cells[0].length ? w : null } : null;
  }
  function parseTsv(t) {
    const rows = [];
    let row = [], cur = "", q = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
      if (ch === '"' && cur === "") { q = true; continue; }
      if (ch === "\t") { row.push(cur); cur = ""; continue; }
      if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; continue; }
      cur += ch;
    }
    row.push(cur); rows.push(row);
    return rows;
  }

  // ---------- grid hooks

  // The block the fill handle is on, as places on the screen; null when there is none.
  G.fillHandle = () => {
    if (G.editing || G.readOnly || G.sel.ranges.length !== (G.sel.n || 1)) return null;
    const list = blockRuns(), g = list[0];
    if (list.some((x) => x.r2 >= FULL_R || x.c2 >= FULL_C)) return null;
    const places = list.flatMap((x) => G.order.places(x.r1, x.r2)).sort((a, b) => a[0] - b[0]);
    if (places.some((p, i) => i && p[0] !== places[i - 1][1] + 1)) return null;
    return { ...g, r1: places[0][0], r2: places.at(-1)[1] };
  };
  G.filteredTables = () => (G.sheet().tables || []).filter((t) => { const x = mine.seen(t); return x.query || Object.keys(x.filters || {}).length; }).map((t) => parseRange(t.range)).filter(Boolean);
  const drawn = [];
  // A guided tour of the sheet that the agent gave in the chat (sheet-tour.js): read when there is one to show, with the
  // charts it can lead to.
  // (toured: the ones that were there when the comments were first read; a later one starts by itself)
  let touring = null, counted = false;
  const toured = new Set(), count = () => { if (!counted && ctx.threads.state?.loaded) { counted = true; for (const m of tours()) toured.add(m); } return counted; };
  const tours = () => ctx.threads.chats().flatMap((t) => t.messages.filter((m) => m.tour).map((m) => m.id));
  X.tour = { on: () => false, last: () => ctx.threads.chats().flatMap((t) => t.messages.filter((m) => m.tour).map((m) => ({ thread: t.id, id: m.id, at: m.at }))).sort((a, b) => String(a.at).localeCompare(b.at)).at(-1), start: (m) => tour((T) => T.start(m.thread, m.id)) };
  const tour = (fn) => (touring ||= whenUsed(Promise.all([import("./sheet-tour.js"), LATE()])).then(
    ([m]) => m.createTour(X, { threads: ctx.threads, chat: ctx.chat, onDraw: (f) => drawn.push(f), chart: (id) => ({ box: () => X.side.chartBox(id), bring: () => X.side.bringChart(id) }), known: toured }),
    (e) => { touring = null; throw e; })).then(fn).catch((e) => toast(e.message, { error: true }));
  G.afterDraw = () => { if (G.editing) placeEditor(); X.side.place(); X.fix.place(); X.trace.place(); X.tryout.place(); X.menus.place(); groups.place(); for (const fn of drawn) fn(); };
  G.onScroll = () => { closeMenu(); errTip(null); };

  // ---------- versions: an older one shown read-only

  // list: the versions, newest first, so it can be compared with the one before, now, or another.
  async function showVersion(v, data, list = []) {
    try { await loadCompare(); } catch (e) { toast(e.message, { error: true }); return; }
    if (G.editing) commitEdit();
    X.tryout.close();
    if (!G.viewing) G.viewing = { liveModel: G.model, liveEngine: G.engine, cache: new Map() };
    G.viewing.v = v;
    G.viewing.data = data;
    G.viewing.list = list;
    G.viewing.against = "";
    G.versionMarks = null;
    G.model = { book: data.book, sheets: data.sheets };
    G.engine = createEngine(G.model);
    if (!G.model.sheets[G.sid]) G.sid = G.model.book.sheets[0].id;
    document.body.classList.add("sx-viewing");
    renderBackBar();
    const bar = stage.querySelector(".sx-version");
    bar.hidden = false;
    const when = new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const who = shown(v.author)?.name || "someone";
    bar.innerHTML = `<span class="sx-vwhat" title="The version of ${esc(when)} by ${esc(who)}">${esc(called(v, () => when))} · ${esc(who)}</span><span class="grow"></span>${changesButton()}${list.length > 1 ? compareSelect(list, v, startWith(list, v), verLabel) : ""}${nameButton(v, A.readOnly)}<button type="button" class="btn sx-putback" title="The selected cells as they are in this version, in today's sheet; the rest stays as it is now">Put these cells back</button><button type="button" class="btn sx-back">Back to current</button><button type="button" class="btn primary sx-restore" title="Restore this version">Restore</button>`;
    bar.querySelector(".vb-cmp select")?.addEventListener("change", (e) => compareWith(e.target.value));
    wireChanges(bar);
    bar.querySelector(".ver-name-it")?.addEventListener("click", async (e) => {
      const b = e.currentTarget;
      if (!await askName(A.id, v)) return;
      b.textContent = v.name ? "Rename" : "Name";
      bar.querySelector(".sx-vwhat").textContent = `${called(v, () => when)} · ${who}`;
      X.side.loadHistory();
    });
    bar.querySelector(".sx-back").addEventListener("click", () => closeVersion());
    bar.querySelector(".sx-putback").addEventListener("click", () => putBack());
    bar.querySelector(".sx-restore").addEventListener("click", async () => {
      if (!(await settled())) { toast("Some of your changes aren't saved yet. Restore once they are.", { error: true }); return; }
      try { await req("POST", `${base}/versions/${enc(v.id)}/restore`, {}); clearUndo(); closeVersion(); await refetch(true); toast("Restored. The sheet before is kept as a version too."); X.side.loadHistory(); } catch (e) { toast(e.message, { error: true }); }
    });
    seeRows({ sort: true });
    grid.layout(); renderTabs(); updateBars(); mine.draw();
    X.side.changed({ cells: new Map(), sheets: new Set(), structure: new Set([G.sid]), book: true });
    compareWith(startWith(list, v));
  }
  const verLabel = (x) => (x.current ? "Now" : called(x, (at) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })));
  // The version shown marked against the one before it (against ""), now, or another: changed cells, rows and columns
  // put in or taken out (sheet-compare.js), said in the bar; a cell's old and new words on hover.
  async function compareWith(against) {
    const V = G.viewing;
    if (!V) return;
    V.against = against;
    const i = V.list.findIndex((x) => x.id === V.v.id);
    const o = against === "now" ? V.list.find((x) => x.current) : against ? V.list.find((x) => x.id === against) : V.list[i + 1];
    const bar = stage.querySelector(".sx-version");
    let other = null;
    try {
      await loadCompare();
      if (o?.current) other = V.liveModel;
      else if (o) other = V.cache.get(o.id) || V.cache.set(o.id, await req("GET", `${base}/versions/${enc(o.id)}`)).get(o.id);
    } catch (e) { toast(e.message, { error: true }); }
    if (G.viewing !== V || V.against !== against) return;
    if (!other) { G.versionMarks = null; V.cmp = null; setChanges(bar, o ? "" : `<p class="vb-said">The first version</p>`); grid.draw(); renderTabs(); return; }
    const vNewer = V.list.indexOf(o) > i;
    const t0 = performance.now();
    const c = compareBooks(vNewer ? other : V.data, vNewer ? V.data : other);
    V.cmp = { older: verLabel(vNewer ? o : V.v), newer: verLabel(vNewer ? V.v : o), side: vNewer ? "newer" : "older", other: verLabel(o), tabs: new Map(c.tabs.map((t) => [t.sid, t])) };
    G.versionMarks = new Map(c.tabs.filter((t) => t.rows).map((t) => [t.sid, marksFor(t, V.cmp.side)]));
    V.ms = performance.now() - t0;
    const text = `${c.said[0].toUpperCase()}${c.said.slice(1)}, from ${V.cmp.older} to ${V.cmp.newer}`;
    setChanges(bar, `${legend([["chg", "changed"], ["add", "put in"], ["del", "taken out"]])}<p class="vb-said">${esc(text)}</p>`);
    say(text);
    grid.draw(); renderTabs();
  }
  // What a mark means, under the pointer: a cell's words in both versions, a line only one has, lines only the other has.
  function versionTip(h) {
    const VM = G.versionMarks?.get(G.sid), C = G.viewing?.cmp;
    if (!VM || !C) return null;
    const n = (k, one, more) => (k === 1 ? `1 ${one}` : `${k} ${more}`);
    if (h.area === "cell") {
      const d = VM.cells.get(addr(h.r, h.c));
      if (d) return cellText(d.was) === cellText(d.now) ? [`Only its look changed, from ${C.older} to ${C.newer}`] : [`${C.older}: ${cellText(d.was)}`, `${C.newer}: ${cellText(d.now)}`];
      const k = VM.rows.get(h.r) || VM.cols.get(h.c);
      if (k) return [`${VM.rows.get(h.r) ? "This row" : "This column"} isn't in ${k === "new" ? C.older : C.newer}`];
    }
    if (h.area === "rowhead") {
      const k = VM.rows.get(h.r), g = VM.gapRows.get(h.r);
      if (k) return [`This row isn't in ${k === "new" ? C.older : C.newer}`];
      if (g) return [`${n(g.n, "row", "rows")} above this one ${g.n === 1 ? "is" : "are"} only in ${C.other}`];
    }
    if (h.area === "colhead") {
      const k = VM.cols.get(h.c), g = VM.gapCols.get(h.c);
      if (k) return [`This column isn't in ${k === "new" ? C.older : C.newer}`];
      if (g) return [`${n(g.n, "column", "columns")} left of this one ${g.n === 1 ? "is" : "are"} only in ${C.other}`];
    }
    return null;
  }
  function closeVersion() {
    if (!G.viewing) return;
    G.versionMarks = null;
    G.model = G.viewing.liveModel;
    G.engine = G.viewing.liveEngine;
    G.viewing = null;
    G.engine.rebuild();
    document.body.classList.remove("sx-viewing");
    const vbar = stage.querySelector(".sx-version");
    if (vbar.contains(document.activeElement)) focusSink();
    vbar.hidden = true;
    if (!G.model.sheets[G.sid]) G.sid = G.model.book.sheets[0].id;
    seeRows({ sort: true });
    grid.layout(); renderTabs(); updateBars(); mine.draw();
    X.side.changed({ cells: new Map(), sheets: new Set(), structure: new Set([G.sid]), book: true });
    X.side.versionClosed?.();
    renderBackBar();
  }
  // In an older version: the selected cells as they are in it put in today's sheet (values, formulas, formats), and
  // nothing else, in one step that one Undo takes back. Rows whose name is another now (rows put in or taken out since)
  // are said first: the cells go to the same places.
  async function putBack() {
    if (!G.viewing) return;
    const v = G.viewing.v, sid = G.sid, old = G.model.sheets[sid], live = G.viewing.liveModel.sheets[sid];
    if (!live) { toast("This tab isn't in the sheet any more. Restore the whole version to get it back.", { error: true }); return; }
    const cells = {}, rows = new Set(), cols = new Set();
    let n = 0;
    // rows a filter hides stay as they are now, as Delete leaves them; how many is said
    const hidden = new Set();
    for (const x of G.sel.ranges.map(X.clip)) { const shown = new Set(shownRuns(x).flatMap((g) => Array.from({ length: g.r2 - g.r1 + 1 }, (_, i) => g.r1 + i))); for (let r = x.r1; r <= x.r2; r++) if (!shown.has(r)) hidden.add(r); }
    for (const g of G.sel.ranges.flatMap((x) => shownRuns(X.clip(x)))) {
      if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 50000) { toast("That's too many cells to put back at once. Select fewer, or restore the whole version.", { error: true }); return; }
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
        const a = addr(r, c), was = old.cells[a] || null;
        rows.add(r); cols.add(c);
        if (JSON.stringify(was) !== JSON.stringify(live.cells[a] || null)) { cells[a] = was; n++; }
      }
    }
    const when = new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const left = hidden.size ? ` ${hidden.size === 1 ? "1 row" : `${hidden.size} rows`} a filter hides ${hidden.size === 1 ? "was" : "were"} left as ${hidden.size === 1 ? "it is" : "they are"}.` : "";
    if (!n) { toast(`These cells are the same now as in the version of ${when}.${left}`); return; }
    // the row's name: its first cell of words outside the selection, there and now
    const name = (S, r) => { for (let c = 0; c < 200; c++) { if (cols.has(c)) continue; const x = S.cells[addr(r, c)]; if (x && !x.f && typeof x.v === "string" && x.v.trim()) return { c, v: x.v }; } return null; };
    const moved = [...rows].sort((a, b) => a - b).filter((r) => { const was = name(old, r); return was && live.cells[addr(r, was.c)]?.v !== was.v; });
    if (moved.length) {
      const r = moved[0], was = name(old, r), now = live.cells[addr(r, was.c)]?.v;
      const ok = await confirmDialog({ title: "Put these cells back?", body: `Row ${r + 1} was “${was.v}” in this version and is ${now != null && now !== "" ? `“${now}”` : "empty"} now${moved.length > 1 ? `, and ${moved.length - 1} more ${moved.length > 2 ? "rows are" : "row is"} another one too` : ""}: rows may have been put in or taken out since. The cells go back to the same places, ${colName(Math.min(...cols))}${r + 1} and on.`, confirm: "Put them back" });
      if (!ok || !G.viewing) return;
    }
    closeVersion();
    setSel(Math.min(...rows), Math.min(...cols));
    if (apply([{ op: "cells.put", sheet: sid, cells }])) undoToast(`Put back ${n === 1 ? "1 cell" : `${n} cells`} as ${n === 1 ? "it was" : "they were"} on ${when}.${left}`);
  }
  X.showVersion = showVersion;
  X.closeVersion = closeVersion;
  // Another model in the sheet's place for a while, read-only, while the sheet itself takes in what others write
  // (sheet-try.js). closeVersion brings the sheet back.
  X.swapIn = (model, how = {}) => {
    if (G.editing) commitEdit();
    G.viewing = { liveModel: G.model, liveEngine: G.engine, cache: new Map(), moves: [], ...how };      // moves: what others moved in the sheet since
    G.versionMarks = null;
    G.model = model;
    G.engine = createEngine(model);
    document.body.classList.add("sx-viewing");
    renderBackBar();
    seeRows({ sort: true });
    grid.layout(); renderTabs(); updateBars(); mine.draw();
    X.side.changed({ cells: new Map(), sheets: new Set(), structure: new Set([G.sid]), book: true });
  };
  X.swapBack = closeVersion;
  X.putBack = putBack;

  // ---------- an Excel file of this sheet, come back changed (lib/sheets.mjs cameBack)

  // While one waits, a button in the bar over the sheet (whose changes: it doesn't move the sheet), and a line with
  // Look at it when it comes in while the page is open. Looked at, it shows as a version does, their changes marked
  // against the sheet as it went out; Take these cells, Take all (one Undo each), Leave it. Nothing in the sheet changes
  // until he takes something.
  let backs = [];
  right.insertAdjacentHTML("afterbegin", `<button type="button" class="btn sx-back-chip" hidden></button>`);
  const chip = right.querySelector(".sx-back-chip");
  chip.addEventListener("click", () => backs[0] && showBack(backs[0].id));
  const whose = (b) => (b?.by ? `${b.by}’s` : "An");
  const saidOf = (b) => (b?.said ? `${b.said[0].toUpperCase()}${b.said.slice(1)}` : "");
  let backsAt = A.updatedAt ?? null, readFor = backsAt;      // readFor: the render's time the sheet here was read for
  const toldBack = new Set();     // said once, whether its event or the drop's answer comes first
  async function loadBacks(evt = null) {
    if (G.readOnly) return;
    const had = new Set(backs.map((x) => x.id));
    try { backs = await req("GET", `${base}/back`); } catch { backs = []; }
    renderBackBar();
    // evt.news: read again on the hosted site (no event): one that wasn't there before is said as its event would be
    const b = evt?.news ? backs.find((x) => !had.has(x.id)) : evt?.back && backs.find((x) => x.id === evt.back);
    if (b && !G.viewing && !toldBack.has(b.id)) toldBack.add(b.id), toast(`${whose(b)} Excel file came back: ${saidOf(b).replace(/^./, (c) => c.toLowerCase())}`, { action: { label: "Look", onClick: () => showBack(b.id) } });
  }
  function renderBackBar() {
    const b = backs[0];
    chip.hidden = !b || !!G.viewing;
    if (!b) return;
    const says = `${b.by ? `${b.by}’s` : "Excel file’s"} changes${backs.length > 1 ? ` (${backs.length})` : ""}`;
    chip.innerHTML = `${icon("sheet", 16)}<span>${esc(says)}</span>`;      // a phone shows the mark alone: the title and ··· need the room
    chip.setAttribute("aria-label", says);
    chip.title = `${whose(b)} Excel file came back: ${saidOf(b)}`;
  }
  async function showBack(bid) {
    let d;
    try { [d] = await Promise.all([req("GET", `${base}/back/${enc(bid)}`), loadCompare()]); } catch (e) { toast(e.message, { error: true }); loadBacks(); return; }
    if (G.editing) commitEdit();
    X.tryout.close();
    if (!G.viewing) G.viewing = { liveModel: G.model, liveEngine: G.engine, cache: new Map() };
    const V = G.viewing;
    V.v = { id: bid, at: d.at }; V.list = []; V.against = "";
    V.data = { book: d.book, sheets: d.sheets };
    // against what was written in the file; where the sheet as it went out isn't kept any more, nothing is called theirs
    V.back = { id: bid, by: d.by, base: d.base, cmp: compareValues(d.base ? writtenIn(d.base, d.out) : V.data, V.data) };
    const all = takeOps(V.back.cmp, V.data, V.liveModel, undefined, d.base), asks = all.apart.length;
    G.model = { book: d.book, sheets: d.sheets };
    G.engine = createEngine(G.model);
    if (!G.model.sheets[G.sid] || !V.back.cmp.tabs.some((t) => t.sid === G.sid && tabChanged(t))) G.sid = V.back.cmp.tabs.find(tabChanged)?.sid || G.model.book.sheets[0].id;
    document.body.classList.add("sx-viewing");
    renderBackBar();
    const who = whose(d).replace(/^An$/, "Their"), file = `${who} file`;
    V.cmp = { older: "As it went out", newer: file, side: "newer", other: "As it went out", tabs: new Map(V.back.cmp.tabs.map((t) => [t.sid, t])) };
    G.versionMarks = new Map(V.back.cmp.tabs.filter((t) => t.rows).map((t) => [t.sid, marksFor(t, "newer")]));
    const bar = stage.querySelector(".sx-version");
    bar.hidden = false;
    const said = d.base ? `${V.back.cmp.said[0].toUpperCase()}${V.back.cmp.said.slice(1)}, from the sheet as it went out` : "The sheet as it went out isn’t kept any more, so what they changed can’t be told apart";
    bar.innerHTML = `<span class="sx-vwhat" title="${esc(d.file || "")}">${esc(who)} Excel file · ${esc(relTime(d.at))}</span><span class="grow"></span>${changesButton()}<button type="button" class="btn sx-take-these" title="The selected cells as they are in this file, in today's sheet">Take these cells</button><button type="button" class="btn sx-take-all">Take all</button><button type="button" class="btn sx-back-leave">Leave it</button><button type="button" class="btn sx-back">Back to current</button>`;
    wireChanges(bar);
    setChanges(bar, `${d.base ? legend([["chg", "changed"], ["add", "put in"], ["del", "taken out"]]) : ""}<p class="vb-said">${esc(said)}</p>${asks ? `<p class="vb-said"><b>Not certain where ${asks === 1 ? "this goes" : "these go"}</b>, so Take all leaves ${asks === 1 ? "it" : "them"} out. Copy what you want and paste it where it belongs:</p><ul class="vb-asks">${all.apart.slice(0, 40).map((x) => `<li>${esc(apartLine(x))}</li>`).join("")}${asks > 40 ? `<li>and ${asks - 40} more</li>` : ""}</ul>` : ""}${all.kept.length ? `<p class="vb-said">${all.kept.slice(0, 12).map((x) => esc(x)).join("<br>")}</p>` : ""}`);
    if (asks) bar.querySelector(".vb-chg-btn").textContent = `Changes, ${asks} to decide`;
    if (!d.base) for (const x of [".sx-take-these", ".sx-take-all"]) bar.querySelector(x).hidden = true;
    bar.querySelector(".sx-back").addEventListener("click", () => { closeVersion(); renderBackBar(); });
    bar.querySelector(".sx-take-these").addEventListener("click", () => takeBack(false));
    bar.querySelector(".sx-take-all").addEventListener("click", () => takeBack(true));
    bar.querySelector(".sx-back-leave").addEventListener("click", () => leaveBack(bid));
    say(said);
    if (document.activeElement === document.body) focusSink();      // the button pressed for it has gone
    seeRows({ sort: true });
    grid.layout(); renderTabs(); updateBars(); mine.draw();
    X.side.changed({ cells: new Map(), sheets: new Set(), structure: new Set([G.sid]), book: true });
  }
  async function takeBack(all) {
    const V = G.viewing;
    if (!V?.back) return;
    const ranges = G.sel.ranges.map(X.clip), sid = G.sid;
    const pick = all ? () => true : (s, r, c) => s === sid && r != null && ranges.some((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
    const r = takeOps(V.back.cmp, V.data, V.liveModel, pick, V.back.base);
    if (!r.ops.length) {
      toast(r.apart.length ? `Not certain where ${r.apart.length === 1 ? "this goes" : "these go"} in the sheet: see Changes` : r.there ? "What they changed is in the sheet already" : all ? "Nothing in this file differs from the sheet as it went out" : "None of these cells were changed in the file. Select cells marked as changed, or Take all.");
      return;
    }
    if (r.clash.length) {
      const ok = await confirmDialog({ title: "Take theirs over yours?", body: `${r.clash.slice(0, 3).join(", ")}${r.clash.length > 3 ? ` and ${r.clash.length - 3} more` : ""} changed here too since the file went out. Theirs goes over ${r.clash.length === 1 ? "it" : "them"}.`, confirm: "Take theirs" });
      if (!ok || G.viewing !== V) return;
    }
    const { id: bid, by, cmp, base: went } = V.back;
    closeVersion();
    const n = (k, one, more) => (k === 1 ? `1 ${one}` : `${k} ${more}`);
    const what = [r.cells && n(r.cells, "cell", "cells"), r.lines && n(r.lines, "row or column", "rows and columns"), r.tabs && n(r.tabs, "tab", "tabs")].filter(Boolean).join(", ");
    if (!apply(r.ops)) { renderBackBar(); return; }
    undoToast(`Took ${what} from ${by ? `${by}’s` : "their"} file.${all && r.apart.length ? ` ${r.apart.length === 1 ? "1 change waits" : `${r.apart.length} changes wait`} for you to decide.` : ""}`);
    // all of it in, at once or bit by bit: the file is done with (Undo takes the cells back; the file can be brought in
    // again). What isn't certain where it goes keeps it waiting.
    const left = takeOps(cmp, V.data, G.model, undefined, went);
    if (!left.ops.length && !left.apart.length) { try { await req("DELETE", `${base}/back/${enc(bid)}`); } catch {} await loadBacks(); } else renderBackBar();
  }
  async function leaveBack(bid) {
    const b = backs.find((x) => x.id === bid) || G.viewing?.back;
    try { await req("DELETE", `${base}/back/${enc(bid)}`); } catch (e) { toast(e.message, { error: true }); }
    if (G.viewing?.back?.id === bid) closeVersion();
    await loadBacks();
    toast(`Left ${b?.by ? `${b.by}’s` : "their"} file. Nothing in the sheet changed.`);
  }
  loadBacks();

  // ---------- the top bar's +, and the title menu

  $("#sx-new-btn").addEventListener("click", (e) => X.menus.newMenu(e.currentTarget));
  $("#sx-comments").addEventListener("click", () => X.side.openPanel());

  // volatile formulas (TODAY, NOW) once a minute
  setInterval(() => { if (!G.viewing && G.engine.formulaCount()) { G.engine.tick(); grid.schedule(); } }, 60000);
  // A cell still open when the page goes is saved as it stands; one that can't be (a formula half typed, a protected
  // cell) asks first.
  const typed = () => { const E = G.editing; return !!E && edText.value !== E.orig; };
  const savable = () => { const E = G.editing, t = closeBrackets(edText.value); if (E.gone || isProtected(E.r, E.c, E.sid)) return false; if (t.startsWith("=") && t.length > 1) try { parse(asTyped(E)); } catch { return false; } return true; };
  bindSaveQueue(Q, {
    before() { if (typed() && savable()) commitEdit(); },
    draft() { if (!typed() || !savable()) return null; const E = G.editing; return [{ op: "cells.set", sheet: E.sid, at: addr(E.r, E.c), values: [[percentIn(edText.value, E.sid, E.r, E.c) || asTyped(E)]] }]; },
  });
  addEventListener("beforeunload", (e) => { if (typed() && !savable()) e.preventDefault(); });

  // ⌘P: the tab in the browser's own print dialog (viewer/sheet-side.js)
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === "p" || e.key === "P") && !G.editing) { e.preventDefault(); X.side.printTab(); }
  });
  // A file let go here before its part is in: kept from the browser, which would open it in place of the page.
  const drop = (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    if (e.type === "drop") X.side.dropped([...e.dataTransfer.files]);
  };
  for (const t of ["dragover", "drop"]) document.addEventListener(t, drop);

  renderTabs();
  updateBars();
  mine.draw();
  MENUS.when((m) => {
    if (X.ownMenus) return;
    X.ownMenus = m.createMenus(X);
    X.menus = { ...X.ownMenus, cellMenu: X.menus.cellMenu, tableMenu: X.menus.tableMenu };
  });
  LATE.when((m) => {
    for (const t of ["dragover", "drop"]) document.removeEventListener(t, drop);
    m.createParts(X, { redraw: redrawAll });
    updateBars();
    grid.schedule();
    if (G.editing) suggest();
  });
  // (asked for again once the page is quiet: viewer/later.js). A tab with charts is read with them: they don't wait.
  const menus = MENUS();
  (G.sheet()?.charts?.length ? LATE() : menus.then(() => LATE())).catch(() => {});
  menus.catch(() => {});
  // a cell linked from a dashboard by what it shows (#sheet=…&look=85 cash): the first one on the tab, read down the columns
  const look = h0.get("look");
  if (look != null && look !== "") {
    const { rows, cols } = G.engine.bounds(G.sid), want = look.trim(), n = Number(want);
    find: for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const v = G.engine.value(G.sid, r, c);
      if (v == null || v === "") continue;
      if ((typeof v === "string" && v.trim() === want) || (typeof v === "number" && want !== "" && !Number.isNaN(n) && Math.abs(v - n) < 1e-9)) { setSel(r, c); grid.reveal(r, c); break find; }
    }
  }
  // a comment linked from elsewhere, or a tour of this sheet
  const linked = () => /^#(comment|tour)-?=?(.+)$/.exec(location.hash), cm = linked();
  // the cells a number on a dashboard comes from (#cells=s1!E2:E13,E20&value=…, viewer/dash-cells.js): lit up
  const lit = () => { const h = new URLSearchParams(location.hash.slice(1)); if (!h.get("cells")) return false; tour((T) => T.cells(h.get("cells"), { value: (h.get("value") || "").slice(0, 40), of: (h.get("of") || "").slice(0, 80), more: Number(h.get("more")) || 0 })); return true; };
  // (a tour's link opened where the sheet is open already)
  addEventListener("hashchange", () => { const to = linked(); if (to?.[1] === "tour") tour((T) => T.start(decodeURIComponent(to[2]))); else lit(); });
  lit();
  ctx.threads.load().then(() => {
    LATE.when(() => { X.side.threadsLoaded(); if (cm?.[1] === "comment") X.side.openThread(cm[2]); });
    count();
    ctx.threads.subscribe(() => { if (count() && (touring || tours().some((m) => !toured.has(m)))) tour((T) => T.news()); });
    if (cm?.[1] === "tour") tour((T) => T.start(decodeURIComponent(cm[2])));
  });
  // The grid has the keys, unless a field was pressed while a long sheet was still read and drawn: what is typed next is
  // meant for that one (it would go into A1).
  const pressedField = document.activeElement?.matches?.("input, textarea, [contenteditable=true]") && document.activeElement !== sink ? document.activeElement : null;
  if (!pressedField) { if (!A.readOnly) focusSink(); }
  else if (pressedField === nameEl ? nameEl.value === addr(G.sel.r, G.sel.c) : pressedField === inputEl) { pressedField.blur(); pressedField.focus(); }      // (as if pressed now)
  // What an earlier visit left may have gone in while the sheet was read and drawn.
  SY.ready = true;
  if (SY.stale && !Q.size) refetch();
  // Waits until what was typed is saved, 5 s at most.

  // What he has selected, in words for his agent ("add vat here"): the ranges on this tab, the cut-off whole columns and
  // rows as far as the data goes. Nothing while only the first cell is, as the sheet opens.
  let selMoved = false;
  function selectedWords() {
    if (G.viewing) return [];
    const list = G.sel.ranges.map((g) => X.clip(g));
    if (!selMoved && list.length === 1 && !list[0].r1 && !list[0].c1 && !list[0].r2 && !list[0].c2) return [];
    selMoved = true;
    return list.slice(-5).map((g) => `the cells ${rangeText(g)} on “${sheetName()}” (${G.sid})`);
  }

  return {
    onChange,
    // resolves once the charts are drawn too, however often their part has to be asked for
    drawn: async () => { while (!LATE.now()) { try { await LATE(); } catch { await new Promise((r) => setTimeout(r, 1000)); } } },
    // the design system it is on, or none: its colours, font and charts (lib/ds.mjs sheetLook)
    systemChanged: (look) => G.system.set(look),
    selectedWords,
    tour: (thread, message) => tour((T) => T.start(thread, message)),
    // an Excel file of it came back, or one was taken or left (lib/http.mjs)
    onBack: (evt) => loadBacks(evt),
    onVersions: () => X.side.loadHistory(),
    refresh: () => refetch(true),
    // The hosted site comes by every few seconds (viewer/artifact.js). Once the render's time moved: the cells changed
    // since (the whole tabs when that can't be told), and what came back beside it (an Excel file brought in on Your
    // renders, or by an agent: no event says so there). A sheet nobody changed isn't read: 40,000 rows were sent again
    // every five seconds.
    refreshIfChanged: (at) => {
      if (at != null && at === readFor && !SY.stale) return SY.reading;
      if (at != null && at !== backsAt) { backsAt = at; loadBacks({ news: true }); }
      SY.stale = both(SY.stale, at == null ? { all: true } : { sheets: (G.viewing?.liveModel || G.model).book.sheets.map((s) => s.id), seq: 0, every: true });
      return refetch().then(() => { if (!SY.stale) readFor = at; });
    },
    history: { get canUndo() { return U.undo.length > 0; }, get canRedo() { return U.redo.length > 0; }, undo, redo },
    closePanels() { X.side.closePanel(); },
    renamed: () => {},
    findIn: (q, opts) => LATE().then(() => X.side.findIn(q, opts)), replaceIn: (...a) => LATE().then(() => X.side.replaceIn(...a)), findAfter: (...a) => X.side.findAfter(...a),
    findOpened: () => { const on = { ranges: selRanges().map(X.clip), sid: G.sid }; LATE.when(() => X.side.findOpened(on)); },
    // the find bar closed (Escape, its ×): the keys go to the grid again, so Cmd+Z takes back a Replace all at once
    refocus: () => X.focusSink(),
    exportItems: () => LATE().then(() => X.side.exportItems()),
    moreMenu: (anchor, H) => X.menus.titleMenu(anchor, H),
    // What agent-live.js outlines an agent's cells with.
    agentView: {
      over: grid.over, onDraw: (fn) => drawn.push(fn), box: grid.boxOf, reveal: grid.reveal,
      sid: () => (G.viewing ? null : G.sid), has: (sid) => !!G.model.sheets[sid], open: (sid) => switchSheet(sid),
      range: (t) => { try { return parseRange(t); } catch { return null; } },
      tab: (sid) => document.querySelector(`.sx-tab[data-sid="${CSS.escape(sid)}"]`),
      settled,
    },
  };
}
