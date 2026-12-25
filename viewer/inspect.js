// OpenRender inside a board: double-click a board to select the element under the pointer, change it, and the
// change shows at once and is written into the board's .dc.html, every other byte of the file kept.
//
// The board runs in a sandboxed frame, so the page asks the board shim (dc-shim.js) by message for the element at
// a point, the tree of elements and an element's styles, and sends it each change to show. The file is read and
// changed as text (board-source.js) and written with a board.html op carrying the hash of the text it was made
// from: when an agent wrote the board meanwhile, the server refuses it, and the change is made again on the new
// text. Undo (⌘Z) puts back what the element had, on the file as it is then.
//
// Paths: a live board's elements are named by their path in the frame ("run"), the file's by their path in the
// file ("src"). They are the same unless a script made elements; those have no src and can't be changed by hand.

import { barTop as placeBar } from "./bar-place.js";
import { icon, esc, toast, placeUnder, barLeft, barRoom, onPanels } from "./ui.js";
import * as B from "./board-source.js";
import { htmlHref } from "./links.js";
import { touchKeyboard } from "./pinch.js";
import { later } from "./later.js";
import * as E from "./board-edits.js";
import { initInspectMore } from "./inspect-more.js";
import { answerFrom, textFrom, isLater, keepTrying } from "./save-wait.js";
import { insideWords, elementAt as elementIn, elementBoxAt as elementBoxIn } from "./comment-area.js";
import { firstLevel, placeOf, kidsOf, inRows } from "./walk.js";
import { swatchesHtml, systemColour, colourCss, systemUsed, styleOn, stylePatch, styleWins, styleValues } from "./system-use.js";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const K = (s) => (IS_MAC ? s : s.replace(/⇧/g, "Shift+").replace(/⌥/g, "Alt+").replace(/⌘/g, "Ctrl+"));
export const TEXT_STYLES = [["Heading 1", 32, 700], ["Heading 2", 24, 700], ["Heading 3", 20, 600], ["Body", 16, 400], ["Small", 13, 400]];
export const SWATCHES = ["#111827", "#1b2a4a", "#475569", "#94a3b8", "#e2e8f0", "#ffffff", "#2f6bff", "#7b61ff", "#d6409f", "#e5484d", "#f76b15", "#f5b800", "#30a46c", "#0d9488"];
const TEXT = later("./inspect-text.js");
const TEXT_ROLES = new Set(["Heading", "Text", "Link", "Button"]);
const pathKey = (p) => (p ? p.join(".") : "");

