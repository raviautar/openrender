// Several renders at once on home: a box on each, shift for the ones between, Select in the menu (the phone's way),
// and one bar that moves, archives or deletes them all with one question and one Undo.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openHome, until, button } from "./home-harness.mjs";
import { createPicks, eachOf, outcome } from "../viewer/home-select.js";

let P;
const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
const ALL = NAMES.length + 1;   // and the demo every new data folder starts with
before(async () => {
  P = await openHome("/", async (call) => {
    const made = [];
    for (const t of NAMES) made.push(await call("POST", "/api/artifacts", { type: "doc", title: t }));
    return made;
  });
  await until(() => P.titles().length === ALL, "the list");
});
after(() => P.stop());

const box = (title) => P.$$("#results .pick").find((b) => b.getAttribute("aria-label") === `Select ${title}`);
const bar = () => P.$("#pick-bar");
const picked = () => P.$$("#results .pick").filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.getAttribute("aria-label").slice(7));
const toastSays = (re) => P.$$(".toast").some((t) => re.test(t.textContent));
const card = (title) => box(title).closest("[data-id]");

test("nothing extra on the page until one is picked; then one bar says how many", () => {
  assert.equal(P.$$("#results .pick").length, ALL);
  assert.ok(!bar() || bar().hidden, "no bar before anything is picked");
  assert.ok(!P.$("#results").classList.contains("picking"));
  assert.ok(P.$("#restore-all").hidden && P.$("#empty-trash").hidden, "the Trash's own buttons stay in the Trash");
  P.click(box("Bravo"));
  assert.deepEqual(picked(), ["Bravo"]);
  assert.ok(!bar().hidden);
  assert.match(bar().textContent, /1 selected/);
  P.click(button(bar(), "Select all"));
  assert.equal(picked().length, ALL);
  P.click(bar().querySelector('[data-act="clear"]'));
  assert.deepEqual(picked(), []);
  assert.ok(bar().hidden);
});

test("shift picks everything between, in the order shown; once picking, a click on a render picks it instead of opening it", () => {
  const order = P.titles();
  P.click(box(order[1]));
  P.click(box(order[4]), { shiftKey: true });
  assert.deepEqual(picked().sort(), order.slice(1, 5).sort());
  const e = P.click(card(order[0]).querySelector(".card-link"));
  assert.ok(e.defaultPrevented, "the link didn't open");
  assert.ok(picked().includes(order[0]));
  P.click(card(order[0]).querySelector(".card-link"));
  assert.ok(!picked().includes(order[0]));
  P.click(bar().querySelector('[data-act="clear"]'));
  // Not picking: a click opens it as before.
  assert.ok(!P.click(card(order[0]).querySelector(".card-link")).defaultPrevented);
});

test("on a phone: Select in a render's menu, then taps add more", () => {
  P.click(card("Charlie").querySelector(".more"));
  P.click(button(P.$(".menu"), "Select"));
  assert.deepEqual(picked(), ["Charlie"]);
  P.click(card("Delta").querySelector(".card-link"));
  assert.deepEqual(picked().sort(), ["Charlie", "Delta"]);
  P.click(bar().querySelector('[data-act="clear"]'));
});

test("move several into a folder at once, and one Undo puts each back where it was", async () => {
  const f1 = await P.call("POST", "/api/folders", { name: "Old" }), f2 = await P.call("POST", "/api/folders", { name: "New" });
  const id = (t) => P.W.made.find((a) => a.title === t).id;
  await P.call("PATCH", `/api/artifacts/${id("Alpha")}`, { folder: f1.id });
  P.W.es.forEach((x) => x.onmessage?.({ data: JSON.stringify({ type: "folders" }) }));
  await until(() => P.$$("#folder-list a").length === 2, "the folders");
  for (const t of ["Alpha", "Bravo", "Charlie"]) P.click(box(t));
  P.click(bar().querySelector('[data-act="move"]'));
  const d = P.$("dialog.pick-folder");
  assert.match(d.textContent, /Move 3 renders/);
  P.click(d.querySelector(`[data-pick="${f2.id}"]`));
  await until(() => toastSays(/^Moved 3 renders to “New”/), "one toast for the three");
  for (const t of ["Alpha", "Bravo", "Charlie"]) assert.equal((await P.call("GET", `/api/artifacts/${id(t)}`)).folder, f2.id);
  assert.deepEqual(picked(), []);
  P.click(P.$$(".toast-action").pop());
  await until(() => toastSays(/^Put back 3 renders/), "the undo");
  assert.equal((await P.call("GET", `/api/artifacts/${id("Alpha")}`)).folder, f1.id);
  assert.equal((await P.call("GET", `/api/artifacts/${id("Bravo")}`)).folder ?? null, null);
});

