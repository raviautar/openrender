// Comments on cells go along when rows and columns are put in, taken out, moved or sorted, and come back with an undo
// (followAnchor in viewer/sheet-anchor.js, lib/comments.mjs, viewer/sheet-side.js).
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, sleep, until, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
import { followAnchor } from "../viewer/sheet-anchor.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { addr, colName } from "../viewer/sheet-formula.js";

after(() => setTimeout(() => process.exit(), 50));

const model = (R, C) => { const S = emptySheet(); for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) S.cells[addr(r, c)] = { v: `${colName(c)}${r + 1}` }; return { book: { ...emptyBook(), sheets: [{ id: "s1", name: "Sheet1" }] }, sheets: { s1: S } }; };
const at = (m, v) => Object.keys(m.sheets.s1.cells).find((a) => m.sheets.s1.cells[a].v === v) || null;

test("a comment follows its cell; on a row that is deleted it waits for the undo, also when more goes around it", () => {
  const m = model(9, 3);
  let an = { sheet: "s1", cell: "B5" };
  const go = (...ops) => { const out = applySheetOps(m, ops, { undo: true }); an = followAnchor(an, out.changed.moves); return out.undo; };
  go({ op: "rows.insert", at: 2, count: 2 });
  assert.equal(an.cell, "B7");
  go({ op: "cols.move", at: "B", to: "E" });
  assert.equal(an.cell, "D7");
  go({ op: "cells.set", at: "A1", values: [["x"]] });
  const u1 = go({ op: "rows.delete", at: 7 }), u2 = go({ op: "rows.delete", at: 7 }), u3 = go({ op: "rows.delete", at: 5, count: 3 });
  assert.deepEqual([an.cell, !!an.gone], ["D7", true]);
  go({ op: "rows.insert", at: 1 });
  go({ op: "rows.delete", at: 1 });
  go(...u3); assert.ok(an.gone);
  go(...u2); assert.ok(an.gone);
  go(...u1);
  assert.deepEqual(an, { sheet: "s1", cell: "D7" });
  assert.equal(m.sheets.s1.cells.D7.v, "B5");
  assert.equal(followAnchor(an, [{ sheet: "s2", axis: "rows", at: 0, count: 5 }]), an);
});

test("random histories: a comment is always on the cell it was made on, back and forward", () => {
  let seed = Number(process.env.SEED) || 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n; };
  for (let story = 0; story < (Number(process.env.STORIES) || 150); story++) {
    const m = model(8, 5), tags = ["B2", "A1", "C5", "E8", "D4", "B7"];
    let ans = tags.map((cell) => ({ sheet: "s1", cell })), undo = [], redo = [];
    const log = [];
    const run = (ops) => { const out = applySheetOps(m, ops, { undo: true }); ans = ans.map((a) => followAnchor(a, out.changed.moves)); return out.undo; };
    for (let i = 0; i < 14; i++) {
      const k = rnd(9), ax = rnd(2) ? "rows" : "cols", line = (n) => (ax === "rows" ? n + 1 : colName(n));
      try {
        if (k < 2) { const op = { op: `${ax}.insert`, at: line(rnd(6)), count: 1 + rnd(3) }; log.push(op); undo.push(run([op])); redo = []; }
        else if (k < 4) { const op = { op: `${ax}.delete`, at: line(rnd(5)), count: 1 + rnd(2) }; log.push(op); undo.push(run([op])); redo = []; }
        else if (k === 4) { const op = { op: `${ax}.move`, at: line(rnd(5)), count: 1 + rnd(2), to: line(rnd(9)) }; log.push(op); undo.push(run([op])); redo = []; }
        else if (k === 5) { const op = { op: "sort", range: `A${1 + rnd(3)}:${colName(1 + rnd(4))}${5 + rnd(5)}`, by: [{ col: "A", desc: !!rnd(2) }], header: false }; log.push(op); undo.push(run([op])); redo = []; }
        else if (k < 8) { if (undo.length) { log.push("undo"); redo.push(run(undo.pop())); } }
        else if (redo.length) { log.push("redo"); undo.push(run(redo.pop())); }
      } catch (e) { if (e.name !== "SheetOpError" && !/Sheet|not|can't|merge/i.test(e.message)) throw e; log.pop(); continue; }
      tags.forEach((t, j) => assert.equal(ans[j].gone ? null : ans[j].cell, at(m, t), `story ${story}, ${t}: ${JSON.stringify(log)} ${JSON.stringify(ans[j])}`));
    }
  }
});

test("the server moves them, for an agent's edit and for the undo of it; the page shows them there", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["n", "v"], ["a", 1], ["b", 2], ["c", 3]] }]), art = p.at.replace(/\/sheet$/, ""), X = hooks.X;
  const t = await p.post(`${art}/comments`, { text: "why?", anchor: { sheet: "s1", cell: "B3" } });
  const get = async () => (await (await fetch(`${art}/comments`)).json()).threads.find((x) => x.id === t.id).anchor;
  await p.post(`${p.at}/ops`, { ops: [{ op: "rows.insert", at: 1, count: 2 }], as: "agent", name: "A" });
  assert.equal((await get()).cell, "B5");
  await p.post(`${art}/agent/changes/latest/undo`, {});
  assert.equal((await get()).cell, "B3");
  await p.post(`${p.at}/ops`, { ops: [{ op: "rows.delete", at: 3 }] });
  assert.ok((await get()).gone);
  const told = (await (await fetch(`/api/comments?id=${art.split("/").pop()}`)).json());
  assert.match(JSON.stringify(told), /"gone":true/);
  assert.ok(X.settled && X.side.moved);
  await p.stop();
});

