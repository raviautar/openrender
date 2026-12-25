// What an agent does with designs and decks beyond one thing at a time: ops in a batch, copies that don't go through the
// model, links and files by the names every tool knows; and the guards that hold there too: a base, a lock, a refusal before
// anything is written, an undo.

import { test, before, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError, TOOLS } from "../mcp/tools.mjs";
import { exportUrl, downloaded } from "../mcp/file-tools.mjs";
import { contentHash } from "../lib/base.mjs";
import { duplicatePageOps, applyOps } from "../viewer/canvas-ops.js";

let S, T, client;
const out = fs.mkdtempSync(path.join(os.tmpdir(), "or-batch-"));
before(async () => {
  S = await startServer({ watch: false, browser: null });
  client = {
    async call(method, p, body, { raw = false, type, file = false } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = connect();
});
after(async () => { await S.stop(); fs.rmSync(out, { recursive: true, force: true }); });

const connect = (name = "Tester") => makeTools({ client, link: (p) => p, agent: () => name });
const ok = async (name, args, t = T) => { const s = await t.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const canvas = async (id) => (await client.call("GET", `/api/artifacts/${id}/canvas`)).canvas;
const deckOf = async (id) => (await client.call("GET", `/api/artifacts/${id}/deck`)).deck;
const text = async (id, rel) => (await client.call("GET", `/api/artifacts/${id}/files/${rel}`, null, { raw: true })).toString("utf8");
const person = (id, kind, ops) => client.call("POST", `/api/artifacts/${id}/${kind}/ops`, { ops });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const picture = (id, name, buf = PNG) => client.call("PUT", `/api/artifacts/${id}/files/assets/${name}`, buf, { type: "application/octet-stream" });

async function design(title = "App") {
  const { id } = await ok("create_artifact", { type: "design", title });
  for (const name of ["Home", "Details"]) await ok("add_board", { id, name, html: `<h1>${name}</h1><a href="Home.dc.html">Home</a>`, w: 390, h: 844 });
  const a = (await ok("add_note", { id, kind: "sticky", x: 0, y: 900, text: "One" })).note, b = (await ok("add_note", { id, kind: "arrow", x: 390, y: 400, x2: 470, y2: 400, from: "b:Home", to: "b:Details" })).note;
  return { id, a, b };
}

test("design_ops: many things at once, and one undo takes them all back", async () => {
  const { id, a, b } = await design(), was = await canvas(id);
  const r = await ok("design_ops", { id, ops: [
    { op: "board.update", file: "Home", set: { x: 10, interactive: true } }, { op: "board.update", file: "Details.dc.html", set: { x: 500, title: "The details" } },
    { op: "note.update", id: a, set: { fill: "blue", bold: true, color: "#333" } }, { op: "note.update", id: b, set: { color: "#f00", to: null } },
    { op: "note.add", note: { kind: "title", x: 0, y: -200, text: "Flow", italic: true } },
    { op: "group", ids: ["Home", a] }, { op: "order.set", ids: [a], to: "front" },
  ] });
  assert.equal(r.done, 7);
  const c = await canvas(id), t = c.notes[r.notes[0]];
  assert.deepEqual([c.boards["Home.dc.html"].x, c.boards["Home.dc.html"].is_interactive, c.boards["Details.dc.html"].title], [10, true, "The details"]);
  assert.deepEqual([c.notes[a].fill, c.notes[a].bold, c.notes[a].color], ["blue", true, "#333"]);
  assert.deepEqual([c.notes[b].css.stroke, c.notes[b].to, c.notes[b].from], ["#f00", undefined, "b:Home.dc.html"]);
  assert.deepEqual([t.kind, t.size, t.italic], ["title1", 75, true]);
  assert.ok(c.notes[a].group && c.notes[a].group === c.boards["Home.dc.html"].group);
  assert.equal(c.noteOrder.at(-1), a);
  await ok("design_ops", { id, ops: [{ op: "ungroup", ids: ["b:Home"] }, { op: "note.update", id: a, set: { fill: null, bold: null } }, { op: "order.set", ids: [a], to: "back" }] });
  const c2 = await canvas(id);
  assert.deepEqual([c2.notes[a].group, c2.boards["Home.dc.html"].group, c2.notes[a].fill, c2.noteOrder[0]], [undefined, undefined, undefined, a]);
  await ok("undo_change", { id, writes: 2 });
  const back = await canvas(id);
  assert.deepEqual([back.boards, back.notes, back.noteOrder], [was.boards, was.notes, was.noteOrder]);
});

// An agent on a canvas from yesterday wrote back what get_canvas shows, is_interactive, and its whole change was refused.
test("design_ops: a board's setting goes back in under the name get_canvas shows it by", async () => {
  const { id } = await design();
  await ok("design_ops", { id, ops: [{ op: "board.update", file: "Home", set: { is_interactive: true, x: 40 } }, { op: "board.add", name: "Next", w: 390, h: 844, is_interactive: true }] });
  const c = await canvas(id);
  assert.deepEqual([c.boards["Home.dc.html"].is_interactive, c.boards["Home.dc.html"].x, c.boards["Next.dc.html"].is_interactive], [true, 40, true]);
  await refused("design_ops", { id, ops: [{ op: "board.update", file: "Home", set: { is_interactive: true, interactive: false } }] }, /interactive is there twice/);
});

test("design_ops: refused before anything is written, with what an op takes", async () => {
  const { id, a } = await design(), was = JSON.stringify(await canvas(id));
  const no = (op, ...res) => refused("design_ops", { id, ops: [{ op: "board.update", file: "Home", set: { x: 999 } }, op] }, /^Nothing was done: op 2/, ...res);
  await no({ op: "note.update", id: a, set: { radius: 3 } }, /a sticky has no radius; it takes text, w, size, fill, color/);
  await no({ op: "note.update", id: a, set: { x: null } }, /x can't be taken off a sticky/);
  await no({ op: "note.update", id: a, x: 5 }, /it has no x\. note\.update takes \{id, set/);
  await no({ op: "board.update", file: "Home", set: { zindex: 3 } }, /a board has no zindex\. board\.update takes/);
  await no({ op: "board.update", file: "Hme", set: { x: 3 } }, /no board "Hme"; did you mean Home/);
  await no({ op: "board.update", file: "Home", set: { x: "left" } }, /a board needs x as a number/);
  await no({ op: "note.add", note: { kind: "arrow", x: 0, y: 0, x2: 9, y2: 9, to: "b:Nope" } }, /to: no board Nope; add it in an op before this one/);
  await no({ op: "page.remove", id: "p1" }, /remove_page does that/);
  await no({ op: "board.add", file: "X" }, /op 2 \(board\.add\): w is needed/);
  await no({ op: "board.add", name: "Home", html: "<p>x</p>", w: 9, h: 9 }, /board Home\.dc\.html is already there/);
  await no({ op: "undo.step", ops: [], left: [] }, /unknown op; the ops are board\.add, board\.update/);
  await no({ op: "constructor" }, /op 2 \(constructor\): unknown op/);
  await no({ op: "note.update", id: "__proto__", set: { x: 1 } }, /no note "__proto__"/);
  await no({ op: "group", ids: [a] }, /two or more/);
  await no({ op: "order.set", ids: [a], to: "top" }, /to: "front" or "back"/);
  await refused("design_ops", { id, ops: [] }, /at least one op/);
  assert.equal(JSON.stringify(await canvas(id)), was);
});

test("design_ops: what is locked stays as it is until an op unlocks it, and the other tools say how", async () => {
  const { id, a } = await design();
  await person(id, "canvas", [{ op: "note.update", id: a, set: { locked: true } }, { op: "board.update", file: "Home.dc.html", set: { locked: true } }]);
  for (const op of [{ op: "note.update", id: a, set: { text: "Mine" } }, { op: "note.remove", id: a }, { op: "group", ids: [a, "Details"] }]) await refused("design_ops", { id, ops: [op] }, /is locked\. Only when the user asks/);
  await T.call("read_file", { id, path: "project/Home.dc.html" });
  for (const op of [{ op: "board.html", file: "Home", html: "<p>x</p>" }, { op: "board.remove", file: "Home" }, { op: "board.update", file: "Home", set: { title: "x" } }]) await refused("design_ops", { id, ops: [op] }, /board Home\.dc\.html is locked/);
  for (const [name, args] of [["update_board", { id, name: "Home", x: 5 }], ["remove_board", { id, name: "Home" }], ["update_note", { id, note: a, x: 5 }], ["remove_note", { id, note: a }]]) await refused(name, args, /is locked\. Only when the user asks, unlock it: design_ops/);
  await ok("design_ops", { id, ops: [{ op: "board.update", file: "Home", set: { locked: false, x: 40 } }, { op: "note.update", id: a, set: { locked: false } }, { op: "note.update", id: a, set: { text: "Mine" } }] });
  const c = await canvas(id);
  assert.deepEqual([c.boards["Home.dc.html"].x, "locked" in c.boards["Home.dc.html"], c.notes[a].text], [40, false, "Mine"]);
});

test("design_ops: a board's html and its removal go by what was read", async () => {
  const { id } = await design(), fresh = connect("Other");
  const html = (t, more = {}) => t.call("design_ops", { id, ops: [{ op: "board.html", file: "Home", html: "<p>New</p>", ...more }] });
  // on the hosted site, where each request stands alone, a board never read is refused by the tool itself (on this computer
  // the server is asked: agent-own-board.test.mjs)
  await assert.rejects(html(makeTools({ client, link: (p) => p, agent: () => "Other", platform: "hosted" })), /isn't clear which state of it you worked from[\s\S]*call design_ops again[\s\S]*board.html {file, html, base}/);
  await fresh.call("read_file", { id, path: "project/Home.dc.html" });
  await person(id, "canvas", [{ op: "board.html", file: "Home.dc.html", html: "<p>By hand</p>" }]);
  await assert.rejects(html(fresh), /board Home\.dc\.html changed since you read it/);
  await assert.rejects(fresh.call("design_ops", { id, ops: [{ op: "board.remove", file: "Home" }] }), /changed board Home\.dc\.html since you read it[\s\S]*ask the user whether it can still go/);
  assert.equal(await text(id, "project/Home.dc.html"), "<p>By hand</p>");
  const r = JSON.parse(await html(fresh, { base: contentHash("<p>By hand</p>") }));
  assert.equal(r.bases["Home.dc.html"], contentHash(await text(id, "project/Home.dc.html")));
  await html(fresh);      // its own write is what it read
  await fresh.call("design_ops", { id, ops: [{ op: "board.remove", file: "Home" }] });
  assert.ok(!(await canvas(id)).boards["Home.dc.html"]);
});

test("design_ops: an arrow lets go of what moved to another page", async () => {
  const { id, b } = await design(), p = await ok("add_page", { id, name: "Two" });
  const r = await ok("design_ops", { id, ops: [{ op: "board.update", file: "Details", set: { page: "Two" } }] });
  assert.match(r.note, new RegExp(b));
  const c = await canvas(id);
  assert.deepEqual([c.boards["Details.dc.html"].page, c.notes[b].from, c.notes[b].to], [p.page, "b:Home.dc.html", undefined]);
});

test("notes: colour and text style where a kind has them, refused where it doesn't, null takes one off", async () => {
  const { id, a } = await design();
  const line = await ok("add_note", { id, kind: "line", x: 0, y: 0, x2: 9, y2: 9, color: "#00f", width: 6 });
  assert.deepEqual(line.css, { stroke: "#00f", "stroke-width": "6" });
  assert.equal((await ok("add_note", { id, kind: "title", x: 0, y: 0, text: "T", color: "#00f", bold: false })).color, "#00f");
  // what its kind hasn't got never stops a note that is otherwise fine: it is said
  const title = await ok("add_note", { id, kind: "title", x: 0, y: 0, text: "T", w: 300 });
  assert.equal(title.w, undefined);
  assert.match(title.left_aside[0], /a title has no w; .*maxW/);
  assert.match((await ok("update_note", { id, note: title.note, text: "T2", h: 9 })).left_aside[0], /a title has no h/);
  await refused("update_note", { id, note: line.note, text: "hi" }, /a line has no text; it takes x2, y2/);
  await refused("update_note", { id, note: a, d: "M0 0" }, /a sticky has no d/);
  assert.equal((await ok("update_note", { id, note: a, fill: "pink" })).fill, "pink");
  assert.ok(!("fill" in (await ok("update_note", { id, note: a, fill: null }))));
  assert.deepEqual((await ok("update_note", { id, note: line.note, color: null })).css, { "stroke-width": "6" });
  assert.ok(!("css" in (await ok("update_note", { id, note: line.note, width: null }))));
});

test("a rectangle and an oval have words, whichever tool gives them, and a colour is their line's", async () => {
  const { id } = await design(), box = { kind: "rect", x: 0, y: 0, w: 200, h: 80, text: "API", size: 18, bold: true, color: "#00f", fill: "#eee" };
  const at = async (n) => (await canvas(id)).notes[n], looks = (n) => [n.kind, n.text, n.size, n.bold, n.css.stroke, n.color, n.fill];
  const one = (await ok("add_note", { id, ...box })).note, two = (await ok("design_ops", { id, ops: [{ op: "note.add", note: { ...box, kind: "oval" } }] })).notes[0];
  assert.deepEqual(looks(await at(one)), ["rect", "API", 18, true, "#00f", undefined, "#eee"]);
  assert.deepEqual(looks(await at(two)), ["oval", "API", 18, true, "#00f", undefined, "#eee"]);
  await ok("update_note", { id, note: one, text: "Web", color: "#f00" });
  await ok("design_ops", { id, ops: [{ op: "note.update", id: two, set: { text: "Web", color: "#f00", bold: null, ink: "#0a0" } }] });
  assert.equal((await at(two)).ink, "#0a0", "its words' own colour");
  await refused("design_ops", { id, ops: [{ op: "note.add", note: { kind: "sticky", x: 0, y: 0, text: "x", ink: "#0a0" } }] }, /a sticky has no ink/);
  assert.deepEqual(looks(await at(one)), ["rect", "Web", 18, true, "#f00", undefined, "#eee"]);
  assert.deepEqual(looks(await at(two)), ["oval", "Web", 18, undefined, "#f00", undefined, "#eee"]);
});

test("project/canvas.json written as a file is checked as the ops are, and is no way round a lock", async () => {
  const { id, a } = await design(), path = "project/canvas.json";
  const raw = await text(id, path);
  await refused("edit_file", { id, path, edits: [{ find: '"x": 470', replace: '"x": "oops"' }] }, /not written: board Details\.dc\.html: a board needs x as a number\. Use board\.update in design_ops/);
  await refused("edit_file", { id, path, edits: [{ find: '"text": "One"', replace: '"text": 1' }] }, /a sticky needs text|text must be text/);
  assert.equal(await text(id, path), raw);
  await ok("edit_file", { id, path, edits: [{ find: '"x": 470', replace: '"x": 480' }] });
  await person(id, "canvas", [{ op: "note.update", id: a, set: { locked: true } }]);
  await refused("edit_file", { id, path, edits: [{ find: '"text": "One"', replace: '"text": "Two"' }] }, /note \w+ is locked\. Only when the user asks/);
  await T.call("read_file", { id, path });
  await refused("write_file", { id, path, content: JSON.stringify({ ...JSON.parse(await text(id, path)), notes: {}, noteOrder: [] }) }, /is locked/);
  await ok("edit_file", { id, path, edits: [{ find: '"x": 480', replace: '"x": 490' }] });       // the rest can still change
  assert.equal((await canvas(id)).notes[a].text, "One");
});

async function deck() {
  const { id } = await ok("create_artifact", { type: "slides", title: "Deck" });
  for (const t of ["A", "B", "C"]) await ok("add_slide", { id, layout: "title", text: { title: t } });
  await ok("add_slide", { id, layout: "bullets" });
  return { id, ids: (await deckOf(id)).slides.map((s) => s.id) };
}

test("deck_ops: sections, many slides at once and an empty slide's layout", async () => {
  const { id, ids } = await deck();
  const r = await ok("deck_ops", { id, ops: [
    { op: "section.add", name: "Start", slides: ["1", "2"] }, { op: "section.add", name: "End", slides: [ids[2]] },
    { op: "slide.update", slide: "4", section: "End", skip: true, transition: "fade" }, { op: "slide.layout", slide: "4", layout: "quote" }, { op: "slide.move", slide: "4", after: "0" },
  ] });
  assert.deepEqual(r.sections.map((s) => s.name), ["Start", "End"]);
  let d = await deckOf(id);
  assert.deepEqual([d.slides[0].id, d.slides[0].layout, d.slides[0].skip, d.slides[0].transition], [ids[3], "quote", true, "fade"]);
  await ok("deck_ops", { id, ops: [{ op: "section.update", id: "Start", name: "Opening" }, { op: "section.remove", id: "End" }] });
  d = await deckOf(id);
  assert.deepEqual([d.sections.map((s) => s.name), d.slides.filter((s) => s.section).length], [["Opening"], 2]);
  // Its last slides leave it: nothing is left to list.
  await ok("deck_ops", { id, ops: [1, 2, 3, 4].map((n) => ({ op: "slide.update", slide: n, section: null })) });
  assert.deepEqual((await deckOf(id)).sections, []);
  await ok("undo_change", { id, writes: 1 });
  assert.deepEqual((await deckOf(id)).sections.map((s) => s.name), ["Opening"]);
});

test("deck_ops: guards and refusals", async () => {
  const { id, ids } = await deck(), fresh = connect("Other"), was = JSON.stringify(await deckOf(id));
  const no = (op, ...res) => refused("deck_ops", { id, ops: [{ op: "slide.update", slide: "1", skip: true }, op] }, /^Nothing was (done|written)/, ...res);
  await no({ op: "slide.layout", slide: "1", layout: "nope" }, /op 2 \(slide\.layout\): no layout "nope"/);
  await no({ op: "section.update", id: "Nope", name: "Yes" }, /no section "Nope".*section\.add makes one/);
  await no({ op: "slide.update", slide: "2", layout: "quote" }, /it has no layout\. slide\.update takes/);
  await no({ op: "slide.move", slide: "2" }, /give after or to/);
  await no({ op: "deck.update" }, /give size, background or theme_css/);
  await no({ op: "slide.add" }, /add_slide does that/);
  await no({ op: "sections.set", sections: [] }, /unknown op/);
  assert.equal(JSON.stringify(await deckOf(id)), was);
  await assert.rejects(fresh.call("deck_ops", { id, ops: [{ op: "slide.html", slide: "1", html: "<p>x</p>" }] }), /isn't clear which state/);
  await fresh.call("get_deck", { id, html: true });
  const own = JSON.parse(await fresh.call("deck_ops", { id, ops: [{ op: "slide.html", slide: "1", html: "<p>x</p>" }, { op: "slide.update", slide: "1", notes: "Say x" }] }));
  assert.ok(own.bases[ids[0]] && own.notes_bases[ids[0]]);
  await person(id, "deck", [{ op: "slide.update", slide: ids[0], notes: "By hand" }, { op: "slide.html", slide: ids[1], html: "<p>By hand</p>" }]);
  await assert.rejects(fresh.call("deck_ops", { id, ops: [{ op: "slide.update", slide: "1", notes: "Again" }] }), /notes changed since you read/);
  await assert.rejects(fresh.call("deck_ops", { id, ops: [{ op: "slide.remove", slide: "2" }] }), /changed since you read/);
  assert.equal((await deckOf(id)).slides.length, 4);
});

test("update_slide takes the section away with its last slide, and set_deck takes a size of its own", async () => {
  const { id } = await deck();
  await ok("update_slide", { id, slide: "1", section: "Alone" });
  await ok("update_slide", { id, slide: "1", section: "" });
  assert.deepEqual((await ok("get_deck", { id })).sections, []);
  assert.equal((await ok("set_deck", { id, size: "1728x1080" })).size, "1728x1080");
  assert.equal(TOOLS.find((t) => t.name === "set_deck").inputSchema.properties.size.enum, undefined);
  await refused("set_deck", { id, size: "big" }, /short side is 1080/);
  // deck_ops does the same now, and set_deck answers to its old name.
  assert.equal((await ok("deck_ops", { id, ops: [{ op: "deck.update", size: "4:3" }] })).size, "4:3");
  await refused("deck_ops", { id, ops: [{ op: "deck.update", size: "big" }] }, /short side is 1080/);
});

test("copy_of: a board and a page, with their links and pictures, also from another design", async () => {
  const { id, a } = await design(), to = (await ok("create_artifact", { type: "design", title: "Other" })).id;
  await picture(id, "logo.png");
  await person(id, "canvas", [{ op: "board.html", file: "Home.dc.html", html: '<img src="../assets/logo.png"><img src="../assets/gone.png"><a href="Home.dc.html">me</a><a href="Details.dc.html">on</a>' }, { op: "board.update", file: "Home.dc.html", set: { locked: true, radius: 12 } }]);
  const same = await ok("add_board", { id, name: "Home-dark", copy_of: "Home" });
  assert.match(await text(id, "project/Home-dark.dc.html"), /logo\.png.*href="Home-dark\.dc\.html">me.*href="Details\.dc\.html">on/);
  assert.deepEqual([same.w, same.h, same.radius, same.locked, same.title], [390, 844, 12, undefined, "Home-dark"]);
  // Another picture has that name there: the copy's gets its own.
  await picture(to, "logo.png", Buffer.concat([PNG, Buffer.from([1])]));
  const r = await ok("add_board", { id: to, name: "Home", copy_of: "Home", from: id, x: 5 });
  assert.match(r.notes[0], /assets\/gone\.png, which isn't there/);
  assert.match(await text(to, "project/Home.dc.html"), /\.\.\/assets\/logo-2\.png/);
  assert.ok((await client.call("GET", `/api/artifacts/${to}/files/assets/logo-2.png`, null, { raw: true })).equals(PNG));
  await refused("add_board", { id: to, name: "X", copy_of: "Home", html: "<p>" }, /leave html out/);
  await refused("add_board", { id: to, name: "X", copy_of: "Nope", from: id }, /no board "Nope"/);
  await refused("add_board", { id: to, name: "X", from: id }, /from goes with copy_of/);
  await refused("add_board", { id: to, name: "X", w: 1, h: 1 }, /html is needed/);

  await ok("add_note", { id, kind: "image", x: 0, y: 0, w: 10, h: 10, src: "assets/logo.png" });
  const p = await ok("add_page", { id, name: "Second try", copy_of: "Page 1" });
  let c = await canvas(id);
  assert.equal(c.pages[1].name, "Second try");
  const copies = Object.entries(c.boards).filter(([, b]) => b.page === p.page).map(([f]) => f);
  assert.deepEqual(copies.sort(), [...p.boards].sort());
  const arrow = Object.values(c.notes).find((n) => n.page === p.page && n.kind === "arrow");
  assert.ok(p.boards.includes(arrow.from.slice(2)) && p.boards.includes(arrow.to.slice(2)));
  assert.ok(Object.values(c.notes).some((n) => n.page === p.page && n.text === c.notes[a].text));
  const q = await ok("add_page", { id: to, name: "From App", copy_of: "p1", from: id });
  c = await canvas(to);
  assert.equal(c.pages.at(-1).id, q.page);
  assert.ok(q.boards.includes("Details.dc.html") && q.boards.includes("Home-copy.dc.html"), q.boards.join());
  assert.match(await text(to, "project/Details.dc.html"), /href="Home-copy\.dc\.html"/);
  assert.equal(Object.values(c.notes).find((n) => n.kind === "image").src, "assets/logo-2.png");
  await ok("undo_change", { id: to, writes: 1 });
  assert.equal((await canvas(to)).pages.length, 1);
  await refused("add_page", { id, name: "x", copy_of: "Nope" }, /no page "Nope"/);
});

test("duplicatePageOps into another design: free names stay, taken ones don't, whatever their case", () => {
  const src = applyOps({}, [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 } }, { op: "board.add", file: "Two.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 } }]).canvas;
  const into = applyOps({}, [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 } }]).canvas;
  const { ops } = duplicatePageOps(src, "p1", { "Two.dc.html": '<a href="Home.dc.html">' }, { into, taken: ["Home-copy.dc.html"] });
  assert.deepEqual(ops.filter((o) => o.op === "board.add").map((o) => o.file), ["Home-copy-2.dc.html", "Two.dc.html"]);
  assert.equal(ops.find((o) => o.file === "Two.dc.html").html, '<a href="Home-copy-2.dc.html">');
  applyOps(into, ops);
});

test("copy_of: a slide in its deck and from another, and a whiteboard's page", async () => {
  const { id, ids } = await deck(), to = (await ok("create_artifact", { type: "slides", title: "Short" })).id;
  await ok("update_slide", { id, slide: "1", notes: "Say A", transition: "push", section: "Start" });
  const r = await ok("add_slide", { id, copy_of: "1" });
  let d = await deckOf(id);
  const { id: _a, file: _b, ...one } = d.slides[0], { id: two, file: _c, ...copy } = d.slides[1];
  assert.deepEqual([two, copy], [r.added, one]);
  assert.equal(await text(id, `project/${d.slides[1].file}`), await text(id, `project/${d.slides[0].file}`));
  await picture(id, "a.png");
  await client.call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.html", slide: ids[2], html: '<img src="../assets/a.png">' }] });
  await ok("set_deck", { id: to, size: "4:3" });
  await ok("add_slide", { id: to, copy_of: ids[2], from: id, notes: "Mine" });
  d = await deckOf(to);
  assert.equal(d.slides[0].notes, "Mine");
  assert.match(await text(to, `project/${d.slides[0].file}`), /assets\/a\.png/);
  assert.ok((await ok("list_files", { id: to })).some((f) => f.path === "assets/a.png"));
  await refused("add_slide", { id, copy_of: "1", layout: "title" }, /leave layout, text and html out/);
  await refused("add_slide", { id, from: to }, /from goes with copy_of/);

  const w = (await ok("create_artifact", { type: "whiteboard", title: "W" })).id, v = (await ok("create_artifact", { type: "whiteboard", title: "V" })).id;
  await picture(w, "a.png");
  await ok("add_items", { id: w, items: [{ kind: "sticky", text: "Hi", ref: "a" }, { kind: "sticky", text: "Ho", ref: "b" }, { kind: "connector", from: "a", to: "b" }, { kind: "image", src: "assets/a.png" }] });
  const p = await ok("add_page", { id: w, name: "Again", copy_of: "p1" }), q = await ok("add_page", { id: v, name: "Over", copy_of: "p1", from: w });
  for (const [aid, pid] of [[w, p.page], [v, q.page]]) {
    const b = (await client.call("GET", `/api/artifacts/${aid}/board`)).board, on = Object.entries(b.items).filter(([, i]) => i.page === pid);
    assert.equal(on.length, 4);
    const line = on.find(([, i]) => i.kind === "connector")[1];
    assert.ok(on.some(([k]) => k === line.from.item));
  }
  assert.ok((await ok("list_files", { id: v })).some((f) => f.path === "assets/a.png"));
});

test("organize_artifact: the card's picture, and back", async () => {
  const { id } = await design(), d = await deck();
  assert.deepEqual([(await ok("organize_artifact", { id, thumbnail: "Details" })).thumbnail, (await client.call("GET", `/api/artifacts/${id}`)).thumbnail], ["Details.dc.html", "Details.dc.html"]);
  const r = await ok("organize_artifact", { id, thumbnail: null });
  assert.deepEqual([r.thumbnail, r.was.thumbnail], [null, "Details.dc.html"]);
  assert.match((await ok("organize_artifact", { id: d.id, thumbnail: "2" })).thumbnail, /^slide-/);
  await refused("organize_artifact", { id, thumbnail: "Nope", pinned: true }, /no board "Nope"/);
  assert.ok(!(await client.call("GET", `/api/artifacts/${id}`)).pinned);
  await refused("organize_artifact", { id: (await ok("create_artifact", { type: "doc" })).id, thumbnail: "x" }, /designs and slides/);
});

test("open_url: a hash the page reads, for a part that is there", async () => {
  const { id } = await design(), d = await deck();
  assert.equal(await ok("open_url", { id, board: "home" }), `/a/${id}#artboard-Home.dc.html`);
  assert.equal(await ok("open_url", { id, board: "Home", play: true }), `/a/${id}#play-Home`);
  assert.equal(await ok("open_url", { id, page: "Page 1" }), `/a/${id}#page-p1`);
  await refused("open_url", { id, board: "Nope" }, /no board "Nope".*There are Home/);
  await refused("open_url", { id, page: "nope" }, /no page "nope"/);
  await refused("open_url", { id, slide: "1" }, /is a design, which has no slide to link to; it takes board or page/);
  assert.equal(await ok("open_url", { id: d.id, slide: "2" }), `/a/${d.id}#slide-${d.ids[1]}`);
  await refused("open_url", { id: d.id, slide: "9" }, /no slide "9"/);
  await refused("open_url", { id: d.id, board: "Home" }, /has no board to link to; it takes slide/);
  const doc = (await ok("create_artifact", { type: "doc" })).id, sheet = (await ok("create_artifact", { type: "sheet" })).id, w = (await ok("create_artifact", { type: "whiteboard" })).id;
  const t = await ok("write_doc", { id: doc, tab: "new", title: "Costs", markdown: "Hi\n" });
  assert.equal(await ok("open_url", { id: doc, tab: "costs" }), `/a/${doc}#tab=${t.tab}`);
  const [s] = (await client.call("GET", `/api/artifacts/${sheet}/sheet/info`)).sheets;
  assert.equal(await ok("open_url", { id: sheet, tab: s.name }), `/a/${sheet}#sheet=${s.id}`);
  assert.equal(await ok("open_url", { id: sheet, sheet: s.name }), `/a/${sheet}#sheet=${s.id}`);
  const item = (await ok("add_items", { id: w, items: [{ kind: "sticky", text: "x" }] })).added[0].id;
  assert.equal(await ok("open_url", { id: w, item }), `/a/${w}#item-${item}`);
  await refused("open_url", { id: w, item: "nope" }, /no item nope/);
});

test("export_artifact: parts by their names, and nothing given is dropped", async () => {
  const { id } = await design(), path = out + "/";
  assert.match(await T.call("export_artifact", { id, format: "html", board: "Home", path }), /Saved /);
  // A path that isn't there and has no extension is the file's name, and the answer says how to get a folder.
  const named = await T.call("export_artifact", { id, format: "html", board: "Home", path: out + "/site" });
  assert.match(named, new RegExp(`Saved "[^"]+" as ${out}/site\\.html`));
  assert.match(named, /"site" was taken as the file's name; a path ending in \/ is made as a folder\./);
  assert.match(await T.call("export_artifact", { id, format: "html", board: "Home", path: out + "/pages/" }), new RegExp(`as ${out}/pages/`));
  assert.doesNotMatch(await T.call("export_artifact", { id, format: "html", board: "Home", path: out + "/pages" }), /taken as the file's name/);
  await refused("export_artifact", { id, format: "html", board: "Nope", path }, /no board "Nope".*There are Home/);
  await refused("export_artifact", { id, format: "png", boards: ["Home", "Nope"], path }, /no board "Nope"/);
  await refused("export_artifact", { id, format: "html", boards: ["Home"], path }, /boards goes with png, not html/);
  assert.match(await ok("export_artifact", { id, format: "html", fonts: "basic", path }), /fonts goes with pptx, not html: it was left aside/);
  await refused("export_artifact", { id, format: "html", tab: "x", path }, /tab does nothing for a design, which takes board, page, boards, fonts/);
  await refused("export_artifact", { id, format: "png", boards: ["Home"], page: "p1", path }, /boards goes without board and page/);
  assert.equal(exportUrl({ id: "a", type: "design" }, { boards: ["A.dc.html", "B.dc.html"] }).url, "/api/artifacts/a/export?boards=A.dc.html&boards=B.dc.html");
  // With no browser here the route says so, past reading the boards.
  const r = await fetch(`${S.url}/api/artifacts/${id}/export?boards=Home.dc.html`);
  assert.equal(r.status, 501);
  const doc = (await ok("create_artifact", { type: "doc", title: "Plan" })).id;
  await ok("write_doc", { id: doc, markdown: "First words.\n" });
  await ok("write_doc", { id: doc, tab: "new", title: "Costs", markdown: "Second words.\n" });
  const at = /as (.+) \(\d+ KB/.exec(await T.call("export_artifact", { id: doc, format: "md", tab: "Costs", path }))[1], said = fs.readFileSync(at, "utf8");
  assert.ok(said.includes("Second words") && !said.includes("First words"));
  assert.match(await ok("export_artifact", { id: doc, board: "Home", format: "md", path }), /board does nothing for a doc, which takes tab: it was left aside/);
});

test("use_design_system: undo says how the one before comes back, and takes nothing else back", async () => {
  const { id } = await deck(), sys = (await ok("create_artifact", { type: "design-system", title: "Brand" })).id;
  const slides = (await deckOf(id)).slides.length;
  assert.match(await ok("use_design_system", { id, system: sys }), /It had none before; undo_change doesn't take this back, use_design_system with system: null does/);
  await refused("undo_change", { id, writes: 1 }, /your last write was its design system, which undo_change doesn't take back\. use_design_system \{id: "\w+", system: null\}/);
  assert.equal((await deckOf(id)).slides.length, slides);
  assert.match(await ok("use_design_system", { id, system: null }), new RegExp(`It had ${sys} before`));
  await refused("undo_change", { id }, new RegExp(`system: "${sys}"`));
  // A dashboard's is in its look: undo brings back the one it had, of its own too.
  const look = { system: { name: "Fair colours" }, light: { ground: "#fff7e6", charts: ["#cc5500", "#227755"] }, corners: 3 }, d = (await ok("create_artifact", { type: "dashboard", title: "Fair" })).id;
  const lookNow = async () => (await client.call("GET", `/api/artifacts/${d}/dash`)).look;
  await client.call("POST", `/api/artifacts/${d}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: look }] });
  assert.match(await ok("use_design_system", { id: d, system: sys }), /It had none before; undo_change takes this back, with the look it had\./);
  assert.equal((await lookNow()).system.designSystem, sys);
  assert.ok((await ok("undo_change", { id: d })).undone);
  assert.deepEqual(await lookNow(), look);
  // A person's choice is nobody's last write.
  await ok("add_slide", { id });
  await client.call("PATCH", `/api/artifacts/${id}`, { designSystem: sys });
  assert.ok((await ok("undo_change", { id, writes: 1 })).undone);
});

test("a design system's picture is shown, as read_file shows it", async () => {
  const id = (await ok("create_artifact", { type: "design-system", title: "Brand" })).id;
  await ok("upload_design_system_asset", { id, path: "assets/Logos/mark.png", base64: PNG.toString("base64") });
  const [pic, said, base] = await T.run("read_design_system_file", { id, path: "assets/Logos/mark.png" });
  assert.deepEqual([pic.type, pic.mimeType, said.text], ["image", "image/png", `(a picture, ${PNG.length} bytes)`]);
  assert.match(base.text, /^base: /);
});

test("design_ops: arrows sent before the boards and notes they join, in the same batch, are joined all the same", async () => {
  const { id } = await ok("create_artifact", { type: "design", title: "Order" });
  const r = await ok("design_ops", { id, ops: [
    { op: "note.add", note: { kind: "arrow", x: 390, y: 400, x2: 470, y2: 400, from: "b:One", to: "b:Two.dc.html" } },
    { op: "note.add", note: { kind: "arrow", x: 860, y: 400, x2: 940, y2: 400, from: "b:Two", to: "n:last" } },
    { op: "board.add", name: "One", html: "<h1>One</h1>", x: 0, y: 0, w: 390, h: 844 },
    { op: "board.add", name: "Two", html: "<h1>Two</h1>", x: 470, y: 0, w: 390, h: 844 },
    { op: "note.add", id: "last", note: { kind: "sticky", x: 940, y: 300, text: "Done" } },
  ] });
  assert.ok(!r.error, JSON.stringify(r));
  const c = await canvas(id), arrows = Object.values(c.notes).filter((n) => n.kind === "arrow").map((n) => [n.from, n.to]);
  assert.deepEqual(arrows.sort(), [["b:One.dc.html", "b:Two.dc.html"], ["b:Two.dc.html", "n:last"]]);
});

test("design_ops: a note's id given inside the note, as get_canvas shows notes, is its id", async () => {
  const { id } = await ok("create_artifact", { type: "design", title: "Ids" });
  await ok("design_ops", { id, ops: [{ op: "note.add", note: { id: "homes", kind: "rect", x: 0, y: 0, w: 900, h: 900 } }, { op: "note.add", note: { kind: "arrow", x: 0, y: 950, x2: 100, y2: 950, from: "n:homes" } }] });
  const c = await canvas(id);
  assert.equal(c.notes.homes?.kind, "rect");
  assert.equal(Object.values(c.notes).find((n) => n.kind === "arrow").from, "n:homes");
});