test("delete several: one question with how many, one toast, one Undo brings them all back", async () => {
  await until(() => !P.$("dialog[open]") && P.titles().length === ALL, "the page");
  for (const t of ["Delta", "Echo", "Foxtrot"]) P.click(box(t));
  P.click(bar().querySelector('[data-act="delete"]'));
  const asks = P.$$("dialog.oa-dialog");
  assert.equal(asks.length, 1, "asked once");
  assert.match(asks[0].textContent, /Delete 3 renders\?/);
  P.click(button(asks[0], "Delete 3"));
  await until(() => toastSays(/^Moved 3 renders to the Trash/), "the toast");
  await until(() => P.titles().length === ALL - 3, "them gone");
  assert.equal((await P.call("GET", "/api/trash")).length, 3);
  P.click(P.$$(".toast-action").pop());
  await until(() => P.titles().length === ALL, "them back");
  assert.equal((await P.call("GET", "/api/trash")).length, 0);
});

test("cancel the question and nothing happens; Escape lets go of the picks", async () => {
  P.click(box("Alpha"));
  P.click(bar().querySelector('[data-act="delete"]'));
  P.click(button(P.$("dialog.oa-dialog"), "Cancel"));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(P.titles().length, ALL);
  assert.deepEqual(picked(), ["Alpha"]);
  P.document.body.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, target: P.document.body, preventDefault() {} });
  assert.deepEqual(picked(), []);
});

test("the plain rules: a range either way, what's gone stops being picked, a batch never stops at one that fails", async () => {
  const p = createPicks(), order = ["a", "b", "c", "d", "e"];
  p.toggle("d"); p.range(order, "b");
  assert.deepEqual(p.list().sort(), ["b", "c", "d"]);
  p.keep(["a", "b"]);
  assert.deepEqual(p.list(), ["b"]);
  const r = await eachOf([1, 2, 3, 4, 5], async (n) => { if (n === 3) throw new Error("no room."); return n * 2; }, 2);
  assert.deepEqual(r.done.map((x) => x.value), [2, 4, 8, 10]);
  assert.equal(r.failed[0].item, 3);
  const items = (n) => Array.from({ length: n }, (_, i) => ({ item: { title: "R" + i } }));
  assert.equal(outcome("Moved", { done: items(4), failed: [{ item: {}, error: new Error("no room.") }] }, " to the Trash").text, "Moved 4 of 5 to the Trash. One wasn't: no room.");
  assert.equal(outcome("Moved", { done: items(1), failed: [] }).text, "Moved “R0”");
});

test("on a touch screen nothing shows on hover that would keep the first tap: the pick boxes come with a hovering pointer only", () => {
  const css = fs.readFileSync(new URL("../viewer/home.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // What is inside @media (hover: hover) { ... } is a mouse's; the rest applies to a finger too.
  let rest = css, at;
  while ((at = rest.search(/@media\s*\(hover:\s*hover\)\s*\{/)) >= 0) {
    let i = rest.indexOf("{", at) + 1, depth = 1;
    for (; depth && i < rest.length; i++) depth += rest[i] === "{" ? 1 : rest[i] === "}" ? -1 : 0;
    rest = rest.slice(0, at) + rest.slice(i);
  }
  for (const m of rest.matchAll(/([^{}]*:hover[^{}]*)\{([^}]*)\}/g)) {
    if (!/\b(opacity|visibility|display)\s*:/.test(m[2])) continue;          // a colour on hover keeps no tap
    const sel = m[1].split(",").filter((s) => /:hover/.test(s) && /\.pick\b|\.type-mark/.test(s));
    assert.deepEqual(sel, [], `shown or hidden on hover for a finger too: ${m[1].trim()}`);
  }
});

test("on a phone a box to type a name in sits near the top, so the keyboard doesn't push its title off the screen", () => {
  const ui = fs.readFileSync(new URL("../viewer/ui.js", import.meta.url), "utf8"), theme = fs.readFileSync(new URL("../viewer/theme.css", import.meta.url), "utf8");
  assert.match(/export function promptDialog[\s\S]*?className = "([^"]+)"/.exec(ui)[1], /\boa-prompt\b/);
  const rule = /@media \(pointer: coarse\) and \(max-width: 640px\) \{ dialog\.oa-prompt \{ ([^}]*) \} \}/.exec(theme);
  assert.ok(rule, "the phone's rule is there");
  assert.match(rule[1], /margin-top: calc\(env\(safe-area-inset-top/);
});
