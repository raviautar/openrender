// Playing a design (viewer/play.js): the #play-<board> hash, the boards a link names, Play ▾ (prototypes, then the
// static artboards), and play mode on a fake page: open, links to other boards, Fill and Fit, the screens, back.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
const loc = { hash: "", pathname: "/a/x", search: "" };
const pushed = [];
const stored = {};
Object.assign(globalThis, {
  document, location: loc,
  history: { pushState: (_s, _t, h) => { pushed.push(h); loc.hash = h; }, replaceState: (_s, _t, h) => { loc.hash = h; } },
  window: { addEventListener() {}, removeEventListener() {} },
  addEventListener() {}, removeEventListener() {},
  innerWidth: 1200, innerHeight: 800,
  localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = String(v); }, removeItem: (k) => { delete stored[k]; } },
});
document.body.innerHTML = '<div class="subbar"><div class="left"><div id="pages"></div></div><div class="right"><span id="play-split"></span></div></div><div id="toolbar"></div>';

const { playTarget, boardNamed, playHash, playMenuItems, initPlay, readingOrder } = await import("../viewer/play.js");

const boards = {
  "Home.dc.html": { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home", is_interactive: true },
  "Detail.dc.html": { page: "p1", x: 470, y: 0, w: 390, h: 844, title: "Detail", is_interactive: true },
  "Web.dc.html": { page: "p1", x: 940, y: 0, w: 1280, h: 800, title: "Web page" },
  "Other.dc.html": { page: "p2", x: 0, y: 0, w: 390, h: 844, title: "Other" },
};

test("the play hash names a board by its file, with or without .dc.html", () => {
  assert.equal(playHash("Home.dc.html"), "#play-Home");
  assert.equal(playHash("My board.dc.html"), "#play-My%20board");
  assert.equal(playTarget("#play-Home", boards), "Home.dc.html");
  assert.equal(playTarget("#play-Home.dc.html", boards), "Home.dc.html");
  assert.equal(playTarget("#play-nope", boards), null);
  assert.equal(playTarget("#page-p1", boards), null);
  assert.equal(playTarget("", boards), null);
});

test("a link names a board by its file, its name or its title", () => {
  assert.equal(boardNamed("Detail.dc.html", boards), "Detail.dc.html");
  assert.equal(boardNamed("./Detail.dc.html?x=1", boards), "Detail.dc.html");
  assert.equal(boardNamed("#Detail", boards), "Detail.dc.html");
  assert.equal(boardNamed("web page", boards), "Web.dc.html");
  assert.equal(boardNamed("Missing", boards), null);
});

test("Play ▾ lists the prototypes first (the first with ⌘↩), then the static artboards", () => {
  const order = Object.entries(boards).map(([file, b]) => ({ file, b }));
  const went = [];
  const items = playMenuItems(order, (f) => went.push(f));
  assert.deepEqual(items[0], { head: "Prototypes" });
  assert.equal(items[1].label, "Home");
  assert.ok(items[1].hint, "the first prototype has the shortcut");
  assert.equal(items[2].label, "Detail");
  assert.ok(!items[2].hint);
  assert.equal(items[3], "-");
  assert.deepEqual(items[4], { head: "Static artboards" });
  assert.deepEqual(items.slice(5).map((x) => x.label), ["Web page", "Other"]);
  items[2].onSelect();
  assert.deepEqual(went, ["Detail.dc.html"]);
  const none = playMenuItems(order.filter((x) => !x.b.is_interactive), () => {});
  assert.equal(none[1].disabled, true, "no prototypes says so");
});

test("play mode: open, follow a link, browser back, Fill and Fit, back to the canvas", () => {
  const gone = [];
  const D = {
    canvas: { boards },
    pageOf: (b) => b.page,
    boardsFor: (pid) => Object.entries(boards).filter(([, b]) => b.page === pid).map(([file, b]) => ({ file, b })),
    boardUrl: (f) => `/a/x/files/project/${f}`,
    go: (page) => gone.push(page),
    showBoard: () => {},
  };
  const P = initPlay(D);
  assert.ok(document.querySelector(".play-left"), "the bar's left part");
  const from = document.createElement("button");
  document.body.append(from);
  from.focus = () => { document.activeElement = from; };
  const stage = document.querySelector("#play-stage");
  stage.focus = () => { document.activeElement = stage; };
  from.focus();
  P.open("Home.dc.html");
  assert.ok(document.activeElement === stage, "the keyboard goes along");
  assert.equal(loc.hash, "#play-Home");
  assert.ok(document.body.classList.contains("play-open"));
  assert.equal(P.file, "Home.dc.html");
  assert.equal(P.frame.src, "/a/x/files/project/Home.dc.html");
  assert.equal(document.querySelector(".play-left .nm").textContent, "Home");

  // A link inside the played board opens the board it names: a new history entry, so back walks it.
  const win = {};
  P.frame.contentWindow = win;
  assert.equal(P.navigate({}, "Detail.dc.html"), false, "a message from another frame is not ours");
  assert.equal(P.navigate(win, "Detail.dc.html"), true);
  assert.equal(P.file, "Detail.dc.html");
  assert.deepEqual(pushed.slice(-2), ["#play-Home", "#play-Detail"]);
  // Browser back: the page calls show() with what the hash says.
  loc.hash = "#play-Home";
  P.show("Home.dc.html");
  assert.equal(P.file, "Home.dc.html");

  // Fill and Fit, remembered.
  P.setFill(true);
  assert.ok(document.body.classList.contains("play-fill"));
  assert.equal(stored["oa-play-fit"], "fill");
  assert.equal(document.querySelector('[data-p="fill"]').getAttribute("aria-pressed"), "true");
  P.setFill(false);
  assert.ok(!document.body.classList.contains("play-fill"));
  assert.equal(document.querySelector(".play-holder").className, "play-holder fit");
  // Open in Fill from the label's full window.
  P.open("Web.dc.html", { fill: true });
  assert.ok(document.body.classList.contains("play-fill"));
  assert.equal(stored["oa-play-fit"], "fit", "a one-off Fill is not remembered");

  // ←: back to the canvas, on the board's page.
  P.back();
  assert.equal(P.file, null);
  assert.ok(document.activeElement === from, "and back to where it was");
  assert.ok(!document.body.classList.contains("play-open"));
  assert.deepEqual(gone, ["p1"]);
});

test("Play gives the keyboard to the board once it is there, and back to what opened it, or the canvas", () => {
  const canvas = document.createElement("main"), opener = document.createElement("button");
  document.body.append(canvas, opener);
  const proto = Object.getPrototypeOf(canvas), was = proto.focus;
  proto.focus = function () { document.activeElement = this; };
  const P = initPlay({ stage: canvas, canvas: { boards }, pageOf: (b) => b.page, boardsFor: () => [], boardUrl: (f) => f, go() {}, showBoard() {} });
  const playStage = [...document.querySelectorAll("#play-stage")].at(-1);
  for (const [from, to] of [[opener, opener], [document.body, canvas]]) {
    document.activeElement = from;
    P.open("Home.dc.html");
    assert.ok(document.activeElement === playStage, "the play stage hears the keys until the board is there");
    P.frame.dispatchEvent({ type: "load", target: P.frame });
    assert.ok(document.activeElement === P.frame);
    P.back();
    assert.ok(document.activeElement === to);
  }
  // A field in use keeps it.
  const field = document.createElement("input");
  P.open("Home.dc.html");
  document.activeElement = field;
  P.frame.dispatchEvent({ type: "load", target: P.frame });
  assert.ok(document.activeElement === field);
  P.back();
  proto.focus = was;
  document.activeElement = undefined;
});

test("Play ▾ puts the static artboards under their page's name when they are on more than one page", () => {
  const order = Object.entries(boards).map(([file, b]) => ({ file, b, page: b.page }));
  const names = { p1: "1 · Gallery", p2: "2 · Editing" };
  const items = playMenuItems(order, () => {}, (id) => names[id]);
  const at = items.findIndex((x) => x.head === "Static artboards");
  assert.ok(at > 0);
  assert.deepEqual(items.slice(at + 1).map((x) => x.head ? `# ${x.head}` : x.label), ["# 1 · Gallery", "Web page", "# 2 · Editing", "Other"]);
  assert.equal(items[at + 1].sub, true);
  // One page: no page heads.
  const one = playMenuItems(order.filter((x) => x.page === "p1"), () => {}, (id) => names[id]);
  assert.ok(!one.some((x) => x.sub === true));
});

test("boards in reading order: rows top to bottom, then left to right", () => {
  const list = [
    { file: "c", b: { x: 0, y: 1000 } }, { file: "b", b: { x: 500, y: 40 } }, { file: "a", b: { x: 0, y: 0 } },
  ];
  assert.deepEqual(readingOrder(list).map((x) => x.file), ["a", "b", "c"]);
});

test("play mode: → and Page Down walk to the next screen on the page, ← and Page Up back, Escape leaves", () => {
  const gone = [];
  const D = {
    canvas: { boards },
    pageOf: (b) => b.page,
    boardsFor: (pid) => Object.entries(boards).filter(([, b]) => b.page === pid).map(([file, b]) => ({ file, b })).reverse(),
    boardUrl: (f) => `/a/x/files/project/${f}`,
    go: (page) => gone.push(page),
    showBoard: () => {},
  };
  const P = initPlay(D);
  P.open("Home.dc.html");
  assert.equal(P.key("ArrowRight"), true);
  assert.equal(P.file, "Detail.dc.html", "reading order, not stacking order");
  P.key("PageDown");
  assert.equal(P.file, "Web.dc.html");
  P.key("ArrowRight");
  assert.equal(P.file, "Web.dc.html", "the last screen stays");
  P.key("PageUp");
  assert.equal(P.file, "Detail.dc.html");
  P.key("N", true);
  assert.equal(P.file, "Home.dc.html", "⇧N goes back");
  P.key("n");
  assert.equal(P.file, "Detail.dc.html");
  assert.equal(P.key("x"), false, "other keys are left to the board");
  P.key("Escape");
  assert.equal(P.file, null);
  assert.deepEqual(gone, ["p1"]);
});

test("Fit shows the whole board, scaled down to the window and never up", async () => {
  const { playFit } = await import("../viewer/play.js");
  // A desktop board on a narrow window: scaled to fit the width, the whole height shows.
  let f = playFit(1280, 800, 606, 658);
  assert.ok(Math.abs(f.s - 606 / 1280) < 1e-9);
  assert.equal(f.h, 800);
  // A phone board in a big window: its own size.
  f = playFit(390, 844, 1440, 900);
  assert.deepEqual(f, { s: 1, w: 390, h: 844 });
  // A phone board a little taller than the window: scaled to fit it whole.
  f = playFit(390, 844, 1440, 700);
  assert.ok(Math.abs(f.s - 700 / 844) < 1e-9);
  // A long page: fits its width and scrolls inside, rather than shrinking to a sliver.
  f = playFit(1280, 6000, 1440, 800);
  assert.equal(f.s, 1);
  assert.equal(f.h, 800);
});

test("a #play- link in a board names the board to play", async () => {
  // dc-shim.js posts the board after "#play-"; boardNamed finds it by file or by name.
  const { boardNamed } = await import("../viewer/play.js");
  const boards = { "Detail.dc.html": { title: "Detail" }, "Detail-copy.dc.html": { title: "Detail" } };
  assert.equal(boardNamed("Detail.dc.html", boards), "Detail.dc.html");
  assert.equal(boardNamed("Detail-copy", boards), "Detail-copy.dc.html");
});

// ---------- presenting a deck (viewer/present.js): the room's window and the presenter window, on a fake page each

const deckSlides = ["a", "b", "c", "d", "e"].map((id) => ({ id, file: `slide-${id}.html`, notes: `Notes ${id}` }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error(`waited too long: ${fn}`); await sleep(5); } }

// A window with slide frames that say they are drawn after drawMs, and channels that take lag ms.
const channels = new Set();
let lag = 0;
class Channel {
  constructor(name) { this.name = name; this.fns = []; this.said = []; channels.add(this); }
  addEventListener(_t, fn) { this.fns.push(fn); }
  postMessage(m) {
    this.said.push(m);
    const data = JSON.parse(JSON.stringify(m));
    for (const c of channels) if (c !== this && c.name === this.name) setTimeout(() => c.fns.forEach((fn) => fn({ data })), lag);
  }
  close() { channels.delete(this); }
}
function show({ media = () => false, fullScreen = true, drawMs = 1, popup = {}, never = () => false } = {}) {
  channels.clear();
  lag = 0;
  const { document: doc } = makeWindow();
  const on = {};
  const add = (t, fn) => { (on[t] ||= []).push(fn); }, remove = (t, fn) => { on[t] = (on[t] || []).filter((x) => x !== fn); };
  const w = {
    doc, opened: [], asked: [], reply: null,
    $: (s) => doc.querySelector(s),
    fire: (type, o = {}) => { for (const fn of [...(on[type] || [])]) fn({ type, preventDefault() {}, ...o }); },
    key: (key, o = {}) => { for (const fn of [...(doc._listeners.get("keydown") || [])]) fn({ type: "keydown", key, preventDefault() {}, ...o }); },
    click: (el, o = {}) => el.dispatchEvent({ type: "click", bubbles: true, timeStamp: performance.now(), clientX: 600, clientY: 100, ...o }),
    count: () => w.$(".pl-count").textContent,
  };
  const create = doc.createElement.bind(doc);
  doc.createElement = (t) => {
    const e = create(t);
    if (t === "iframe") {
      // what the shown slide is asked, and its answer when the test gives one (w.reply)
      e.contentWindow = { postMessage(m) {
        w.asked.push({ frame: e, ...m });
        const out = w.reply?.(m);
        if (out !== undefined) setTimeout(() => { for (const fn of [...(on.message || [])]) fn({ source: e.contentWindow, data: { source: "oa-board", type: "reply", req: m.req, data: out } }); }, 1);
      } };
      Object.defineProperty(e, "src", { get: () => e._src, set(v) { e._src = v; if (never(v)) return; setTimeout(() => { for (const fn of [...(on.message || [])]) fn({ source: e.contentWindow, data: { source: "oa-board", type: "ready" } }); }, drawMs); } });
    }
    return e;
  };
  // Full screen as a browser does it: the element is there, then the page hears of it.
  const root = Object.getPrototypeOf(doc.body);
  delete root.requestFullscreen;
  doc.fullscreenElement = null;
  const change = (el) => { doc.fullscreenElement = el; for (const fn of doc._listeners.get("fullscreenchange") || []) fn({}); };
  if (fullScreen) root.requestFullscreen = async function () { change(this); };
  doc.exitFullscreen = async () => change(null);
  doc.removeEventListener = (t, fn) => { doc._listeners.set(t, (doc._listeners.get(t) || []).filter((x) => x !== fn)); };
  w.escape = () => change(null);
  Object.assign(globalThis, {
    document: doc, window: globalThis, addEventListener: add, removeEventListener: remove, BroadcastChannel: Channel,
    ResizeObserver: class { observe() {} disconnect() {} }, matchMedia: (q) => ({ matches: !!media(q) }), screen: { width: 1440, height: 900 },
    open: (...a) => { w.opened.push(a); return popup; }, close() {},
  });
  return w;
}
const P = await import("../viewer/present.js");
const play = (o = {}) => P.openPlayer({ id: "x", deck: { slides: deckSlides }, w: 1920, h: 1080, start: "a", mode: "window", ...o });

test("quick Next presses add up, and the show goes straight to the last one", async () => {
  const went = [];
  const w = P.walker({ count: 5, at: 0, show: async (i, dir) => { went.push([i, dir]); await sleep(10); } });
  w.start();
  w.step(1); w.step(1); w.step(1);
  await until(() => went.length === 2);
  await sleep(15);
  assert.deepEqual(went, [[0, 1], [3, 1]]);
  w.step(-1);
  w.to(99);
  await sleep(40);
  assert.deepEqual(went.slice(2), [[2, -1], [4, 1]]);
  w.step(1);
  await sleep(15);
  assert.equal(went.length, 4, "the end stays the end");
});

test("the presenter window: quick Next presses all count, and the room never goes back", async () => {
  const w = show({ drawMs: 20 });
  const room = play({ mode: "presenter" });
  await until(() => w.count() === "1 / 5");
  // The presenter's own page, talking to it over a slow channel.
  const main = w.doc.createElement("div");
  main.id = "presenter";
  w.doc.body.append(main);
  globalThis.location = { search: "?id=x&slide=a" };
  const was = { fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  // A slide deleted since the show began: the room's slides count.
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ deck: { slides: deckSlides.filter((s) => s.id !== "c") }, w: 1920, h: 1080 }) });
  globalThis.setInterval = () => 0;
  await P.startPresenter();
  Object.assign(globalThis, was);
  lag = 30;
  await until(() => w.$(".pr-count").textContent === "Slide 1 of 5");
  const seen = [];
  const next = w.$('#presenter [data-a="next"]');
  for (let i = 0; i < 4; i++) { w.click(next); await sleep(15); seen.push(w.$(".pr-count").textContent); }
  for (let i = 0; i < 30; i++) { await sleep(10); seen.push(w.$(".pr-count").textContent); }
  assert.deepEqual([...new Set(seen)], ["Slide 2 of 5", "Slide 3 of 5", "Slide 4 of 5", "Slide 5 of 5"], "never back");
  assert.equal(room.index, 4);
  assert.equal(w.$(".pr-notes").textContent, "Notes e");
  // The room's own keys still move the presenter.
  w.key("ArrowLeft");
  await until(() => w.$(".pr-count").textContent === "Slide 4 of 5");
  room.close();
});

