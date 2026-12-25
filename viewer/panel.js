// OpenRender side panel: the sliders button in the page bar opens it on the right, with Properties, Code and
// Tweaks. Properties lists the page's layers (titles, notes, shapes, and each board with its elements folded under
// it) and, for an element selected inside a board, its text, size, layout and look. Code shows the element's own
// CSS to edit and what it takes from its parents. Tweaks shows the controls the agent made for the design.
// On a whiteboard, Properties lists the page's items, and Code and Tweaks are not there.
//
// host (design): {kind: "design", D: the editor api of design.js}
// host (whiteboard): panelHost() of whiteboard.js
// host (slides): {kind: "slides", D: the deck's editor api (slides.js), file(): the slide shown, nothing(body, ui):
//   what shows with nothing selected, textStyle(info): [options, value, onChange] for the Text style field}
// hooks: {onPanel(which), duplicate(), ask(text), exportBoard(file)}

import { icon, esc, decoded, toast, placeUnder, touchOnly } from "./ui.js";
import { TEXT_STYLES, colorPicker, toHex, linkTyped } from "./inspect.js";
import { cssOf, valueOf, tweakSaver } from "./tweaks.js";
import { parseStyle, styleText } from "./board-source.js";
import { duplicateSpot, coloursOf, groundOf, recolour, withGround } from "./board-edits.js";
import { textHash } from "./board-source.js";
import { systemUsed, onSystem, systemColour, colourCss, styleOn, fontCss, fontOn } from "./system-use.js";

const FONTS = ["system-ui", "Inter", "Public Sans", "Helvetica Neue", "Arial", "Georgia", "Times New Roman", "ui-monospace", "Menlo"];
const WEIGHTS = [["Thin", 100], ["Extra light", 200], ["Light", 300], ["Regular", 400], ["Medium", 500], ["Semibold", 600], ["Bold", 700], ["Extra bold", 800], ["Black", 900]];
const NOTE_NAMES = { title1: ["Title", "text"], sticky: ["Sticky note", "sticky"], pen: ["Drawing", "draw"], rect: ["Rectangle", "rect"], oval: ["Ellipse", "ellipse"], arrow: ["Arrow", "arrow"], line: ["Line", "line"], image: ["Picture", "image"] };
const ITEM_NAMES = { sticky: ["Sticky note", "sticky"], text: ["Text", "text"], shape: ["Shape", "shape"], section: ["Section", "frame"], connector: ["Connector", "connector"], stroke: ["Drawing", "draw"], sticker: ["Sticker", "sticker"], image: ["Picture", "image"] };
const ROLE_ICONS = { Heading: "text", Text: "text", Button: "button", Image: "image", Row: "row", Column: "column", Frame: "frame", List: "list", Link: "link", Input: "input", Table: "table", Rows: "column" };
const MAX_ROWS = 1500;
const SIDES = { W: "Width", H: "Height" };
const PARTS = { x: "across", y: "down", T: "top", R: "right", B: "bottom", L: "left", "↖": "top left", "↗": "top right", "↘": "bottom right", "↙": "bottom left" };
const TURN = { ArrowRight: 1, ArrowLeft: -1, Home: -1, End: 1 };

// A board's common sizes (Properties > Artboard > Size).
const BOARD_SIZES = [["Phone · 390 × 844", "390x844"], ["Phone small · 375 × 667", "375x667"], ["Tablet · 834 × 1194", "834x1194"],
  ["Laptop · 1280 × 800", "1280x800"], ["Desktop · 1440 × 900", "1440x900"], ["Wide · 1920 × 1080", "1920x1080"]];