export function initInspect(D, { readOnly = false } = {}) {
  const overlay = document.querySelector("#overlay");
  const marks = document.createElement("div");
  marks.className = "inspect-marks";
  overlay.append(marks);
  const I = {
    active: false, file: null, run: null, src: null, info: null, node: null,
    editing: false, bar: null, pop: null, busy: 0,
  };
  let more = null;                   // the element menu, tables, moving and sizing (inspect-more.js)
  const models = new Map();          // file -> Promise of {text, root, runTree, nodes, byRun, bySrc}
  const modelNow = new Map();        // file -> the last of those that arrived (for leaving the page: no waiting)
  const listeners = new Set();
  const emit = () => { for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } };

  // ---------- talking to the shim

  let draft = null;
  // What was typed and isn't written yet, element by element: a table's cells typed with Tab wait for each other.
  const unwritten = new Map();       // file and path -> {file, path, text, html}
  const placeKey = (file, path) => `${file}|${pathKey(path)}`;
  // While typing, the outline follows the words: an empty table cell grows a line taller with the first letter.
  let reframeT = null;
  function reframe() {
    if (reframeT) return;
    reframeT = setTimeout(async () => {
      reframeT = null;
      if (!I.active || !I.editing) return;
      const file = I.file, run = I.run;
      const [r] = (await ask(file, "rects", { paths: [run] })) || [];
      if (!r || !I.active || I.file !== file || pathKey(I.run) !== pathKey(run) || !I.info) return;
      I.info = { ...I.info, rect: r };
      draw();
    }, 60);
  }

  let reqN = 0;
  const waits = new Map();
  window.addEventListener("message", (ev) => {
    const m = ev.data;
    if (!m || m.source !== "oa-board") return;
    if (m.type === "reply") { const w = waits.get(m.req); if (w && ev.source === w.win) { waits.delete(m.req); w.done(m.data); } return; }
    if (!B.saidByBoard(ev, m.board, D.frameWindow(m.board), I.editing ? I.file : draft?.file)) return;
    if (m.type === "edited") onEdited(m);
    // F6 in the words: they are kept, and the keyboard goes on to the next area of the page.
    if (m.type === "area") D.fire?.("area", m.back ? -1 : 1);
    // The words of the element being typed in, as they are now: saved at once if the page is left meanwhile.
    if (m.type === "typing" && m.board === I.file) { draft = { file: m.board, path: m.path, text: String(m.text) }; unwritten.set(placeKey(m.board, m.path), draft); reframe(); }
    // A shortcut pressed while typing in the board (bold, a list, bigger text...).
    if (m.type === "key" && I.editing && m.board === I.file) more?.typingKey(m);
  });
  function ask(file, type, data = {}, ms = 4000) {
    const win = D.frameWindow(file);
    if (!win) return Promise.resolve(null);
    const req = ++reqN;
    return new Promise((resolve) => {
      const t = setTimeout(() => { waits.delete(req); resolve(null); }, ms);
      waits.set(req, { win, done: (v) => { clearTimeout(t); resolve(v); } });
      try { win.postMessage({ source: "oa-host", type, req, ...data }, "*"); } catch { clearTimeout(t); resolve(null); }
    });
  }

  // A frame for the board, loaded and drawn.
  const readyWaits = new Map();       // file -> [resolve]
  const loads = new Map();            // file -> how often its frame loaded
  let boxesRead = null;               // the elements' boxes of a board, read for elementBoxAt: { file, loads, t, list }
  D.on("frame", (file) => {
    loads.set(file, (loads.get(file) || 0) + 1);
    models.delete(file);
    modelNow.delete(file);
    // The board loaded again (someone else's change, a new theme): words kept from before it are not this file's.
    if (draft?.file === file) draft = null;
    for (const [k, d] of unwritten) if (d.file === file) unwritten.delete(k);
    for (const r of readyWaits.get(file) || []) r(true);
    readyWaits.delete(file);
    // After a change that reloaded the board: the element it says to select, else the same one again.
    if (I.after?.file === file) { const a = I.after; I.after = null; selectBySrc(file, a.src, a); }
    else if (I.active && I.file === file && !I.editing) reselect();
    pushTweaks(file);
  });
  onPanels(() => { if (I.bar) draw(); });
  D.on("boardfile", (file) => { if (!D.frameWindow(file)) models.delete(file); emit(); });
  function frameReady(file, ms = 10000) {
    D.pinFrame(file, true);
    if (D.frameReady(file)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const list = readyWaits.get(file) || [];
      list.push(resolve);
      readyWaits.set(file, list);
      setTimeout(() => resolve(D.frameReady(file)), ms);
    });
  }

  // ---------- the board as layers: the file's elements, matched with the live board's

  async function fetchText(file, how) {
    if (D.boardText) return D.boardText(file, how);   // a deck's: words the server doesn't have yet are in it (slides.js)
    return textFrom(D.boardUrl(file), "Couldn't read the artboard just now", { limit: 8000 });
  }

  // Once the file can be read again, or is known not to be there.
  function readable(file) {
    let broken = 0;
    return keepTrying(() => fetchText(file).then(() => null, (e) => (isLater(e.status, e.message, broken++) ? { later: e.status ? e.message : null } : null)));
  }

  function model(file) {
    if (!models.has(file)) {
      const p = buildModel(file).then((m) => { modelNow.set(file, m); return m; }).catch((e) => { models.delete(file); throw e; });
      models.set(file, p);
    }
    return models.get(file);
  }

  async function buildModel(file) {
    const [text, runTree] = await Promise.all([fetchText(file), D.frameReady(file) ? ask(file, "tree", {}, 6000) : null]);
    const root = B.parse(text);
    const body = B.bodyOf(root);
    const byRun = new Map(), bySrc = new Map();
    // same: every live element is the file's element at the same path (no script made or moved any), so a change
    // to the tree can be shown on the live board as the file gets it.
    let same = true;
    // Layers from the live board when there is one (that is what shows), each matched with the file's element.
    const make = (r, s, run, src) => {
      if (!s || !src || pathKey(src) !== pathKey(run)) same = false;
      const decls = s ? B.styleOf(s) : [];
      const lay = s ? B.layoutOf(decls) : {};
      const kids = [];
      const node = {
        file, run, src, tag: r ? r.t : s.tag, made: !s,
        locked: r ? !!r.a?.locked : s ? B.attrOf(s, "data-oa-locked") != null : false,
        words: r ? r.x : B.nameWords(s, text).slice(0, 48),
        display: r ? r.d : lay.display, dir: r ? r.f : lay.dir, kids,
      };
      const rk = r ? r.k : null, sk = s ? B.kids(s) : [];
      if (rk) {
        let j = 0;
        rk.forEach((c, i) => {
          let k = -1;
          for (let q = j; q < Math.min(sk.length, j + 4); q++) if (sk[q].tag === c.t) { k = q; break; }
          const sNode = k >= 0 && !node.made ? sk[k] : null;
          if (k >= 0) j = k + 1;
          kids.push(make(c, sNode, run.concat(i), sNode ? src.concat(k) : null));
        });
      } else if (s && s.tag !== "svg") sk.forEach((c, i) => kids.push(make(null, c, run.concat(i), src.concat(i))));
      node.role = B.roleOf({ tag: node.tag, display: node.display, dir: node.dir, kids: kids.length, text: !!node.words, attrs: r ? r.a : { type: s ? B.attrOf(s, "type") : null, role: s ? B.attrOf(s, "role") : null, "data-oa-placeholder": s ? B.attrOf(s, "data-oa-placeholder") : null, "data-oa-image": s ? B.attrOf(s, "data-oa-image") : null, "data-oa-shape": s ? B.attrOf(s, "data-oa-shape") : null } });
      node.name = B.layerName(node.role, node.words);
      byRun.set(pathKey(run), node);
      if (src) bySrc.set(pathKey(src), node);
      return node;
    };
    const nodes = [];
    if (runTree) {
      const sk = B.kids(body);
      let j = 0;
      runTree.forEach((c, i) => {
        let k = -1;
        for (let q = j; q < Math.min(sk.length, j + 4); q++) if (sk[q].tag === c.t) { k = q; break; }
        if (k >= 0) j = k + 1;
        nodes.push(make(c, k >= 0 ? sk[k] : null, [i], k >= 0 ? [k] : null));
      });
    } else B.kids(body).forEach((c, i) => nodes.push(make(null, c, [i], [i])));
    if (runTree && runTree.length !== B.kids(body).length) same = false;
    return { file, text, root, nodes, byRun, bySrc, live: !!runTree, same: !!runTree && same };
  }

  // After words changed: the elements around them are named by them too.
  async function renamed(file, runs) {
    const m = await models.get(file)?.catch(() => null), keys = new Map();
    for (const run of runs) for (let i = 1; i <= run.length; i++) keys.set(pathKey(run.slice(0, i)), run.slice(0, i));
    const said = m?.live ? await ask(file, "words", { paths: [...keys.values()] }) : null;
    if (!Array.isArray(said)) return;
    [...keys.keys()].forEach((k, i) => {
      const n = m.byRun.get(k);
      if (!n || typeof said[i] !== "string") return;
      n.words = said[i];
      n.name = B.layerName(n.role, n.words);
    });
    emit();
  }

  // The layers people see: the wrapper of the screen (x-dc) left out, its elements in its place.
  const shown = (nodes) => nodes.flatMap((n) => (n.tag === "x-dc" ? shown(n.kids) : [n]));

  async function layers(file) {
    try { return shown((await model(file)).nodes); } catch { return []; }
  }

  // ---------- selecting

  async function enter(file, w) {
    const b = D.canvas.boards[file];
    if (!b) return;
    if (!(await frameReady(file))) { toast("That didn't load. Try again in a moment."); return; }
    const run = await ask(file, "hit", { x: w.x - b.x, y: w.y - b.y });
    if (!run) { if (!I.active) select(file, null); return; }
    if (I.active && I.file === file && pathKey(run) === pathKey(I.run) && I.node && textual()) { editText(); return; }
    await select(file, run);
    // A table cell, empty or not, opens for typing at once, as a new table's first cell does.
    if (I.active && I.file === file && pathKey(I.run) === pathKey(run) && isCellTag(I.info?.tag)) editText();
  }
  const isCellTag = (t) => t === "td" || t === "th";

  // A click inside the board that is open: another of its elements.
  function click(file, w) {
    if (!I.active || file !== I.file || I.editing) return false;
    const b = D.canvas.boards[file];
    ask(file, "hit", { x: w.x - b.x, y: w.y - b.y }).then((run) => { if (run && I.active && I.file === file) select(file, run); });
    return true;
  }

  // Select an element by its live path (null: the board's first element).
  async function select(file, run) {
    // Typing from a phone's keyboard (pinch.js) in another element: that typing ends first. The frame never had the
    // focus, so no blur in it ends it.
    if (I.editing && touchKeyboard.holding()) {
      ask(I.file, "stop-edit", { keep: true });
      I.editing = false;
      D.item(I.file)?.el.classList.remove("inspect-editing", "inspect-softkeys");
      touchKeyboard.drop();
    }
    if (!(await frameReady(file))) { toast("That didn't load. Try again in a moment."); return; }
    let m;
    try { m = await model(file); } catch (e) { toast(e.message, { error: true }); return; }
    if (!run) { const first = shown(m.nodes)[0]; if (!first) return; run = first.run; }
    if (!m.live && D.frameReady(file)) { models.delete(file); m = await model(file); }
    const info = await ask(file, "info", { path: run });
    if (!info) { exit(); return; }
    closePop();
    I.active = true;
    I.file = file;
    I.run = run;
    I.also = [];
    I.node = m.byRun.get(pathKey(run)) || null;
    I.src = I.node?.src || null;
    I.srcStyle = srcStyleOf(m.root, I.src);
    I.info = info;
    D.hooks.insideChanged?.();
    more?.selected();
    draw();
    emit();
    level().catch(() => {});      // which of its level it is, for tell()
  }

  // The style attribute as the file has it (the live board's own style reads colours back as rgb()).
  function srcStyleOf(root, src) {
    if (!src || !root) return null;
    const n = B.nodeAt(root, src);
    return n ? B.attrOf(n, "style") || "" : null;
  }

  // After the board reloaded (an agent changed it): the same element of the file, if it is still there.
  async function reselect() {
    const { file, src, run, node: was } = I;
    let m;
    try { m = await model(file); } catch { exit(); return; }
    // The same element: same tag and words where it was, else the nearest one with that tag and those words
    // (an agent may have put elements before it), else what is now where it was.
    const at = src ? m.bySrc.get(pathKey(src)) : m.byRun.get(pathKey(run));
    const same = (n) => n && was && n.tag === was.tag && n.words === was.words;
    let node = same(at) ? at : null;
    if (!node && was) {
      const near = (n) => { const a = n.run, b = was.run; let d = Math.abs(a.length - b.length) * 100; for (let i = 0; i < Math.min(a.length, b.length); i++) d += Math.abs(a[i] - b[i]); return d; };
      const cands = [...m.byRun.values()].filter(same).sort((a, b) => near(a) - near(b));
      node = cands[0] || null;
    }
    node = node || at;
    if (!node || !I.active || I.file !== file) { if (I.file === file) exit(); return; }
    const info = await ask(file, "info", { path: node.run });
    if (!info) { exit(); return; }
    Object.assign(I, { run: node.run, node, src: node.src, info, srcStyle: srcStyleOf(m.root, node.src) });
    draw();
    emit();
  }

  // Select the file's element at src (after a change to the tree), and type in it when asked.
  async function selectBySrc(file, src, { edit = false } = {}) {
    if (!src) { exit(); return; }
    models.delete(file);
    const m = await model(file).catch(() => null);
    const node = m?.bySrc.get(pathKey(src));
    if (!node) { if (I.file === file) exit(); return; }
    await select(file, node.run);
    // (edit "end": the caret after its words, as a bullet put one level in has it)
    if (edit && I.active && I.file === file) editText(edit === "end" ? { end: true } : undefined, false);
  }

  function exit() {
    touchKeyboard.drop();
    if (!I.active) return;
    if (I.editing) ask(I.file, "stop-edit", { keep: true });
    const file = I.file;
    more?.left();
    Object.assign(I, { active: false, file: null, run: null, src: null, info: null, node: null, editing: false, also: [] });
    D.item(file)?.el.classList.remove("inspect-editing", "inspect-softkeys");
    D.pinFrame(null, false);
    closePop();
    marks.replaceChildren();
    I.bar?.remove();
    I.bar = null;
    emit();
  }

  // Escape: out of typing (the words kept), then a level up, then out to the board itself.
  function escape() {
    if (I.editing) { ask(I.file, "stop-edit", { keep: true }); return; }
    if (closePop()) return;
    levelUp();
  }

  // ---------- its levels, by keyboard (keyboard.js): along one, into an element, out of it

  async function levelUp() {
    if (!I.active) return false;
    const { file, run } = I, m = await model(file).catch(() => null);
    if (!I.active || I.file !== file) return false;
    const at = m && placeOf(m.nodes, run);
    if (at?.parent) await select(file, at.parent.run);
    else { exit(); D.leftBoard?.(file); }
    return true;
  }
  // Elements in reading order: by where they are on the board, which for ones placed freely isn't their order in the file.
  async function inOrder(file, nodes) {
    const rects = nodes.length > 1 ? await ask(file, "rects", { paths: nodes.map((n) => n.run) }) : null;
    const list = nodes.map((node, i) => ({ node, run: node.run, b: rects?.[i] || null }));
    if (!rects) return list;
    // (Not drawn, or of no size: nothing to go to.)
    const seen = list.filter((x) => x.b && (x.b.w || x.b.h));
    return inRows(seen.length ? seen : list.map((x) => ({ ...x, b: x.b || { x: 0, y: 0, w: 0, h: 0 } })), (x) => x.b);
  }
  // The level of what is selected: {items, at}.
  async function level() {
    if (!I.active) return null;
    const { file, run } = I, m = await model(file).catch(() => null), at = m && placeOf(m.nodes, run);
    if (!at) return null;
    const items = await inOrder(file, at.list);
    nth = { run: pathKey(run), file, i: items.findIndex((x) => pathKey(x.run) === pathKey(run)), n: items.length };
    return { items, at: nth.i };
  }
  let nth = null;
  async function enterFirst(file) {
    if (!(await frameReady(file))) { toast("That didn't load. Try again in a moment."); return false; }
    const m = await model(file).catch(() => null);
    const items = m ? await inOrder(file, firstLevel(m.nodes)) : [];
    if (!items.length) return false;
    await select(file, items[0].run);
    return true;
  }
  // Return: into the words of a text, else to the first thing it holds.
  async function into() {
    if (!I.active) return false;
    if (textual()) { editText(); return true; }
    const { file, run } = I, m = await model(file).catch(() => null), at = m && placeOf(m.nodes, run);
    const items = at ? await inOrder(file, kidsOf(at.node)) : [];
    if (!items.length) return false;
    await select(file, items[0].run);
    return true;
  }
  // What a screen reader is told of it. A picture has its alt text, and a button with only an icon its label.
  function spoken() {
    const a = I.info.attrs || {}, words = String(a["aria-label"] || a.alt || "").replace(/\s+/g, " ").trim(), name = describe();
    return !words || name.includes(words) ? name : `${name.replace(/ (<[^<>]*>|"[^]*")$/, "")} "${words}"`;
  }
  function tell() {
    if (!I.active || !I.info) return null;
    const here = nth && nth.file === I.file && nth.run === pathKey(I.run) && nth.i >= 0 ? nth : null;
    const r = I.info.rect, title = D.canvas.boards[I.file]?.title;
    return { key: I.file + "|" + pathKey(I.run), name: spoken(), box: { x: r.x, y: r.y, w: r.w, h: r.h }, nth: here ? `${here.i + 1} of ${here.n}` : "", more: [I.node?.locked ? "locked" : "", I.tableSel ? `the ${I.tableSel.kind || "row"} selected` : ""].filter(Boolean).join(", "), in: title || "" };
  }
  const comment = () => {
    if (!I.active || !D.hooks.commentElement) return false;
    const r = I.info.rect;
    D.hooks.commentElement(I.file, r.x + r.w - 6, r.y + 6, describe());
    return true;
  };

  // ---------- the marks: the outline, its handles, and the bar above

  function screenRect() {
    const b = D.canvas.boards[I.file];
    if (!b || !I.info) return null;
    const r = I.info.rect, z = D.z;
    const p = D.toScreen(b.x + r.x, b.y + r.y);
    return { x: p.x, y: p.y, w: r.w * z, h: r.h * z };
  }

  function draw() {
    marks.replaceChildren();
    if (!I.active || D.pageId == null || D.canvas.boards[I.file] == null) { I.bar?.remove(); I.bar = null; return; }
    const r = screenRect();
    if (!r) return;
    // The others a box drawn over the board picked with it (pickIn): outlined the same, without handles.
    for (const o of I.also || []) {
      const bd = D.canvas.boards[I.file], p = D.toScreen(bd.x + o.rect.x, bd.y + o.rect.y);
      const ob = document.createElement("div");
      ob.className = "in-box also";
      Object.assign(ob.style, { left: p.x + "px", top: p.y + "px", width: o.rect.w * D.z + "px", height: o.rect.h * D.z + "px" });
      marks.append(ob);
    }
    const box = document.createElement("div");
    box.className = "in-box" + (I.node?.made ? " made" : "");
    Object.assign(box.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
    marks.append(box);
    // Corner and side handles size it (inspect-more.js); a locked or read-only element shows the corners only.
    if (!I.editing && !I.dragging) {
      const sizable = !readOnly && !!I.src && !I.node?.locked;
      const spots = [["nw", r.x, r.y], ["ne", r.x + r.w, r.y], ["sw", r.x, r.y + r.h], ["se", r.x + r.w, r.y + r.h]];
      if (sizable && r.w > 24 && r.h > 24) spots.push(["n", r.x + r.w / 2, r.y], ["s", r.x + r.w / 2, r.y + r.h], ["w", r.x, r.y + r.h / 2], ["e", r.x + r.w, r.y + r.h / 2]);
      for (const [which, x, y] of spots) {
        const h = document.createElement("div");
        h.className = "in-handle h-" + which + (sizable ? " live" : "");
        h.style.left = x + "px";
        h.style.top = y + "px";
        if (sizable) h.addEventListener("pointerdown", (e) => more?.resizeDown(e, which));
        marks.append(h);
      }
    }
    more?.draw(r);
    buildBar(r);
  }

  D.on("view", () => { if (I.active) draw(); });
  D.on("render", () => {
    if (!I.active) return;
    const b = D.canvas.boards[I.file];
    if (!b || D.pageOf(b) !== D.pageId) exit();
    else draw();
  });
  D.on("page", () => { exit(); models.clear(); });

  const textual = () => I.node && (TEXT_ROLES.has(I.node.role) || I.node.role === "Shape" || I.info?.tag === "td" || I.info?.tag === "th") && (I.info?.leaf || I.info?.inline);
  const cs = () => I.info?.cs || {};

  function textStyleNow() {
    // A slide's text styles are the deck's classes (slides.js).
    const own = styleOn(I.info);
    if (own) return { name: own.name, size: own.size };
    if (D.textStyleNow) return D.textStyleNow(I.info);
    const size = Math.round(parseFloat(cs()["font-size"]) || 16), weight = Number(cs()["font-weight"]) || 400;
    const hit = TEXT_STYLES.find(([, s, w]) => s === size && (w >= 600) === (weight >= 600));
    return { name: hit ? hit[0] : "Custom", size };
  }

  function buildBar(r) {
    if (I.editing) { I.bar?.remove(); I.bar = null; return; }
    const shapey = !!I.info?.attrs && "data-oa-shape" in I.info.attrs;
    const cellish = I.info?.tag === "td" || I.info?.tag === "th" || shapey;
    const sig = JSON.stringify([I.file, I.run, I.info?.tag, I.info?.style, I.info?.attrs?.class, I.info?.text, I.node?.locked, textual(), I.tableSel, readOnly]);
    if (!I.bar || I.bar.dataset.sig !== sig) {
      I.bar?.remove();
      const el = document.createElement("div");
      el.id = "el-bar";
      el.setAttribute("role", "toolbar");
      el.setAttribute("aria-label", "Element");
      el.dataset.sig = sig;
      // Read-only, or made by a script: the style buttons are there to see, and off.
      const off = readOnly ? "Read-only. Duplicate to edit." : !I.src ? "A script made this element: ask your agent to change it" : "";
      const btn = (b, inner, label, extra = "", style = true) => `<button type="button" class="icon-btn" data-b="${b}" aria-label="${esc(label)}" data-tip="${esc(style && off ? off : label)}"${style && off ? ' aria-disabled="true"' : ""}${extra}>${inner}</button>`;
      const dis = off ? ` aria-disabled="true" data-tip="${esc(off)}"` : "";
      const parts = [];
      // What has a fill of its own (a button, a card), a cell and a shape: its fill, beside the colour of its words.
      const c = cs(), bg = c["background-color"] || "transparent", bare = toHex(bg) === "transparent";
      const fill = cellish || (!bare && I.info?.tag !== "img") ? btn("fill", `<span class="swatch${bare ? " none" : ""}" style="background:${esc(bg)}"></span>`, "Fill", ' aria-haspopup="menu"') : "";
      if (textual()) {
        const ts = textStyleNow();
        const bold = Number(c["font-weight"]) >= 600, italic = c["font-style"] === "italic", under = /underline/.test(c["text-decoration-line"] || "");
        parts.push(
          `<button type="button" class="text-btn size-btn" data-b="textstyle" aria-haspopup="menu" aria-label="Text style"${dis}><span>${esc(ts.name)}</span><span class="num">${ts.size}</span>${icon("down", 12)}</button>`,
          btn("bold", icon("bold", 16), `Bold  ${K("⌘B")}`, ` aria-pressed="${bold}"`),
          btn("italic", icon("italic", 16), `Italic  ${K("⌘I")}`, ` aria-pressed="${italic}"`),
          `<span class="split">${btn("underline", icon("underline", 16), `Underline  ${K("⌘U")}`, ` aria-pressed="${under}"`)}<button type="button" class="icon-btn caret" data-b="decoration" aria-label="Text decoration" aria-haspopup="menu"${dis}>${icon("down", 11)}</button></span>`,
          btn("color", fill && !bare ? `<span class="swatch" style="background:${esc(bg)};color:${esc(c.color || "#000")}">A</span>` : `<span class="swatch" style="background:${esc(c.color || "#000")}"></span>`, "Text colour", ' aria-haspopup="menu"'),
          fill,
          `<button type="button" class="icon-btn wide" data-b="list" aria-label="List" data-tip="${esc(off || "List")}" aria-haspopup="menu"${off ? ' aria-disabled="true"' : ""}>${icon("list", 16)}${icon("down", 11)}</button>`,
          `<button type="button" class="icon-btn wide" data-b="align" aria-label="Align" data-tip="${esc(off || "Align")}" aria-haspopup="menu"${off ? ' aria-disabled="true"' : ""}>${icon(alignIcon(c["text-align"]), 16)}${icon("down", 11)}</button>`,
          btn("link", icon("link", 16), `Link  ${K("⇧⌘U")}`, ' aria-haspopup="dialog"'),
          '<span class="sep"></span>',
        );
      } else if (fill) parts.push(fill);
      // A layout's empty picture: fill it from the computer.
      // A picture: another in its place.
      const pic = I.info?.attrs && "data-oa-image" in I.info.attrs ? "Add picture" : I.info?.tag === "img" && I.src ? "Replace picture" : null;
      if (D.addPicture && pic && !readOnly) {
        parts.push(`<button type="button" class="text-btn" data-b="addpic" aria-label="${pic}">${icon("image", 16)}<span>${pic}</span></button>`, '<span class="sep"></span>');
      }
      // A chart of ours: its kind, title and numbers (slides).
      if (D.editChart && !readOnly && I.src && I.info?.attrs && "data-oa-chart" in I.info.attrs) {
        parts.push(`<button type="button" class="text-btn" data-b="editchart" aria-label="Edit chart">${icon("chart", 16)}<span>Edit chart</span></button>`, '<span class="sep"></span>');
      }
      const locked = !!I.node?.locked;
      parts.push(
        btn("lock", icon(locked ? "lock" : "unlock", 16), locked ? "Unlock" : "Lock", ` aria-pressed="${locked}"`),
        btn("comment", icon("comment", 16), "Comment", "", false),
        btn("panel", icon("sliders", 16), "Properties", "", false),
      );
      el.innerHTML = parts.join("");
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("dblclick", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (b && b.getAttribute("aria-disabled") !== "true") barAction(b.dataset.b, b);
      });
      overlay.append(el);
      I.bar = el;
    }
    const stage = D.stage;
    I.bar.style.maxWidth = `${Math.max(120, barRoom(stage))}px`;      // on a phone it wraps, so Comment and Properties stay in sight
    const el = I.bar, w = el.offsetWidth, h = el.offsetHeight;
    const x = barLeft(r.x + r.w / 2 - w / 2, w, stage);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(barTop(r, x, w, h, stage))}px)`;
    if (I.pop) placePop();
  }

  // The words around it and the comment pins, in the stage's pixels, for the bar to keep off (bar-place.js).
  function barTop(r, x, w, h, stage) {
    const b = D.canvas.boards[I.file], z = D.z, sr = stage.getBoundingClientRect();
    const near = b ? (I.info?.near || []).map((q) => { const p = D.toScreen(b.x + q.x, b.y + q.y); return { x: p.x, y: p.y, w: q.w * z, h: q.h * z }; }) : [];
    // the page's own boxes on the stage (a deck's line about its import, its layout choice) count as pins do
    for (const pin of [...document.querySelectorAll("#pins .pin"), ...(D.barAvoid ? D.barAvoid() : [])]) { const q = pin.getBoundingClientRect(); if (q.width) near.push({ x: q.left - sr.left, y: q.top - sr.top, w: q.width, h: q.height, pin: true }); }
    return placeBar({ r, x, w, h, near, more: D.barSpots ? D.barSpots(h) : [], H: stage.clientHeight || innerHeight });
  }

  const alignIcon = (a) => ({ center: "alignCenter", right: "alignRight", end: "alignRight", justify: "alignJustify" }[a] || "alignLeft");

  // On a line of a list these menus start with the way to every line of it (inspect-text.js).
  function barAction(what, anchor) {
    showBar(what, anchor);
    if (I.pop && I.node && !I.also?.length && (I.info?.tag === "li" || I.node.display === "list-item") && /^(textstyle|color|align|decoration)$/.test(what)) TEXT().then((m) => m.allLines({ I, model, more, popItem, placePop, again: (b) => showBar(what, b) }, what));
  }
  function showBar(what, anchor) {
    const c = cs();
    switch (what) {
      case "textstyle": if (D.textStylePop) { pop(anchor, (el) => D.textStylePop(el, { info: I.info, commit, closePop, ownStyles })); break; } pop(anchor, (el) => {
        el.classList.add("list");
        const now = textStyleNow();
        const row = el.appendChild(document.createElement("div"));
        row.className = "size-row";
        TEXT().then((m) => m.sizeRow(row, now.size, { commit, closePop, merge: `size:${I.file}:${pathKey(I.run)}` }));
        ownStyles(el);
        for (const [name, size, weight] of systemUsed()?.styles.length ? [] : TEXT_STYLES) el.append(popItem(`${name}<span class="num">${size}</span>`, now.name === name, () => commit({ style: { "font-size": size + "px", "font-weight": String(weight) } }, "Text style")));
      }); break;
      case "editchart": D.editChart?.(); break;
      case "bold": commit({ style: { "font-weight": Number(c["font-weight"]) >= 600 ? "400" : "700" } }, "Bold"); break;
      case "italic": commit({ style: { "font-style": c["font-style"] === "italic" ? "normal" : "italic" } }, "Italic"); break;
      case "underline": commit({ style: { "text-decoration": /underline/.test(c["text-decoration-line"] || "") ? "none" : "underline" } }, "Underline"); break;
      case "decoration": pop(anchor, (el) => {
        el.classList.add("list");
        const cur = c["text-decoration-line"] || "none";
        for (const [name, v] of [["None", "none"], ["Underline", "underline"], ["Strikethrough", "line-through"]]) el.append(popItem(name, cur === v, () => commit({ style: { "text-decoration": v } }, "Text decoration")));
      }); break;
      case "color": pop(anchor, (el) => colorPicker(el, c.color, (v) => { closePop(); commit({ style: { color: v } }, "Text colour"); }, { system: true, name: I.info.names?.color })); break;
      case "fill": pop(anchor, (el) => colorPicker(el, c["background-color"], (v) => { closePop(); commit({ style: { background: null, "background-color": v || null } }, "Fill"); }, { none: true, system: true, name: I.info.names?.["background-color"] })); break;
      case "list": pop(anchor, (el) => {
        el.classList.add("list");
        const isList = I.info.tag === "ul" || I.info.tag === "ol";
        const cur = isList ? c["list-style-type"] : c.display === "list-item" ? c["list-style-type"] : "none";
        for (const [name, v] of [["None", "none"], ["Bulleted", "disc"], ["Numbered", "decimal"]]) {
          el.append(popItem(name, cur === v, () => commit({ style: isList ? { "list-style-type": v } : v === "none" ? { display: null, "list-style": null } : { display: "list-item", "list-style": `${v} inside` } }, "List")));
        }
      }); break;
      case "align": pop(anchor, (el) => {
        el.classList.add("list");
        for (const [name, v] of [["Left", "left"], ["Centre", "center"], ["Right", "right"], ["Justify", "justify"]]) el.append(popItem(`${icon(alignIcon(v), 15)}${name}`, (c["text-align"] === v || (v === "left" && c["text-align"] === "start")), () => commit({ style: { "text-align": v } }, "Align")));
      }); break;
      case "link": if (D.kind === "slides") more.linkPop(anchor); else linkPop(anchor); break;
      case "lock": commit({ attrs: { "data-oa-locked": I.node?.locked ? null : "" } }, I.node?.locked ? "Unlock" : "Lock", { lockToggle: true }); break;
      case "comment": comment(); break;
      case "ask": askAgent(); break;
      case "panel": D.hooks.openPanel?.("properties"); break;
      case "addpic": D.addPicture?.(); break;
    }
  }

  // Heading "Home": what a comment on it tells the agent.
  function describe() {
    // A slide names its shapes, pictures and tables by kind (slides.js).
    if (D.describeEl && I.info) return D.describeEl(I.info);
    return I.node ? nodeName(I.node) : I.info?.tag ? `<${I.info.tag}>` : "an element";
  }
  function nodeName(n) {
    const w = String(n.words || "").replace(/\s+/g, " ").trim();
    return w ? `${n.role} "${w.length > 40 ? w.slice(0, 39) + "…" : w}"` : `${n.role} <${n.tag}>`;
  }
  // Everything picked together, the selected one first.
  const describeAll = () => (I.active && I.run != null ? [describe(), ...(I.also || []).map((o) => o.name || "an element")] : []);

  // "About Heading "Home", Text "Open" in Home: ", to start a chat message with: what is picked, and where.
  function askAgent() {
    const all = describeAll();
    if (!all.length || !D.hooks.ask) return false;
    D.hooks.ask(`About ${all.slice(0, 4).join(", ")}${all.length > 4 ? ` and ${all.length - 4} more` : ""} ${whereOf(I.file)}: `);
    return true;
  }
  const whereOf = (file) => (D.whereOf ? D.whereOf(file) : `in ${D.canvas.boards[file]?.title || file.replace(/\.dc\.html$/, "")}`);

  // Where a link goes: another artboard (Play goes there when it is clicked, as a prototype's link in Figma) or an
  // address. Words that are no link yet become one as a whole (E.linkWords); a box or a picture goes inside one, so all
  // of it takes the click (E.linkWhole).
  function linkPop(anchor) {
    if (!I.src) { toast("A script made this element: ask your agent to change it"); return; }
    const file = I.file, src = I.src, isA = I.info.tag === "a", words = !isA && textual() && !!I.node?.words;
    const go = (to, label = "Link") => {
      closePop();
      if (isA) return commit({ attrs: { href: to } }, label);
      const plain = { plain: /^#play-/.test(to || "") };      // a link to an artboard keeps the look (a prototype's)
      return commitEdits(file, (text) => (words ? E.linkWords(text, src, to || "", plain) : E.linkWhole(text, src, to || "", plain)), to ? label : "Remove link");
    };
    pop(anchor, (el) => {
      el.classList.add("form", "list");
      const now = I.info.attrs?.href || "", boards = Object.entries(D.canvas.boards).filter(([f, b]) => f !== file && b.page === D.canvas.boards[file]?.page);
      if (boards.length) {
        const note = document.createElement("p");
        note.className = "pop-note";
        note.textContent = "Goes to, when played";
        el.append(note);
        for (const [f, b] of boards) el.append(popItem(`${icon("frame", 15)} ${esc(b.title || f.replace(/\.dc\.html$/, ""))}`, now === `#play-${f}`, () => go(`#play-${f}`, "Link to artboard")));
      }
      el.insertAdjacentHTML("beforeend", `<label class="pop-field"><span>${boards.length ? "Or an address" : "Destination"}</span><input type="url" placeholder="https://…" value="${esc(/^#play-/.test(now) ? "" : now)}"></label>`);
      const input = el.querySelector("input");
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { const to = linkTyped(input.value); if (to === false) return; go(to); }
        if (e.key === "Escape") closePop();
      });
    });
  }

  // ---------- pop-overs under the bar's buttons

  function pop(anchor, build) {
    const again = I.pop?.anchor === anchor;
    closePop();
    if (again) return;
    const el = document.createElement("div");
    el.className = "pop";
    el.setAttribute("role", "menu");
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    build(el);
    document.body.append(el);
    anchor.setAttribute("aria-expanded", "true");
    I.pop = { el, anchor, stays: !!el.querySelector(".size-row") };
    placePop();
    el.querySelector("input, button")?.focus({ preventScroll: true });
  }
  function placePop() {
    // (the bar is drawn anew after a change: the size's window goes on at the new one's button)
    if (I.pop.stays && !I.pop.anchor.isConnected) { const b = I.bar?.querySelector(`[data-b="${I.pop.anchor.dataset.b}"]`); if (b) { I.pop.anchor = b; b.setAttribute("aria-expanded", "true"); } }
    const { el, anchor } = I.pop;
    if (!anchor.isConnected) { closePop(); return; }
    placeUnder(el, anchor);
  }
  function closePop() {
    if (!I.pop) return false;
    I.pop.anchor.setAttribute("aria-expanded", "false");
    I.pop.el.remove();
    I.pop = null;
    return true;
  }
  function popItem(html, checked, onSelect) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", String(!!checked));
    b.innerHTML = `<span class="check">${checked ? icon("check", 14) : ""}</span><span class="label">${html}</span>`;
    b.addEventListener("click", () => { closePop(); onSelect(); });
    return b;
  }
  document.addEventListener("pointerdown", (e) => {
    if (I.pop && !I.pop.el.contains(e.target) && !I.pop.anchor.contains(e.target)) closePop();
  }, true);

  // ---------- changing it

  const refuse = () => {
    if (readOnly) { toast("Read-only. Duplicate to edit."); return true; }
    if (!I.src) { toast("A script made this element: ask your agent to change it"); return true; }
    // A locked artboard keeps its inside as it is too.
    if (I.file && D.canvas.boards[I.file]?.locked) { toast("Locked: unlock the artboard to change it"); return true; }
    return false;
  };

  // Show a change at once without writing it (a slider being dragged).
  async function preview(patch) {
    if (!I.active || readOnly || !I.src) return;
    const info = await ask(I.file, "apply", { path: I.run, change: patch });
    if (info && I.active) { I.info = info; draw(); }
  }

  // The design system's type styles, first in the list of text styles.
  function ownStyles(el) {
    const now = styleOn(I.info);
    for (const s of systemUsed()?.styles || []) el.append(popItem(`${esc(s.name)}<span class="num">${s.size || ""}</span>`, now === s, () => systemStyle(s)));
  }
  // One of the design system's type styles on what is selected: its class; where the page's own rule wins over it, the
  // style's values too. One undo step.
  async function systemStyle(s) {
    const merge = `style ${Date.now()}`;
    if (await commit(stylePatch(I.info, s, D.withoutTextStyle), "Text style", { merge }) && I.info && !styleWins(I.info, s)) await commit(styleValues(s), "Text style", { merge });
  }

  // An undo step for edits written to a board: data, so the page can keep it over a reload.
  function record(file, undo, redo, label, merge = null) {
    D.record(step(file, undo, redo), label, merge ? file + "|" + merge : null);
  }
  // join: this step after the one before it, as one (undo takes back this one's first).
  function step(file, undo, redo) {
    return {
      undo: () => replay(file, undo), redo: () => replay(file, redo), data: { board: file, undo, redo },
      join: (prev) => prev.data?.board === file && !prev.data.also ? step(file, undo.concat(prev.data.undo), prev.data.redo.concat(redo)) : null,
    };
  }
  // One step over several artboards (a colour changed in all of them): undo and redo go to each. parts: [{board,
  // undo, redo}]. Refused only when every artboard refused it; kept when one has to be done again.
  function stepMany(parts) {
    if (parts.length === 1) return step(parts[0].board, parts[0].undo, parts[0].redo);
    const run = async (k) => {
      const out = [];
      for (const q of parts) out.push(await replay(q.board, q[k]));
      return out.includes("kept") ? "kept" : out.every((r) => r === false) ? false : true;
    };
    const [first, ...also] = parts;
    return { undo: () => run("undo"), redo: () => run("redo"), data: { board: first.board, undo: first.undo, redo: first.redo, also } };
  }

  // Show it, write it, and put it on the undo list. With a table's row or column selected, it goes to every
  // cell in it.
  // Writes on their way: an undo waits for them, so it takes back the step being written, not the one before it
  // (the step joins the undo list only once the server has it).
  const inflight = new Set();
  function track(p) { inflight.add(p); const done = () => inflight.delete(p); p.then(done, done); return p; }
  async function settled() { while (inflight.size) await Promise.allSettled([...inflight]); }
  function commit(...a) { return track(commitNow(...a)); }
  function commitEdits(...a) { return track(commitEditsNow(...a)); }
  // The same edit on several artboards, as one undo step: list [[file, build]]. The artboards it couldn't write
  // are left as they were.
  function commitEditsMany(list, label = "Edit") {
    return track((async () => {
      const parts = [];
      for (const [file, build] of list) {
        const res = await commitEditsNow(file, build, label, { record: false });
        if (res && !res.same) parts.push({ board: file, undo: res.before, redo: res.checked });
      }
      if (parts.length) D.record(stepMany(parts), label);
      return parts.length;
    })());
  }

  async function commitNow(patch, label = "Edit", { lockToggle = false, merge = null } = {}) {
    if (!I.active || refuse()) return false;
    if (I.node?.locked && !lockToggle) { toast("Locked: unlock it to change it"); return false; }
    const file = I.file, run = I.run;
    const many = more?.targets?.(patch) || null;
    const targets = many?.length ? many : [{ run, src: I.src, tag: I.info.tag }];
    const edits = targets.map((t) => ({ path: t.src, tag: t.tag, ...patch }));
    let info = null;
    for (const t of targets) {
      const r = await ask(file, "apply", { path: t.run, change: patch });
      if (pathKey(t.run) === pathKey(run)) info = r;
    }
    // (several picked: each one's box is where it is now)
    const also = I.also;
    if (also?.length && targets.length > 1) (await ask(file, "rects", { paths: also.map((o) => o.run) }) || []).forEach((r, i) => { if (r) also[i].rect = r; });
    if (info && I.active && I.file === file && pathKey(I.run) === pathKey(run)) {
      I.info = info;
      if (patch.attrs && "data-oa-locked" in patch.attrs && I.node) I.node.locked = patch.attrs["data-oa-locked"] != null;
      if (patch.text != null && I.node) I.node.words = String(patch.text).slice(0, 48);
      draw();
      emit();
    }
    if (patch.text != null) renamed(file, targets.map((t) => t.run));
    const res = await shownWhile(file, () => write(file, edits));
    if (!res) { D.reloadFrame(file); return false; }
    if (!res.same) record(file, res.before, res.checked, label, merge);
    return true;
  }

  // Edits to the tree (board-edits.js): written, shown on the live board, one undo step, and the element they say
  // selected afterwards. build: edits, {edits, select}, or text -> either (made again on the file as it is when
  // it is written).
  async function commitEditsNow(file, build, label = "Edit", { edit = false, record: keep = true } = {}) {
    if (readOnly) { toast("Read-only. Duplicate to edit."); return null; }
    if (D.canvas.boards[file]?.locked) { toast("Locked: unlock the artboard to change it"); return null; }
    // It shows once it is saved, so it isn't taken twice while an edit before it waits for the server.
    if (waiting.has(file)) { toast("This has to wait until your last change is saved", { error: true }); return null; }
    const res = await write(file, build);
    if (!res) { D.reloadFrame(file); return null; }
    if (res.same) return res;
    if (keep) record(file, res.before, res.checked, label);
    const live = await liveApply(file, res.edits);
    if (res.select === null) exit();
    else if (res.select) {
      if (live) await selectBySrc(file, res.select, { edit });
      else I.after = { file, src: res.select, edit };
    }
    return res;
  }

  // The edits on the live board: a change by its element, a change to the tree by the same paths when the board
  // has no elements a script made (else the board loads again).
  async function liveApply(file, edits) {
    if (!D.frameReady(file)) { D.reloadFrame(file); return false; }
    const m = await model(file).catch(() => null);
    if (!edits.some((e) => e.op)) {
      for (const ch of edits) {
        const node = m?.bySrc.get(pathKey(ch.path));
        if (!node) { models.delete(file); D.reloadFrame(file); return false; }
        const patch = { ...ch };
        delete patch.path; delete patch.tag; delete patch.was; delete patch.raw;
        await ask(file, "apply", { path: node.run, change: patch });
        if (patch.attrs && "data-oa-locked" in patch.attrs) node.locked = patch.attrs["data-oa-locked"] != null;
        if (patch.text != null) renamed(file, [node.run]);
      }
      return true;
    }
    models.delete(file);
    if (!m?.same) { D.reloadFrame(file); return false; }
    const ok = await ask(file, "struct", { edits });
    D.fire?.("boardfile", file);
    if (!ok) { D.reloadFrame(file); return false; }
    return true;
  }

  // An undo or a redo: the edits put on the file as it is now, and on the live board.
  // false when it could not be done (the element changed or went since): the step leaves the undo list. "kept" when the
  // artboard couldn't be read or written now: the step stays, to be done again.
  // An undo or redo being written: a nudge pressed meanwhile waits for it (inspect-more.js), and goes on from where
  // it put the element.
  let replaying = 0, replayed = Promise.resolve();
  function replay(file, edits) {
    replaying++;
    const p = replayNow(file, edits).finally(() => { replaying--; D.fire?.("undid"); });
    replayed = p.catch(() => {});
    return p;
  }
  async function replayNow(file, edits) {
    const why = {}, res = await write(file, edits, why);
    if (!res && why.said) return why.later ? "kept" : false;
    if (!res) { toast("Can't undo that: the element changed since", { error: true }); return false; }
    const live = await liveApply(file, res.edits);
    const structural = res.edits.some((e) => e.op);
    if (!(I.active && I.file === file) && !structural) return true;
    if (structural) {
      const last = res.paths[res.paths.length - 1];
      const keep = res.edits[res.edits.length - 1];
      const gone = keep?.op === "replace" && !keep.html;
      if (gone || !last) { if (I.file === file) exit(); return true; }
      if (live) await selectBySrc(file, last); else I.after = { file, src: last };
      return true;
    }
    const info = await ask(file, "info", { path: I.run });
    if (info && I.active && I.file === file) { I.info = info; draw(); emit(); }
    return true;
  }

  // A change the live board shows already, while it is written. The board asked to load again meanwhile (someone else's
  // change, a refresh) comes without it: it is drawn once more when all of them are in.
  const under = new Map();            // file -> {n: how many, asked: how often its frame had been asked to load}
  async function shownWhile(file, fn) {
    const u = under.get(file) || { n: 0, asked: D.frameAsks?.(file) };
    under.set(file, u);
    u.n++;
    try { return await fn(); } finally {
      if (!--u.n) { under.delete(file); if (D.frameAsks?.(file) !== u.asked) D.drawAgain(file); }
    }
  }

  // Writes to one board go one after another; each reads the file as it is, makes the edits there, and writes
  // with the hash of what it read. Refused because it changed meanwhile: read again and make them on that.
  const queues = new Map();
  // why: filled in when it wasn't written. said: the person was told; later: it may go another time. Neither: the edit
  // doesn't fit the board any more.
  function write(file, edits, why = null) {
    const run = (queues.get(file) || Promise.resolve()).then(() => writeNow(file, edits, why));
    queues.set(file, run.catch(() => {}));
    return run;
  }
  // An edit that wasn't taken because the session ended or nobody answered waits there, and the next ones behind it
  // (save-wait.js).
  const waiting = new Set();          // the files with such an edit
  async function writeNow(file, build, why) {
    const at = { broken: 0, sent: null, last: null, why }, loaded = loads.get(file) || 0;
    I.busy++;
    try {
      let waited = false;
      const out = await keepTrying(async () => {
        const r = await writeOnce(file, build, at);
        if (r && "later" in r) { waited = true; waiting.add(file); }
        return r;
      });
      // The board loaded again while the edit waited, without it.
      if (out && waited && (loads.get(file) || 0) !== loaded && !(I.editing && I.file === file)) D.reloadFrame(file);
      return out;
    } finally { waiting.delete(file); I.busy--; }
  }
  // at.sent: the edit as it was sent, when it isn't known whether it arrived. It goes again as it is, under the same id,
  // so the server can tell that it has it; at.last is the same one after the server found the file changed.
  async function writeOnce(file, build, at) {
    const no = (text, another) => { Object.assign(at.why || {}, { said: true, later: another }); toast(text, { error: true }); return null; };
    const later = (status, why, again) => { const is = isLater(status, why, at.broken, again); if (status >= 500) at.broken++; return is; };
    for (let i = 0; i < 6; i++) {
      let e = at.sent;
      if (!e) {
        let text;
        try { text = await fetchText(file, { undoing: !!at.why }); } catch (err) {
          if (later(err.status, err.message)) return { later: err.status ? err.message : null };
          return no(err.message, err.status !== 404);
        }
        if (at.last && text === at.last.next) return written(file, at.last);     // it had arrived
        try {
          const built = typeof build === "function" ? build(text) : build;
          const list = Array.isArray(built) ? built : built.edits ? built.edits : [built];
          const out = B.applyEdits(text, list);
          e = {
            id: "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12), text, next: out.text, before: out.inverse,
            edits: list, checked: out.checked, select: Array.isArray(built) || !built.edits ? undefined : built.select, paths: out.paths,
          };
        } catch (err) {
          if (!at.why) toast(`Not saved: ${err.message}`, { error: true });      // an undo says it its own way
          return null;
        }
        if (e.next === text) return { before: e.before, same: true, edits: e.edits, checked: e.checked, select: e.select, paths: e.paths, text };
      }
      let res = null, j = null;
      try {
        // A design writes its board with a board.html op; a deck its slide with slide.html (D.writeBoard).
        if (D.writeBoard) { res = await D.writeBoard(file, e.next, B.textHash(e.text), { undoing: !!at.why }); j = await res.json().catch(() => null); } else {
          const a = await answerFrom(`/api/artifacts/${encodeURIComponent(D.id)}/canvas/ops`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ ops: [{ op: "board.html", file, html: e.next, base: B.textHash(e.text) }], batch: e.id, client: D.CLIENT }),
          });
          res = a.res;
          try { j = JSON.parse(a.text); } catch { /* no word of the app's */ }
        }
      } catch { /* no answer */ }
      if (res?.ok && j) return written(file, e);
      at.sent = null;
      at.last = e;
      if (res?.status === 409) continue;
      if (later(res?.ok ? 0 : res?.status, j?.error, j?.again)) { at.sent = e; return { later: j?.error || null }; }
      return no(`Not saved: ${j?.error || "something went wrong"}`, res?.status >= 500);
    }
    return no("Not saved: it keeps changing. Try again.", true);
  }
  function written(file, { text, next, before, edits, checked, select, paths }) {
    const m = models.get(file);
    const root = B.parse(next);
    // The model's paths are the live board's: kept with the file they came from while that board still
    // shows an older one (its reload held for typing, an agent having written meanwhile).
    if (m) m.then((mm) => { if (mm.text === text) { mm.text = next; mm.root = root; } }).catch(() => {});
    hashes.set(file, B.textHash(next));
    if (I.active && I.file === file && I.src) { I.srcStyle = srcStyleOf(root, I.src); emit(); }
    D.hooks.boardWritten?.(file);
    return { before, edits, checked, select, paths, text: next };
  }
  // Each board's text as this page last wrote it (the undo list kept over a reload checks it).
  const hashes = new Map();

  // ---------- words typed in place

  // Leaving the page (Home, another render, closing the tab) while typing in an element: its words are written
  // now, in a request that outlives the page. Switching away (another app, another tab): typing stops, so the words
  // are written the usual way.
  function saveDraftNow() {
    const list = [...unwritten.values()];
    draft = null;
    unwritten.clear();
    if (readOnly) return;
    for (const file of new Set(list.map((d) => d.file))) {
      const mm = modelNow.get(file), edits = [];
      let next = mm?.text;
      for (const d of list) {
        const node = d.file === file && mm?.byRun.get(pathKey(d.path));
        if (!node?.src || node.made) continue;
        const e = { path: node.src, tag: node.tag, ...(d.html != null ? { html: d.html } : { text: d.text }) };
        try { next = B.applyEdits(next, [e]).text; edits.push(e); } catch { /* the others go */ }
      }
      if (!mm || next === mm.text) continue;
      const base = B.textHash(mm.text);
      try {
        if (D.writeBoard) D.writeBoard(file, next, base, { keepalive: true, typed: { from: mm.text, edits } });
        else fetch(`/api/artifacts/${encodeURIComponent(D.id)}/canvas/ops`, {
          method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
          body: JSON.stringify({ ops: [{ op: "board.html", file, html: next, base }], client: D.CLIENT }),
        });
      } catch {}
    }
  }
  globalThis.addEventListener?.("pagehide", saveDraftNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && I.editing) ask(I.file, "stop-edit", { keep: true });
  });

  // initial: a key typed on the element (it replaces the words), or {at: {x, y}}: the caret at that point of the
  // board (a double-click). since: when the key or the click was (performance.timeOrigin + event.timeStamp).
  function editText(initial, since) {
    if (!I.active || I.editing) return;
    if (!textual()) { if (I.info && !I.info.leaf) toast("It holds other elements: select one of them to type"); return; }
    if (refuse()) return;
    if (I.node?.locked) { toast("Locked: unlock it to change it"); return; }
    const it = D.item(I.file);
    if (!it?.frame) return;
    I.editing = true;
    closePop();
    it.el.classList.add("inspect-editing");
    // The board gets the keyboard at once. Keys typed before it is typing in the element are kept there and typed
    // in after the first one (since: when that key was pressed, a time both sides read the same), so a word typed
    // quickly arrives whole.
    // A phone's keyboard raised for this by a tap (pinch.js) stays with the page's catcher until the board's words
    // take the focus: focusing the frame itself first would drop it.
    const touch = touchKeyboard.holding();
    // (keys that reach the board before it has the words open are kept there: dc-shim.js expect)
    if (!touch) { D.frameWindow(I.file)?.postMessage({ source: "oa-host", type: "expect" }, "*"); try { it.frame.focus(); } catch {} }
    // (typed by a phone's keyboard, which is the page's: a tap in the words goes to the page, which moves the caret)
    else it.el.classList.add("inspect-softkeys");
    draw();
    emit();      // (the page can make room for it: a phone's deck brings the words up close)
    const how = typeof initial === "string" ? { initial } : initial?.at ? { at: initial.at } : initial?.end ? { end: true } : {};
    // since false: the page opened it itself (a new bullet, a new row); the board types in what was pressed while it
    // was being made.
    const file = I.file;
    ask(file, "edit", { path: I.run, ...how, ...(touch ? { keepFocus: true } : {}), since: since === false ? null : since || performance.timeOrigin + performance.now() }).then((ok) => {
      if (!ok) { I.editing = false; it.el.classList.remove("inspect-editing", "inspect-softkeys"); draw(); D.editWritten?.(file); touchKeyboard.drop(); return; }
      // The phone's keyboard stays with the page's catcher: what is typed there goes on into the words, and the
      // keyboard's Done ends the typing.
      if (touch && touchKeyboard.holding()) {
        touchKeyboard.forward(
          (keys) => D.frameWindow(file)?.postMessage({ source: "oa-host", type: "type", keys, t: performance.timeOrigin + performance.now() }, "*"),
          () => { if (I.editing && I.file === file) ask(file, "stop-edit", { keep: true }); },
        );
      }
    });
  }

  // A key that reached the page while an element is being typed in (the board did not have the keyboard yet):
  // typed in the element after what it has. True when it was taken.
  function takeKey(e) {
    if (!I.editing && !opening) return false;
    const mod = e.metaKey || e.ctrlKey;
    let k = null;
    if (mod && !e.altKey && e.key.toLowerCase() === "a") k = "SelectAll";
    else if (mod || (e.altKey && e.key.length !== 1)) return false;
    else if (e.key === "Tab") k = e.shiftKey ? "BackTab" : "Tab";
    else if (e.key.length === 1 || ["Backspace", "Delete", "Enter", "Escape", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) k = e.key;
    if (!k) return false;
    e.preventDefault();
    const m = { source: "oa-host", type: "type", keys: [k], t: performance.timeOrigin + e.timeStamp }, of = opening && !I.editing ? opening : null;
    // (an artboard still loading hears nothing yet)
    if (of && !D.frameReady(of.file)) of.held.push(m); else D.frameWindow(of ? of.file : I.file)?.postMessage(m, "*");
    return true;
  }

  // A double-click at a point of a board (w: world): the element there selected, and its words typed in with the
  // caret where it was clicked. A table cell the same.
  // since: when the double-click was; keys typed while the element is still being found go into it (opening).
  let opening = null;      // {file, since, held: keys for a board that isn't in yet} while a double-click's words are on their way to being typed in
  async function editAt(file, w, since = null) {
    const b = D.canvas.boards[file];
    if (!b || readOnly || b.locked) return false;
    const mine = since != null ? (opening = { file, since, held: [] }) : null;
    try {
      const x = w.x - b.x, y = w.y - b.y;
      // A board still showing its picture has no frame to ask yet: wait for it, so the first double-click types.
      if (!(await frameReady(file))) return false;
      if (mine) for (const m of mine.held.splice(0)) D.frameWindow(file)?.postMessage(m, "*");
      const run = await ask(file, "hit", { x, y });
      if (!run) return false;
      if (!(I.active && I.file === file && pathKey(run) === pathKey(I.run))) await select(file, run);
      if (!I.active || I.file !== file || I.editing || !textual()) return false;
      editText({ at: { x, y } }, since ?? undefined);
      return true;
    } finally { if (opening === mine) opening = null; }
  }

  // Typing by a phone's keyboard, which is the page's own box (pinch.js). A tap on the words already picked types in
  // them: the keyboard is raised in the tap itself, since the board only starts typing after it. What counts is what was
  // picked when the finger came down (the press itself may pick others by the time it lifts). A tap in the words being
  // typed moves the caret there and the typing goes on; the board doesn't take that tap (it would take the keyboard and
  // end the typing). may(): a tap may type now. began(): typing starts by one.
  function typeByTap(stage, may, began = () => {}) {
    let at = null, caret = false;
    const on = (e, m) => { const r = screenRect(), b = stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return !!r && x >= r.x - m && y >= r.y - m && x <= r.x + r.w + m && y <= r.y + r.h + m; };
    const world = (e) => D.toWorld(e.clientX, e.clientY);
    stage.addEventListener("pointerdown", (e) => {
      at = null; caret = false;
      if (e.pointerType !== "touch" || !I.active || !may()) return;
      if (I.editing) {
        if (!touchKeyboard.holding() || !on(e, 8)) return;
        caret = true;
        touchKeyboard.keep();
        e.stopImmediatePropagation();
      } else if (readOnly || !api.typable || e.target.closest?.("#el-bar, .pop, #layout-bar, .deck-imported, .deck-from-doc, .in-handle, .tbl-btn, .handle, .board-label") || !on(e, 0)) return;
      at = { x: e.clientX, y: e.clientY, run: pathKey(I.run), file: I.file };
    }, true);
    stage.addEventListener("pointerup", (e) => {
      const t = at;
      at = null;
      if (!t || e.pointerType !== "touch") return;
      const still = Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 10;
      if (caret) { e.stopImmediatePropagation(); if (still) api.caretAt(world(e)); return; }
      if (!still || !api.typable || I.file !== t.file || pathKey(I.run) !== t.run) return;
      touchKeyboard.raise(e.clientX, e.clientY);
      api.typeAt(world(e));
      began();
    }, true);
    for (const n of ["pointercancel", "contextmenu"]) stage.addEventListener(n, () => { at = null; }, true);
  }

  // The board stopped typing in an element. Each one is taken in turn, written to the element it came from (the
  // page may still be a step behind: Tab moves on in the board at once).
  let editedChain = Promise.resolve();
  function onEdited(m) {
    m.ended = typingEnded(m);      // at once: an edit before it may be waiting for the server
    editedChain = track(editedChain.then(() => edited(m)).catch((e) => console.error(e)));
  }
  function typingEnded(m) {
    if (!Array.isArray(m.path) || !(I.active && I.editing && I.file === m.board && pathKey(I.run) === pathKey(m.path))) return false;
    I.editing = false;
    D.item(m.board)?.el.classList.remove("inspect-editing", "inspect-softkeys");
    // Tab in a cell: the board keeps the keyboard, typing on in the next cell.
    if (!m.nav) D.stage.focus({ preventScroll: true });
    return true;
  }
  // Written, the board's reload held back meanwhile (an agent wrote it) can go, unless it is typing on (Tab in a
  // table: the next cell).
  async function edited(m) {
    try { await shownWhile(m.board, () => editedNow(m)); } finally { if (!(I.editing && I.file === m.board)) D.editWritten?.(m.board); }
  }
  async function editedNow(m) {
    const file = m.board;
    if (!D.canvas.boards[file] || !Array.isArray(m.path)) return;
    if (!m.ended) typingEnded(m);
    const at = placeKey(file, m.path), mine = m.changed ? { file, path: m.path, text: String(m.text), ...(typeof m.html === "string" ? { html: m.html } : {}) } : null;
    if (mine) unwritten.set(at, mine); else unwritten.delete(at);
    if (!m.changed && draft?.file === file && pathKey(draft.path) === pathKey(m.path)) draft = null;
    if (m.changed) {
      const mdl = await model(file).catch(() => readable(file).then(() => model(file))).catch(() => null);
      const node = mdl?.byRun.get(pathKey(m.path));
      if (node && node.src && !node.made) {
        node.words = String(m.text).slice(0, 48);
        // The words it had when typing began: the file changed meanwhile (an agent) and another element now sits
        // at that path, it is refused rather than written into that one.
        let was = null;
        try { if (mdl.text) was = { text: B.inverseChange(mdl.text, { path: node.src, tag: node.tag, text: "" }).text }; } catch {}
        const res = await write(file, (text) => {
          let path = node.src, tag = node.tag;
          if (was) {
            let now = null;
            try { now = B.inverseChange(text, { path, tag, text: "" }).text; } catch {}
            // Moved, or made another kind of element (an agent turned the button into a link): found by its words.
            if (now !== was.text) {
              const p = B.findByWords(text, tag, was.text) || B.findByWords(text, null, was.text);
              if (p) { path = p; tag = B.nodeAt(B.parse(text), p)?.tag || tag; }
            }
          }
          // Words with marks (an <em> in a heading): its words and marks as typed (dc-shim.js inlineHtml).
          if (typeof m.html === "string") return [{ path, tag, html: m.html }];
          return [{ path, tag, text: m.text, ...(was ? { was } : {}) }];
        });
        if (res && !res.same) record(file, res.before, res.checked, "Edit text");
        if (res) renamed(file, [m.path]);
        if (draft?.file === file && pathKey(draft.path) === pathKey(m.path)) draft = null;
        if (unwritten.get(at) === mine) unwritten.delete(at);
        if (!res) D.reloadFrame(file);
      } else { unwritten.delete(at); D.reloadFrame(file); }
    }
    if (I.active && I.file === file) {
      const info = await ask(file, "info", { path: I.run });
      if (info && I.active && I.file === file) I.info = info;
    }
    draw();
    emit();
    if (!m.nav) return;
    // Enter at the end of a bullet: a new bullet after it, typed in at once (keys pressed meanwhile wait for it).
    if (m.nav === "bullet-end") {
      const mdl = await model(file).catch(() => null);
      const node = mdl?.byRun.get(pathKey(m.path));
      D.stage.focus({ preventScroll: true });
      if (node?.src && !node.made && !readOnly) await commitEdits(file, { edits: [{ op: "remove", path: node.src }], select: null }, "End list");
      return;
    }
    if (m.nav === "bullet") {
      const mdl = await model(file).catch(() => null);
      const node = mdl?.byRun.get(pathKey(m.path));
      if (node?.src && !node.made && !readOnly) await commitEdits(file, (text) => E.bulletAfter(text, node.src), "New bullet", { edit: true });
      else D.stage.focus({ preventScroll: true });
      return;
    }
    // Tab or Shift-Tab on a bullet: one level in or out, and typing goes on in it.
    if (m.nav === "indent" || m.nav === "outdent") {
      const mdl = await model(file).catch(() => null);
      const node = mdl?.byRun.get(pathKey(m.path));
      if (node?.src && !node.made && !readOnly) await commitEdits(file, (text) => E.bulletLevel(text, node.src, m.nav === "indent" ? 1 : -1), m.nav === "indent" ? "Indent" : "Outdent", { edit: "end" });
      else D.stage.focus({ preventScroll: true });
      return;
    }
    // Tab in a table cell: the board is typing in the next cell already (m.to): the page follows. Past the last
    // cell, a new row; Shift-Tab, the one before.
    if (m.to) {
      await select(file, m.to);
      if (I.active && I.file === file && pathKey(I.run) === pathKey(m.to)) {
        I.editing = true;
        D.item(file)?.el.classList.add("inspect-editing");
        ask(file, "edit", { path: m.to, end: m.nav === "tab", ...(touchKeyboard.holding() ? { keepFocus: true } : {}) });
        draw();
      }
    } else if (m.nav === "next") {
      const mdl = await model(file).catch(() => null);
      const node = mdl?.byRun.get(pathKey(m.path));
      if (node?.src) more?.tab("next", file, node.src);
    }
  }

  // ---------- tweaks: the values every live board shows

  let tweakCss = null;
  function pushTweaks(file) {
    if (!tweakCss) return;
    const win = D.frameWindow(file);
    try { win?.postMessage({ source: "oa-host", type: "tweaks", tweaks: tweakCss }, "*"); } catch {}
  }
  function setTweaks(css, { all = true } = {}) {
    tweakCss = css;
    if (!all) return;
    for (const f of Object.keys(D.canvas.boards)) pushTweaks(f);
    for (const fr of document.querySelectorAll("#play-frame")) {
      try { fr.contentWindow.postMessage({ source: "oa-host", type: "tweaks", tweaks: css }, "*"); } catch {}
    }
  }

  // ---------- the element menu, tables, moving and sizing (inspect-more.js)

  more = initInspectMore({
    linkTyped,
    D, I, readOnly, marks, overlay, ask, model, models, frameReady, select, selectBySrc, exit, draw, emit, commit,
    commitEdits, commitEditsMany, write, liveApply, fetchText, textual, refuse, describe, nodeName, comment, askAgent, pop, closePop, popItem,
    reselect: () => reselect(),
    replaying: () => replaying > 0,
    replayed: () => replayed,
  });

  // An undo step kept over a reload (design.js keeps the list): its undo and redo again, while the board is still
  // as this page left it.
  function restore(data) {
    if (data.also) { const { undo, redo } = stepMany([{ board: data.board, undo: data.undo, redo: data.redo }, ...data.also]); return { undo, redo }; }
    return { undo: () => replay(data.board, data.undo), redo: () => replay(data.board, data.redo) };
  }

  // ---------- for the side panel and the layer list

  const api = {
    get active() { return I.active; },
    get state() { return I; },
    writing: (file) => under.has(file),
    get readOnly() { return readOnly; },
    get editable() { return I.active && !readOnly && !!I.src && !I.node?.locked; },
    // A text element (or a table cell) is selected, not being typed in: a key typed goes into its words.
    get typable() { return I.active && !I.editing && !!textual() && !D.canvas?.boards?.[I.file]?.locked; },
    get shape() { return I.active && I.node?.role === "Shape"; },
    // Where the selected element is on screen (null: none).
    screenRect: () => (I.active ? screenRect() : null),
    // Type in the selected element with the caret at w (world), as a double-click does.
    typeAt(w) { const b = I.active && D.canvas.boards[I.file]; if (b) editText({ at: { x: w.x - b.x, y: w.y - b.y } }); },
    // The caret to that point of the words being typed (w: world). False when it isn't in them.
    caretAt(w) { const b = I.editing && D.canvas.boards[I.file]; return b ? ask(I.file, "caret", { x: w.x - b.x, y: w.y - b.y }).catch(() => false) : Promise.resolve(false); },
    align: (which) => more?.align(which),
    addPicture: D.addPicture ? () => D.addPicture() : null,
    level, enterFirst, into, levelUp, tell, comment, askAgent, describeAll,
    menuHere: () => more.menuHere(),
    order: (d) => more.step(d),
    enter, click, select, exit, escape, editText, editAt, takeKey, ask, preview, commit, systemStyle, commitEdits, commitEditsMany, layers, describe, setTweaks, restore, settled,
    hashOf: (file) => hashes.get(file) || null,
    // Pointer down on the board while inside it: drag the element selected, or pick another (inspect-more.js).
    down: (e, file, w) => more.down(e, file, w),
    // What is drawn straight on the board at w (edit.js drawnTakes): its path, or null. Only a board already live
    // answers; one still loading is pressed as a whole.
    drawnAt: (file, w) => {
      const b = D.canvas.boards[file];
      if (!b || !D.frameReady(file)) return Promise.resolve(null);
      return ask(file, "drawn", { x: w.x - b.x, y: w.y - b.y }, 400);
    },
    // A layer of the board at w, to pick on a press-drag inside a board that isn't selected (edit.js boardPress): the
    // element there, or null on a blank spot (nothing there smaller than most of the board) and on a board not live.
    async layerAt(file, w) {
      const b = D.canvas.boards[file];
      if (!b || !D.frameReady(file)) return null;
      const run = await ask(file, "hit", { x: w.x - b.x, y: w.y - b.y }, 400);
      if (!run) return null;
      // A container pressed between what it holds (a page's padding, a row's gap) is blank too: a box starts there.
      const info = await ask(file, "info", { path: run }, 400), r = info?.rect;
      return r && info.leaf && r.w * r.h < b.w * b.h * 0.6 ? run : null;
    },
    // What most of which is inside an area of the board ({x, y, w, h} from its top left), in words (comment-area.js).
    async inArea(file, area) {
      if (!(await frameReady(file))) return null;
      const m = await model(file).catch(() => null);
      const nodes = m ? [...m.byRun.values()].slice(0, 2000) : [];
      const rects = nodes.length ? await ask(file, "rects", { paths: nodes.map((n) => n.run) }) : null;
      if (!I.active) D.pinFrame(null, false);
      return rects ? insideWords(nodes.map((n, i) => ({ path: n.run, role: n.role, words: n.words, kids: n.kids.length, rect: rects[i] })), area) : null;
    },
    // The element at a point of the board (from its top left), in words, for a comment there (comment-area.js).
    async elementAt(file, x, y) {
      if (!(await frameReady(file))) return null;
      const m = await model(file).catch(() => null);
      const nodes = m ? [...m.byRun.values()].slice(0, 2000) : [];
      const rects = nodes.length ? await ask(file, "rects", { paths: nodes.map((n) => n.run) }) : null;
      if (!I.active) D.pinFrame(null, false);
      return rects ? elementIn(nodes.map((n, i) => ({ path: n.run, role: n.role, words: n.words, kids: n.kids.length, rect: rects[i] })), x, y) : null;
    },
    // The words a comment at a point of the board is on, and where on them: {words, ex, ey} from the element's top left,
    // so the comment follows them when they move or change (comments.js follow).
    // Not a box that holds most of the board (a spot beside the words is on nothing). live: only a board already drawn
    // live answers (undefined otherwise), none is loaded for it.
    async wordsAt(file, x, y, { live = false } = {}) {
      if (live ? !D.frameReady(file) : !(await frameReady(file))) return live ? undefined : null;
      const path = await ask(file, "hit", { x, y }, 1500);
      const info = path ? await ask(file, "info", { path }, 1500) : null;
      if (!live && !I.active) D.pinFrame(null, false);
      const b = D.canvas.boards[file], r = info?.rect;
      if (!r || (b && r.w * r.h >= b.w * b.h * 0.6)) return null;
      const words = String((info.tag === "img" ? info.attrs?.alt : info.text) || "").replace(/\s+/g, " ").trim().slice(0, 300);      // a picture: its alt
      if (!words) return null;
      // Only words that are found again right there (findWords): a row of two parts reads as their words run together,
      // and would be found as one of them, elsewhere. Nor words that stand on the board more than once (a price, Book now):
      // once these are changed the others would be taken for them, so the comment stays at its point.
      const back = await ask(file, "find", { words, x: r.x, y: r.y }, 1500);
      if (!back?.found || back.times > 1 || Math.abs(back.found.x - r.x) > 1 || Math.abs(back.found.y - r.y) > 1) return null;
      return { words, ex: Math.round((x - r.x) * 10) / 10, ey: Math.round((y - r.y) * 10) / 10 };
    },
    // Where those words are on the board now: {x, y, w, h}, null when they're gone, undefined when it can't be told
    // (a board drawn as a picture).
    async findWords(file, words, x, y) {
      if (!D.frameReady(file)) return undefined;
      const r = await ask(file, "find", { words, x, y }, 1500);
      return r ? r.found : undefined;
    },
    // The same with its box on the board, to outline it: { rect, name } or null. live: only a board whose frame is
    // already there answers (the pointer over boards in comment mode loads none).
    // The boxes are read once for a pointer moving over the board, and again after a moment or a reload.
    async elementBoxAt(file, x, y, { live = false } = {}) {
      const c = boxesRead;
      let list = c && c.file === file && c.loads === loads.get(file) && performance.now() - c.t < 1000 ? await c.list : null;
      if (!list) {
        if (live ? !D.frameReady(file) : !(await frameReady(file))) return null;
        const read = (async () => {
          const m = await model(file).catch(() => null);
          const nodes = m ? [...m.byRun.values()].slice(0, 2000) : [];
          const rects = nodes.length ? await ask(file, "rects", { paths: nodes.map((n) => n.run) }, live ? 600 : 4000) : null;
          return rects ? nodes.map((n, i) => ({ path: n.run, role: n.role, words: n.words, kids: n.kids.length, rect: rects[i] })) : null;
        })();
        boxesRead = { file, loads: loads.get(file), t: performance.now(), list: read };
        list = await read;
        if (!live && !I.active) D.pinFrame(null, false);
        if (!list && boxesRead?.list === read) boxesRead = null;
      }
      return list ? elementBoxIn(list, x, y) : null;
    },
    // A box drawn over part of a board (edit.js startMarquee): the layers wholly inside it, the outermost of each,
    // picked together (the first one selected as usual, the others outlined with it; Delete takes them all). area is
    // in the board's own units from its top left. -> how many it picked.
    async pickIn(file, area) {
      if (!(await frameReady(file))) return 0;
      const m = await model(file).catch(() => null);
      const nodes = m ? [...m.byRun.values()].slice(0, 2000) : [];
      const rects = nodes.length ? await ask(file, "rects", { paths: nodes.map((n) => n.run) }) : null;
      if (!rects) return 0;
      const inside = (r) => r && r.w > 0 && r.h > 0 && r.x >= area.x - 0.5 && r.y >= area.y - 0.5 && r.x + r.w <= area.x + area.w + 0.5 && r.y + r.h <= area.y + area.h + 0.5;
      const under = (a, b) => a.length > b.length && b.every((v, i) => v === a[i]);
      const all = nodes.map((n, i) => ({ n, rect: rects[i] })).filter(({ n, rect }) => !["html", "body", "x-dc", "helmet"].includes(n.tag) && inside(rect));
      const top = all.filter((x) => !all.some((y) => y !== x && under(x.n.run, y.n.run)));
      if (!top.length) return 0;
      await select(file, top[0].n.run);
      if (!I.active || I.file !== file) return 0;
      I.also = top.slice(1).map(({ n, rect }) => ({ run: n.run, src: n.src, rect, name: nodeName(n) }));
      draw();
      emit();
      return top.length;
    },
    // Whether w (a point of the design) is on what is picked in file.
    isOn(file, w) {
      if (!I.active || I.file !== file || I.editing || !I.info?.rect) return false;
      const b = D.canvas.boards[file], x = w.x - b.x, y = w.y - b.y, inR = (r) => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      return inR(I.info.rect) || (I.also || []).some((o) => inR(o.rect));
    },
    // Shift-click: the thing there added to what is picked, or taken out when it is picked already (the one beside the
    // selected one, in the same parent: a slide's picture, not the bullet inside a group). -> true when it took the click.
    async togglePick(file, w) {
      if (!I.active || I.file !== file || I.editing) return false;
      const b = D.canvas.boards[file];
      const hit = await ask(file, "hit", { x: w.x - b.x, y: w.y - b.y });
      if (!hit || !I.active || I.file !== file) return true;
      const up = I.run.slice(0, -1), at = hit.length >= I.run.length && pathKey(hit.slice(0, up.length)) === pathKey(up) ? hit.slice(0, I.run.length) : hit;
      const key = pathKey(at), also = I.also || [];
      if (key === pathKey(I.run)) {
        if (!also.length) { exit(); return true; }
        const [next, ...rest] = also;
        await select(file, next.run);
        if (I.active && I.file === file) { I.also = rest; draw(); emit(); }
        return true;
      }
      const i = also.findIndex((o) => pathKey(o.run) === key);
      if (i >= 0) { I.also = also.filter((_, k) => k !== i); draw(); emit(); return true; }
      const m = await model(file).catch(() => null), node = m?.byRun.get(key), rect = ((await ask(file, "rects", { paths: [at] })) || [])[0];
      if (!node?.src || !rect || !I.active || I.file !== file) return true;
      I.also = [...(I.also || []), { run: at, src: node.src, rect, name: nodeName(node) }];
      draw();
      emit();
      return true;
    },
    // How many are picked together (1 when one is selected, 0 when none).
    get picked() { return I.active ? 1 + (I.also?.length || 0) : 0; },
    // Select the element at run of the board; true when it is selected.
    take: async (file, run) => { await select(file, run); return I.active && I.file === file; },
    onKey: (e) => more.onKey(e),
    menu: (e, file, w) => more.menu(e, file, w),
    addTable: (file, w, width) => more.addTable(file, w, width),
    addDrawn: (file, kind, g) => more.addDrawn(file, kind, g),
    paste: (e) => more.pasteEvent(e),
    alignKey: (which) => more.align(which),
    // Select by path in the file (a layer of a board without a live frame, or a match from Find).
    async selectSrc(file, src) {
      if (!(await frameReady(file))) return;
      models.delete(file);
      const m = await model(file).catch(() => null);
      const node = m?.bySrc.get(pathKey(src));
      if (node) await select(file, node.run);
    },
    model: (file) => model(file),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    pageChanged() { exit(); models.clear(); },
    typeByTap,
    // Whether there are words to type in at w (world) of a board, asked at a double tap's first tap (edit.js).
    async typesAt(file, w) {
      const b = D.canvas.boards[file], run = b && !b.locked && !readOnly && await ask(file, "hit", { x: w.x - b.x, y: w.y - b.y });
      return !!run && TEXT_ROLES.has((await model(file)).byRun.get(pathKey(run))?.role);
    },
  };
  return api;
}