test("B or . makes the room's screen black, W or , white; the same key or any way on brings the slide back where it was", async () => {
  const w = show();
  const room = play();
  await until(() => w.count() === "1 / 5");
  const blank = () => { const b = w.$(".pl-blank"); return b.hidden ? null : /is-white/.test(b.className) ? "white" : "black"; };
  w.key("ArrowRight");
  await until(() => w.count() === "2 / 5");
  w.key("b");
  assert.equal(blank(), "black");
  w.key("b");
  assert.equal(blank(), null);
  w.key(".");
  assert.equal(blank(), "black");
  // a way on while black: the slide comes back, and stays the one it was
  w.key("ArrowRight");
  assert.equal(blank(), null);
  await sleep(30);
  assert.equal(w.count(), "2 / 5");
  w.key("w");
  assert.equal(blank(), "white");
  w.key(",");
  assert.equal(blank(), null);
  room.close();
});

test("the connection gone in the middle of a talk: the slides there go on; one that can't load says so, and the show stays where it is", async () => {
  const w = show({ never: (src) => /slide-e/.test(src) });
  const was = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  try {
    const room = play();
    await until(() => w.count() === "1 / 5");
    w.key("End");
    await until(() => w.$(".pl-say"), 9000);
    assert.match(w.$(".pl-say").textContent, /Slide 5 can't load: the connection is gone/);
    assert.equal(w.count(), "1 / 5");
    assert.ok(![...w.doc.querySelectorAll(".pl-frame")].some((f) => /slide-e/.test(f._src)), "the frame that didn't load is gone, to be loaded again later");
    // the slides loaded beforehand still go
    w.key("ArrowRight");
    await until(() => w.count() === "2 / 5");
    w.key("ArrowRight");
    await until(() => w.count() === "3 / 5");
    room.close();
  } finally { globalThis.fetch = was; }
});

test("a slide somebody corrects during the talk is shown as corrected: the frame loaded beforehand loads again, the one on the screen stays", async () => {
  const w = show(), room = play(), frame = (x) => [...w.doc.querySelectorAll(".pl-frame")].find((f) => f._src?.includes(`slide-${x}`));
  await until(() => w.count() === "1 / 5" && frame("e"));
  const [a, b, d] = [frame("a"), frame("b"), frame("d")];
  room.changed("slide-d.html"); room.changed("slide-a.html");
  await until(() => frame("d") && frame("d") !== d);
  assert.equal(frame("b"), b, "the others stay as they are"); assert.equal(frame("a"), a, "the slide on the screen isn't taken away");
  w.key("ArrowRight"); await until(() => w.count() === "2 / 5");
  await until(() => frame("a") && frame("a") !== a);
  room.changed(); await until(() => frame("c") && frame("d") && frame("e")); assert.equal(frame("b"), b);
  room.close();
});

test("D or the pen draws on the slide: a click there draws and doesn't go on; D again, or Esc, stops drawing", async () => {
  const w = show();
  const room = play();
  await until(() => w.count() === "1 / 5");
  const pen = w.$('[data-a="draw"]'), inkEl = w.$(".pl-ink");
  w.key("d");
  assert.match(w.$(".player").className, /drawing/);
  assert.equal(pen.getAttribute("aria-pressed"), "true");
  w.click(inkEl, { clientX: 100, clientY: 20 });
  await sleep(20);
  assert.equal(w.count(), "1 / 5", "drawing, a click doesn't go on");
  w.key("Escape");
  assert.doesNotMatch(w.$(".player").className, /drawing/);
  assert.ok(w.$(".player"), "Esc while drawing stops drawing, not the show");
  w.click(pen);
  assert.equal(pen.getAttribute("aria-pressed"), "true");
  w.key("D");
  assert.equal(pen.getAttribute("aria-pressed"), "false");
  w.click(inkEl, { clientX: 100, clientY: 20 });
  await until(() => w.count() === "2 / 5");
  room.close();
});

test("a film on the slide: a click on it plays or pauses it and stays on the slide; the slide that goes stops its films, the one that shows starts its own", async () => {
  const w = show();
  w.reply = (m) => m.type === "films" ? [{ i: 0, x: 200, y: 0, w: 400, h: 200 }] : m.type === "film" ? "playing" : m.type === "shown" ? 1 : undefined;
  const room = play();
  await until(() => w.count() === "1 / 5");
  await until(() => w.asked.some((m) => m.type === "shown" && m.on));
  await sleep(10);
  const first = w.asked.find((m) => m.type === "shown").frame;
  // the fake stage is 600 wide for a 1920 slide: (100, 20) is (320, 64) on the slide, on the film
  w.click(w.$(".pl-stage"), { clientX: 100, clientY: 20 });
  await sleep(20);
  assert.equal(w.count(), "1 / 5", "a click on the film doesn't go on");
  assert.deepEqual(w.asked.filter((m) => m.type === "film").map((m) => [m.i, m.act]), [[0, "toggle"]]);
  // away from the film, a click goes on as always; the first slide's films stop
  w.click(w.$(".pl-stage"), { clientX: 500, clientY: 150 });
  await until(() => w.count() === "2 / 5");
  await until(() => w.asked.some((m) => m.type === "shown" && !m.on && m.frame === first));
  assert.ok(w.asked.some((m) => m.type === "shown" && m.on && m.frame !== first), "the new slide is told it shows");
  room.close();
});

// A finger from one point to another on the slide, with others down too when told.
function drag(w, x0, y0, x1, y1, { fingers = 1, click = false } = {}) {
  const st = w.$(".pl-stage"), timeStamp = performance.now();
  const at = (x, y) => Array.from({ length: fingers }, (_, i) => ({ clientX: x + i * 50, clientY: y }));
  st.dispatchEvent({ type: "touchstart", bubbles: true, touches: at(x0, y0), timeStamp });
  st.dispatchEvent({ type: "touchend", bubbles: true, touches: [], changedTouches: at(x1, y1), timeStamp });
  if (click) w.click(st, { clientX: x1, clientY: y1, pointerType: "touch", timeStamp: timeStamp + 5 });
}

test("on a phone a swipe goes to the next or the last slide, and taps on the sides still do", async () => {
  const w = show({ media: (q) => /hover: none/.test(q) });
  const p = play();
  await until(() => w.count() === "1 / 5");
  drag(w, 300, 100, 200, 110, { click: true });
  await until(() => w.count() === "2 / 5");
  drag(w, 300, 100, 200, 110);
  await until(() => w.count() === "3 / 5");
  drag(w, 200, 100, 300, 90);
  await until(() => w.count() === "2 / 5");
  drag(w, 200, 100, 220, 300);                    // up or down
  drag(w, 200, 100, 180, 100);                    // hardly moved
  drag(w, 300, 100, 200, 100, { fingers: 2 });    // a pinch
  globalThis.visualViewport = { scale: 2 };
  drag(w, 300, 100, 200, 100);                    // moving around in a zoomed-in page
  delete globalThis.visualViewport;
  await sleep(30);
  assert.equal(w.count(), "2 / 5");
  await sleep(400);
  w.click(w.$(".pl-stage"), { clientX: 1100, pointerType: "touch" });
  await until(() => w.count() === "3 / 5");
  w.click(w.$(".pl-stage"), { clientX: 50, pointerType: "touch" });
  await until(() => w.count() === "2 / 5");
  w.click(w.$(".pl-stage"), { clientX: 600, pointerType: "touch" });
  await sleep(30);
  assert.equal(w.count(), "2 / 5", "the middle only brings the pill");
  p.close();
});

test("leaving full screen by the button or F goes on presenting; Esc ends it", async () => {
  let ended = 0;
  const w = show();
  play({ mode: "full", onExit: () => { ended++; } });
  await until(() => w.count() === "1 / 5");
  assert.equal(w.doc.fullscreenElement, w.$(".player"));
  w.click(w.$('[data-a="full"]'));
  assert.equal(w.doc.fullscreenElement, null);
  assert.ok(w.$(".player"), "still presenting");
  w.key("f");
  assert.ok(w.doc.fullscreenElement);
  w.key("f");
  assert.ok(w.$(".player") && !w.doc.fullscreenElement);
  w.key("f");
  w.escape();
  assert.deepEqual([w.$(".player"), ended], [null, 1]);
});

test("no Full screen button where the browser has none (an iPhone)", async () => {
  const w = show({ fullScreen: false });
  const p = play({ mode: "full" });
  assert.equal(w.$('[data-a="full"]'), null);
  w.key("f");
  assert.ok(w.$('[data-a="exit"]'));
  p.close();
});

test("the presenter window blocked: the notes show in this window, and it says why", async () => {
  const w = show({ popup: null });
  const p = play({ mode: "presenter" });
  await until(() => w.count() === "1 / 5");
  assert.equal(w.$(".pl-notes").hidden, false);
  assert.equal(w.$(".pl-notes").textContent, "Notes a");
  assert.equal(w.$('[data-a="notes"]').getAttribute("aria-pressed"), "true");
  assert.match(w.$(".pl-say").textContent, /blocked the presenter window/);
  p.close();
  const ok = show();
  const q = play({ mode: "presenter" });
  await until(() => ok.count() === "1 / 5");
  assert.deepEqual([ok.$(".pl-notes").hidden, ok.$(".pl-say")], [true, null]);
  q.close();
});

test("a first tap where the faded pill's buttons are brings the pill back and doesn't change the slide", async () => {
  const w = show({ media: (q) => /hover: none/.test(q) });
  const p = play();
  await until(() => w.count() === "1 / 5");
  const st = w.$(".pl-stage"), root = w.$(".player");
  w.$(".pl-pill").getBoundingClientRect = () => ({ left: 700, right: 1000, top: 700, bottom: 744 });
  root.classList.add("idle");
  w.click(st, { clientX: 980, clientY: 720, pointerType: "touch" });
  await sleep(30);
  assert.equal(w.count(), "1 / 5");
  assert.ok(!root.classList.contains("idle"), "the pill is back");
  root.classList.add("idle");
  w.click(st, { clientX: 980, clientY: 300, pointerType: "touch" });
  await until(() => w.count() === "2 / 5");
  p.close();
});

test("the presenter window is offered on a computer and a tablet, not on a phone", () => {
  show({ media: (q) => /hover: none/.test(q) });
  globalThis.screen = { width: 390, height: 844 };
  assert.equal(P.canPresenterView(), false);
  globalThis.screen = { width: 844, height: 390 };
  assert.equal(P.canPresenterView(), false);
  globalThis.screen = { width: 820, height: 1180 };
  assert.equal(P.canPresenterView(), true);
  show();
  globalThis.screen = { width: 1440, height: 500 };
  assert.equal(P.canPresenterView(), true);
});

test("the presenter window's Rehearse: off until pressed; then each slide's time against its aim and the total, kept for next time", async () => {
  const w = show({ drawMs: 1 });
  const room = play({ mode: "presenter" });
  await until(() => w.count() === "1 / 5");
  const main = w.doc.createElement("div");
  main.id = "presenter";
  w.doc.body.append(main);
  globalThis.location = { search: "?id=x&slide=a" };
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const was = { fetch: globalThis.fetch, setInterval: globalThis.setInterval, now: Date.now };
  let t = 1e12;
  Date.now = () => t;
  const aims = deckSlides.map((s, i) => ({ ...s, notes: i === 0 ? "[About 1 minute]\nHello." : s.notes }));
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ deck: { slides: aims }, w: 1920, h: 1080 }) });
  globalThis.setInterval = () => 0;
  try {
    await P.startPresenter();
    await until(() => w.$(".pr-count").textContent === "Slide 1 of 5");
    const strip = w.$(".pr-rh"), btn = w.$('#presenter [data-a="rehearse"]');
    assert.equal(strip.hidden, true, "off until asked for");
    w.click(btn);
    assert.equal(btn.getAttribute("aria-pressed"), "true");
    assert.equal(strip.hidden, false);
    t += 80000;
    w.click(w.$('#presenter [data-a="next"]'));
    t += 30000;
    w.click(w.$('#presenter [data-a="times"]'));
    assert.match(strip.textContent, /This slide 0:30/);
    assert.match(strip.textContent, /Total 1:50/);
    assert.match(w.$(".pr-rh-times").textContent, /1\s*1:00\s*1:20/, "slide 1: aimed at 1:00, took 1:20");
    assert.ok(w.$(".pr-rh-times td.over"), "slide 1 ran over");
    w.click(btn);
    assert.equal(strip.hidden, true);
    const runs = JSON.parse(kept.get("oa-rehearse-x")).runs;
    assert.deepEqual(Object.values(runs[0].slides), [80000, 30000]);
    // The next run shows the last one's time on each slide.
    w.click(btn);
    t += 5000;
    w.click(w.$('#presenter [data-a="prev"]'));
    assert.match(strip.textContent, /last time 1:20/);
  } finally { Object.assign(globalThis, { fetch: was.fetch, setInterval: was.setInterval }); Date.now = was.now; delete globalThis.localStorage; room.close(); }
});

