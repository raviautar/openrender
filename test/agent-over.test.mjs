// An agent never takes a person's work away without a word: every way to write over, empty or delete something, run while
// the person changed that very thing, something beside it, or took out what the agent's write would put back
// (test/over-cases.mjs), by an agent that read it before, never, or only another part, and beside a second agent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { CASES, runCase, people, W } from "./over-cases.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

// Every case with the agent that read it, as its table row; the other states of its read by turns, so a run stays short.
// ALL=1 runs each with each.
const OTHER = ["unread", "other", "cut"];
for (const kind of new Set(CASES.map((c) => c.kind))) {
  test(`${kind}: what a person changed is kept, or the agent is told`, async () => {
    const lost = [];
    for (const [i, c] of CASES.filter((x) => x.kind === kind).entries()) {
      const runs = [["same", "stale"], ["beside", "stale"], ...(c.gone ? [["gone", "stale"]] : []), ...OTHER.filter((_, k) => process.env.ALL || k === i % OTHER.length).map((m) => ["same", m])];
      for (const [change, mode] of runs) { const r = await runCase(S, c, change, mode); if (r.out === "LOST") lost.push(`${c.tool}, ${c.what}: ${change}, ${mode}: ${r.said.slice(0, 160)}`); }
    }
    assert.deepEqual(lost, []);
  });
}

test("remove_page with force: refused when somebody changed a board on that page, with a code to go ahead", async () => {
  const cases = CASES.filter((c) => c.tool === "remove_page" && /with a board|after get_canvas alone/.test(c.what));
  assert.equal(cases.length, 3);
  for (const c of cases) for (const mode of ["stale", "unread", "other"]) {
    const r = await runCase(S, c, "same", mode);
    assert.equal(r.out, "refused", `${c.what}, ${mode}: ${r.said}`);
    assert.match(r.said, /call remove_page again as before, with confirm: "\w+"/);
  }
  assert.equal((await runCase(S, cases[0], "beside")).error, null, "a change on another page stops nothing");
});

test("get_artifact counts what is there and shows no words of it: only the title is seen by it", async () => {
  const P = people(S), { me } = P;
  for (const c of [CASES.find((x) => x.tool === "update_items" && /words/.test(x.what)), CASES.find((x) => x.tool === "update_slide"), CASES.find((x) => x.tool === "edit_motion")]) {
    const id = await c.start(me), a = P.agent();
    await c.same(me, id);
    const said = await a.run("get_artifact", { id });
    assert.ok(!said.includes(W), c.tool);
    await assert.rejects(a.run(c.write[0], { id, ...c.write[1] }), undefined, c.tool);
    await a.run("organize_artifact", { id, title: "Mine" });
  }
  const id = await me.make("design");
  await assert.rejects(P.agent().run("organize_artifact", { id, title: "Mine" }), /its title: “Case”/);
});

test("an animation's refusal holds what is there now: done again on its base it goes through, and what else changed is still asked", async () => {
  const P = people(S), { me } = P, c = CASES.find((x) => x.tool === "edit_motion"), id = await c.start(me), a = P.agent();
  await a.run("get_motion", { id, whole: true });
  await me.motion(id, { op: "el.set", el: "title", set: { text: W } }, { op: "el.set", el: "sub", set: { text: "Alsomine" } });
  const no = (ops, base) => a.run("edit_motion", { id, ops, ...(base ? { base } : {}) }).then(() => assert.fail("it was written"), (e) => e.message);
  const said = await no([{ op: "el.set", el: "title", set: { text: "Agent" } }]);
  assert.match(said, /Handtyped/); assert.doesNotMatch(said, /Alsomine/);
  const base = /base: "(\w+)"/.exec(said)[1];
  await a.run("edit_motion", { id, base, ops: [{ op: "el.set", el: "title", set: { text: "Agent" } }] });
  const also = await no([{ op: "el.set", el: "sub", set: { text: "Agent" } }]);
  assert.match(also, /Alsomine/);
  const confirm = /confirm: "(\w+)"/.exec(also)[1];
  await a.run("edit_motion", { id, ops: [{ op: "el.set", el: "sub", set: { text: "Agent" } }], confirm });
  assert.ok(!P.holds(id).includes("Alsomine"));
});

