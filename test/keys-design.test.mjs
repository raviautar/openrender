// Designs and slides by keyboard alone (viewer/keyboard.js, walk.js), on their whole pages against a real server: walking
// the artboards and what is in them, F6 round the page, what is read out, where the focus goes; and their shortcut lists:
// what is listed does something, what does something is listed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDesign, openDeck, sleep, until } from "./deck-page.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
// (These need a page there when they load: the first one opened.)
let checkKeys, same, ui;
const load = async () => { ui ||= await import("../viewer/ui.js"); ({ checkKeys, same } = await import("./key-presses.mjs")); };

let s = null;
before(async () => { s = await startServer({ watch: false }); });
after(async () => { await s.stop(); setTimeout(() => process.exit(), 50); });

const post = async (url, body) => {
  const r = await fetch(s.url + url, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }), j = await r.json();
  assert.ok(r.ok, JSON.stringify(j));
  return j;
};
const HTML = '<!doctype html><html><body><div style="position:relative"><h1>Hello</h1><div style="display:flex"><button>Go</button><p>Words</p></div></div></body></html>';
const board = (x, y, title) => ({ x, y, w: 400, h: 300, title });
let page = null;
function leave() { if (!page) return; page.in(() => ui.closeMenu()); page.leave(); page = null; }
async function design() {
  leave();
  const { id } = await post("/api/artifacts", { type: "design", title: "T" });
  await post(`/api/artifacts/${id}/canvas/ops`, { ops: [
    { op: "board.add", file: "B.dc.html", entry: board(500, 20, "Second"), html: HTML }, { op: "board.add", file: "A.dc.html", entry: board(0, 0, "First"), html: HTML },
    { op: "note.add", id: "n1", note: { text: "Hi", x: 0, y: 500, w: 200 } }, { op: "note.add", id: "n2", note: { text: "Ho", x: 300, y: 500, w: 200 } }] });
  page = await openDesign(s.url, id);
  page.D_ = page.D;
  page.id = id;
  await load();
  return page;
}
async function deck() {
  leave();
  const { id } = await post("/api/artifacts", { type: "slides", title: "T" });
  await post(`/api/artifacts/${id}/deck/ops`, { ops: ["a", "b", "c"].map((x) => ({ op: "slide.add", id: x, html: HTML })) });
  page = await openDeck(s.url, id);
  page.D_ = page.deck.editorApi;
  await load();
  return page;
}
const $ = (q) => page.document.querySelector(q), focused = () => page.document.activeElement;
const inside = () => page.D_.inside;
const here = () => (inside().active ? inside().state.run.join(".") : page.D ? page.D.E.selection().join() : `slide ${page.cur.id}`);
async function step(key, o) { page.press(key, o); await page.D_.keyboard.idle(); await sleep(2); return here(); }
async function steps(...keys) { const out = []; for (const k of keys) out.push(await (Array.isArray(k) ? step(...k) : step(k))); return out; }
const SHIFT = { shiftKey: true };
const said = () => $(".say")?.textContent || "";
const heard = async (re) => { await until(() => re.test(said()), `${re} to be said, last: ${said()}`, 5000); return said(); };
const focusStage = () => page.in(() => $("#stage").focus());

test("a design: Tab in reading order, Return in, Shift+Return and Escape out a level at a time, Tab out past the last", async () => {
  await design();
  focusStage();
  assert.deepEqual(await steps("Tab", "Tab", "Tab", ["Tab", SHIFT]), ["b:A.dc.html", "b:B.dc.html", "n:n1", "b:B.dc.html"]);
  await step("Enter");
  await until(() => inside().active, "inside the artboard");
  assert.equal(here(), "0.0", "past the frame that only wraps the rest");
  assert.deepEqual(await steps("Tab", "Enter", "Tab", "Tab"), ["0.1", "0.1.0", "0.1.1", "0.1.0"], "a level goes round");
  assert.deepEqual(await steps(["Enter", SHIFT], ["Enter", SHIFT], "Escape"), ["0.1", "b:B.dc.html", ""]);
  await steps("Tab", "Tab", "Tab", "Tab", "Tab");
  assert.notEqual(focused(), $("#stage"), "past the last thing the focus goes on");
  assert.equal(here(), "n:n2");
});

test("one Tab after another, faster than an artboard answers, loses none", async () => {
  await design();
  focusStage();
  for (const k of ["Tab", "Enter", "Tab", "Enter", "Tab"]) page.press(k);
  await until(() => inside().active && here() === "0.1.1", "all five, in turn");
});