// The address typed for a board's or a slide's link: null takes the link off, false is refused (and says so).
export function linkTyped(v) {
  const typed = String(v || "").trim(), to = htmlHref(typed);
  if (!typed || to) return to;
  toast("That isn't a web address. Paste the whole link.", { error: true });
  return false;
}

// A grid of swatches, a hex field and "None".
// system: the design system's colours first, picked by name (var(--tide)); name: the one the colour comes from.
export function colorPicker(el, current, onPick, { none = false, system = false, name = null } = {}) {
  el.classList.add("colors");
  const hex = toHex(current);
  el.innerHTML = `${system ? swatchesHtml(name) : ""}<div class="sw-grid">${SWATCHES.map((c) => `<button type="button" class="sw" data-c="${c}" style="background:${c}" aria-label="${c}" aria-checked="${hex === c}" role="menuitemradio"></button>`).join("")}</div>
    <div class="hex-row">${none ? '<button type="button" class="text-btn none-btn" data-c="">None</button>' : ""}<input type="text" class="hex" value="${esc((system && systemColour(name)?.name) || hex || "")}" aria-label="Colour" spellcheck="false"></div>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-c]");
    if (b) onPick(b.dataset.c || null);
  });
  const input = el.querySelector(".hex");
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { const v = input.value.trim(), own = system && systemColour(v); if (v) onPick(own ? colourCss(own) : /^[0-9a-f]{3,8}$/i.test(v) ? "#" + v : v); }
  });
}

// rgb(27, 42, 74) -> #1b2a4a; other colours as they are.
export function toHex(c) {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(String(c || "").trim());
  if (!m) return c || "";
  if (m[4] != null && Number(m[4]) === 0) return "transparent";
  const h = (n) => Number(n).toString(16).padStart(2, "0");
  return `#${h(m[1])}${h(m[2])}${h(m[3])}${m[4] != null && Number(m[4]) < 1 ? h(Math.round(Number(m[4]) * 255)) : ""}`;
}

export { K };
