// OpenRender: the player inside an exported .html (lib/design-out.mjs). It shows a design with no server and no network:
// pages of artboards with their notes to look round in, and any artboard at its own size, with the links between them
// working. Not a module: the export puts this file after notes.js and connectors.js in one script, so everything
// those export is at hand here (drawNote, noteBox, kindOf, place, shownEnds, isLine).
//
// The data (script#design): {title, kind: board | page | design, pages, boards: {file: {title, page, x, y, w, h, radius, play,
// bg, doc}}, order, notes, noteOrder, start, left, nonce, table}. A doc holds marks, or-<nonce>-<n>., for what is in table:
// a data: address, or {t: text} that may hold marks too.
//
// Each artboard runs in a frame of its own, sandboxed as in OpenRender, from its text (srcdoc).

const DATA = JSON.parse(document.getElementById("design").textContent);
const MARK = new RegExp(`or-${DATA.nonce}-(\\d+)\\.`, "g");
const full = (s) => s.replace(MARK, (m, i) => { const e = DATA.table[i]; return e == null ? "" : typeof e === "string" ? e : full(e.t); });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ROW = 200;
const files = Object.keys(DATA.boards);
const on = (page) => files.filter((f) => DATA.boards[f].page === page)
  .sort((a, b) => { const p = DATA.boards[a], q = DATA.boards[b]; return Math.abs(p.y - q.y) > ROW ? p.y - q.y : p.x - q.x; });

const V = { page: DATA.start, file: null, z: 1, x: 0, y: 0, fill: false, items: new Map(), queue: 0, views: {} };

// ---------- the bar

const bar = el("header", "bar");
// A button's words, the ones in brackets left out on a phone.
const worded = (b, text) => { const [, a, long] = /^([^(]*)(?:\((.*)\))?$/.exec(text); b.replaceChildren(a, ...(long ? [el("span", "long", long)] : [])); b.setAttribute("aria-label", a + (long || "")); return b; };
const back = worded(el("button", "btn back"), "← (All artboards)");
const name = el("h1", "name", DATA.title);
const pick = el("select", "pick");
pick.setAttribute("aria-label", DATA.kind === "design" ? "Page" : "Artboard");
const space = el("span", "space");
const fit = el("button", "btn fit");
const about = worded(el("button", "btn about"), "About( this file)");
bar.append(back, name, pick, space, fit, about);
const stage = el("main", "stage"), world = el("div", "world"), player = el("main", "player"), holder = el("div", "holder");
stage.tabIndex = 0;
stage.setAttribute("aria-label", "Artboards: drag to move, scroll or pinch to zoom, open one to use it");
stage.append(world);
player.append(holder);
document.body.append(bar, stage, player);

const say = el("div", "say");
say.setAttribute("role", "status");
document.body.append(say);
let sayT = null;
function tell(text) { say.textContent = text; say.classList.add("on"); clearTimeout(sayT); sayT = setTimeout(() => say.classList.remove("on"), 3600); }

about.addEventListener("click", () => {
  const d = el("dialog", "about-box");
  d.append(el("h2", null, DATA.title));
  const n = files.length;
  d.append(el("p", null, `${n} artboard${n === 1 ? "" : "s"}, exported from OpenRender as one file. It works on its own, with no network.`));
  if (DATA.left.length) {
    d.append(el("h3", null, "Not inside this file"));
    const ul = el("ul");
    for (const l of DATA.left) ul.append(el("li", null, `${l.what}: ${l.why}${l.boards.length ? ` (${l.boards.slice(0, 5).join(", ")}${l.boards.length > 5 ? ` and ${l.boards.length - 5} more` : ""})` : ""}.`));
    d.append(ul);
  }
  const ok = el("button", "btn main", "Close");
  ok.addEventListener("click", () => d.close());
  d.append(ok);
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
});

// ---------- frames

function frameOf(file) {
  const b = DATA.boards[file], f = el("iframe");
  f.setAttribute("sandbox", "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox");
  f.title = b.title;
  f.srcdoc = full(b.doc);
  return f;
}

// ---------- the page of artboards

function show(page) {
  V.page = page;
  world.replaceChildren();
  V.items.clear();
  V.queue = 0;
  const list = new Set(on(page));
  let z = 0;
  for (const file of DATA.order.filter((f) => list.has(f)).concat([...list].filter((f) => !DATA.order.includes(f)))) {
    const b = DATA.boards[file];
    const box = el("button", "board");
    box.type = "button";
    box.dataset.file = file;
    box.setAttribute("aria-label", `Open ${b.title}`);
    place(box, b.x, b.y, b.w, b.h);
    box.style.zIndex = String(++z);
    box.style.background = b.bg;
    box.style.borderRadius = `${b.radius || 0}px`;
    const label = el("span", "label", b.title);
    place(label, b.x, b.y);
    world.append(box, label);
    V.items.set(file, { file, b, box, label, frame: null });
  }
  const notes = DATA.notes, shown = DATA.noteOrder.filter((k) => notes[k].page === page);
  const drawn = new Map();
  const stuck = (n) => isLine(n) && (n.from || n.to);
  const boxOf = (k) => (k.startsWith("b:") ? V.items.get(k.slice(2))?.b || null : drawn.has(k.slice(2)) ? noteBox(notes[k.slice(2)], drawn.get(k.slice(2))) : null);
  for (const k of shown.filter((k) => !stuck(notes[k])).concat(shown.filter((k) => stuck(notes[k])))) {
    let n = notes[k];
    if (stuck(n)) n = { ...n, ...shownEnds(n, boxOf) };
    if (n.src) n = { ...n, src: full(n.src) };
    const e = drawNote(k, n);
    if (!e) continue;
    e.style.zIndex = String(100000 + shown.indexOf(k));
    world.append(e);
    drawn.set(k, e);
  }
  const was = V.views[page];
  if (was) look(was.z, was.x, was.y); else fitPage();
}

function fitPage() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, w, h) => { if (![x, y, w, h].every(Number.isFinite)) return; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  for (const { b } of V.items.values()) add(b.x, b.y, b.w, b.h);
  for (const e of world.querySelectorAll(".note-sticky, .note-title, .note-box, .note-picture")) add(e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight);
  if (!Number.isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1000; }
  const w = stage.clientWidth, h = stage.clientHeight, pad = Math.min(64, w * 0.06);
  const z = Math.min(1, (w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad - 16) / Math.max(1, y1 - y0));
  look(z, (w - (x1 - x0) * z) / 2 - x0 * z, (h + 16 - (y1 - y0) * z) / 2 - y0 * z);
}

