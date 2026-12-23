// A comment on an area of a sheet: the cells selected (B2:D8), as a cell's comment but on all of them. Its corners follow
// rows and columns put in, taken out and moved (lib/comments.mjs followRange); an agent reads what is in it; the page
// makes one from a selection and selects the range again when it is opened (viewer/sheet-side.js).
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { followRange } from "../lib/comments.mjs";

after(() => setTimeout(() => process.exit(), 50));

test("a range's corners follow rows and columns; when its last rows go, it keeps the ones left", () => {
  const an = { sheet: "s1", cell: "B2", to: "D8" };
  assert.deepEqual(followRange(an, [{ sheet: "s1", axis: "rows", at: 3, count: 2 }]), { sheet: "s1", cell: "B2", to: "D10" }, "rows put in inside it");
  assert.deepEqual(followRange(an, [{ sheet: "s1", axis: "rows", at: 0, count: 1 }]), { sheet: "s1", cell: "B3", to: "D9" }, "rows put in above it");
  assert.deepEqual(followRange(an, [{ sheet: "s1", axis: "cols", at: 0, count: 1 }]), { sheet: "s1", cell: "C2", to: "E8" });
  assert.deepEqual(followRange(an, [{ sheet: "s1", axis: "rows", at: 6, count: -2 }]), { sheet: "s1", cell: "B2", to: "D6" }, "its last two rows deleted");
  assert.equal(followRange(an, [{ sheet: "s2", axis: "rows", at: 0, count: 3 }]), an, "another sheet's rows: the same anchor");
  assert.deepEqual(followRange({ sheet: "s1", cell: "B2" }, [{ sheet: "s1", axis: "rows", at: 0, count: 1 }]), { sheet: "s1", cell: "B3" }, "a cell as before");
});

test("the server keeps a range by its corners, moves it with the sheet's rows, and tells the agent what is in it", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Region", "Q1", "Q2"], ["North", 12, 14], ["South", 9, 11], ["East", 7, 8]] }]);
  const art = p.at.replace(/\/sheet$/, ""), id = art.split("/").pop();
  const t = await p.post(`${art}/comments`, { text: "These two quarters look low", anchor: { sheet: "s1", cell: "C4", to: "B3" }, page: "s1" });
  const get = async () => (await (await fetch(`${art}/comments`)).json()).threads.find((x) => x.id === t.id).anchor;
  assert.deepEqual(await get(), { sheet: "s1", cell: "B3", to: "C4" }, "its top left and bottom right, whichever corners came");
  await p.post(`${p.at}/ops`, { ops: [{ op: "rows.insert", at: 4, count: 1 }], as: "agent", name: "A" });
  assert.deepEqual(await get(), { sheet: "s1", cell: "B3", to: "C5" }, "a row put in inside it");
  const told = (await (await fetch(`/api/comments?id=${id}`)).json());
  const an = JSON.stringify(told);
  assert.match(an, /"range":"B3:C5"/);
  assert.match(an, /"cells":\[\{"cell":"B3","value":"9"\},\{"cell":"C3","value":"11"\},\{"cell":"B5","value":"7"\},\{"cell":"C5","value":"8"\}\]/, "what is in it, the empty row left out");
  const bad = await fetch(`${art}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x", anchor: { sheet: "s1", cell: "B3", to: "nowhere" } }) });
  assert.equal(bad.status, 400);
  await p.stop();
});

test("on the page: Comment with cells selected is on them all, and opening it selects them again", async () => {
  const list = [], made = [];
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["n", "v"], ["a", 1], ["b", 2], ["c", 3]] }], { threads: { comments: () => list, thread: (id) => list.find((x) => x.id === id), create: async (b) => { made.push(b); const t = { id: "t9", kind: "comment", messages: [{ id: "m", text: b.text, author: { name: "You", kind: "person" }, at: new Date().toISOString() }], ...b }; list.push(t); return t; } } });
  const X = hooks.X;
  X.setSel(1, 0, { range: { r1: 1, c1: 0, r2: 3, c2: 1 } });
  X.side.commentOn(1, 0);
  assert.match($(".sx-card .mc-quote").textContent, /^A2:B4$/);
  $(".sx-card textarea").value = "check these";
  for (const fn of $(".sx-card")._listeners.get("click")) fn({ target: $('.sx-card [data-k="post"]'), preventDefault() {}, stopPropagation() {} });
  await until(() => made.length);
  assert.deepEqual(made[0], { text: "check these", anchor: { sheet: "s1", cell: "A2", to: "B4" }, page: "s1" });
  // one cell selected: a comment on that cell, as before
  X.setSel(3, 1);
  X.side.commentOn(3, 1);
  assert.match($(".sx-card .mc-quote").textContent, /^B4/);
  // the range's comment opened from elsewhere: its cells selected
  X.setSel(0, 0);
  X.side.openThread("t9");
  assert.deepEqual(X.G.sel.ranges, [{ r1: 1, c1: 0, r2: 3, c2: 1 }]);
  await sleep(50);
  await p.stop();
});