test("a reload of the room's window: the tab knows it was presenting and where, rejoins the presenter window (no new one), and the presenter window says when the room stops answering", async () => {
  const w = show({ drawMs: 1 });
  const kept = new Map();
  globalThis.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  try {
    const room = play({ mode: "presenter" });
    await until(() => w.count() === "1 / 5");
    assert.equal(w.opened.length, 1);
    const main = w.doc.createElement("div");
    main.id = "presenter";
    w.doc.body.append(main);
    globalThis.location = { search: "?id=x&slide=a" };
    const was = { fetch: globalThis.fetch, setInterval: globalThis.setInterval };
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ deck: { slides: deckSlides }, w: 1920, h: 1080 }) });
    globalThis.setInterval = () => 0;
    await P.startPresenter();
    Object.assign(globalThis, was);
    w.click(w.$('#presenter [data-a="next"]'));
    w.click(w.$('#presenter [data-a="next"]'));
    await until(() => room.index === 2);
    assert.deepEqual(P.presentingAfterReload("x"), { mode: "presenter", slide: "c", notes: false });
    // The room's window is gone without a word (a reload): the next move isn't answered, and that is said.
    const lost = w.$(".pr-lost");
    assert.equal(lost.hidden, true);
    for (const c of [...channels]) if (c.said.some((m) => m.type === "at")) channels.delete(c);
    w.click(w.$('#presenter [data-a="next"]'));
    await until(() => !lost.hidden, 6000);
    assert.match(lost.textContent, /isn't following/);
    // Back after the reload: no second presenter window; it goes where the presenter window is, and the warning goes.
    const back = play({ mode: "presenter", start: "c", rejoin: true });
    assert.equal(w.opened.length, 1, "no new presenter window");
    await until(() => back.index === 3);
    await until(() => lost.hidden);
    // Ended from the room: nothing is kept, a reload opens the editor.
    back.close();
    assert.equal(P.presentingAfterReload("x"), null);
  } finally { delete globalThis.sessionStorage; }
});