let due = null;
function look(z, x, y) {
  V.z = Math.min(4, Math.max(0.01, z));
  V.x = x; V.y = y;
  V.views[V.page] = { z: V.z, x, y };
  world.style.transform = `translate(${x}px, ${y}px) scale(${V.z})`;
  world.style.setProperty("--k", String(1 / V.z));
  for (const it of V.items.values()) { it.label.hidden = it.b.w * V.z < 60; it.label.style.maxWidth = `${it.b.w * V.z}px`; }
  clearTimeout(due);
  due = setTimeout(live, 120);
}
const zoom = (cx, cy, k) => { const z = Math.min(4, Math.max(0.01, V.z * k)), r = z / V.z; look(z, cx - (cx - V.x) * r, cy - (cy - V.y) * r); };

// Artboards in view run live, the nearest first, a few starting at once and LIVE at most; one far too small shows its colour.
const LIVE = matchMedia("(pointer: coarse)").matches ? 40 : 120;
function live() {
  if (V.file) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const near = [];
  for (const it of V.items.values()) {
    const l = it.b.x * V.z + V.x, t = it.b.y * V.z + V.y, r = l + it.b.w * V.z, b = t + it.b.h * V.z;
    const seen = r > -w / 2 && l < w * 1.5 && b > -h / 2 && t < h * 1.5 && it.b.w * V.z >= 12;
    if (seen) near.push([Math.hypot((l + r) / 2 - w / 2, (t + b) / 2 - h / 2), it]);
    else if (it.frame) { it.frame.remove(); it.frame = null; }
  }
  near.sort((a, b) => a[0] - b[0]);
  for (const [, it] of near.slice(LIVE)) if (it.frame) { it.frame.remove(); it.frame = null; }
  for (const [, it] of near.slice(0, LIVE)) {
    if (it.frame) continue;
    if (V.queue >= 6) return;
    V.queue++;
    const f = frameOf(it.file);
    f.tabIndex = -1;
    f.setAttribute("aria-hidden", "true");
    f.width = it.b.w; f.height = it.b.h;
    const page = V.page;
    let done = false;
    const next = () => { if (done) return; done = true; if (page !== V.page) return; V.queue = Math.max(0, V.queue - 1); live(); };
    f.addEventListener("load", next);
    setTimeout(next, 4000);
    it.box.append(f);
    it.frame = f;
  }
}

