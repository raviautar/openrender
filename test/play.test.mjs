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
  P.open("Home.dc.html");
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
  assert.ok(!document.body.classList.contains("play-open"));
  assert.deepEqual(gone, ["p1"]);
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