test("lines drawn before the presenter window came, or before the room's window was loaded again, are on both", async () => {
  const w = show(), room = play({ mode: "presenter" });
  await until(() => w.count() === "1 / 5");
  const draw = (el, x) => { for (const type of ["pointerdown", "pointerup"]) el.dispatchEvent({ type, bubbles: true, pointerId: 1, clientX: x, clientY: 20, preventDefault() {} }); };
  w.key("d");
  draw(w.$(".pl-ink"), 100);
  w.key("Escape");
  const main = w.doc.createElement("div");
  main.id = "presenter";
  w.doc.body.append(main);
  globalThis.location = { search: "?id=x&slide=a" };
  const was = { fetch: globalThis.fetch, setInterval: globalThis.setInterval };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ deck: { slides: deckSlides }, w: 1920, h: 1080 }) });
  globalThis.setInterval = () => 0;
  await P.startPresenter();
  Object.assign(globalThis, was);
  const says = () => [...channels].flatMap((c) => c.said).filter((m) => m.type === "ink" && m.slide === "a").at(-1)?.lines.length;
  await sleep(60);
  w.click(w.$('#presenter [data-a="pen"]'));
  draw(w.$(".pr-ink"), 300);
  await sleep(60);
  assert.equal(says(), 2, "drawn on from the room's line");
  // the room's window loaded again: it has them too
  for (const c of [...channels]) { if (c.said.some((m) => m.type === "at")) channels.delete(c); c.said.length = 0; }
  const back = play({ mode: "presenter", start: "a", rejoin: true });
  await sleep(60);
  for (const c of channels) c.said.length = 0;
  w.key("d");
  draw([...w.doc.querySelectorAll(".pl-ink")].at(-1), 500);
  await sleep(60);
  assert.equal(says(), 3);
  back.close(); room.close();
});

