// A phone's one bar (viewer/phone-bar.js): the second bar's buttons join the first, the rest waits under ···, a tap on
// the name shows the pages, and turning into a wide window puts everything back. With it, what one tap does on a phone:
// a comment ends the comment tool, a double-tap goes on typing.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
let phone = true;
const changed = [];
Object.assign(globalThis, {
  document, innerWidth: 390, innerHeight: 844,
  matchMedia: () => ({ get matches() { return phone; }, addEventListener: (t, fn) => changed.push(fn) }),
  window: { addEventListener() {}, removeEventListener() {}, matchMedia: (q) => globalThis.matchMedia(q) },
  getComputedStyle: () => ({ overflowY: "visible" }), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
});
const { initPhoneBar, foldedItems, PHONE } = await import("../viewer/phone-bar.js");
const { menuButton, openMenu, closeMenu } = await import("../viewer/ui.js");

// The bars as artifact.html has them.
const html = fs.readFileSync(new URL("../viewer/artifact.html", import.meta.url), "utf8");
const bars = () => {
  phone = true;
  changed.length = 0;
  document.documentElement.classList.remove("one-bar");
  document.body.innerHTML = html.slice(html.indexOf("<header"), html.indexOf("<main"));
  for (const id of ["more-btn", "chat-btn", "panel-btn", "comments-split", "share-btn"]) document.querySelector("#" + id).hidden = false;
};
Object.getPrototypeOf(document.createElement("div")).click = function () { click(this); };
const $ = (s) => document.querySelector(s);
const click = (el) => { const e = { type: "click", bubbles: true, stopped: false, preventDefault() {}, stopPropagation() { this.stopped = true; } }; el.dispatchEvent(e); return e; };

test("on a phone the second bar's buttons are in the first, with ··· last and the page under the name", () => {
  bars();
  $("#pages").hidden = false;
  initPhoneBar({});
  assert.ok(document.documentElement.classList.contains("one-bar"));
  for (const id of ["#share-btn", "#comments-btn", "#play-btn"]) assert.ok($(".topbar").contains($(id)), id);
  assert.equal($(".topbar").childNodes.filter((n) => n.nodeType === 1).at(-1).id, "more-btn");
  assert.ok($(".title-wrap").contains($("#page-button")));
  assert.ok($(".subbar .right"), "who looks for the second bar still finds it");
});

test("a window that is no phone's has the two bars as they were, also after being one", () => {
  bars();
  phone = false;
  const now = () => document.body.innerHTML.replace(/\s+/g, " ").replace(/> </g, "><"), before = now();
  initPhoneBar({});
  assert.equal(now(), before);
  phone = true; changed.forEach((fn) => fn());
  assert.notEqual(now(), before);
  phone = false; changed.forEach((fn) => fn());
  assert.equal(now(), before);
});

test("a sheet keeps its cell and formula row, and only the buttons move", () => {
  bars();
  initPhoneBar({ sheet: true });
  assert.equal($(".topbar .subbar"), null);
  assert.ok($(".subbar .left") && $(".topbar").contains($("#share-btn")));
  phone = false; changed.forEach((fn) => fn());
  assert.ok($(".subbar").contains($("#share-btn")));
});

test("what left the bar is in ···, after its heading, and does what the button does", () => {
  bars();
  initPhoneBar({});
  let chats = 0, all = 0;
  $("#chat-btn").addEventListener("click", () => { chats++; });
  menuButton($("#comments-more"), () => [{ label: "Show all comments", onSelect: () => { all++; } }]);
  const rows = foldedItems(document);
  assert.deepEqual(rows.map((r) => r.label), ["Properties", "Show all comments", "Chat with your agent"], "only what this render has");
  // Search every render: its button has no room on the bar, and a phone has no ⌘K.
  let searched = 0;
  $(".topbar").insertAdjacentHTML("afterbegin", '<button type="button" id="jump-btn">S</button>');
  $("#jump-btn").addEventListener("click", () => { searched++; });
  const withSearch = foldedItems(document);
  assert.equal(withSearch[0].label, "Search every render");
  withSearch[0].onSelect();
  assert.equal(searched, 1);
  $("#jump-btn").remove();
  rows.at(-1).onSelect(); rows[1].onSelect();
  assert.deepEqual([chats, all], [1, 1]);
  $("#panel-btn").dataset.folded = "Look and properties";
  assert.equal(foldedItems(document)[0].label, "Look and properties", "a deck's, where its colours, font and layout are");
  $("#panel-btn").hidden = true;
  assert.ok(!foldedItems(document).some((r) => r.label === "Properties"));
  document.documentElement.classList.add("in-app");
  assert.ok(!foldedItems(document).some((r) => /comments/.test(r.label)), "the app has its own list");
  document.documentElement.classList.remove("in-app");
  openMenu($("#more-btn"), [{ head: "Edited just now" }, { label: "Rename", onSelect() {} }]);
  const words = $(".menu").textContent;
  assert.ok(words.indexOf("Edited just now") < words.indexOf("Chat with your agent") && words.indexOf("Chat with your agent") < words.indexOf("Rename"), words);
  closeMenu();
});

test("a row the menu has itself is in ··· once (a code render's Copy the code and Full screen)", () => {
  bars();
  initPhoneBar({});
  menuButton($("#comments-more"), () => [{ label: "Show all comments", onSelect() {} }]);
  const cv = document.createElement("button");
  cv.id = "cv-copy";
  document.querySelector(".subbar").append(cv);
  openMenu($("#more-btn"), [{ head: "React component" }, { label: "Copy the code", onSelect() {} }, { label: "Full screen", onSelect() {} }]);
  const rows = [...document.querySelectorAll(".menu button")].map((b) => b.textContent.trim()).filter(Boolean);
  assert.equal(rows.filter((w) => /^Copy the code/.test(w)).length, 1, rows.join(" | "));
  assert.ok(rows.some((w) => /Chat with your agent/.test(w)), rows.join(" | "));
  closeMenu();
});

test("a tap on the name shows the pages where there are some, else it renames", () => {
  bars();
  initPhoneBar({});
  let opened = 0;
  $("#page-button").addEventListener("click", () => { opened++; });
  $("#pages").hidden = true;
  click($("#title-btn"));
  assert.equal(opened, 0);
  $("#pages").hidden = false;
  click($("#title-btn"));
  assert.equal(opened, 1);
});

test("the styles know a phone by the same size as the script", () => {
  const css = fs.readFileSync(new URL("../viewer/phone-bar.css", import.meta.url), "utf8");
  assert.ok(css.includes(`@media ${PHONE} {`));
  assert.ok(html.includes("/viewer/phone-bar.css"));
});

test("with something to undo, Undo is the first row of ···", () => {
  bars();
  let undone = 0;
  const h = { canUndo: false, canRedo: false, undo: () => { undone++; } };
  assert.ok(!foldedItems(document, h).some((r) => r.label === "Undo"));
  h.canUndo = true;
  const rows = foldedItems(document, h);
  assert.equal(rows[0].label, "Undo");
  rows[0].onSelect();
  assert.equal(undone, 1);
  assert.equal(foldedItems(document, { ...h, canRedo: true })[1].label, "Redo");
});

test("a render on its way says so until it's there, or can't be opened", () => {
  assert.match(html, /<body class="opening">/);
  assert.match(fs.readFileSync(new URL("../viewer/artifact.js", import.meta.url), "utf8"), /start\(\)\.catch\(.*\)\.finally\(\(\) => \{[^}]*document\.body\.classList\.remove\("opening"\);/);
});