test("on the page: marks and the comment being written go along with rows moved here and elsewhere; it is posted once they are saved", async () => {
  const list = [{ id: "t1", kind: "comment", anchor: { sheet: "s1", cell: "B3" }, messages: [{ id: "m", text: "hi", author: { name: "You", kind: "person" }, at: new Date().toISOString() }] }], made = [];
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["n", "v"], ["a", 1], ["b", 2], ["c", 3]] }], { threads: { comments: () => list, thread: (id) => list.find((x) => x.id === id), create: async (b) => { made.push({ b, server: (await p.cells()).A6 }); const t = { id: "t2", messages: [], ...b }; list.push(t); return t; } } });
  const X = hooks.X, marks = () => [...X.G.commentCells().keys()].map(([r, c]) => addr(r, c));
  assert.deepEqual(marks(), ["B3"]);
  X.apply([{ op: "rows.insert", at: 1, count: 1 }]);
  assert.deepEqual(marks(), ["B4"]);
  X.apply([{ op: "rows.delete", at: 4 }]);
  assert.deepEqual(marks(), []);
  X.undo();
  assert.deepEqual(marks(), ["B4"]);
  await sleep(300);
  X.side.commentOn(4, 0);
  const box = $(".sx-card textarea");
  box.value = "this one";
  for (const fn of box._listeners?.get("input") || $(".sx-card")._listeners?.get("input") || []) fn({ target: box, currentTarget: box });
  await (await p.agent([{ op: "rows.insert", at: 2, count: 1 }])).hear();
  await until(() => X.G.model.sheets.s1.cells.A6?.v === "c");
  X.apply([{ op: "cells.set", at: "D1", values: [["later"]] }]);
  $(".sx-card textarea").value = "this one";
  for (const fn of $(".sx-card")._listeners.get("click")) fn({ target: $('.sx-card [data-k="post"]'), preventDefault() {}, stopPropagation() {} });
  await until(() => made.length);
  assert.deepEqual(made[0], { b: { text: "this one", anchor: { sheet: "s1", cell: "A6" }, page: "s1" }, server: "c" });
  await p.stop();
});

test("rows sorted in columns that lie apart take along only the comments in those columns", () => {
  const trail = [[0, 0], [2, 2]].map(([c1, c2]) => ({ sheet: "s1", at: 1, count: 2, c1, c2, order: [1, 0] })), to = (cell) => followAnchor({ sheet: "s1", cell }, trail).cell;
  assert.deepEqual([to("A2"), to("B2"), to("C3")], ["A3", "B2", "C2"]);
});