test("the same person's phone is the talk's remote: the talk says where it is, goes where the phone says, and says when it ends", async () => {
  const w = show({ drawMs: 1 });
  const said = [], fns = new Set();
  const link = { on: (fn) => { fns.add(fn); return () => fns.delete(fn); }, send: (m) => said.push(m), close() { link.closed = true; } };
  const phone = (m) => fns.forEach((fn) => fn(m));
  const room = play({ talk: Promise.resolve(link) });
  await until(() => said.some((m) => m.type === "at"));
  assert.deepEqual(said.at(-1), { type: "at", slide: "a", i: 0, total: 5 });
  phone({ type: "go", slide: "c" });
  await until(() => room.index === 2 && said.at(-1)?.slide === "c");
  assert.equal(w.count(), "3 / 5");
  phone({ type: "go", slide: "nothere" });
  phone({ type: "hello" });
  await until(() => said.filter((m) => m.slide === "c").length >= 2);
  assert.equal(room.index, 2, "a slide it doesn't have moves nothing; a phone that came hears where it is");
  w.click(w.$('[data-a="next"]'));
  await until(() => said.at(-1)?.slide === "d", "a step here is said too");
  room.close();
  assert.deepEqual(said.at(-1), { type: "end" });
  assert.equal(link.closed, true);
});