// What an agent just made it knows, whichever way it was made: the next write isn't asked about. After a person's
// change to it, it is.
test("a render made from another, from a file or as a copy is the agent's own until somebody changes it", async () => {
  const P = people(S), { me } = P, a = P.agent(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "made-"));
  fs.writeFileSync(path.join(dir, "notes.md"), "# Notes\n\nFrom a file.\n");
  const sheet = await me.make("sheet"), doc = await me.make("doc", "Plan");
  await me.sheet(sheet, { op: "cells.set", at: "A1", values: [["Item", "Price"], ["Tea", 3], ["Milk", 2]] });
  await me.doc(doc, "# Plan\n\nFirst part.\n\n## Then\n\nSecond part.\n");
  const idOf = (said) => /\/a\/([\w-]{12})/.exec(said)[1];
  const ways = [
    ["turn_into", { id: doc, to: "slides" }], ["duplicate_artifact", { id: doc }], ["import_doc", { path: path.join(dir, "notes.md") }],
  ];
  for (const [tool, args] of ways) {
    const id = idOf(await a.run(tool, args)), type = (await me.call("GET", me.at(id))).type;
    const http = (m, p, b) => a.http(m, `${me.at(id)}${p}`, { ...b, as: "agent", name: "Tester" });
    const write = type === "slides"
      ? async () => http("POST", "/deck/ops", { ops: [{ op: "slide.remove", id: (await me.call("GET", `${me.at(id)}/deck`)).deck.slides[0].id }] })
      : async (title = "Mine") => http("PATCH", "/doc/tabs/t1", { title });
    const person = type === "slides"
      ? async () => me.deck(id, { op: "slide.html", id: (await me.call("GET", `${me.at(id)}/deck`)).deck.slides[0].id, html: `<h1>${W}</h1>` })
      : async () => me.call("PATCH", `${me.at(id)}/doc/tabs/t1`, { title: W });
    await write();
    await person();
    await assert.rejects(write("Again"), (e) => { assert.equal(e.status, 409, `${tool}: ${e.message}`); assert.match(e.message, type === "slides" ? /what is on the slide/ : new RegExp(W)); return true; });
  }
});

const why = (p) => p.then(() => "", (e) => e.message);
test("a sheet's columns moved since the read: a formula, a sort and a filter that name them are asked about too", async () => {
  const P = people(S), { me } = P;
  for (const [what, write, now] of [
    ["a formula", (id) => ["set_cells", { id, range: "A6", values: [["=SUM(B2:B4)"]] }], /=SUM\(B2:B4\) is =SUM\(C2:C4\) now/],
    ["a formula put in one cell", (id) => ["edit_sheet", { id, ops: [{ op: "cells.put", sheet: "s1", cells: { A6: { f: "=SUM(B2:B4)" } } }] }], /is =SUM\(C2:C4\) now/],
    ["a sort", (id) => ["edit_sheet", { id, ops: [{ op: "sort", sheet: "s1", range: "A1:C4", header: true, by: [{ col: "B" }] }] }], /B is C now/],
    ["a filter", (id, t) => ["edit_sheet", { id, ops: [{ op: "filter.set", table: t, col: "B", test: "gt", value: 1 }] }], /B is C now/],
  ]) {
    const a = P.agent(), id = await me.make("sheet");
    await me.sheet(id, { op: "cells.set", at: "A1", values: [["Name", "Price", "Qty"], ["a", 1, 5], ["b", 2, 6], ["c", 3, 7]] }, { op: "table.add", range: "A1:C4", name: "T" });
    const table = (await me.call("GET", `${me.at(id)}/sheet`)).sheets.s1.tables[0].id;
    await a.run("get_sheet", { id });
    await me.sheet(id, { op: "cols.insert", at: "B", count: 1 }, { op: "cells.set", at: "B1", values: [["Code"], [7], [8], [9]] });
    const [tool, args] = write(id, table), said = await why(a.run(tool, args));
    assert.match(said, now, `${what}: ${said}`);
    assert.match(said, /Read it again/, what);
  }
  // A row put in below all of it moves nothing the agent names.
  const a = P.agent(), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Price"], [1], [2]] });
  await a.run("get_sheet", { id });
  await me.sheet(id, { op: "rows.insert", at: 20, count: 1 });
  await a.run("set_cells", { id, range: "B2", values: [["=SUM(A2:A3)"]] });
});

