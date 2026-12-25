// The tools every chat pays for, and the ones that only answer to their old name: the tool each of those names in also
// does the same, so nothing an agent could do is lost when a name leaves the list.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { TOOLS, makeTools } from "../mcp/tools.mjs";

let S, P, A;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); A = P.agent(); });
after(async () => { await S.stop(); });
const T = makeTools({ client: { call: async () => ({}) }, link: (p) => p, agent: () => "x" });
const listed = new Set(T.list.map((t) => t.name));

test("a tool off the list names one that is on it, still answers, and no text or skill sends an agent to it", () => {
  const off = TOOLS.filter((t) => t.also);
  assert.ok(off.length > 10);
  for (const t of off) { assert.ok(listed.has(t.also), `${t.name}: ${t.also}`); assert.ok(!listed.has(t.name) && T.has(t.name), t.name); }
  for (const t of T.list) assert.ok(!("also" in t) && !("reads" in t), t.name);
  const names = new RegExp(`\\b(${off.map((t) => t.name).filter((n) => n !== "connect").join("|")})\\b|\`connect\\b`);
  for (const t of T.list) assert.doesNotMatch(JSON.stringify(t), names, t.name);
  for (const d of fs.readdirSync(path.join(ROOT, "skills"))) for (const f of fs.readdirSync(path.join(ROOT, "skills", d)).filter((x) => x.endsWith(".md"))) {
    const hit = names.exec(fs.readFileSync(path.join(ROOT, "skills", d, f), "utf8"));
    assert.ok(!hit, `skills/${d}/${f} names ${hit?.[0]}`);
  }
});