export function initPanel(host, hooks = {}) {
  const btn = document.querySelector("#panel-btn");
  // A deck edits its slides as a design edits its boards: the same element Properties and Code.
  const slides = host.kind === "slides";
  const design = host.kind === "design" || slides;
  const D = host.D;
  const inside = design ? D.inside : null;
  const P = { el: null, tab: "properties", expanded: new Set(), layers: new Map(), loading: new Map(), tweaks: null, sides: {} };

  btn.hidden = false;
  btn.addEventListener("click", () => (P.el ? close() : open()));

  function open(tab) {
    if (tab) P.tab = tab;
    if (!P.el) build();
    render();
  }
  function close() {
    if (!P.el) return;
    P.el.remove();
    P.el = null;
    document.body.classList.remove("side-open");
    btn.setAttribute("aria-pressed", "false");
  }

  function build() {
    hooks.onPanel?.("side");
    const el = document.createElement("aside");
    el.id = "side-panel";
    el.setAttribute("aria-label", "Properties");
    const tabs = slides ? [["properties", "Properties"], ["code", "Code"]] : design ? [["properties", "Properties"], ["code", "Code"], ["tweaks", "Tweaks"]] : [["properties", "Properties"]];
    el.innerHTML = `<div class="sp-head"><div class="sp-tabs" role="tablist" aria-label="Panel">${tabs.map(([k, l]) => `<button type="button" role="tab" id="sp-tab-${k}" aria-controls="sp-body" data-tab="${k}">${l}</button>`).join("")}</div><span class="grow"></span>
      <button type="button" class="icon-btn sp-close" aria-label="Close">${icon("x", 16)}</button></div><div class="sp-body" id="sp-body" role="tabpanel"></div>`;
    el.querySelector(".sp-tabs").addEventListener("click", (e) => {
      const t = e.target.closest("[data-tab]")?.dataset.tab;
      if (t) { P.tab = t; render(); }
    });
    el.querySelector(".sp-close").addEventListener("click", close);
    el.addEventListener("keydown", (e) => {
      // A layer that was clicked has the focus, but its keys are the design's: an arrow moves it, Return goes into it.
      if (e.target.closest(".sp-layers") && !document.body.classList.contains("by-keys")) return;
      if (e.key === "Escape" && !e.target.closest("input, textarea, select")) { e.preventDefault(); close(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tab = e.target.closest('[role="tab"]');
      if (tab && TURN[e.key]) {
        const i = tabs.findIndex(([k]) => k === tab.dataset.tab), n = tabs.length;
        P.tab = tabs[e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + TURN[e.key] + n) % n][0];
        render();
        el.querySelector(`[data-tab="${P.tab}"]`).focus();
      } else if (e.target.closest(".sp-layers")) { if (!onLayerKey(e)) return; }
      // Someone on the keyboard is at this button: an arrow doesn't move what is selected behind the panel.
      else if (!(TURN[e.key] || /^Arrow/.test(e.key)) || !document.body.classList.contains("by-keys")) return;
      e.stopPropagation();
      if (tab || e.target.closest(".sp-layers")) e.preventDefault();
    });
    document.body.append(el);
    document.body.classList.add("side-open");
    btn.setAttribute("aria-pressed", "true");
    P.el = el;
    // A whiteboard has only its layers here.
    if (!design) { el.setAttribute("aria-label", "Layers"); el.querySelector("[data-tab]").textContent = "Layers"; }
  }

  // ---------- render

  let renderReq = 0;
  function soon() { if (P.el && !renderReq) renderReq = requestAnimationFrame(() => { renderReq = 0; render(); }); }

  function render() {
    if (!P.el) return;
    for (const b of P.el.querySelectorAll(".sp-tabs [data-tab]")) { b.setAttribute("aria-selected", String(b.dataset.tab === P.tab)); b.tabIndex = b.dataset.tab === P.tab ? 0 : -1; }
    const body = P.el.querySelector(".sp-body");
    body.setAttribute("aria-labelledby", "sp-tab-" + P.tab);
    // Typing in a field: leave it alone until it is done.
    if (body.contains(document.activeElement) && document.activeElement.matches("input:not([type=range]):not([type=checkbox]), textarea") && body.dataset.tab === P.tab && body.dataset.sig === sigNow()) return;
    const scroll = body.querySelector(".sp-layers")?.scrollTop ?? null;
    const outer = body.scrollTop, refocus = focusIn(body);
    body.dataset.tab = P.tab;
    body.dataset.sig = sigNow();
    body.replaceChildren();
    if (P.tab === "properties") { if (design && !inside?.active) systemSection(body); renderProperties(body, scroll); }
    else if (P.tab === "code") renderCode(body);
    else renderTweaks(body);
    body.scrollTop = outer;
    refocus();
  }
  // The panel is drawn again after every change: the focus goes back to the same layer (the one selected, if it was on
  // that: its place in the list can have changed), or to the same control.
  function focusIn(body) {
    const at = document.activeElement;
    if (!at || at === body || !body.contains(at)) return () => {};
    if (at.closest(".sp-layers")) {
      const r = at.closest(".layer[data-key]");
      // (An element that moved is selected again a moment later than the list is there: until then it is still the one.)
      const still = P.layerAt && (!r || (P.layerAt.on && Date.now() < P.layerAt.until && P.layerAt.put === r.dataset.key && !r.classList.contains("on")));
      const was = still ? P.layerAt : r ? { key: r.dataset.key, on: r.classList.contains("on"), until: Date.now() + 2000 } : null;
      return () => {
        const rows = [...body.querySelectorAll(".layer[data-key]")], list = body.querySelector(".sp-layers");
        const to = (was?.on && rows.find((x) => x.classList.contains("on") && x.dataset.key[0] === was.key[0])) || rows.find((x) => x.dataset.key === was?.key);
        P.layerAt = was && { ...was, put: to?.dataset.key };
        if (to) { rove(list, to); to.focus({ preventScroll: true }); } else { list?.setAttribute("tabindex", "-1"); list?.focus({ preventScroll: true }); }   // (its rows are on their way)
      };
    }
    const sign = (x) => [x.localName, x.type, x.getAttribute("aria-label") || x.title || x.textContent.trim()].join("|");
    const alike = () => [...body.querySelectorAll("button, input, select, textarea, [tabindex]")].filter((x) => sign(x) === want);
    const want = sign(at), nth = alike().indexOf(at);
    return () => { if (document.activeElement !== at) (alike()[nth] || alike()[0])?.focus({ preventScroll: true }); };
  }
  const sigNow = () => (inside?.active ? `${inside.state.file}|${inside.state.run}` : "");

  // ---------- layers

  function renderProperties(body, scroll) {
    const list = document.createElement("div");
    list.className = "sp-layers";
    list.setAttribute("role", "tree");
    list.setAttribute("aria-label", "Layers");
    let rows = 0;
    const add = (row) => { if (rows++ < MAX_ROWS) list.append(row); };
    const sel = selectedKeys();
    if (slides) {
      // The slide's elements, as layers.
      const file = host.file();
      if (file) {
        const nodes = P.layers.get(file);
        if (!nodes) { loadLayers(file); add(note("Loading…", 0)); rows--; }
        else for (const n of nodes) addNode(n, 0, add, sel);
      }
    } else if (design) {
      const c = D.canvas;
      const order = c.noteOrder.filter((k) => c.notes[k]).concat(Object.keys(c.notes).filter((k) => !c.noteOrder.includes(k)));
      for (const id of order) {
        const n = c.notes[id];
        if (!n || D.pageOf(n) !== D.pageId) continue;
        const [label, ic] = NOTE_NAMES[n.kind || "sticky"] || ["Sticky note", "sticky"];
        add(row({ key: "n:" + id, depth: 0, icon: ic, label, words: n.text || n.alt, on: sel.has("n:" + id) }));
      }
      for (const { file, b } of D.boardsFor(D.pageId)) {
        const key = "b:" + file, open = P.expanded.has(key);
        add(row({ key, depth: 0, icon: "hash", label: b.title || file.replace(/\.dc\.html$/, ""), caret: open ? "open" : "closed", on: sel.has(key) }));
        if (open) {
          const nodes = P.layers.get(file);
          if (!nodes) { loadLayers(file); add(note("Loading…", 1)); }
          else if (!nodes.length) add(note("No elements", 1));
          else for (const n of nodes) addNode(n, 1, add, sel);
        }
      }
    } else {
      for (const { id, it } of host.items()) {
        const [label, ic] = ITEM_NAMES[it.kind] || ["Item", "shape"];
        add(row({ key: "i:" + id, depth: 0, icon: ic, label: it.kind === "shape" && it.shape ? cap(it.shape) : label, words: it.text || it.title || it.label, on: sel.has("i:" + id) }));
      }
    }
    if (rows > MAX_ROWS) list.append(note(`and ${rows - MAX_ROWS} more`, 0));
    if (!rows && !(slides && !P.layers.get(host.file()))) list.append(note(slides ? "Nothing on this slide yet" : "Nothing on this page yet", 0));
    list.addEventListener("click", onLayerClick);
    rove(list, list.querySelector(".layer.on") || list.querySelector(".layer[data-key]"));
    body.append(list);
    // What is selected.
    if (design && inside.active) { list.classList.add("short"); renderElement(body); }
    else if (slides) { list.classList.add("short"); host.nothing(body, { section: (t) => section(body, t), field, select, colorIn, textOut }); }
    else {
      const keys = [...sel];
      if (keys.length === 1 && keys[0].startsWith("b:")) { list.classList.add("short"); renderBoard(body, keys[0].slice(2)); }
      else if (keys.length) {
        const p = document.createElement("div"); p.className = "sp-empty small"; p.innerHTML = `<p>${keys.length} selected</p><p class="faint">Use the bar above the selection to style it.</p>`; body.append(p);
        const boards = keys.filter((k) => k.startsWith("b:")).map((k) => k.slice(2)).filter((f) => D.canvas.boards[f]);
        if (design && !slides && boards.length > 1) renderColours(body, boards, !!D.readOnly);
      }
      else {
        const p = document.createElement("div");
        p.className = "sp-empty";
        p.innerHTML = design ? `<p>Nothing selected</p><p class="faint">${touchOnly() ? "Double-tap" : "Double-click"} any element in an artboard to edit it here.</p>` : `<p>Nothing selected</p><p class="faint">${touchOnly() ? "Tap" : "Click"} an item on the whiteboard, or a layer above.</p>`;
        body.append(p);
      }
    }
    // The row of what was selected comes in sight, once the list has the height it gets above.
    if (scroll != null) list.scrollTop = scroll;
    const now = [...sel].join(" ");
    if (now && now !== P.selWas) P.scrollTo = true;
    P.selWas = now;
    const onRow = P.scrollTo && list.querySelector(".layer.on");
    if (onRow) { onRow.scrollIntoView({ block: "nearest" }); P.scrollTo = false; }
  }

  function addNode(n, depth, add, sel) {
    if (n.tag === "x-dc") { for (const k of n.kids) addNode(k, depth, add, sel); return; }
    const key = `e:${n.file}|${n.run.join(".")}`;
    const hasKids = n.kids.some((k) => k.tag !== "x-dc" || k.kids.length);
    const open = P.expanded.has(key);
    add(row({ key, depth, icon: ROLE_ICONS[n.role] || "frame", label: n.role, words: n.words, caret: hasKids ? (open ? "open" : "closed") : null, on: sel.has(key), made: n.made, locked: n.locked }));
    if (open) for (const k of n.kids) addNode(k, depth + 1, add, sel);
  }

  function row({ key, depth, icon: ic, label, words, caret, on, made, locked }) {
    const el = document.createElement("div");
    el.className = "layer" + (on ? " on" : "") + (made ? " made" : "");
    el.dataset.key = key;
    el.setAttribute("role", "treeitem");
    el.setAttribute("aria-level", String(depth + 1));
    el.setAttribute("aria-selected", String(!!on));
    el.setAttribute("tabindex", "-1");
    if (caret) el.setAttribute("aria-expanded", String(caret === "open"));
    el.style.paddingLeft = 6 + depth * 14 + "px";
    const w = String(words || "").replace(/\s+/g, " ").trim();
    el.innerHTML = `<span class="lcaret">${caret ? icon(caret === "open" ? "down" : "right", 12) : ""}</span><span class="lic">${icon(ic, 13)}</span>`
      + `<span class="lname">${esc(label)}</span>${w ? `<span class="lwords">“${esc(w.length > 40 ? w.slice(0, 39) + "…" : w)}”</span>` : ""}`
      + (made ? '<span class="ltag" title="Made by a script: ask your agent to change it">script</span>' : "")
      + (locked ? `<span class="llock" role="img" aria-label="Locked">${icon("lock", 11)}</span>` : "");
    return el;
  }
  function note(text, depth) {
    const el = document.createElement("div");
    el.className = "layer note";
    el.style.paddingLeft = 26 + depth * 14 + "px";
    el.textContent = text;
    return el;
  }

  function onLayerClick(e) {
    const r = e.target.closest(".layer[data-key]");
    if (!r) return;
    const key = r.dataset.key;
    if (e.target.closest(".lcaret") && r.hasAttribute("aria-expanded")) {
      if (P.expanded.has(key)) P.expanded.delete(key); else P.expanded.add(key);
      render();
      return;
    }
    if (key.startsWith("i:")) { host.select([key.slice(2)]); host.show?.(key.slice(2)); render(); return; }
    if (key.startsWith("n:") || key.startsWith("b:")) {
      D.E.select([key]);
      if (key.startsWith("b:")) { const file = key.slice(2); if (!P.expanded.has(key)) { P.expanded.add(key); } D.showBoard?.(file); }
      render();
      return;
    }
    const [file, p] = key.slice(2).split("|");
    const run = p.split(".").map(Number);
    const b = D.canvas.boards[file];
    if (b && !D.frameReady(file)) D.showBoard(file);
    inside.select(file, run);
  }

  // The layers by keyboard: up and down go along the rows, right opens one and then goes in, left closes it and then goes
  // out, Return or Space selects it. (The menu and the order of the selected one: keyboard.js.)
  const rove = (list, to) => { for (const x of list.querySelectorAll('.layer[tabindex="0"]')) x.setAttribute("tabindex", "-1"); to?.setAttribute("tabindex", "0"); };
  function onLayerKey(e) {
    const list = e.target.closest(".sp-layers"), rows = [...list.querySelectorAll(".layer[data-key]")];
    const at = rows.indexOf(e.target.closest(".layer[data-key]")), r = rows[at], deep = (x) => Number(x?.getAttribute("aria-level"));
    const goTo = (x) => { if (x) { rove(list, x); x.focus(); x.scrollIntoView({ block: "nearest" }); } return true; };
    if (at < 0) return /^(Arrow|Home|End|Enter| )/.test(e.key);      // (its rows are on their way: the key moves nothing behind the panel)
    const open = r.getAttribute("aria-expanded"), turn = () => { if (P.expanded.has(r.dataset.key)) P.expanded.delete(r.dataset.key); else P.expanded.add(r.dataset.key); render(); return true; };
    switch (e.key) {
      case "ArrowDown": return goTo(rows[at + 1]);
      case "ArrowUp": return goTo(rows[at - 1]);
      case "Home": return goTo(rows[0]);
      case "End": return goTo(rows.at(-1));
      case "ArrowRight": return open === "false" ? turn() : open && deep(rows[at + 1]) > deep(r) ? goTo(rows[at + 1]) : true;
      case "ArrowLeft": return open === "true" ? turn() : goTo(rows.slice(0, at).reverse().find((x) => deep(x) < deep(r)));
      case "Enter": case " ": r.click(); return true;
      default: return false;
    }
  }

  async function loadLayers(file) {
    if (P.loading.has(file)) return;
    const ask = {};
    P.loading.set(file, ask);
    let got = [];
    try { got = await inside.layers(file); } catch {}
    if (P.loading.get(file) !== ask) return;        // asked again since: the board was loaded anew
    P.loading.delete(file);
    P.layers.set(file, got);
    soon();
  }

  function selectedKeys() {
    const s = new Set();
    if (design) {
      for (const k of D.E?.selection() || []) s.add(k);
      if (inside.active) s.add(`e:${inside.state.file}|${inside.state.run.join(".")}`);
    } else for (const id of host.selection()) s.add("i:" + id);
    return s;
  }

  // An element selected inside a board: the board and its parents open in the list.
  function openTo() {
    if (!inside?.active) return;
    const { file, run } = inside.state;
    P.expanded.add("b:" + file);
    for (let i = 1; i < run.length; i++) P.expanded.add(`e:${file}|${run.slice(0, i).join(".")}`);
    P.scrollTo = true;
  }

  // ---------- a board selected

  function renderBoard(body, file) {
    const b = D.canvas.boards[file];
    if (!b) return;
    const s = section(body, "Artboard");
    // Size and place as fields (a phone screen is 390 × 844), with the common sizes a pick away.
    const ro = !!D.readOnly || !!b.locked;
    const set = (v, label) => D.commit([{ op: "board.update", file, set: v }], { label });
    // A new size that would lay it over another artboard it was clear of: it goes to the nearest clear spot, in place
    // when that is clear, else right of its row or under it (as a copy goes, duplicateSpot), and says so.
    const resize = (v) => {
      const u = { x: b.x, y: b.y, w: v.w ?? b.w, h: v.h ?? b.h }, page = b.page;
      const others = Object.entries(D.canvas.boards).filter(([f, o]) => f !== file && (o.page ?? null) === (page ?? null)).map(([, o]) => o);
      const over = (a) => others.some((o) => a.x < o.x + o.w && o.x < a.x + a.w && a.y < o.y + o.h && o.y < a.y + a.h);
      if (!over(u) || over(b)) { set(v, "Resize"); return; }
      const from = { ...u, x: u.x - u.w - 80 }, { dx, dy } = duplicateSpot(from, others, 80);
      set({ ...v, x: Math.round(from.x + dx), y: Math.round(from.y + dy) }, "Resize");
      toast("Resized, and moved to clear space so it covers no other artboard");
    };
    const pair = (...kids) => { const p = document.createElement("div"); p.className = "sp-pair"; p.append(...kids); return p; };
    const r = (v) => Math.round(v);
    const size = `${r(b.w)}x${r(b.h)}`;
    const presets = BOARD_SIZES.some(([, v]) => v === size) ? BOARD_SIZES : [...BOARD_SIZES, [`Custom ${r(b.w)} × ${r(b.h)}`, size]];
    s.append(
      field("Name", textOut(b.title || file)),
      field("Size", select(presets, size, (v) => { const [w, h] = v.split("x").map(Number); resize({ w, h }); }, ro, "board-size")),
      field("", pair(numIn(r(b.w), "W", (v) => resize({ w: v }), ro, { min: 40 }), numIn(r(b.h), "H", (v) => resize({ h: v }), ro, { min: 40 }))),
      field("Position", pair(numIn(r(b.x), "X", (v) => set({ x: v }, "Move"), ro), numIn(r(b.y), "Y", (v) => set({ y: v }, "Move"), ro))),
    );
    if (!slides) {
      const row = field("Background", colorIn("", () => {}, true));
      s.append(row);
      D.boardText(file).then((text) => {
        if (!s.isConnected || typeof text !== "string") return;
        const g = groundOf(text, b);
        row.replaceWith(field("Background", colorIn(g.colour || "", (to) => {
          if (g.path) return inside.commitEditsMany([[file, () => ({ edits: [{ path: g.path, tag: g.tag, style: { background: null, "background-color": to } }] })]], "Background").then(() => render());
          // (read again: the text may have changed since)
          return D.boardText(file).then((now) => { if (D.commit([{ op: "board.html", file, html: withGround(now, to), base: textHash(now) }], { html: { [file]: now }, label: "Background" })) render(); });
        }, ro, { system: true })));
      }, () => {});
    }
    const p = document.createElement("p");
    p.className = "sp-hint";
    p.textContent = `${touchOnly() ? "Double-tap" : "Double-click"} inside the artboard to select one of its elements.`;
    s.append(p);
    if (!slides) renderColours(body, [file], ro);
    if (hooks.exportBoard) {
      const ex = section(body, "Export");
      const x = document.createElement("button");
      x.type = "button";
      x.className = "text-btn sp-row-btn";
      x.innerHTML = `${icon("download", 15)}Artboard as PNG`;
      x.addEventListener("click", () => hooks.exportBoard(file));
      ex.append(x);
    }
  }

  // Colours: what the artboards picked are painted with, most used first; one changed here changes everywhere it is
  // used in them (Figma's selection colours), each artboard one step.
  function renderColours(body, files, ro) {
    const s = section(body, files.length > 1 ? `Colours in these ${files.length}` : "Colours");
    const hint = document.createElement("p");
    hint.className = "sp-hint";
    hint.textContent = "Reading…";
    s.append(hint);
    Promise.all(files.map((f) => D.boardText(f).then((t) => t, () => null))).then((texts) => {
      if (!s.isConnected) return;
      const all = new Map();
      for (const t of texts) if (t) for (const c of coloursOf(t)) { const k = toHex(c.colour) || c.colour.toLowerCase(), o = all.get(k); if (o) o.n += c.n; else all.set(k, { ...c }); }
      const list = [...all.values()].sort((a, b) => b.n - a.n).slice(0, 10);
      if (!list.length) { hint.textContent = "No colours of their own yet."; return; }
      hint.remove();
      for (const c of list) s.append(field(`${c.n}×`, colorIn(c.colour, async (to) => {
        await inside.commitEditsMany(files.map((f) => [f, (text) => recolour(text, c.colour, to)]), "Change colour");
        render();
      }, ro, { system: true })));
    });
  }

  // ---------- an element selected inside a board

  function renderElement(body) {
    const st = inside.state, info = st.info, c = info.cs, n = st.node;
    const ro = !inside.editable;
    const head = document.createElement("div");
    head.className = "sp-banner-wrap";
    if (inside.readOnly) head.append(banner("Read-only. Duplicate to edit.", "Duplicate to edit", () => hooks.duplicate?.()));
    else if (!st.src) head.append(banner("A script made this. Ask your agent to change it.", "Ask agent", () => hooks.ask?.(`About ${inside.describe()} in ${boardName(st.file)}: `)));
    else if (n?.locked) head.append(banner("Locked.", "Unlock", () => inside.commit({ attrs: { "data-oa-locked": null } }, "Unlock", { lockToggle: true })));
    if (head.childNodes.length) body.append(head);

    // Align: where it sits in its parent.
    const al = document.createElement("div");
    al.className = "sp-align";
    const parentFlex = /flex/.test(info.parent?.display || ""), row = parentFlex && !/column/.test(info.parent?.dir || "");
    const aligns = [
      ["alignObjLeft", "Align left", row ? { "align-self": null, "margin-left": "0", "margin-right": "auto" } : { "margin-left": "0", "margin-right": "auto" }],
      ["alignObjCenter", "Align centre", { "margin-left": "auto", "margin-right": "auto" }],
      ["alignObjRight", "Align right", { "margin-left": "auto", "margin-right": "0" }],
      ["alignObjTop", "Align top", { "align-self": "flex-start" }],
      ["alignObjMiddle", "Align middle", { "align-self": "center" }],
      ["alignObjBottom", "Align bottom", { "align-self": "flex-end" }],
    ];
    const WHICH = { alignObjLeft: "left", alignObjCenter: "center", alignObjRight: "right", alignObjTop: "top", alignObjMiddle: "middle", alignObjBottom: "bottom" };
    for (const [ic, label, patch] of aligns) {
      // The same as ⌥A ⌥H ⌥D ⌥W ⌥V ⌥S: a box placed freely moves to the edge or the middle of its parent.
      const b = iconBtn(ic, label, () => (inside.align ? inside.align(WHICH[ic]) : inside.commit({ style: patch }, label)), ro);
      al.append(b);
    }
    body.append(al);

    // A picture: how it fills its box, a new one, and words for who can't see it. No text settings.
    const pic = info.attrs?.["data-oa-image"] != null || info.tag === "img";
    const media = pic || /^(video|canvas|iframe|audio)$/.test(info.tag); // an svg icon keeps Text: its colour
    if (pic || info.tag === "video") {
      const s = section(body, info.tag === "video" ? "Video" : "Picture");
      if (info.tag === "img" || info.tag === "video") {
        const fit = ["cover", "contain"].includes(c["object-fit"]) ? c["object-fit"] : "fill";
        s.append(field("Fit", select([["Fill the box, crop", "cover"], ["Show all of it", "contain"], ["Stretch", "fill"]], fit, (v) => inside.commit({ style: { "object-fit": v === "fill" ? null : v } }, "Fit"), ro)));
      }
      if (pic && inside.addPicture) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "text-btn sp-row-btn";
        b.disabled = ro;
        b.innerHTML = `${icon("image", 15)}${info.tag === "img" ? "Replace picture" : "Add picture"}`;
        b.addEventListener("click", () => inside.addPicture());
        s.append(b);
      }
      if (info.tag === "img") {
        const alt = document.createElement("input");
        alt.className = "sp-input";
        alt.placeholder = "What the picture shows";
        alt.value = info.attrs?.alt || "";
        alt.disabled = ro;
        alt.setAttribute("aria-label", "Alt text");
        onCommit(alt, () => inside.commit({ attrs: { alt: alt.value.trim() || null } }, "Alt text"));
        s.append(field("Alt text", alt));
      }
    }

    // Text
    const texty = !media && (info.leaf || /^h[1-6]$|^(p|span|a|button|label|li)$/.test(info.tag));
    if (texty) {
      const s = section(body, "Text");
      const size = Math.round(parseFloat(c["font-size"]) || 16), weight = Number(c["font-weight"]) || 400;
      const ts = TEXT_STYLES.find(([, sz, w]) => sz === size && (w >= 600) === (weight >= 600));
      const own = systemUsed(), had = styleOn(info), of = (nm) => own.styles.find((x) => `ds ${x.name}` === nm);
      if (own?.styles.length) {
        const [opts, v, fn] = slides && host.textStyle ? host.textStyle(info) : [[["Custom", ""]], "", () => {}];
        s.append(field("Text style", select([...own.styles.map((x) => [`${x.name}${x.size ? `  ${x.size}` : ""}`, `ds ${x.name}`]), ...opts], had ? `ds ${had.name}` : v, (nm) => (of(nm) ? inside.systemStyle(of(nm)) : fn(nm)), ro, "textStyle")));
      } else if (slides && host.textStyle) { const [opts, v, fn] = host.textStyle(info); s.append(field("Text style", select(opts, v, fn, ro, "textStyle"))); }
      else s.append(field("Text style", select([...TEXT_STYLES.map(([nm, sz]) => [`${nm}  ${sz}`, nm]), ...(ts ? [] : [["Custom", ""]])], ts ? ts[0] : "", (v) => {
        const t = TEXT_STYLES.find(([nm]) => nm === v);
        if (t) inside.commit({ style: { "font-size": t[1] + "px", "font-weight": String(t[2]) } }, "Text style");
      }, ro, "textStyle")));
      const fam = firstFont(c["font-family"]);
      const fonts = (own?.fonts || []).map((f) => [`${f.first}  (${f.name})`, fontCss(f)]), face = fontOn(info);
      s.append(field("Font", select([...fonts, ...uniq([fam, ...FONTS]).map((f) => [f, f])], face ? fontCss(face) : fam, (v) => inside.commit({ style: { "font-family": fonts.some((f) => f[1] === v) ? v : fontStack(v) } }, "Font"), ro)));
      s.append(field("Weight", select(WEIGHTS.map(([nm, w]) => [nm, String(w)]), String(Math.round(weight / 100) * 100), (v) => inside.commit({ style: { "font-weight": v } }, "Weight"), ro)));
      s.append(field("Size", numIn(size, "px", (v) => inside.commit({ style: { "font-size": v + "px" } }, "Text size"), ro, { min: 1 })));
      const sp = document.createElement("div");
      sp.className = "sp-pair";
      sp.append(
        wordIn(lineHeight(c), "line height", (v) => inside.commit({ style: { "line-height": v || null } }, "Line height"), ro, "lineHeight"),
        wordIn(c["letter-spacing"] === "normal" ? "normal" : c["letter-spacing"], "letter spacing", (v) => inside.commit({ style: { "letter-spacing": v || null } }, "Letter spacing"), ro, "letterSpacing"),
      );
      s.append(field("Spacing", sp));
      s.append(field("Colour", colorIn(c.color, (v) => inside.commit({ style: { color: v } }, "Text colour"), ro, { system: true, name: info.names?.color })));
      const ta = document.createElement("div");
      ta.className = "sp-seg";
      for (const [ic, v, label] of [["alignLeft", "left", "Left"], ["alignCenter", "center", "Centre"], ["alignRight", "right", "Right"], ["alignJustify", "justify", "Justify"]]) {
        const b = iconBtn(ic, label, () => inside.commit({ style: { "text-align": v } }, "Align text"), ro);
        b.setAttribute("aria-pressed", String(c["text-align"] === v || (v === "left" && c["text-align"] === "start")));
        ta.append(b);
      }
      s.append(field("Align", ta));
    }

    // Size
    const own = Object.fromEntries(parseStyle(info.style));
    const sz = section(body, "Size");
    const mode = (dim) => {
      const v = own[dim];
      if (!v || v === "auto" || v === "fit-content" || v === "max-content") return "hug";
      if (v === "100%" || v === "stretch") return "fill";
      return "fixed";
    };
    for (const [dim, label] of [["width", "Width"], ["height", "Height"]]) {
      const pair = document.createElement("div");
      pair.className = "sp-pair";
      const cur = Math.round(parseFloat(info.rect[dim === "width" ? "w" : "h"]) || 0);
      pair.append(
        numIn(cur, "px", (v) => inside.commit({ style: { [dim]: v + "px" } }, `${label}`), ro, { min: 0 }),
        select([["Fixed", "fixed"], ["Hug", "hug"], ["Fill", "fill"]], mode(dim), (v) => {
          const flexMain = parentFlex && ((dim === "width") === row);
          const patch = v === "fixed" ? { [dim]: cur + "px" } : v === "hug" ? { [dim]: dim === "width" ? "fit-content" : null, ...(flexMain ? { flex: null } : {}) }
            : flexMain ? { flex: "1 1 0", [dim]: null } : { [dim]: "100%" };
          inside.commit({ style: patch }, label);
        }, ro),
      );
      sz.append(field(label, pair));
    }
    const pos = c.position === "static" ? "static" : c.position;
    // a slide doesn't scroll, so Sticky and Fixed mean nothing there
    const POS = slides ? [["In the flow", "static"], ["Nudged", "relative"], ["Free", "absolute"]] : [["Inline", "static"], ["Relative", "relative"], ["Absolute", "absolute"], ["Sticky", "sticky"], ["Fixed", "fixed"]];
    if (!POS.some(([, v]) => v === pos)) POS.push([cap(pos), pos]);
    sz.append(field("Position", select(POS, pos, (v) => inside.commit({ style: { position: v === "static" ? null : v } }, "Position"), ro)));
    if (c.position === "absolute" || c.position === "relative") {
      const pair = document.createElement("div");
      pair.className = "sp-pair";
      pair.append(numIn(Math.round(parseFloat(c.left) || 0), "x", (v) => inside.commit({ style: { left: v + "px" } }, "Position"), ro), numIn(Math.round(parseFloat(c.top) || 0), "y", (v) => inside.commit({ style: { top: v + "px" } }, "Position"), ro));
      sz.append(field("", pair));
    }
    if (parentFlex) sz.append(field("Grow", numIn(Number(c["flex-grow"]) || 0, "", (v) => inside.commit({ style: { "flex-grow": String(v) } }, "Grow"), ro, { min: 0, step: 1 })));

    // Layout
    const lay = section(body, "Layout");
    const isFlex = /flex/.test(c.display);
    if (info.kids) {
      const dir = document.createElement("div");
      dir.className = "sp-seg";
      for (const [ic, v, label] of [["row", "row", "Row"], ["column", "column", "Column"]]) {
        const b = iconBtn(ic, label, () => inside.commit({ style: { display: c.display === "inline-flex" ? "inline-flex" : "flex", "flex-direction": v } }, "Direction"), ro);
        b.setAttribute("aria-pressed", String(isFlex && (c["flex-direction"] || "row").startsWith(v)));
        dir.append(b);
      }
      lay.append(field("Direction", dir));
      if (isFlex) {
        const g = (c["flex-direction"] || "").startsWith("column") ? c["row-gap"] : c["column-gap"];
        lay.append(field("Gap", numIn(Math.round(parseFloat(g) || 0), "px", (v) => inside.commit({ style: { gap: v + "px" } }, "Gap"), ro, { min: 0 })));
        lay.append(field("Align", select([["Start", "flex-start"], ["Centre", "center"], ["End", "flex-end"], ["Stretch", "stretch"], ["Baseline", "baseline"]], normAlign(c["align-items"]), (v) => inside.commit({ style: { "align-items": v } }, "Align items"), ro)));
        lay.append(field("Justify", select([["Start", "flex-start"], ["Centre", "center"], ["End", "flex-end"], ["Space between", "space-between"], ["Space around", "space-around"]], normAlign(c["justify-content"]), (v) => inside.commit({ style: { "justify-content": v } }, "Justify"), ro)));
      }
    }
    for (const [prop, label] of [["padding", "Padding"], ["margin", "Margin"]]) lay.append(sidesField(prop, label, c, ro));

    // Appearance
    const ap = section(body, "Appearance");
    const bg = c["background-color"];
    ap.append(field("Fill", colorIn(bg, (v) => inside.commit({ style: { "background-color": v || null, ...(v ? {} : { background: null }) } }, "Fill"), ro, { none: true, system: true, name: info.names?.["background-color"] })));
    const op = document.createElement("div");
    op.className = "sp-pair op";
    const pct = Math.round((Number(c.opacity) || 0) * 100);
    const range = document.createElement("input");
    range.type = "range"; range.min = "0"; range.max = "100"; range.value = String(pct); range.disabled = ro;
    range.setAttribute("aria-label", "Opacity");
    const opNum = numIn(pct, "%", (v) => inside.commit({ style: { opacity: v >= 100 ? null : String(v / 100) } }, "Opacity"), ro, { min: 0, max: 100 });
    range.addEventListener("input", () => { opNum.querySelector("input").value = range.value; inside.preview({ style: { opacity: String(range.value / 100) } }); });
    range.addEventListener("change", () => inside.commit({ style: { opacity: Number(range.value) >= 100 ? null : String(range.value / 100) } }, "Opacity"));
    op.append(opNum, range);
    ap.append(field("Opacity", op));
    ap.append(radiusField(c, ro));
    const bs = c["border-top-style"], bw = Math.round(parseFloat(c["border-top-width"]) || 0);
    const bseg = document.createElement("div");
    bseg.className = "sp-seg";
    for (const [ic, v, label] of [["none", "none", "No border"], ["bsolid", "solid", "Solid"], ["bdashed", "dashed", "Dashed"], ["bdotted", "dotted", "Dotted"]]) {
      const b = iconBtn(ic, label, () => inside.commit({ style: v === "none" ? { border: null, "border-style": null, "border-width": null, "border-color": null } : { "border-style": v, "border-width": (bw || 1) + "px", "border-color": bw ? toHex(c["border-top-color"]) : "#d0d5dd" } }, "Border"), ro);
      b.setAttribute("aria-pressed", String((bs === "none" || !bw) ? v === "none" : bs === v));
      bseg.append(b);
    }
    ap.append(field("Border", bseg));
    if (bs !== "none" && bw) {
      const pair = document.createElement("div");
      pair.className = "sp-pair";
      pair.append(numIn(bw, "px", (v) => inside.commit({ style: { "border-width": v + "px" } }, "Border"), ro, { min: 0 }), colorIn(c["border-top-color"], (v) => inside.commit({ style: { "border-color": v } }, "Border colour"), ro, { system: true, name: info.names?.["border-top-color"] }));
      ap.append(field("", pair));
    }

    // Link
    const ln = section(body, "Link");
    const href = document.createElement("input");
    href.type = "url";
    href.className = "sp-input";
    href.placeholder = info.tag === "a" ? "https://…" : "Select a link to set where it goes";
    href.value = info.attrs?.href || "";
    href.disabled = ro || info.tag !== "a";
    href.setAttribute("aria-label", "Destination");
    onCommit(href, () => { const to = linkTyped(href.value); if (to === false) href.value = info.attrs?.href || ""; else inside.commit({ attrs: { href: to } }, "Link"); });
    ln.append(field("Destination", href));

    // Export
    if (hooks.exportBoard) {
      const ex = section(body, "Export");
      const x = document.createElement("button");
      x.type = "button";
      x.className = "text-btn sp-row-btn";
      x.innerHTML = `${icon("download", 15)}Artboard as PNG`;
      x.addEventListener("click", () => hooks.exportBoard(st.file));
      ex.append(x);
    }
  }

  function sidesField(prop, label, c, ro) {
    const vals = ["top", "right", "bottom", "left"].map((s) => Math.round(parseFloat(c[`${prop}-${s}`]) || 0));
    const same = vals.every((v) => v === vals[0]);
    const apart = P.sides[prop] ?? !same;
    const wrap = document.createElement("div");
    wrap.className = "sp-sides";
    const toggle = iconBtn("sides", "Set each side separately", () => { P.sides[prop] = !apart; render(); }, false);
    toggle.setAttribute("aria-pressed", String(apart));
    if (!apart) {
      wrap.append(numIn(vals[0], "px", (v) => inside.commit({ style: { [prop]: v + "px", ...Object.fromEntries(["top", "right", "bottom", "left"].map((s) => [`${prop}-${s}`, null])) } }, label), ro, { min: prop === "padding" ? 0 : -9999 }), toggle);
    } else {
      const grid = document.createElement("div");
      grid.className = "sp-four";
      ["top", "right", "bottom", "left"].forEach((s, i) => grid.append(numIn(vals[i], s[0].toUpperCase(), (v) => inside.commit({ style: { [`${prop}-${s}`]: v + "px" } }, label), ro, { min: prop === "padding" ? 0 : -9999 })));
      wrap.append(grid, toggle);
    }
    return field(label, wrap);
  }

  function radiusField(c, ro) {
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
    const vals = corners.map((k) => Math.round(parseFloat(c[`border-${k}-radius`]) || 0));
    const same = vals.every((v) => v === vals[0]);
    const apart = P.sides.radius ?? !same;
    const wrap = document.createElement("div");
    wrap.className = "sp-sides";
    const toggle = iconBtn("corners", "Set each corner separately", () => { P.sides.radius = !apart; render(); }, false);
    toggle.setAttribute("aria-pressed", String(apart));
    if (!apart) wrap.append(numIn(vals[0], "px", (v) => inside.commit({ style: { "border-radius": v + "px", ...Object.fromEntries(corners.map((k) => [`border-${k}-radius`, null])) } }, "Radius"), ro, { min: 0 }), toggle);
    else {
      const grid = document.createElement("div");
      grid.className = "sp-four";
      corners.forEach((k, i) => grid.append(numIn(vals[i], ["↖", "↗", "↘", "↙"][i], (v) => inside.commit({ style: { [`border-${k}-radius`]: v + "px" } }, "Radius"), ro, { min: 0 })));
      wrap.append(grid, toggle);
    }
    return field("Radius", wrap);
  }

  // ---------- code

  function renderCode(body) {
    if (!design || !inside.active) {
      const p = document.createElement("div");
      p.className = "sp-empty";
      p.innerHTML = `<p>No element selected</p><p class="faint">${touchOnly() ? "Double-tap" : "Double-click"} an element ${slides ? "on the slide" : "in an artboard"} to see its code.</p>`;
      body.append(p);
      return;
    }
    const st = inside.state, info = st.info;
    const ro = !inside.editable;
    const head = document.createElement("div");
    head.className = "sp-code-head";
    const words = String(info.text || "").replace(/\s+/g, " ").trim();
    head.innerHTML = `<code>&lt;${esc(info.tag)}&gt;</code>${words ? ` <span class="faint">“${esc(words.length > 40 ? words.slice(0, 39) + "…" : words)}”</span>` : ""}`;
    body.append(head);
    if (!st.src) body.append(banner("A script made this. Ask your agent to change it.", "Ask agent", () => hooks.ask?.(`About ${inside.describe()} in ${boardName(st.file)}: `)));
    else if (inside.readOnly) body.append(banner("Read-only. Duplicate to edit.", "Duplicate to edit", () => hooks.duplicate?.()));
    if (info.leaf) {
      const w = document.createElement("textarea");
      w.className = "sp-code words";
      w.value = info.text || "";
      w.rows = Math.min(6, Math.max(1, w.value.split("\n").length));
      w.readOnly = ro;
      w.setAttribute("aria-label", "Text");
      onCommit(w, () => { if (w.value !== info.text) inside.commit({ text: w.value }, "Edit text"); }, true);
      const lab = document.createElement("div");
      lab.className = "sp-code-label";
      lab.textContent = "Text";
      body.append(lab, w);
    }
    const lab = document.createElement("div");
    lab.className = "sp-code-label";
    lab.innerHTML = `Style <span class="faint">${ro ? "" : "· saved when you click away or press " + (navigator.platform?.includes("Mac") ? "⌘" : "Ctrl+") + "Enter"}</span>`;
    const css = document.createElement("textarea");
    css.className = "sp-code";
    css.spellcheck = false;
    const shownStyle = st.srcStyle ?? info.style;
    const decls = parseStyle(shownStyle);
    css.value = decls.map(([p, v]) => `${p}: ${v};`).join("\n");
    css.rows = Math.max(3, decls.length + 1);
    css.readOnly = ro;
    css.setAttribute("aria-label", "Style");
    css.placeholder = ro ? "" : "color: #1b2a4a;";
    onCommit(css, () => {
      const next = styleText(parseStyle(css.value));
      if (next !== styleText(parseStyle(shownStyle))) inside.commit({ css: next }, "Edit CSS");
    }, true);
    body.append(lab, css);
    for (const g of info.inherited || []) {
      const h = document.createElement("div");
      h.className = "sp-code-from";
      h.innerHTML = `From <code>&lt;${esc(g.tag)}&gt;</code>`;
      const t = document.createElement("div");
      t.className = "sp-code-inh";
      t.innerHTML = g.decls.map(([p, v]) => `<div><span>${esc(p)}</span><code>${esc(v)}</code></div>`).join("");
      body.append(h, t);
    }
  }

  // ---------- tweaks

  // One ask at a time: the panel is drawn again while it waits. A change heard meanwhile is asked for after it.
  let tweaksAsking = false, tweaksAgain = false, tweaksFailed = 0;
  async function loadTweaks() {
    if (tweaksAsking) { tweaksAgain = true; return; }
    tweaksAsking = true;
    tweaksAgain = false;
    let later = 0;
    try {
      const res = await fetch(`/api/artifacts/${encodeURIComponent(D.id)}/tweaks`);
      // The site couldn't answer just now (a 502 or 503 says so): asked again a little later, so the panel never says
      // a design has no tweaks for that.
      if (res.status >= 500 && tweaksFailed < 4) later = 2000 * 2 ** tweaksFailed++;
      else { tweaksFailed = 0; P.tweaks = res.ok ? await res.json() : { tweaks: [], values: {} }; }
    } catch { P.tweaks = { tweaks: [], values: {} }; }
    if (later) { setTimeout(() => { tweaksAsking = false; loadTweaks(); }, later); return; }
    tweaksAsking = false;
    if (tweaksAgain) { loadTweaks(); return; }
    inside.setTweaks(cssOf(P.tweaks.tweaks, P.tweaks.values));
    if (P.tab === "tweaks") soon();
  }

  function renderTweaks(body) {
    if (!P.tweaks) { loadTweaks(); body.append(Object.assign(document.createElement("p"), { className: "sp-empty-line", textContent: "Loading…" })); return; }
    const T = P.tweaks;
    if (!T.tweaks.length) {
      const p = document.createElement("p");
      p.className = "sp-empty-line";
      p.textContent = "No tweaks yet. Ask your agent to add some, and they show up here.";
      body.append(p);
      return;
    }
    const ro = D.readOnly;
    const wrap = document.createElement("div");
    wrap.className = "sp-tweaks";
    for (const t of T.tweaks) {
      const v = valueOf(t, T.values);
      const set = (nv, save = true) => {
        // P.tweaks, not T: a reload (an agent changed the tweaks) may have replaced it since this was drawn.
        const now = P.tweaks || T;
        now.values = { ...now.values, [t.id]: nv };
        inside.setTweaks(cssOf(now.tweaks, now.values));
        if (save) saveTweaks({ values: { [t.id]: nv } });
      };
      let ctl;
      if (t.type === "color") ctl = colorIn(v, (nv) => { set(nv); render(); }, ro);
      else if (t.type === "number") {
        ctl = document.createElement("div");
        ctl.className = "sp-pair op";
        const r = document.createElement("input");
        r.type = "range"; r.min = String(t.min ?? 0); r.max = String(t.max ?? 100); r.step = String(t.step ?? 1); r.value = String(v); r.disabled = ro;
        r.setAttribute("aria-label", t.label);
        const num = numIn(v, t.unit || "", (nv) => { set(nv); render(); }, ro, { min: t.min, max: t.max, step: t.step, float: true });
        r.addEventListener("input", () => { num.querySelector("input").value = r.value; set(Number(r.value), false); });
        r.addEventListener("change", () => set(Number(r.value)));
        ctl.append(num, r);
      } else if (t.type === "select") ctl = select(t.options.map((o) => [o.label, o.value]), v, (nv) => set(nv), ro);
      else if (t.type === "toggle") {
        ctl = document.createElement("button");
        ctl.type = "button";
        ctl.className = "sp-switch";
        ctl.setAttribute("role", "switch");
        ctl.setAttribute("aria-checked", String(!!v));
        ctl.setAttribute("aria-label", t.label);
        ctl.disabled = ro;
        ctl.addEventListener("click", () => { set(!v); render(); });
      } else {
        ctl = document.createElement("input");
        ctl.className = "sp-input";
        ctl.value = v;
        ctl.disabled = ro;
        onCommit(ctl, () => set(ctl.value));
      }
      const f = field(t.label, ctl);
      if (t.description) f.title = t.description;
      wrap.append(f);
    }
    const foot = document.createElement("div");
    foot.className = "sp-tweaks-foot";
    const changed = Object.keys(T.values).length > 0;
    foot.innerHTML = `<span class="faint">${changed ? "Your values show on every artboard" : "Your agent's values"}</span>`;
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "text-btn";
    reset.textContent = "Reset";
    reset.disabled = ro || !changed;
    reset.addEventListener("click", () => {
      T.values = {};
      inside.setTweaks(cssOf(T.tweaks, T.values));
      render();
      saveTweaks({ reset: true });
    });
    foot.append(reset);
    body.append(wrap, foot);
  }

  let saver = null;
  function saveTweaks(body) {
    if (!saver) {
      saver = tweakSaver({ url: `/api/artifacts/${encodeURIComponent(D.id)}/tweaks`, client: D.CLIENT, say: (m) => toast(m, { error: true }) });
      addEventListener("pagehide", saver.leave);
    }
    saver.save(body);
  }

  // ---------- small form parts

  // ---------- the design system a design or a deck uses: its tokens.css loads first in every board and slide

  const artifactId = () => decoded((location.pathname.match(/^\/a\/([^/]+)/) || [])[1] || "");
  function systemSection(body) {
    const s = section(body, "Design system");
    s.classList.add("sp-ds");
    if (!P.sys) {
      P.sys = { loading: true };
      Promise.all([fetch("/api/artifacts").then((r) => r.json()), fetch(`/api/artifacts/${encodeURIComponent(artifactId())}`).then((r) => r.json())])
        .then(([all, me]) => { P.sys = { list: (Array.isArray(all) ? all : []).filter((a) => a.type === "design-system"), cur: me.designSystem || "", ro: !!me.readOnly }; soon(); })
        .catch(() => { P.sys = { list: [], cur: "" }; soon(); });
    }
    if (P.sys.loading) { s.append(note("Loading…", 0)); return; }
    const opts = [["None", ""], ...P.sys.list.map((a) => [a.title, a.id])];
    if (P.sys.cur && !P.sys.list.some((a) => a.id === P.sys.cur)) opts.push([`${P.sys.cur} (deleted)`, P.sys.cur]);
    s.append(field("Uses", select(opts, P.sys.cur, async (v) => {
      try {
        const r = await fetch(`/api/artifacts/${encodeURIComponent(artifactId())}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ designSystem: v || null }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Couldn't change it. Try again.");
        P.sys.cur = v;
        toast(v ? `Uses “${opts.find((o) => o[1] === v)[0]}” now: its colours and type are ready in every ${slides ? "slide" : "artboard"}` : "Uses no design system now");
        hooks.systemChanged?.(v);
      } catch (e) { toast(e.message, { error: true }); }
    }, P.sys.ro || !!inside?.readOnly, "design-system")));
    if (!P.sys.list.length) s.append(Object.assign(document.createElement("p"), { className: "sp-empty-line", textContent: "No design systems yet. Make one from + New." }));
    else if (P.sys.cur) {
      const a = document.createElement("a");
      a.className = "text-btn sp-dslink";
      a.href = `/a/${encodeURIComponent(P.sys.cur)}`;
      a.target = "_blank";
      a.textContent = "Open the design system";
      s.append(a);
    }
  }

  function section(body, title) {
    const s = document.createElement("section");
    s.className = "sp-sec";
    s.innerHTML = `<h3>${esc(title)}</h3>`;
    body.append(s);
    return s;
  }
  function field(label, ctl) {
    const f = document.createElement("div");
    f.className = "sp-field";
    const l = document.createElement("span");
    l.className = "sp-label";
    l.textContent = label;
    f.append(l, ctl);
    // What a screen reader calls each control: the field, and which side or corner of it.
    if (label) { f.setAttribute("role", "group"); f.setAttribute("aria-label", label); }
    for (const c of f.querySelectorAll("input, select, textarea")) {
      const now = c.getAttribute("aria-label"), part = PARTS[c.parentElement?.querySelector(".unit")?.textContent];
      if (SIDES[now]) c.setAttribute("aria-label", SIDES[now]);
      else if (!now || now === "Value") c.setAttribute("aria-label", part ? `${label}, ${part}` : label);
    }
    return f;
  }
  function textOut(t) { const s = document.createElement("span"); s.className = "sp-out"; s.textContent = t; return s; }
  function banner(text, action, fn) {
    const b = document.createElement("div");
    b.className = "sp-banner";
    b.innerHTML = `<span>${esc(text)}</span>`;
    if (action) {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "text-btn";
      x.textContent = action;
      x.addEventListener("click", fn);
      b.append(x);
    }
    return b;
  }
  function iconBtn(ic, label, fn, disabled) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "icon-btn";
    b.innerHTML = icon(ic, 15);
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
    if (disabled) b.setAttribute("aria-disabled", "true");
    b.addEventListener("click", () => { if (b.getAttribute("aria-disabled") !== "true") fn(); else if (inside?.readOnly) toast("Read-only. Duplicate to edit."); });
    return b;
  }
  function select(options, value, onChange, disabled, name) {
    const s = document.createElement("select");
    s.className = "sp-select";
    if (name) s.name = name;
    for (const [label, v] of options) {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = label;
      if (v === value) o.selected = true;
      s.append(o);
    }
    if (!options.some(([, v]) => v === value)) s.selectedIndex = -1;
    s.disabled = !!disabled;
    s.addEventListener("change", () => onChange(s.value));
    return s;
  }
  function numIn(value, unit, onSet, disabled, { min, max, step, float } = {}) {
    const w = document.createElement("label");
    w.className = "sp-num";
    const i = document.createElement("input");
    i.type = "text";
    i.inputMode = "decimal";
    i.value = String(value);
    i.disabled = !!disabled;
    i.setAttribute("aria-label", unit && !/^(px|%|x|y|[TRBL↖↗↘↙])$/.test(unit) ? unit : "Value");
    const u = document.createElement("span");
    u.className = "unit";
    u.textContent = unit;
    w.append(i, u);
    // A press in it takes the number along, so what is typed replaces it (a thumb had 120 become 4120); a second one puts the caret.
    let fresh = false;
    i.addEventListener("focus", () => { fresh = true; });
    i.addEventListener("click", () => { if (fresh && i.selectionStart === i.selectionEnd) i.select(); fresh = false; });
    onCommit(i, () => {
      let v = Number(String(i.value).replace(/px|%/g, "").trim());
      if (!Number.isFinite(v)) { i.value = String(value); return; }
      if (!float && !step) v = Math.round(v * 10) / 10;
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      i.value = String(v);
      if (v !== value) onSet(v);
    });
    i.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const cur = Number(i.value) || 0, d = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1) * (step || 1);
      i.value = String(Math.round((cur + d) * 100) / 100);
      i.dispatchEvent(new Event("oa-commit"));
    });
    return w;
  }
  function wordIn(value, label, onSet, disabled) {
    const i = document.createElement("input");
    i.className = "sp-input small";
    i.value = value;
    i.disabled = !!disabled;
    i.setAttribute("aria-label", label);
    i.title = label;
    onCommit(i, () => { const v = i.value.trim(); if (v !== value) onSet(v === "normal" ? null : /^-?[\d.]+$/.test(v) && label === "letter spacing" ? v + "px" : v); });
    return i;
  }
  // system: the design system's colours can be picked, or typed by name; name: the one it comes from, shown in place of its hex
  function colorIn(value, onSet, disabled, { none = false, system = false, name = null } = {}) {
    const hex = toHex(value), own = system ? systemColour(name) : null;
    const empty = !hex || hex === "transparent";
    const w = document.createElement("div");
    w.className = "sp-color";
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "swatch-btn";
    sw.disabled = !!disabled;
    sw.setAttribute("aria-label", "Pick a colour");
    sw.innerHTML = `<span class="swatch${empty ? " none" : ""}" style="background:${esc(empty ? "" : hex)}"></span>`;
    const i = document.createElement("input");
    i.className = "sp-input hex";
    i.value = own ? own.name : empty && none ? "None" : (hex || "").toUpperCase();
    if (own) { i.classList.add("named"); i.title = `${own.name}, from ${systemUsed().title}: ${hex.toUpperCase()}`; }
    i.disabled = !!disabled;
    i.spellcheck = false;
    i.setAttribute("aria-label", "Colour");
    onCommit(i, () => {
      let v = i.value.trim();
      if (!v || /^none$/i.test(v)) { if (none) onSet(null); return; }
      const typed = system && systemColour(v);
      if (typed) { if (typed !== own) onSet(colourCss(typed)); return; }
      if (/^[0-9a-f]{3,8}$/i.test(v)) v = "#" + v;
      if (own || v.toLowerCase() !== String(hex).toLowerCase()) onSet(v);
    });
    sw.addEventListener("click", () => {
      document.querySelector(".pop.sp-pop")?.remove();
      const pop = document.createElement("div");
      pop.className = "pop sp-pop";
      colorPicker(pop, hex, (v) => { pop.remove(); onSet(v); }, { none, system, name });
      document.body.append(pop);
      placeUnder(pop, sw, { align: "right" });
      const off = (e) => { if (!pop.contains(e.target) && e.target !== sw) { pop.remove(); document.removeEventListener("pointerdown", off, true); } };
      document.addEventListener("pointerdown", off, true);
    });
    w.append(sw, i);
    return w;
  }

  // Enter or leaving the field applies it (⌘Enter for a text area); Escape puts it back.
  function onCommit(el, fn, area = false) {
    let start = el.value;
    el.addEventListener("focus", () => { start = el.value; });
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && (!area || e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        // Out of the field first, so the panel can draw what changed.
        const was = start;
        start = el.value;
        if (!area) el.blur();
        if (el.value !== was || !area) fn();
      }
      if (e.key === "Escape") { e.preventDefault(); el.value = start; el.blur(); }
    });
    el.addEventListener("blur", () => { if (el.value !== start) { fn(); start = el.value; } });
    el.addEventListener("oa-commit", () => fn());
  }

  // ---------- live

  onSystem(soon);
  if (design) {
    inside.onChange(() => { if (inside.active) openTo(); if (!inside.active && P.tab === "code") {} soon(); });
    D.on("select", soon);
    D.on("render", () => { if (P.el && P.tab === "properties") soon(); });
    D.on("page", () => { P.layers.clear(); soon(); });
    D.on("frame", (file) => { if (P.layers.has(file) || P.loading.has(file)) { P.layers.delete(file); P.loading.delete(file); soon(); } });
    D.on("boardfile", (file) => { if (P.layers.has(file)) { P.layers.delete(file); soon(); } });
    if (!slides) {
      D.on("tweaks", (evt) => { if (evt.client !== D.CLIENT) { P.tweaks = null; loadTweaks(); } });
      loadTweaks();
    }
  } else {
    host.onRender(soon);
    document.addEventListener("pointerup", () => setTimeout(soon, 0));
    document.addEventListener("keyup", () => setTimeout(soon, 0));
  }

  return { open, close, get isOpen() { return !!P.el; }, render: soon };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const uniq = (a) => [...new Set(a.filter(Boolean))];
const boardName = (file) => file.replace(/\.dc\.html$/, "");
function firstFont(f) { return String(f || "system-ui").split(",")[0].trim().replace(/^["']|["']$/g, ""); }
function fontStack(f) {
  if (f === "system-ui") return "system-ui, sans-serif";
  if (/mono|menlo/i.test(f)) return `${f}, ui-monospace, monospace`;
  if (/georgia|times/i.test(f)) return `${/\s/.test(f) ? `"${f}"` : f}, serif`;
  return `${/\s/.test(f) ? `"${f}"` : f}, system-ui, sans-serif`;
}
function lineHeight(c) {
  const lh = c["line-height"];
  if (!lh || lh === "normal") return "normal";
  const px = parseFloat(lh), fs = parseFloat(c["font-size"]);
  return /px$/.test(lh) && fs ? String(Math.round((px / fs) * 100) / 100) : lh;
}
function normAlign(v) { return v === "start" ? "flex-start" : v === "end" ? "flex-end" : v === "normal" ? "stretch" : v; }