test("a Delete right after a Tab takes what Tab goes to, not what was selected before it", async () => {
  await design();
  focusStage();
  page.in(() => inside().select("A.dc.html", [0, 1, 0]));
  await until(() => inside().active && here() === "0.1.0", "the button");
  page.press("Tab");
  page.press("Delete");
  const file = async () => (await fetch(`${s.url}/api/artifacts/${page.id}/files/project/A.dc.html`, { headers: { connection: "close" } })).text();
  let html = "";
  for (let n = 0; n < 200 && !(html && !html.includes("Words")); n++) { await sleep(20); html = await file(); }
  assert.match(html, /<button>Go<\/button>/);
  assert.doesNotMatch(html, /Words/);
});

test("F6 goes round and back to where you were; Escape in a bar goes to the design; a bar is one stop, and its arrows move nothing", async () => {
  await design();
  focusStage();
  await steps("Tab", "Tab", "Tab");
  const note = () => JSON.stringify(page.D.canvas.notes.n1), was = note();
  const areas = [];
  for (let n = 0; n < 12; n++) { page.press("F6"); const a = focused(); if (a === $("#stage")) { areas.push("stage"); break; } areas.push(a.closest("#float-bar, #toolbar, .subbar")?.id || "top"); }
  assert.deepEqual(areas, ["float-bar", "toolbar", "top", "stage"]);
  page.press("F6");
  const bar = focused().closest("#float-bar"), first = focused();
  page.press("ArrowRight");
  assert.ok(bar.contains(focused()) && focused() !== first);
  assert.equal(note(), was);
  assert.equal(bar.querySelectorAll('button[tabindex="0"]').length, 1);
  const second = focused().dataset.b;
  page.press("F6"); page.press("F6", SHIFT);
  assert.equal(focused().dataset.b, second, "back to the same button");
  page.press("Escape");
  assert.equal(focused(), $("#stage"));
  assert.equal(here(), "n:n1", "still selected");
});

test("F6 while typing in an artboard ends the typing and goes on", async () => {
  await design();
  focusStage();
  page.in(() => inside().select("A.dc.html", [0, 0]));
  await until(() => inside().active);
  page.fire("message", { source: page.all("iframe").find((f) => f.contentWindow.src.includes("A.dc.html")).contentWindow, data: { source: "oa-board", board: "A.dc.html", type: "area", back: false } });
  assert.notEqual(focused(), $("#stage"));
});

test("what is selected is read out once it rests: kind, words, size, place, which of how many; after a move only the place", async () => {
  leave();
  await sleep(500);          // (the page before this one has said its last)
  await design();
  focusStage();
  for (const k of ["Tab", "Tab", "Tab"]) page.press(k);
  assert.equal(await heard(/Hi/), "Sticky note “Hi”, 200 by 200, at 0, 500, 3 of 4");
  for (let n = 0; n < 5; n++) page.press("ArrowRight");
  assert.equal(await heard(/^at/), "at 5, 500", "five presses, said once");
  page.in(() => page.D.undo());
  assert.match(await heard(/Undid/), /^Undid .*at \d, 500$/);
  const r = await post(`/api/artifacts/${page.id}/canvas/ops`, { ops: [{ op: "note.update", id: "n1", set: { x: 60, y: 520 } }], as: "agent", name: "Agent" });
  page.in(() => page.design.onChange(r.path, { client: "agent", rev: r.rev }));
  assert.equal(await heard(/60, 520/), "Changed by someone else. at 60, 520");
  await steps(["Tab", SHIFT]);
  assert.match(await heard(/Second/), /^Artboard “?Second”?, 400 by 300, at 500, 20, 2 of 4/);
});

test("a picture is read out with its alt text and an icon button with its label, on an artboard and on a slide", async () => {
  const html = '<!doctype html><html><body><img src="a.png" alt="A red kite"><button aria-label="Close"></button><img src="b.png" alt=""></body></html>';
  await design();
  const d = await post(`/api/artifacts/${page.id}/canvas/ops`, { ops: [{ op: "board.add", file: "P.dc.html", entry: board(1000, 0, "Pictures"), html }] });
  page.in(() => page.design.onChange(d.path, { client: "agent", rev: d.rev }));
  await until(() => page.D.canvas.boards["P.dc.html"], "the new artboard");
  const told = async (file, run) => { await page.in(() => inside().select(file, run)); await until(() => inside().active && inside().state.run.join() === run.join(), "it selected"); return inside().tell().name; };
  assert.equal(await told("P.dc.html", [0]), 'Image "A red kite"');
  assert.equal(await told("P.dc.html", [1]), 'Button "Close"');
  assert.equal(await told("P.dc.html", [2]), "Image <img>");
  leave();
  const k = await post("/api/artifacts", { type: "slides", title: "P" });
  await post(`/api/artifacts/${k.id}/deck/ops`, { ops: [{ op: "slide.add", id: "p", html }] });
  page = await openDeck(s.url, k.id);
  page.D_ = page.deck.editorApi;
  assert.equal(await told(page.cur.file, [0]), 'Picture "A red kite"');
  assert.equal(await told(page.cur.file, [2]), "Picture");
});