// ---------- moving round: drag, scroll, pinch, keys

const touch = new Map();
let moved = 0;
stage.addEventListener("pointerdown", (e) => {
  if (e.button > 0 && e.button !== 1) return;
  touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touch.size === 1) moved = 0;
});
addEventListener("pointermove", (e) => {
  const p = touch.get(e.pointerId);
  if (!p) return;
  const r = stage.getBoundingClientRect(), dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (touch.size === 1) { moved += Math.abs(dx) + Math.abs(dy); if (moved > 5) look(V.z, V.x + dx, V.y + dy); }
  else {
    const o = [...touch].find(([k]) => k !== e.pointerId)[1];
    moved = 99;
    const was = Math.hypot(p.x - o.x, p.y - o.y) || 1, now = Math.hypot(e.clientX - o.x, e.clientY - o.y) || 1;
    look(V.z, V.x + dx / 2, V.y + dy / 2);
    zoom((e.clientX + o.x) / 2 - r.left, (e.clientY + o.y) / 2 - r.top, now / was);
  }
  touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, (e) => touch.delete(e.pointerId));
stage.addEventListener("click", (e) => {
  const b = e.target.closest(".board");
  if (b && (moved <= 5 || e.detail === 0)) go(b.dataset.file);
});
stage.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = stage.getBoundingClientRect(), u = e.deltaMode === 1 ? 16 : 1;
  if (e.ctrlKey || e.metaKey) zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * u * 0.01));
  else look(V.z, V.x - e.deltaX * u, V.y - e.deltaY * u);
}, { passive: false });
// Tabbed to: brought into view (the browser would scroll the stage instead).
stage.addEventListener("focusin", (e) => {
  stage.scrollTop = stage.scrollLeft = 0;
  const b = e.target.matches?.(".board:focus-visible") && DATA.boards[e.target.dataset.file];
  if (!b) return;
  const l = b.x * V.z + V.x, t = b.y * V.z + V.y, w = stage.clientWidth, h = stage.clientHeight;
  if (l < 0 || t < 0 || l + b.w * V.z > w || t + b.h * V.z > h) look(V.z, w / 2 - (b.x + b.w / 2) * V.z, h / 2 - (b.y + b.h / 2) * V.z);
});

// ---------- one artboard, at its own size or filling the window

const HASH = (f) => `#play-${encodeURIComponent(f.replace(/\.dc\.html$/, ""))}`;
const go = (f) => { if (location.hash === HASH(f)) route(); else location.hash = HASH(f); };

function open(file) {
  const b = DATA.boards[file];
  if (V.file !== file || !holder.firstChild) {
    const f = frameOf(file);
    f.className = "played";
    holder.replaceChildren(f);
  }
  V.file = file;
  document.title = b.title === DATA.title ? DATA.title : `${b.title} · ${DATA.title}`;
  sync();
  size();
}

function size() {
  const b = V.file && DATA.boards[V.file], f = holder.firstChild;
  if (!b || !f) return;
  const W = player.clientWidth, H = player.clientHeight;
  if (V.fill) { holder.removeAttribute("style"); f.removeAttribute("style"); holder.className = "holder fill"; holder.style.background = b.bg; return; }
  // At its own size, smaller only when it has to be; a long one scrolls inside.
  const room = W > 640 ? 48 : 0, w = Math.max(120, W - room), h = Math.max(120, H - room);
  const sw = Math.min(1, w / b.w), all = Math.min(sw, h / b.h), s = all >= sw * 0.6 ? all : sw, bh = Math.min(b.h, h / s);
  holder.className = "holder";
  Object.assign(holder.style, { width: `${b.w * s}px`, height: `${bh * s}px`, borderRadius: `${(b.radius || 0) * s}px`, background: b.bg });
  Object.assign(f.style, { width: `${b.w}px`, height: `${bh}px`, transform: s < 1 ? `scale(${s})` : "" });
}

