// The animation's page (viewer/motion.js) without a browser: a fake DOM, the real drawing in place of the frame, and a
// server that keeps one animation. What a person does with the mouse, the keys and the buttons ends up in the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { fakeCtx, fakeRes } from "./fixtures/motion.mjs";
import { applyOps, checkMotion, findEl, normalize } from "../viewer/motion-ops.js";
import { drawFrame } from "../viewer/motion-draw.js";

const { document } = makeWindow(), body = document.body, noop = () => {}, heard = new Map(), kept = new Map();
const listen = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
const tell = (t, e) => { for (const fn of heard.get(t) || []) fn(e); return e; };
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node", onLine: true } });
Object.assign(globalThis, {
  document, window: globalThis, addEventListener: listen, removeEventListener: noop, innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
  location: { hash: "", search: "", pathname: "/a/x", origin: "http://localhost" }, matchMedia: () => ({ matches: false, addEventListener: noop }),
  MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 4),
  localStorage: { length: 0, key: () => null, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
});
// No timer of the page keeps the test alive.
const later = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => { const t = later(f, ms, ...a); if (ms > 2000) t.unref(); return t; };
globalThis.BroadcastChannel = undefined;
document.fonts = { add: noop, ready: Promise.resolve() };

const start = () => checkMotion({ size: [600, 200], fps: 25, scenes: [
  { id: "one", name: "First", length: 4, elements: [{ id: "box", type: "shape", x: 100, y: 100, w: 100, h: 50 }, { id: "title", type: "text", text: "Hello", x: 400, y: 100, size: 40, keys: { x: [[0, 300], [2, 400, "linear"]] } }] },
  { id: "two", length: 3, transition: { type: "fade", length: 0.4 }, elements: [{ id: "late", type: "text", text: "Bye", size: 40, x: 300, y: 100 }] },
], captions: [{ id: "c1", scene: "one", from: 0, to: 2, text: "Hello there" }], sounds: [] });