test("an agent's undo of its own rows isn't somebody else moving them", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Price"], [1], [2]] });
  await a.run("get_sheet", { id });
  await a.run("edit_sheet", { id, ops: [{ op: "rows.insert", sheet: "s1", at: 2, count: 1 }] });
  await a.run("undo_change", { id });
  await a.run("set_cells", { id, range: "B2", values: [["one"]] });
});

test("a width the sheet chose itself is nobody's; one a person set is asked about", async () => {
  const P = people(S), { me } = P, a = P.agent(), b = P.agent({ name: "Other" }), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Note", "Item"], ["x", "Tea"], ["y", "Jam"], ["z", "Oil"], ["u", "Nut"]] });
  await a.run("get_sheet", { id });
  await b.run("get_sheet", { id });
  await b.run("set_cells", { id, range: "A4", values: [["a note longer than the column"]] });
  assert.equal(Object.values((await me.call("GET", `${me.at(id)}/sheet`)).sheets.s1.cols)[0]?.fit, true, "A was widened by itself");
  await a.run("set_cells", { id, range: "A5", values: [["a note that is longer again than the other"]] });
  await me.sheet(id, { op: "cols.resize", at: "B", count: 1, size: 333 });
  assert.match(await why(a.run("edit_sheet", { id, ops: [{ op: "cols.resize", sheet: "s1", at: "B", count: 1, size: 90 }] })), /the size of col B/);
});

test("a refusal's confirm is taken by the very tool that was refused", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("whiteboard");
  await me.board(id, { op: "page.add", page: { id: "p2", name: "Two" } }, { op: "page.add", page: { id: "p3", name: "Three" } });
  await a.run("get_whiteboard", { id });
  await me.board(id, { op: "page.update", id: "p3", set: { parent: "p2" } });
  const said = await why(a.run("move_page", { id, page: "p3", parent: "p1" })), code = /confirm: "(\w+)"/.exec(said)?.[1];
  assert.ok(code, said);
  await a.run("move_page", { id, page: "p3", parent: "p1", confirm: code });
  // A tool whose arguments don't list it takes one all the same; a read has no use for it.
  await a.run("add_page", { id, name: "Four", confirm: "abcdef123456" });
});

test("query_source: only the rows that were shown in full count as read", async () => {
  const P = people(S), { me } = P, set = (id, n, v) => me.call("POST", `${me.at(id)}/dash/rows`, { path: `notes/r${n}`, op: "set", data: v });
  const over = (a, id, n) => why(a.run("edit_dashboard", { id, writes: [{ op: "set", path: `data/notes/r${n}`, data: { words: "Agent" } }] }));
  for (const [what, args, seen, unseen] of [
    ["from the fourth on", { offset: 3 }, 4, 1], ["the first two", { limit: 2 }, 2, 3], ["one with a long text", {}, 1, 5],
    ["another source tried", { source: { kind: "store", path: "notes" } }, null, 1],
  ]) {
    const a = P.agent(), id = await me.make("data");
    await me.dash(id, { op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } });
    for (let n = 1; n <= 5; n++) await set(id, n, { words: n === 5 ? "long ".repeat(200) : `Row ${n}` });
    await a.run("query_source", { id, dataset: "notes", ...args });
    assert.match(await over(a, id, unseen), /haven't seen/, what);
    if (seen) assert.equal(await over(a, id, seen), "", what);
  }
});

test("an agent's row under the data that makes a person's total grow goes through: the growing isn't the agent writing over it", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]] });
  await me.sheet(id, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] });
  await a.run("get_sheet", { id, range: "A1:B5" });
  const said = await a.run("set_cells", { id, range: "A6", values: [["Kiwis", 50]] });
  assert.match(said, /Row 6 is under the data, so these take it in now: Sheet1!E1/);
  assert.equal((await me.call("GET", `${me.at(id)}/sheet`)).sheets.s1.cells.E1.f, "=SUM(B2:B6)");
});