test("what left the list is done by the tool that stayed", async () => {
  const { me } = P, run = (tool, args) => A.run(tool, args), dir = fs.mkdtempSync(path.join(os.tmpdir(), "list-"));
  // an artifact's title, its files
  const d = await me.make("design");
  await run("get_artifact", { id: d });
  await run("organize_artifact", { id: d, title: "Shop" });
  assert.equal((await me.call("GET", me.at(d))).title, "Shop");
  assert.match(await run("get_artifact", { id: d }), /"path": ?"project\/canvas\.json"[^}]*"size"/);
  // a design's notes and pages
  const note = JSON.parse(await run("add_note", { id: d, kind: "sticky", x: 0, y: 0, text: "One", fill: "red" })).note, canvas = async () => (await me.call("GET", `${me.at(d)}/canvas`)).canvas;
  await run("design_ops", { id: d, ops: [{ op: "note.update", id: note, set: { text: "Two", fill: null, x: 50 } }] });
  assert.deepEqual((({ text, fill, x }) => [text, fill, x])((await canvas()).notes[note]), ["Two", undefined, 50]);
  await run("design_ops", { id: d, ops: [{ op: "note.remove", id: note }] });
  assert.deepEqual((await canvas()).notes, {});
  const page = JSON.parse(await run("add_page", { id: d, name: "Second" })).page;
  await run("rename_page", { id: d, page, at: 0 });
  await run("rename_page", { id: d, page, name: "First", at: 1 });
  assert.deepEqual((await canvas()).pages.map((p) => p.name), ["Page 1", "First"]);
  // a whiteboard's pages and connectors
  const w = await me.make("whiteboard"), board = async () => (await me.call("GET", `${me.at(w)}/board`)).board;
  const under = JSON.parse(await run("add_page", { id: w, name: "Under" })).page, top = (await board()).pages[0].id;
  await run("rename_page", { id: w, page: under, parent: top });
  assert.equal((await board()).pages.find((p) => p.id === under).parent, top);
  await run("add_items", { id: w, items: [{ kind: "sticky", text: "a", ref: "a" }, { kind: "sticky", text: "b", ref: "b" }] });
  const [a, b] = Object.keys((await board()).items);
  await run("add_items", { id: w, items: [{ kind: "connector", from: a, to: b, label: "then" }] });
  const line = Object.values((await board()).items).find((i) => i.kind === "connector");
  assert.deepEqual([line.from.item, line.to.item, line.label], [a, b, "then"]);
  // a slide's place, and a slide taken out
  const k = await me.make("slides"), deck = async () => (await me.call("GET", `${me.at(k)}/deck`)).deck.slides.map((s) => s.id);
  for (const t of ["A", "B", "C"]) await run("add_slide", { id: k, layout: "title", text: { title: t } });
  const [s1, s2, s3] = await deck();
  await run("deck_ops", { id: k, ops: [{ op: "slide.move", slide: s3, after: 0 }] });
  assert.deepEqual(await deck(), [s3, s1, s2]);
  await run("deck_ops", { id: k, ops: [{ op: "slide.move", slide: s3, to: 3 }, { op: "slide.remove", slide: s2 }] });
  assert.deepEqual(await deck(), [s1, s3]);
  // a doc as plain text, a file brought in
  fs.writeFileSync(path.join(dir, "n.md"), "# Notes\n\nSome **bold** words.\n"); fs.writeFileSync(path.join(dir, "n.csv"), "a,b\n1,2\n");
  const doc = /\/a\/([\w-]{12})/.exec(await run("import_file", { path: path.join(dir, "n.md") }))[1];
  assert.match(await run("get_doc", { id: doc, plain: true }), /Some bold words\./);
  const sheet = /\/a\/([\w-]{12})/.exec(await run("import_file", { path: path.join(dir, "n.csv") }))[1];
  await run("import_file", { path: path.join(dir, "n.csv"), id: sheet });
  assert.equal((await me.call("GET", `${me.at(sheet)}/sheet/info`)).sheets.length, 2);
  await assert.rejects(run("import_file", { path: path.join(dir, "n.md"), id: sheet }), /id goes with an Excel, CSV or TSV file/);
  await assert.rejects(run("import_file", { path: "x.xls" }), /save it as an Excel workbook/);
  await assert.rejects(run("import_file", { path: "x.png" }), /write_file/);
  // the system new ones start on
  const ds = await me.make("design-system", "Brand");
  assert.match(await run("use_design_system", { system: ds }), /New designs and decks use the design system "Brand"/);
  assert.match(await run("use_design_system", {}), /"Brand"/);
  assert.match(await run("use_design_system", { system: null }), /no default/);
  await assert.rejects(run("use_design_system", { id: d }), /system is needed/);
  // a comment closed and opened
  const c = (await me.call("POST", `${me.at(d)}/comments`, { text: "Bigger", anchor: { kind: "canvas", page: (await canvas()).pages[0].id, x: 1, y: 1 } }));
  assert.match(await run("reply_to_comment", { id: d, thread: c.id, resolve: true }), /Resolved thread/);
  assert.match(await run("reply_to_comment", { id: d, thread: c.id, resolve: false }), /Opened thread/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the list is half of what it was, and what folded into another tool is done by that one", async () => {
  const { me } = P, run = (tool, args) => A.run(tool, args), J = async (tool, args) => JSON.parse(await run(tool, args));
  // 57,828 characters before; the whiteboard's items, a slide's sizes and a dashboard's sources come with the answers now.
  assert.ok(JSON.stringify(T.list).length < 28900, String(JSON.stringify(T.list).length));
  // A page an agent makes can keep data, its own or everybody's, and hear of others' changes: the agent is told so.
  assert.match(T.list.find((t) => t.name === "create_code").description, /window\.storage.*shared.*onChange/);
  // Boards and a note on a design in one call; the second board next to the first.
  const d = await me.make("design");
  assert.match(await run("get_canvas", { id: d }), /How a design is built \(design_ops\)/);
  const r = await J("design_ops", { id: d, ops: [{ op: "board.add", name: "Home", html: "<h1>Hi</h1>", w: 390, h: 844 }, { op: "board.add", name: "Two", html: "<p>2</p>", w: 390, h: 844 }, { op: "note.add", note: { kind: "sticky", x: 0, y: -300, text: "Flow" } }] });
  assert.deepEqual(r.boards, ["Home.dc.html", "Two.dc.html"]);
  const c = (await me.call("GET", `${me.at(d)}/canvas`)).canvas;
  assert.deepEqual([c.boards["Two.dc.html"].x, Object.keys(c.notes).length], [470, 1]);
  assert.match(await run("read_file", { id: d, path: "project/Two.dc.html" }), /<p>2<\/p>/);
  // A deck's size, and a section made by its name.
  const k = await me.make("slides");
  await run("add_slide", { id: k, layout: "title", text: { title: "A" } });
  await run("get_deck", { id: k });
  const o = await J("deck_ops", { id: k, ops: [{ op: "deck.update", size: "4:3" }, { op: "slide.update", slide: 1, section: "Intro" }] });
  assert.deepEqual([o.size, o.sections.map((s) => s.name)], ["4:3", ["Intro"]]);
  // A suggestion, by edit_doc; the words stay until the user takes it.
  const doc = await me.make("doc");
  await me.doc(doc, "# Plan\n\nFirst words.\n");
  await run("get_doc", { id: doc });
  await run("edit_doc", { id: doc, edits: [{ find: "First", replace: "Early" }], suggest: true });
  const read = await run("get_doc", { id: doc, suggestions: true });
  assert.match(read, /First words/);
  assert.match(read, /Early/);
  // A code render written whole by edit_code, and its change read back by get_code.
  const made = await J("create_code", { kind: "html", code: "<p>one</p>" }), code = made.id;
  await run("edit_code", { id: code, code: "<p>two</p>", base: made.hash });
  assert.match(await run("get_code", { id: code }), /<p>two<\/p>/);
  assert.match(await run("get_code", { id: code, from: (await me.call("GET", `${me.at(code)}/versions`)).at(-1).id }), /-<p>one<\/p>[\s\S]*\+<p>two<\/p>/);
  // One file of a design system.
  const ds = await me.make("design-system", "Brand");
  assert.match(await run("get_design_system", { id: ds, path: "tokens.json" }), /color|tokens/);
  // A sheet's cells made bold by edit_sheet.
  const sh = await me.make("sheet");
  await run("edit_sheet", { id: sh, ops: [{ op: "cells.set", at: "A1", values: [["Name"]] }, { op: "cells.format", range: "A1", bold: true, fill: "#fde68a" }] });
  assert.match(await run("get_sheet", { id: sh, formats: true }), /"b":true/);
  // How a dashboard runs, by get_dashboard.
  const dash = await me.make("data");
  assert.match(await run("get_dashboard", { id: dash, report: true }), /report|check/i);
  await assert.rejects(run("get_dashboard", { id: dash, wait_s: 5 }), /go with report: true/);
});

// (A design system's holds an example of its tokens.json: with only the MCP server connected nothing else says how one is
// written. Nor how an animation is: an agent without the skill's files sent 16 wrong edits to learn its fields. Nor a
// dashboard's page: three of three printed the code of dash on the person's page to learn it; test/dash-how runs its example.)
test("what an agent reads when it makes one of a kind grows no more than in the release of 24 December (800bb081)", async () => {
  const { HOW } = await import("../mcp/how.mjs");
  const was = { doc: 360, design: 1554, slides: 1155, whiteboard: 2137, data: 3300, code: 1060, "design-system": 1800, motion: 2200 };
  for (const [k, n] of Object.entries(was)) assert.ok(HOW[k].length <= n, `${k}: ${HOW[k].length} characters, was ${n}`);
});