test("on the site the talk's words go over Realtime, and a page doesn't hear its own: a tablet presenting the deck gets no 'presented on another screen' bar from its own talk", async () => {
  // Realtime, as far as a page sees it: a broadcast reaches every other socket on the topic, never the one that sent it.
  const sockets = [];
  let stir = 0;                                                                   // sockets, words and questions so far
  const quiet = async () => { for (let still = 0, was = -1; still < 5; still = stir === was ? still + 1 : 0) { was = stir; await new Promise((r) => setTimeout(r, 5)); } };
  class FakeSocket {
    constructor() { this.readyState = 0; stir++; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0); }
    send(raw) {
      stir++;
      const m = JSON.parse(raw);
      if (m.event === "phx_join") setTimeout(() => this.onmessage?.({ data: JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok" } }) }), 0);
      else if (m.event === "broadcast") for (const s of sockets) if (s !== this && s.readyState === 1) s.onmessage?.({ data: JSON.stringify({ topic: m.topic, event: "broadcast", payload: m.payload }) });
    }
    close() { this.readyState = 3; }
  }
  const keep = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket }, links = [];
  globalThis.WebSocket = FakeSocket;
  // The server, as the pages see it: the lobby; a talk's ticket and name to the presenter; the name for its ticket.
  const ticket = `${Date.now().toString(36)}.${"a".repeat(12)}`, asked = [];
  globalThis.fetch = async (u) => {
    asked.push(String(u)); stir++;
    const q = new URL(u, "http://x").searchParams;
    const talk = q.get("start") === "1" || q.get("ticket") === ticket ? { talk: { ticket, topic: "U".repeat(32) } } : {};
    return { ok: true, json: async () => ({ via: "realtime", url: "https://made-up.supabase.co", key: "k", topic: "T".repeat(32), ttl: 3600000, ...talk }) };
  };
  try {
    const { talkLink } = await import("../viewer/talk.js");
    const presenter = await talkLink("x", { present: true }), remote = await talkLink("x");          // one page: its talk and its phone remote
    links.push(presenter, remote);
    const heard = [];
    remote.on((w) => heard.push(w));
    await quiet();
    presenter.send({ type: "at", slide: "a", i: 0, total: 3 });
    await quiet();
    assert.deepEqual(heard, [], "the same page's own talk");
    // Another page (the phone): new module, new name.
    const other = await import(`../viewer/talk.js?other`);
    const phone = await other.talkLink("x"), phoneHeard = [];
    links.push(phone);
    phone.on((w) => phoneHeard.push(w));
    await quiet();
    presenter.send({ type: "at", slide: "b", i: 1, total: 3 });
    await quiet();
    assert.deepEqual(phoneHeard, [{ type: "at", slide: "b", i: 1, total: 3 }], "another page hears it, without the page's name");
    assert.ok(asked.some((u) => u.endsWith(`/talk?ticket=${ticket}`)), "the phone got the talk's name for the ticket said in the lobby");
    assert.equal(asked.filter((u) => u.includes("ticket=")).length, 1, "the tablet's own remote never heard the ticket");
  } finally { links.forEach((l) => l.close()); globalThis.fetch = keep.fetch; globalThis.WebSocket = keep.WebSocket; }
});