// The page with its parts, a server, and a frame that draws with the real drawing code.
async function open({ motion = start(), ctx = {}, A = {}, problems = null } = {}) {
  heard.clear();
  body.innerHTML = '<div class="subbar"><div class="left"></div><div class="right"></div></div><button id="more-btn"></button><button id="title-btn"></button><div id="toolbar"></div>';
  const srv = { m: motion, n: 0, posts: [] }, res = fakeRes({}, []), log = [];
  const answer = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url, o = {}) => {
    if (/\/motion(\?|$)/.test(url)) return answer({ id: "x", title: "X", motion: srv.m, hash: `h${srv.n}`, vars: {}, fonts: [] });
    if (/\/motion\/ops$/.test(url)) { const b = JSON.parse(o.body), ops = b.batches ? b.batches.flatMap((x) => x.ops) : b.ops; if (ops?.length) { srv.m = applyOps(srv.m, ops).motion; srv.posts.push(ops); } return answer({ hash: `h${++srv.n}`, version: "v1" }); }
    return answer({}, 404);
  };
  const make = document.createElement.bind(document);
  document.createElement = (t) => {
    const el = make(t);
    if (t === "iframe") {
      const say = (d) => setTimeout(() => tell("message", { source: el.contentWindow, data: { source: "oa-motion-frame", ...d } }), 0);
      let m = null;
      el.contentWindow = { postMessage(d) { if (d.type === "load") m = d.motion; if (d.type === "draw" && m) { const c = fakeCtx(600, 200, []); let boxes = []; boxes = drawFrame(c, m, d.t, { k: 1, res, skip: d.skip }); say({ type: "drawn", n: d.n, t: d.t, boxes }); if (problems) say({ type: "problems", problems }); } log.push(d); } };
      say({ type: "ready" });
    }
    return el;
  };
  const { startMotion } = await import("../viewer/motion.js");
  const page = await startMotion({ id: "x", type: "motion", title: "X", readOnly: false, updatedAt: new Date().toISOString(), ...A }, ctx);
  document.createElement = make;
  await until(() => page._state.boxes.length || !motion.scenes.some((s) => s.elements.length));
  return { page, S: page._state, sync: page._sync, srv, log, view: document.querySelector(".mo-view"), root: document.querySelector("#motion-stage") };
}
globalThis.CSS ||= { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };
const until = async (ok, what = "it happened") => { for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail(`never: ${what}`); };
const rest = () => new Promise((r) => setTimeout(r, 40));
const ev = (type, x, y, more = {}) => ({ type, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: "mouse", bubbles: true, preventDefault: noop, stopPropagation: noop, stopImmediatePropagation: noop, ...more });
for (const k of ["setPointerCapture"]) Object.getPrototypeOf(body)[k] = noop;
const dragOn = (el, from, to, more = {}) => { el.dispatchEvent(ev("pointerdown", ...from, more)); el.dispatchEvent(ev("pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, more)); el.dispatchEvent(ev("pointermove", ...to, more)); el.dispatchEvent(ev("pointerup", ...to, more)); };
const key = (k, more = {}) => tell("keydown", { key: k, code: "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, target: body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation: noop, ...more });
// The frame is 600 x 200 in a view of 600 x 200, with 20 around it.
const Z = 560 / 600 < 160 / 200 ? 560 / 600 : 160 / 200, at = (x, y) => [(600 - 600 * Z) / 2 + x * Z, (200 - 200 * Z) / 2 + y * Z];
const el = (m, id) => findEl(m, id)?.el;

test("a thing on the stage is selected, moved and sized with the mouse, and undone with the keys", async () => {
  const { page, S, sync, srv, view } = await open();
  dragOn(view, at(100, 100), at(130, 100), { metaKey: true });
  assert.deepEqual(S.sel, { kind: "el", id: "box" });
  assert.equal(el(sync.m, "box").x, 130);
  await until(() => el(srv.m, "box").x === 130, "saved");
  await until(() => document.querySelectorAll(".mo-h").length === 8, "its handles");
  const h = document.querySelector('[data-h="1,1"]');
  h.dispatchEvent(ev("pointerdown", ...at(180, 125)));
  view.dispatchEvent(ev("pointermove", ...at(205, 125)));
  view.dispatchEvent(ev("pointermove", ...at(230, 150)));
  view.dispatchEvent(ev("pointerup", ...at(230, 150)));
  assert.deepEqual([el(sync.m, "box").w, el(sync.m, "box").h], [200, 100]);
  key("z", { metaKey: true });
  assert.equal(el(sync.m, "box").w, 100);
  key("z", { metaKey: true });
  assert.deepEqual(sync.m, start());
  key("z", { metaKey: true, shiftKey: true });
  assert.equal(el(sync.m, "box").x, 130);
  assert.equal(page.history.canUndo, true);
  key("Backspace");
  assert.equal(el(sync.m, "box"), undefined);
  assert.equal(S.sel, null);
});

test("a text is edited where it stands, its arrival out of the way, and the frame leaves it out meanwhile", async () => {
  const { S, sync, log, view } = await open();
  view.dispatchEvent(ev("dblclick", ...at(300, 100)));
  await until(() => document.querySelector(".mo-text"), "the box to type in");
  const ta = document.querySelector(".mo-text");
  assert.equal(ta.value, "Hello");
  assert.equal(log.filter((d) => d.type === "draw").at(-1).skip, "title");
  ta.value = "Hello you";
  ta.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, preventDefault: noop, stopPropagation: noop });
  assert.equal(el(sync.m, "title").text, "Hello you");
  assert.equal(document.querySelector(".mo-text"), null);
  assert.equal(S.text, null);
  assert.equal(log.filter((d) => d.type === "load").at(-1).motion.scenes[0].elements[1].text, "Hello you");
});

test("the timeline: scenes, a row for each element, keys of the one selected; scrubbing, dragging an edge and a key", async () => {
  const { S, sync } = await open();
  await rest();
  const px = () => 600 - 148 - 24, per = px() / 7, X = (t) => 148 + t * per, scroll = document.querySelector(".mt-scroll");
  assert.equal(document.querySelectorAll(".mt-b.scene").length, 2);
  assert.equal(document.querySelectorAll(".mt-elrow").length, 2);
  document.querySelector(".mt-ruler .mt-lane").dispatchEvent(ev("pointerdown", X(5), 10));
  scroll.dispatchEvent(ev("pointerup", X(5), 10));
  assert.equal(S.t, 5);
  assert.equal(S.open, "two");
  await rest();
  assert.equal(document.querySelector('[data-row="late"]') != null, true, "the rows follow the scene shown");
  key("Home");
  await rest();
  for (let i = 0; i < 2; i++) { document.querySelector('.mt-b[data-el="title"]').dispatchEvent(ev("pointerdown", X(1), 80)); scroll.dispatchEvent(ev("pointerup", X(1), 80)); await rest(); }
  await until(() => S.text, "pressed twice, its words are open");
  S.text.done(false);
  key("Home");
  await rest();
  document.querySelector('[data-scene="one"] [data-edge="end"]').dispatchEvent(ev("pointerdown", X(4), 40));
  scroll.dispatchEvent(ev("pointermove", X(4.5), 40, { metaKey: true }));
  scroll.dispatchEvent(ev("pointermove", X(5), 40, { metaKey: true }));
  assert.equal(sync.m.scenes[0].length, 5, "it shows while it is dragged");
  scroll.dispatchEvent(ev("pointerup", X(5), 40));
  assert.equal(sync.m.scenes[0].length, 5);
  key("z", { metaKey: true });
  await rest();
  document.querySelector('.mt-el[data-el="title"]').dispatchEvent(ev("pointerdown", 20, 60));
  await rest();
  assert.deepEqual(S.sel, { kind: "el", id: "title" });
  const dia = [...document.querySelectorAll('.mt-prop [data-key]')];
  assert.equal(dia.length, 2);
  dia[1].dispatchEvent(ev("pointerdown", X(2), 90));
  scroll.dispatchEvent(ev("pointermove", X(2.5), 90, { metaKey: true }));
  scroll.dispatchEvent(ev("pointermove", X(3), 90, { metaKey: true }));
  scroll.dispatchEvent(ev("pointerup", X(3), 90));
  assert.equal(el(sync.m, "title").keys.x[1][0], 3);
  assert.deepEqual(S.key, { props: ["x"], t: 3 });
  key("ArrowLeft");
  assert.equal(el(sync.m, "title").keys.x[1][0], 2.96);
  key("Delete");
  assert.equal(el(sync.m, "title").keys.x.length, 1);
});

test("playing runs to the end and stops there; frames, scenes and the keys move the time", async () => {
  const { S, log } = await open({ motion: checkMotion({ ...start(), scenes: start().scenes.map((s) => ({ ...s, length: 0.5, transition: undefined })), captions: [] }) });
  key(" ");
  assert.equal(S.playing, true);
  await until(() => !S.playing, "the end");
  assert.equal(S.t, 1);
  const last = log.filter((d) => d.type === "draw").at(-1);
  assert.ok(last.t < 1 && last.t >= 0.95, "at the end its last frame stays");
  key(","); assert.equal(S.t, 0.96);
  key("Home"); key("."); assert.equal(S.t, 0.04);
  key("PageDown"); assert.equal(S.t, 0.52);
  key("End"); assert.equal(S.t, 1);
  key("f"); assert.ok(body.classList.contains("mo-filled"));
  key("Escape"); assert.ok(!body.classList.contains("mo-filled"));
});

test("adding, splitting and duplicating from the keys and the fields", async () => {
  const { page, S, sync } = await open();
  key("t");
  assert.equal(sync.m.scenes[0].elements.length, 3);
  await until(() => document.querySelector(".mo-text"), "its words ready to type");
  S.text.done(false);
  key("d", { metaKey: true });
  assert.equal(sync.m.scenes[0].elements.length, 4);
  page._sync.undo();
  key("Escape");
  document.querySelector(".mo-clock input").value = "0:02";
  document.querySelector(".mo-clock input").dispatchEvent({ type: "keydown", key: "Enter", bubbles: true, stopPropagation: noop });
  key("s");
  assert.deepEqual(sync.m.scenes.map((s) => s.length), [2, 2, 3]);
  assert.ok(page.exportItems().some((i) => /MP4/.test(i.label)));
});

test("comments know the scene, the thing and the moment; what is found is gone to", async () => {
  const { page, S } = await open();
  const host = page.commentHost();
  assert.equal(host.pageId(), "one");
  assert.deepEqual(host.hit({ x: 100, y: 100 }), { board: "one", element: "Rectangle" });
  host.toThread({ anchor: { board: "two", t: 1.5 } });
  assert.ok(Math.abs(S.t - 5.5) <= 0.021, String(S.t));
  assert.ok(Math.abs(host.time("two") - 1.5) <= 0.021);
  assert.equal(host.board("two").title, "two");
  assert.deepEqual((await host.describeArea("two", { x: 0, y: 0, w: 600, h: 200 })).length >= 1, true);
  const found = await page.findIn("hello");
  assert.deepEqual(found.map((f) => f.pageName), ["First", "Caption"]);
  found[0].go();
  assert.equal(S.sel.id, "title");
  assert.ok(page.show({ id: "late", scene: "two" }));
  assert.equal(S.open, "two");
});

test("an agent's write shows at once; its own page's doesn't come back; read-only changes nothing", async () => {
  const { page, S, sync, srv, view } = await open();
  srv.m = applyOps(srv.m, [{ op: "el.set", el: "title", set: { text: "From an agent" } }]).motion;
  page.onChange("project/motion.json", { client: "somebody" });
  await until(() => el(sync.m, "title").text === "From an agent");
  const ro = await open({ A: { readOnly: true } });
  dragOn(ro.view, at(100, 100), at(200, 100));
  assert.deepEqual(ro.sync.m, start());
  assert.equal(ro.srv.posts.length, 0);
  key("t");
  assert.deepEqual(ro.sync.m, start());
  assert.ok(view && S);
});

test("the frame gets the files the animation names and no others", async () => {
  const m = start();
  m.scenes[0].elements.push({ id: "pic", type: "image", src: "assets/a.png" });
  const { log } = await open({ motion: checkMotion(m) }), asked = [], was = globalThis.fetch;
  globalThis.fetch = async (u, o) => { asked.push(String(u)); return was(u, o); };
  const from = document.querySelector("iframe").contentWindow;
  for (const src of ["assets/a.png", "../../../api/artifacts", "project/motion.json", { toString: () => "assets/a.png" }]) tell("message", { source: from, data: { source: "oa-motion-frame", type: "need", src } });
  await rest();
  assert.deepEqual(asked.filter((u) => /files|api/.test(u)).length, 1);
  assert.deepEqual(log.filter((d) => d.type === "file").map((d) => d.src), ["assets/a.png"]);
});

test("a finger's tap comments", async () => {
  const { page } = await open(), host = page.commentHost();
  let taps = 0;
  host.panTap({ pointerId: 1, clientX: 10, clientY: 10 }, () => taps++);
  for (const fn of [...(document._listeners.get("pointerup") || [])]) fn({ type: "pointerup", pointerId: 1, clientX: 12, clientY: 10 });
  assert.equal(taps, 1);
});

test("what goes wrong in it is said, and can be sent to the agent", async () => {
  const said = [];
  await open({ problems: { box: "TypeError: x is not a function" }, ctx: { chat: () => ({ open: (t) => said.push(t) }) } });
  const p = document.querySelector(".mo-problem");
  await until(() => !p.hidden, "the panel");
  assert.match(p.textContent, /stopped with an error/);
  p.onclick({ target: p.querySelector('[data-p="fix"]') });
  assert.match(said[0], /Fix this animation/);
});

test("by keyboard: Tab goes along the scene's things, a scene is taken on the timeline, and the focus stays", async (t) => {
  const { S, view, sync } = await open(), press = (el, k, more = {}) => { const e = { type: "keydown", key: k, code: "", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation: noop, stopImmediatePropagation: noop, ...more }; el.dispatchEvent(e); return e; };
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(view)), P = Object.hasOwn(proto, "focus") ? proto : Object.getPrototypeOf(view), was = P.focus;
  P.focus = function () { document.activeElement = this; };
  t.after(() => { P.focus = was; document.activeElement = body; });
  view.focus();
  press(view, "Tab");
  await until(() => S.sel?.id === "box", "the first thing");
  press(view, "Tab");
  await until(() => S.sel?.id === "title", "the next");
  press(view, "Tab", { shiftKey: true });
  await until(() => S.sel?.id === "box", "and back");
  press(view, "ArrowDown", { altKey: true });
  await until(() => sync.m.scenes[0].elements[1].id === "box", "its place in the order");
  const block = () => document.querySelector('.mt-b[data-scene="two"]');
  assert.equal(block().getAttribute("tabindex"), "0");
  block().focus();
  press(block(), "Enter");
  await until(() => S.sel?.kind === "scene" && S.sel.id === "two");
  await rest();
  assert.ok(document.activeElement === block(), "drawn anew, and still where the keyboard is");
  assert.equal(block().getAttribute("aria-pressed"), "true");
});

test("an empty animation says how to start, and a finger has a menu for what is selected", async () => {
  const { S, sync } = await open({ motion: normalize(null) }), note = document.querySelector(".mo-note"), more = document.querySelector(".mo-more");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /This animation is empty.*ask your agent/);
  assert.equal(more.hidden, true);
  sync.edit([{ op: "el.add", scene: sync.m.scenes[0].id, el: { id: "t", type: "text", text: "Hello" } }]);
  assert.equal(note.hidden, true, "gone with the first thing in it");
  await until(() => document.querySelector(`.mt-el[data-el="t"]`));
  document.querySelector(`.mt-el[data-el="t"]`).dispatchEvent(ev("click", 0, 0, { detail: 0 }));
  await until(() => S.sel?.id === "t");
  assert.equal(more.hidden, false);
  more.dispatchEvent(ev("click", 0, 0));
  assert.match(document.querySelector(".menu").textContent, /Edit the words.*Duplicate.*Delete/s);
});

test("Find reads a counter as it shows", async () => {
  const { page, sync } = await open();
  sync.edit([{ op: "el.add", scene: sync.m.scenes[0].id, el: { id: "n", type: "text", text: "{value}+", value: 48000 } }]);
  const hits = await page.findIn("48,000");
  assert.deepEqual(hits.map((h) => h.label), ["48,000+"]);
});