test("update_items on many while a person moves one of them: the rest is written, that one stays where the person left it and is named", async () => {
  const P = people(S), { me } = P, A = P.agent();
  const id = await me.make("whiteboard", "Sorting");
  const sticky = (x, text) => ({ kind: "sticky", x, y: 0, w: 180, h: 180, text });
  await me.board(id, { op: "item.add", id: "a", item: sticky(0, "Coffee") }, { op: "item.add", id: "b", item: sticky(300, "Plugs") }, { op: "item.add", id: "c", item: sticky(600, "Hours") });
  await A.run("get_whiteboard", { id });
  await me.board(id, { op: "item.update", id: "b", set: { x: 2000, y: 900 } });      // the colleague's move
  const said = await A.run("update_items", { id, items: [{ id: "a", x: 0, y: 500 }, { id: "b", x: 300, y: 500 }, { id: "c", x: 600, y: 500 }] });
  const out = JSON.parse(said), b = (await me.call("GET", `/api/artifacts/${id}/board`)).board;
  assert.deepEqual(out.updated, ["a", "c"]);
  assert.deepEqual(out.notWritten.ids, ["b"]);
  assert.match(out.notWritten.now.join(" "), /Plugs.*place across: 2000/);
  assert.deepEqual([b.items.a.y, b.items.b.x, b.items.b.y, b.items.c.y], [500, 2000, 900, 500], "hers kept, the rest moved");
  // only one, and that one hers: refused as before, with confirm
  await me.board(id, { op: "item.update", id: "c", set: { x: 50 } });
  await assert.rejects(A.run("update_items", { id, items: [{ id: "c", x: 600 }] }), /somebody else put there/);
});

test("update_items moving a section while a person nudged a note in it: the section and what it holds stay together, not the note left outside its box", async () => {
  const P = people(S), { me } = P, A = P.agent();
  const id = await me.make("whiteboard", "Workshop");
  await me.board(id,
    { op: "item.add", id: "s", item: { kind: "section", title: "Ideas", x: 0, y: 0, w: 800, h: 400 } },
    { op: "item.add", id: "n1", item: { kind: "sticky", text: "Coffee", x: 40, y: 80, w: 180, h: 180, parent: "s" } },
    { op: "item.add", id: "n2", item: { kind: "sticky", text: "Plugs", x: 300, y: 80, w: 180, h: 180, parent: "s" } },
    { op: "item.add", id: "o", item: { kind: "sticky", text: "Hours", x: 0, y: 900, w: 180, h: 180 } });
  await A.run("get_whiteboard", { id });
  await me.board(id, { op: "item.update", id: "n1", set: { x: 560, y: 120 } });      // the person nudges a note inside it
  const out = JSON.parse(await A.run("update_items", { id, items: [{ id: "s", x: 2000, y: 0 }, { id: "o", x: 0, y: 1200 }] }));
  const b = (await me.call("GET", `/api/artifacts/${id}/board`)).board;
  assert.deepEqual(out.updated, ["o"], "the other one is written");
  assert.deepEqual(out.notWritten.ids, ["n1"]);
  assert.deepEqual(out.notWritten.along.sort(), ["n2", "s"], "the section and the rest it holds are left with it");
  assert.equal(out.movedWithSection, undefined, "nothing said to have moved with it");
  assert.deepEqual([b.items.s.x, b.items.n1.x, b.items.n2.x, b.items.o.y], [0, 560, 300, 1200]);
  const inside = (n) => n.x >= b.items.s.x && n.x + n.w <= b.items.s.x + b.items.s.w;
  assert.ok(inside(b.items.n1) && inside(b.items.n2), "both notes inside their section's box");
  // the section alone: refused as one clash, as before
  await assert.rejects(A.run("update_items", { id, items: [{ id: "s", x: 2000 }] }), /somebody else put there/);
});
