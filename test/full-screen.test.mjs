// Full screen (viewer/full-screen.js): by button and key on every type that lacked it, back with Escape to where the render
// was read, and filling the window where a page can't go full screen (an iPhone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow, pressKey } from "./fake-dom.mjs";
const { document } = makeWindow();
const heard = new Map(), kept = new Map();
const on = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
const tell = (t) => { for (const fn of heard.get(t) || []) fn({ type: t }); };
Object.assign(globalThis, {
  document, innerWidth: 1200, innerHeight: 800, addEventListener: on, requestAnimationFrame: (fn) => setImmediate(fn),
  window: { addEventListener: on, dispatchEvent: (e) => tell(e.type) },
  localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) },
});
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { initFullScreen, canFill } = await import("../viewer/full-screen.js");
const { keyList } = await import("../viewer/keys.js");
const root = document.documentElement, body = document.body;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const $ = (s) => document.querySelector(s);
const KEY = { metaKey: true, shiftKey: true, code: "KeyF" };
const press = (k, o = {}) => pressKey(document, k, o, { target: body, rest: heard.get("keydown") || [] });

const said = (type, e = {}) => { for (const fn of document._listeners.get(type) || []) fn({ type, ...e }); };

// A page: its bar, and a doc that is scrolled.
function page(type = "doc", { api = true } = {}) {
  for (const l of [heard, document._listeners]) l.clear();
  body.innerHTML = '<div class="subbar"><div class="right"><button id="share-btn"></button></div></div><main id="doc-stage"></main>';
  body.classList.remove("oa-full");
  document.fullscreenElement = null;
  const set = (el) => { document.fullscreenElement = el; globalThis.innerHeight = el ? 900 : 800; said("fullscreenchange"); };
  root.requestFullscreen = api === true ? async () => set(root) : api === "refused" ? async () => { throw new Error("no"); } : undefined;
  document.exitFullscreen = async () => set(null);
  const stage = $("#doc-stage");
  stage.scrollTop = 500; stage.scrollLeft = 0;
  return { f: initFullScreen(type), stage, set };
}

test("the button and ⇧⌘F go full screen and back; the browser's own Escape does too", async () => {
  const { f, set } = page();
  assert.equal($("#full-btn").getAttribute("aria-label"), "Full screen");
  $("#full-btn").click(); await settle();
  assert.ok(f.on && body.classList.contains("oa-full") && document.fullscreenElement === root);
  assert.equal($("#full-btn").getAttribute("aria-pressed"), "true");
  assert.ok($(".oa-unfull"), "a way back without a keyboard");
  set(null);                                   // Escape, as the browser does it
  assert.ok(!f.on && !body.classList.contains("oa-full") && !$(".oa-unfull"));
  assert.equal(press("F", KEY).defaultPrevented, true); await settle();
  assert.ok(f.on);
  press("F", KEY); await settle();
  assert.ok(!f.on);
  assert.equal(f.item().label, "Full screen");
});

test("back where the render was read, unless the person read on", async () => {
  const { f, stage, set } = page();
  const scroll = (n) => { stage.scrollTop = n; said("scroll", { target: stage }); };
  // Wider, the words wrap anew, and the browser has moved them before it says so.
  root.requestFullscreen = async () => { stage.scrollTop = 430; set(root); };
  document.exitFullscreen = async () => { stage.scrollTop = 470; set(null); };
  f.enter(); await settle();
  assert.equal(stage.scrollTop, 430);
  f.leave(); await settle();
  assert.equal(stage.scrollTop, 500, "where it began");
  f.enter(); await settle();
  scroll(900);
  f.leave(); await settle();
  assert.equal(stage.scrollTop, 470, "read on: left as the browser has it");
});

for (const api of [false, "refused"]) test(`no full screen for a page (${api || "an iPhone"}): it fills the window, and Escape or the button leaves`, async () => {
  const { f } = page("whiteboard", { api });
  $("#full-btn").click(); await settle();
  assert.ok(f.on && body.classList.contains("oa-full") && !document.fullscreenElement);
  body.append(Object.assign(document.createElement("div"), { className: "menu" }));
  press("Escape");
  assert.ok(f.on, "a menu closes first");
  $(".menu").remove();
  press("Escape");
  assert.ok(!f.on);
  f.enter(); await settle();
  $(".oa-unfull").click();
  assert.ok(!f.on);
  f.enter(); await settle();
  tell("oa-escape");                           // pressed inside a dashboard
  assert.ok(!f.on);
});

test("every type that lacked it lists the key, read-only too; decks present instead and code has its own", () => {
  for (const kind of ["design", "whiteboard", "sheet", "data", "design-system", "doc", "code"]) for (const readOnly of [false, true])
    assert.ok(keyList(kind, { readOnly }).some(([, rows]) => rows.some(([id, , k]) => id === "full" && k === "⇧⌘F")), `${kind} ${readOnly}`);
  assert.deepEqual(["design", "whiteboard", "sheet", "data", "design-system", "doc", "code", "slides", "motion"].filter((t) => !canFill(t)), ["code", "slides", "motion"]);
});