function sync() {
  const playing = !!V.file, one = DATA.kind === "board";
  document.body.classList.toggle("playing", playing);
  stage.hidden = playing; player.hidden = !playing;
  back.hidden = !playing || one;
  worded(fit, playing ? (V.fill ? "Actual size" : "Fill( the window)") : "Show everything");
  const opts = playing ? on(DATA.boards[V.file].page).map((f) => [f, DATA.boards[f].title]) : DATA.pages.map((p) => [p.id, p.name]);
  pick.hidden = opts.length < 2;
  pick.setAttribute("aria-label", playing ? "Artboard" : "Page");
  pick.replaceChildren(...opts.map(([v, t]) => { const o = el("option", null, t); o.value = v; return o; }));
  pick.value = playing ? V.file : V.page;
}

function route() {
  let h = "";
  try { h = decodeURIComponent(location.hash); } catch {}
  const m = /^#play-(.+)$/.exec(h), file = m ? named(m[1], null) : DATA.kind === "board" ? files[0] : null;
  if (file) return open(file);
  const from = V.file;
  V.file = null;
  holder.replaceChildren();
  document.title = DATA.title;
  const page = /^#page-(.+)$/.exec(h)?.[1], was = from && DATA.boards[from].page;
  V.page = DATA.pages.some((p) => p.id === page) ? page : was || V.page;
  sync();
  show(V.page);
}

// A board by its file, its name without .dc.html, or its title; one on the same page first.
function named(x, near) {
  x = String(x || "").replace(/^#/, "").replace(/[?#].*$/, "").split("/").pop();
  const low = x.toLowerCase();
  const from = (list) => list.find((f) => f === x) || list.find((f) => f === `${x}.dc.html`) || list.find((f) => DATA.boards[f].title.toLowerCase() === low || f.toLowerCase() === `${low}.dc.html`);
  return (near && from(on(DATA.boards[near].page))) || from(files) || null;
}

addEventListener("message", (e) => {
  const m = e.data, f = holder.firstChild;
  if (!m || m.source !== "oa-board" || !f || e.source !== f.contentWindow) return;
  if (m.type === "ready") { try { e.source.postMessage({ source: "oa-host", type: "keys", on: true }, "*"); } catch {} }
  else if (m.type === "key") key(String(m.key));
  else if (m.type === "navigate") {
    let h = String(m.href);
    try { h = decodeURIComponent(h); } catch {}
    const to = named(h, V.file);
    if (to) go(to); else tell("That screen isn't in this file");
  }
});

function step(d) { const list = on(DATA.boards[V.file].page), to = list[list.indexOf(V.file) + d]; if (to) go(to); }
function key(k) {
  if (!V.file) {
    if (k === "+" || k === "=") zoom(stage.clientWidth / 2, stage.clientHeight / 2, 1.25);
    else if (k === "-") zoom(stage.clientWidth / 2, stage.clientHeight / 2, 0.8);
    else if (k === "0") fitPage();
    else return false;
    return true;
  }
  if (k === "Escape" && DATA.kind !== "board") leave();
  else if (k === "ArrowRight" || k === "PageDown") step(1);
  else if (k === "ArrowLeft" || k === "PageUp") step(-1);
  else return false;
  return true;
}
const leave = () => { location.hash = `#page-${DATA.boards[V.file].page}`; };
addEventListener("keydown", (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("select, input, textarea, dialog")) return; if (key(e.key)) e.preventDefault(); });
back.addEventListener("click", leave);
fit.addEventListener("click", () => { if (V.file) { V.fill = !V.fill; sync(); size(); } else fitPage(); });
pick.addEventListener("change", () => { if (V.file) go(pick.value); else location.hash = `#page-${pick.value}`; });
addEventListener("resize", () => { if (V.file) size(); else fitPage(); });
addEventListener("hashchange", route);
route();
document.fonts?.ready.then(() => { if (!V.file && V.items.size && !touch.size) fitPage(); });