test("Option+arrow changes the order, Shift+F10 opens the menu on its first row, and Escape gives the focus back", async () => {
  await design();
  focusStage();
  await step("Tab");
  page.press("ArrowRight", { altKey: true });
  await until(() => page.D.canvas.boards["A.dc.html"].x > 0, "the two artboards have changed places");
  page.press("F10", SHIFT);
  await until(() => $(".menu"), "a menu");
  assert.equal(focused(), $(".menu").querySelector("button"));
  page.press("ArrowDown");
  assert.ok($(".menu").contains(focused()));
  page.press("Escape");
  await sleep(5);
  assert.equal($(".menu"), null);
  assert.equal(focused(), $("#stage"));
});

test("slides: the strip is one stop, Return goes into the slide, Tab stays on it, Shift+Return and Escape come back up", async () => {
  await deck();
  const thumbs = page.all("#slide-strip .thumb");
  assert.equal(thumbs.filter((t) => t.getAttribute("tabindex") === "0").length, 1);
  assert.match(thumbs[0].getAttribute("aria-label"), /^Slide 1 of 3/);
  page.in(() => thumbs[0].focus());
  await step("ArrowDown");
  assert.equal(page.cur.id, "b");
  assert.ok(focused().closest(".strip-item.on"), "the focus goes along");
  page.press("Enter");
  await until(() => inside().active, "in the slide");
  assert.equal(here(), "0.0");
  assert.deepEqual(await steps("Tab", "Tab"), ["0.1", "0.0"]);
  await step("Enter", SHIFT);
  assert.equal(inside().active, false);
  await step("Enter", SHIFT);
  assert.ok(focused().closest("#slide-strip"), "a level up from a slide is the strip");
});

const contexts = () => {
  const none = () => page.in(() => { ui.closeMenu(); inside().exit(); page.D?.E.select([]); $("#stage").focus(); });
  const sel = (...keys) => () => { none(); page.in(() => page.D.E.select(keys)); };
  const element = (run) => async () => { none(); await page.in(() => inside().select(page.D ? "A.dc.html" : page.cur.file, run)); await until(() => inside().active, "an element"); };
  return page.D ? { nothing: none, artboard: sel("b:A.dc.html"), note: sel("n:n1"), notes: sel("n:n1", "n:n2"), element: element([0, 1]), words: element([0, 0]), "the pen held": () => { none(); page.press("p", { code: "KeyP" }); } }
    : { nothing: () => { localStorage.setItem("oa-slide-clip", JSON.stringify({ html: "<p>Copied</p>", notes: "" })); none(); }, "the last slide": () => { none(); page.press("End"); }, element: element([0, 1]), words: element([0, 0]) };
};
const PAGE = ["find ⌘F", "search ⌘K", "search ⇧⌘K", "comment C", "comment ⌥⌘M", "hideComments ⇧⌥⌘M", "help ⌘/", "help ?", "toolbar ⌥⌘."];      // round every page: keys.test.mjs

for (const [kind, open, silentOnes] of [
  ["design", design, ["paste ⌘V", "paste ⇧⌘V", "full ⇧⌘F"]],                                                                      // (⌘V waits for the paste event)
  ["slides", deck, [...Array.from({ length: 9 }, (_, i) => `presentGo 1–9 (Digit${i + 1})`)]],          // (the numbers are the show's: present.test.mjs)
]) test(`${kind}: every key of the shortcut list does something, and no other key does`, async () => {
  await open();
  const view = () => $("#world").style.getPropertyValue("transform") || $("#world").getAttribute("style") || JSON.stringify($("#world").style);
  const { silent, unlisted } = await checkKeys(kind, {
    contexts: Object.fromEntries(Object.keys(contexts()).map((c) => [c, () => contexts()[c]()])),
    press: (p) => page.press(p.key, p),
    state: () => JSON.stringify([$("#stage").className, $("#stage").dataset.tool, page.document.body.className.replace("by-keys", "").trim(), view(), page.all(".menu, .pop, dialog").length,
      page.all('[data-tool][aria-pressed="true"]').map((b) => b.dataset.tool), here()]),
    skip: (p, c) => c === "words" && p.key.length === 1 && !p.metaKey && !p.ctrlKey,       // (it is typed)
    fresh: open,
  }, { rest: () => sleep(5) });
  same(unlisted, [], "done and not listed");
  // (on a deck ⌘K is Link with a text selected, so it does something here too)
  same(silent, [...PAGE.filter((k) => !(kind === "slides" && k === "search ⌘K")), ...silentOnes].sort(), "listed and silent");
});