test("in a comment box Return posts and Shift+Return is a new line; a draft that comes back is selected, so typing it again doesn't double it", async () => {
  const list = [], made = [];
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["n", "v"], ["a", 1]] }], { threads: { comments: () => list, thread: (id) => list.find((x) => x.id === id), create: async (b) => { made.push(b.text); const t = { id: "t" + made.length, messages: [{ id: "m", text: b.text, author: { name: "You", kind: "person" }, at: new Date().toISOString() }], ...b }; list.push(t); return t; } } });
  const X = hooks.X, card = () => $(".sx-card"), box = () => $(".sx-card textarea");
  const type = (text) => { box().value = text; for (const fn of card()._listeners.get("input") || box()._listeners?.get("input") || []) fn({ target: box(), currentTarget: box() }); };
  const key = (k, o = {}) => { let stopped = false; const e = { key: k, target: box(), shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false, ...o, preventDefault() { e.prevented = true; }, stopPropagation() { stopped = true; } }; for (const fn of card()._listeners.get("keydown")) fn(e); return e; };
  X.side.commentOn(1, 1);
  type("Late again");
  // Escape: the card closes, the words are kept
  key("Escape");
  assert.ok(card().hidden);
  X.side.commentOn(1, 1);
  assert.equal(box().value, "Late again");
  assert.deepEqual([box().selectionStart, box().selectionEnd], [0, 10], "the draft comes back selected");
  // Shift+Return: a new line, nothing posted
  assert.ok(!key("Enter", { shiftKey: true }).prevented);
  await sleep(50);
  assert.deepEqual(made, []);
  type("Late again\ntwice");
  assert.ok(key("Enter").prevented);
  await until(() => made.length);
  assert.deepEqual(made, ["Late again\ntwice"]);
  // Cmd+Alt+M again on that cell, which has its thread now: the reply box has the keys, so typing doesn't go into the cell
  document.activeElement = document.body;
  X.side.commentOn(1, 1);
  await until(() => !card().hidden && $(".sx-card .mc-reply textarea"));
  assert.equal(document.activeElement, $(".sx-card .mc-reply textarea"));
  await p.stop();
});

test("a comment or reply on its way while the card closes or opens on another cell: what was typed after it waits on its own comment, never in another, and Return there still sends", async () => {
  const list = [], made = [], replies = [], held = [];
  const later = (v) => new Promise((ok) => held.push(() => ok(v())));
  const msg = (text) => ({ id: "m" + Math.random(), text, author: { name: "You", kind: "person" }, at: new Date().toISOString() });
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["n", "v"], ["a", 1], ["b", 2], ["c", 3]] }], { threads: {
    comments: () => list, thread: (id) => list.find((x) => x.id === id),
    create: (b) => { made.push(b.text); return later(() => { const t = { id: "t" + made.length, messages: [msg(b.text)], ...b }; list.push(t); return t; }); },
    reply: (id, text) => { replies.push([id, text]); return later(() => { const t = list.find((x) => x.id === id); t.messages.push(msg(text)); return t; }); },
  } });
  const X = hooks.X, card = () => $(".sx-card"), box = () => $(".sx-card textarea");
  const type = (text) => { box().value = text; for (const fn of card()._listeners.get("input") || box()._listeners?.get("input") || []) fn({ target: box(), currentTarget: box() }); };
  const key = (k) => { const e = { key: k, target: box(), shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false, preventDefault() {}, stopPropagation() {} }; for (const fn of card()._listeners.get("keydown")) fn(e); };
  const answer = async () => { await until(() => held.length); held.shift()(); await sleep(30); };
  document.activeElement = document.body;

  // a comment on B2 on its way, typed on, then a new comment started on B3
  X.side.commentOn(1, 1);
  type("Why two?"); key("Enter"); await sleep(10);
  type("Why two? And three");
  key("Escape");
  X.side.commentOn(2, 1);
  type("For B3 only");
  await answer();
  assert.deepEqual(made, ["Why two?"]);
  assert.ok(!card().hidden && !$(".sx-card .mc-reply textarea"), "the card stays on B3's new comment");
  assert.equal(box().value, "For B3 only", "B3's words stay B3's");
  key("Escape");
  X.side.commentOn(1, 1);
  assert.equal($(".sx-card .mc-reply textarea").value, "And three", "what was typed after it waits as its reply, not in B3's");

  // a reply on its way, typed on, then the card closed
  type("Yes"); key("Enter"); await sleep(10);
  type("Yes and later");
  key("Escape");
  await answer();
  X.side.commentOn(1, 1);
  assert.equal($(".sx-card .mc-reply textarea").value, "and later", "kept on its comment, not lost when the card closed");

  // a reply on B2 on its way; Return in B3's comment meanwhile still sends
  X.side.commentOn(2, 1);
  type("For B3 only"); key("Enter"); await answer();
  X.side.commentOn(1, 1);
  type("Once more"); key("Enter"); await sleep(10);
  key("Escape");
  X.side.commentOn(2, 1);
  type("There too"); key("Enter"); await sleep(10);
  await answer(); await answer();
  assert.deepEqual(replies.map(([, text]) => text), ["Yes", "Once more", "There too"]);
  assert.deepEqual(list.map((t) => [t.anchor.cell, t.messages.map((m) => m.text)]), [["B2", ["Why two?", "Yes", "Once more"]], ["B3", ["For B3 only", "There too"]]]);
  await p.stop();
});
